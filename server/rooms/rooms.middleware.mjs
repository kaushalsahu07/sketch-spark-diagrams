import {randomBytes,randomUUID} from "node:crypto";
import {MAX_OBJECTS,ROOM_BYTES,readProject} from "../../src/shared/validation/project.ts";

import {principal,limit} from "../access.mjs";
import {roomStore} from "./room-store.mjs";
import {merge} from "../../src/shared/collaboration/live.ts";

function write(res,event){
  if(res.writableLength>2000000) return res.destroy();
  res.write(JSON.stringify(event)+"\n");
}
function broadcast(room,event,except){
  for(const peer of room.people.values()) if(peer!==except) write(peer,event);
}
function close(room){
  for(const peer of room.people.values()) peer.end('{"type":"ended"}\n');
  room.people.clear();
}
const key=()=>randomBytes(24).toString("base64url");
const valid=(value,max)=>typeof value==="string" && value.trim() && value.length<=max;

export function createRooms(env,clock=Date.now) {
  const store=roomStore(env.ROOM_DATA_DIR);
  const rooms=new Map(); // Only connected streams and ephemeral presence.
  const heartbeat=setInterval(()=>{
    for(const room of rooms.values()) broadcast(room,{type:"ping"});
  },12000).unref();
  const reserve=(resource,user,personal,total)=>store.reserve(resource,user,Math.floor(clock()/86400000),personal,total);
  let second,requests=0,cursors=0;
  const middleware=async (req,res,next)=>{
    const activity=req.url==="/api/rooms/cursor";
    if(!activity && req.url!=="/api/rooms") return next();
    const send=(status,value={})=>{
      res.writeHead(status,{"Content-Type":"application/json","Cache-Control":"no-store"});
      res.end(JSON.stringify(value));
    };
    const host=req.headers.host||"";
    const origin=env.APP_ORIGIN || (/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host) && "http://"+host);
    if(!origin || req.headers.origin!==origin) return send(403);
    if(req.method!=="POST") return send(405);
    if(req.headers["content-type"]?.split(";")[0]!=="application/json") return send(415);
    const user=principal(req,env);
    if(!user) return send(403);
    const now=Math.floor(clock()/1000);
    if(second!==now){ second=now; requests=cursors=0; }
    try {
      const chunks=[];
      let size=0;
      for await(const chunk of req){
        size+=chunk.length;
        if(size>(activity?100000:1200000)) return send(413);
        chunks.push(chunk);
      }
      const {action,id,token,data,name,client,author,text,x,y,change,revision,role,invite,selected=[],preview=[]}=JSON.parse(Buffer.concat(chunks).toString());

      if(activity && action!=="cursor") return send(400);
      if(action==="cursor"){
        if(cursors>=1000) return send(429);
        cursors++;
      }else if(++requests>500) return send(429);
      function validate(drawing){
        const serialized=JSON.stringify(drawing);
        if(Buffer.byteLength(serialized)>ROOM_BYTES) throw RangeError();
        readProject(drawing);
        return serialized;
      }
      if(action==="create"){
        if(!valid(name,64)) return send(400);
        if(store.full(limit(env.MAX_ROOMS,1000))) return send(507);
        if(!reserve("rooms",user,limit(env.ROOMS_PER_USER_DAY,20),limit(env.ROOMS_PER_DAY,200))) return send(429);
        const drawing=JSON.parse(data);
        if(!Array.isArray(drawing?.objects) || drawing.objects.length>MAX_OBJECTS) return send(400);
        for(const obj of drawing.objects) obj.nodeId??=randomUUID();
        const initial=validate({objects:drawing.objects});
        const access={id:key(),owner:key(),edit:key(),review:key()};
        store.create(access,name,initial);
        return send(201,access);
      }
      const active=rooms.get(id);
      if(action==="cursor"){
        const peer=active?.people.get(client);
        if(!peer || !peer.canEdit || peer.access!==token) return send(403);
        if(!valid(author,36) || !(x===null && y===null || [x,y].every(n=>Number.isFinite(n)&&Math.abs(n)<=1000000))) return send(400);
        if(!Array.isArray(selected) || selected.length>3000 || !selected.every(v=>typeof v==="string" && /^[a-zA-Z0-9_-]{1,80}$/.test(v))
          || !Array.isArray(preview) || preview.length>200 || size>100000) return send(400);
        if(peer.second!==now){peer.second=now;peer.sent=0;}
        if(++peer.sent>24) return send(429);
        if(preview.length) readProject({objects:preview});
        peer.activity={type:"cursor",client,author,x,y,selected,preview};
        const payload=JSON.stringify(peer.activity)+"\n";
        for(const other of active.people.values()){
          if(other===peer || !other.canEdit) continue;
          if(other.writableNeedDrain) other.pendingActivity.add(client);
          else other.write(payload);
        }
        if(activity){res.writeHead(204);return res.end();}
        return send(200);
      }
      if(action==="preview"){
        const drawing=store.preview(id,token);
        return drawing ? send(200,drawing) : send(404);
      }
      const saved=store.read(id,token);
      if(!saved) return send(404);
      const room={...saved,people:active?.people??new Map()};
      const owner=token===room.owner;
      if(["rotate","invite","revoke"].includes(action)){
        if(!owner) return send(403);
        let revoked;
        if(action==="revoke"){
          if(!valid(invite,64)||!store.revoke(id,invite)) return send(404);
          revoked=invite;
        }else{
          if(!["editor","reviewer"].includes(role)) return send(400);
          if(action==="invite"){
            if(!valid(name,48)||store.invites(id).length>=50) return send(400);
            store.invite(id,key(),name.trim(),role);
          }else{
            const column=role==="editor"?"edit":"review";
            revoked=room[column];
            room[column]=key();
            store.rotate(id,role,room[column]);
          }
        }
        for(const [clientId,peer] of room.people){
          if(peer.access!==revoked) continue;
          room.people.delete(clientId);
          peer.end('{"type":"ended"}\n');
          broadcast(room,{type:"presence",left:clientId,online:room.people.size});
        }
        if(!room.people.size) rooms.delete(id);
        const links={edit:room.edit,review:room.review,invites:store.invites(id)};
        for(const peer of room.people.values()) if(peer.access===room.owner) write(peer,{type:"links",links});
        return send(200,links);
      }
      if(action==="end"){
        if(!owner) return send(403);
        store.remove(id);
        close(room); rooms.delete(id);
        return send(200);
      }
      if(action==="change"){
        if(room.role==="reviewer") return send(403);
        if(!Number.isSafeInteger(revision)||revision<0) return send(400);
        if(revision!==room.revision) return send(409,{revision:room.revision,data:room.data});
        const {put,remove,order=[]}=change;
        const validId=v=>typeof v==="string" && /^[a-zA-Z0-9_-]{1,80}$/.test(v);
        if(![put,remove,order].every(a=>Array.isArray(a)&&a.length<=3000) ||
          !put.every(o=>validId(o.nodeId)) || !remove.every(validId) || !order.every(validId)) return send(400);
        const patch={put,remove,order};
        const nextData=validate(merge(JSON.parse(room.data),patch));
        if(!store.save(room,nextData)) return send(409);
        broadcast(room,{type:"change",revision:++room.revision,change:patch});
        return send(200,{revision:room.revision});
      }
      if(action==="comment"){
        if(!valid(author,36)||!valid(text,600)) return send(400);
        const comments=[...room.comments.slice(-99),{author:author.trim(),text:text.trim(),time:clock()}];
        if(!store.comment(room,comments)) return send(409);
        broadcast(room,{type:"comments",comments});
        return send(200);
      }
      if(action!=="read" && action!=="watch") return send(400);
      const state={name:room.name,revision:room.revision,online:room.people.size,
        data:room.data,comments:room.comments,
        role:room.role,
        ...(owner?{edit:room.edit,review:room.review,invites:store.invites(id)}:{})};
      if(action==="read") return send(200,state);
      if(!valid(client,64)) return send(400);
      if(room.people.size>=32) return send(503);
      if(room.people.has(client)) return send(409);
      if(!active) rooms.set(id,{people:room.people});
      res.access=token;
      res.canEdit=room.role!=="reviewer";
      // Slow receivers retain only the latest position for each active peer.
      res.pendingActivity=new Set();
      res.on("drain",()=>{
        if(room.people.get(client)!==res) return;
        for(const source of res.pendingActivity){
          res.pendingActivity.delete(source);
          const latest=room.people.get(source)?.activity;
          if(latest && !res.write(JSON.stringify(latest)+"\n")) break;
        }
      });
      room.people.set(client,res);
      res.writeHead(200,{"Content-Type":"application/x-ndjson","Cache-Control":"no-store, no-transform","X-Accel-Buffering":"no"});
      res.on("close",()=>{
        if(room.people.get(client)!==res) return;
        room.people.delete(client);
        if(!room.people.size) rooms.delete(id);
        broadcast(room,{type:"presence",left:client,online:room.people.size});
      });
      write(res,{type:"ready",state:{...state,online:room.people.size}});
      if(res.canEdit) for(const peer of room.people.values()) if(peer.activity) write(res,peer.activity);
      broadcast(room,{type:"presence",online:room.people.size},res);
    }catch(error){return send(error.code==="ERR_SQLITE_ERROR"?503:error instanceof RangeError?413:400);}
  };
  middleware.reserve=reserve;
  middleware.close=()=>{
    clearInterval(heartbeat);
    for(const room of rooms.values()) for(const peer of room.people.values()) peer.end();
    rooms.clear();
    store.close();
  };
  return middleware;
}
