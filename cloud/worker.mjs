import {DurableObject} from "cloudflare:workers";
import {roomHandler} from "../server/rooms/room-handler.mjs";
import {createAI} from "../server/ai/ai.middleware.mjs";
import {diagramQuota} from "../server/ai/diagram-quota.mjs";
import {cloudStore} from "./store.mjs";
import {handle} from "./http.mjs";
import {authenticate} from "./auth.mjs";
import {personal} from "./personal.mjs";
import {shared} from "./shared.mjs";

const sizes=new Map([["/api/rooms",1200000],["/api/rooms/cursor",100000],["/api/ai",32768]]);
sizes.set("/api/boards",11*1024*1024);
sizes.set("/api/shared",16384);
const credential=value=>typeof value==="string" && /^[\w-]{32}$/.test(value);

export default {
  async fetch(request,env){
    const path=new URL(request.url).pathname;
    const origin=request.headers.get("Origin");
    if(!sizes.has(path)) return new Response(null,{status:404});
    if(!origin || origin!==env.APP_ORIGIN) return new Response(null,{status:403});
    const cors={"Access-Control-Allow-Origin":origin,"Access-Control-Allow-Headers":"Authorization, Content-Type",
      "Access-Control-Allow-Methods":"POST","Access-Control-Max-Age":"600","Vary":"Origin","Cache-Control":"no-store"};
    const reject=status=>new Response(null,{status,headers:cors});
    if(request.method==="OPTIONS") return reject(204);
    if(request.method!=="POST") return reject(405);
    if(request.headers.get("Content-Type")?.split(";")[0]!=="application/json") return reject(415);
    let identity;
    try {identity=await authenticate(request,env.SUPABASE_URL);}
    catch {return reject(401);}
    let body,bytes;
    try {
      let size=0;
      const parts=[];
      for await(const chunk of request.body){
        size+=chunk.length;
        if(size>sizes.get(path)) return reject(413);
        parts.push(chunk);
      }
      bytes=await new Blob(parts).arrayBuffer();
      body=JSON.parse(new TextDecoder().decode(bytes));
      if(!body || typeof body!=="object")return reject(400);
    }catch{return reject(400);}
    if(path==="/api/boards" || path==="/api/shared"){
      const handler=path==="/api/boards"?personal:shared;
      try{return await handler(env.DB,identity.user,body,cors);}
      catch{return reject(503);}
    }
    let name="ai";
    if(path!=="/api/ai"){
      if(path==="/api/rooms/cursor" && body.action!=="cursor")return reject(400);
      if(body.action==="create") name="create";
      else {
        if(!credential(body.id)||!credential(body.token))return reject(404);
        name="room:"+body.id;
      }
    }
    const stub=env.ROOMS.get(env.ROOMS.idFromName(name));
    // Only the verified identity crosses the internal binding.
    const result=await stub.fetch("https://internal"+path,{method:"POST",body:bytes,
      headers:{"X-User":identity.user,"X-Expires":String(identity.expires)}});
    const headers=new Headers(result.headers);
    for(const [key,value] of Object.entries(cors))headers.set(key,value);
    return new Response(result.body,{status:result.status,headers});
  }
};

export class Room extends DurableObject {
  constructor(ctx,env){
    super(ctx,env);
    const config={...env,GATEWAY_SECRET:undefined};
    this.rooms=roomHandler(config,cloudStore(env.DB),Date.now,{heartbeat:false});
    this.ai=createAI(config,fetch,{
      reserve:this.rooms.reserve,
      diagrams:diagramQuota((sql,...args)=>ctx.storage.sql.exec(sql,...args).toArray()[0])
    });
  }
  async fetch(request){
    const path=new URL(request.url).pathname;
    const bytes=await request.arrayBuffer();
    const run=()=>handle(path==="/api/ai"?this.ai:this.rooms,path,this.env.APP_ORIGIN,
      request.headers.get("X-User"),bytes,Number(request.headers.get("X-Expires")));
    // Keep membership, revocation and revision updates ordered across D1 awaits.
    if(path==="/api/rooms")return this.ctx.blockConcurrencyWhile(run);
    return run();
  }
}
