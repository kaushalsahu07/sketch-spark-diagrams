// Exercise the bundled Worker in workerd, with an ephemeral Supabase-style issuer.
import {Miniflare,convertV4MiniflareOptions} from "miniflare";
import {exportJWK,generateKeyPair,SignJWT} from "jose";
import {readFile,mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import assert from "node:assert/strict";

const origin="https://boards.example.com",project="https://auth.example.com";
const {privateKey,publicKey}=await generateKeyPair("ES256");
const jwk={...await exportJWK(publicKey),alg:"ES256",kid:"smoke"};
const sign=(user,role="authenticated")=>new SignJWT({role})
  .setProtectedHeader({alg:"ES256",kid:jwk.kid}).setIssuer(project+"/auth/v1")
  .setSubject(user).setAudience("authenticated").setExpirationTime("5m").sign(privateKey);
const host=await sign("host"),guest=await sign("guest");
const data=await mkdtemp(join(tmpdir(),"sketch-cloud-"));
let providerCalls=0;
const bundle=await readFile("cloud/.wrangler/build/worker.js","utf8");
const start=(ai={},now)=>new Miniflare(convertV4MiniflareOptions({
  modules:true,script:now===undefined?bundle:`Date.now=()=>${now};\n${bundle}`,compatibilityDate:"2025-11-01",
  compatibilityFlags:["nodejs_compat"],durableObjects:{ROOMS:{className:"Room",useSQLite:true}},
  d1Databases:["DB"],resourcePersistencePath:data,bindings:{APP_ORIGIN:origin,SUPABASE_URL:project,ROOMS_PER_USER_DAY:"1",...ai},
  outboundService:request=>{
    if(new URL(request.url).hostname==="generativelanguage.googleapis.com"){
      providerCalls++;
      assert.equal(request.headers.get("x-goog-api-key"),"mock-key");
      const text=JSON.stringify({code:"flowchart LR\nA[Start] --> B[Finish]"});
      return Response.json({candidates:[{content:{parts:[{text}]}}]});
    }
    assert.equal(request.url,project+"/auth/v1/.well-known/jwks.json");
    return Response.json({keys:[jwk]});
  }
}));
let mf=start();
async function post(body,status=200,bearer=host,path="/api/rooms",source=origin){
  const res=await mf.dispatchFetch("https://worker.example.com"+path,{
    method:"POST",body:JSON.stringify(body),headers:{origin:source,authorization:"Bearer "+bearer,
      "content-type":"application/json","x-user":"untrusted"},signal:AbortSignal.timeout(8000)
  });
  assert.equal(res.status,status,(body.action??body.mode)+" returned "+res.status);
  if(body.action==="watch")return res.body.pipeThrough(new TextDecoderStream()).getReader();
  const text=await res.text();
  return text && JSON.parse(text);
}
try {
  const db=await mf.getD1Database("DB");
  for(const migration of ["0001_rooms","0002_personal_boards","0003_shared_boards"])
  for(const sql of (await readFile("cloud/migrations/"+migration+".sql","utf8")).split(";")){
    if(sql.trim())await db.prepare(sql).run();
  }
  const create={action:"create",name:"Pilot",data:'{"objects":[]}'};
  const personal=(body,status=200,user=host)=>post(body,status,user,"/api/boards");
  const board={action:"save",id:crypto.randomUUID(),name:"Private",data:create.data,
    starred:false,trashed:false,base:null,modified:Date.now()};
  const first=await personal(board);
  const get={action:"read",id:board.id};
  await personal(get,404,guest);
  assert.deepEqual(await personal({action:"list"},200,guest),[]);
  await personal({...board,base:first.tag},409,guest);
  await personal({...get,action:"delete",base:first.tag},409,guest);
  const large=JSON.stringify({objects:[],padding:"🌍".repeat(550000)});
  const second=await personal({...board,base:first.tag,data:large,starred:true});
  await personal({...board,base:first.tag},409);
  assert.equal((await personal(get)).board.data,large);
  await personal({...get,action:"delete",base:second.tag});
  await personal(get,404);
  const preflight=await mf.dispatchFetch("https://worker.example.com/api/rooms",{
    method:"OPTIONS",headers:{origin,"Access-Control-Request-Method":"POST"}
  });
  assert.equal(preflight.status,204);
  assert.equal(preflight.headers.get("Access-Control-Allow-Origin"),origin);
  await post({mode:"labels",labels:["Test label"]},503,host,"/api/ai");
  await post(create,403,host,"/api/rooms","https://wrong.example.com");
  await post(create,401,"invalid");
  await post(create,401,await sign("anon","anon"));
  const {id,owner,edit,review}=await post(create,201);
  const shared=(body,user=guest,status=200)=>post(body,status,user,"/api/shared");
  const rooms=async(user=guest)=>(await shared({action:"list"},user)).filter(row=>row.id===id);
  assert.equal((await rooms(host))[0].token,owner);
  assert.deepEqual(await rooms(),[]);
  const migrate=token=>shared({action:"import",rooms:[{id,token,opened:10,role:"owner"}]});
  await migrate("z".repeat(32));
  assert.deepEqual(await rooms(),[]);
  await migrate(review);
  assert.equal((await rooms())[0].role,"reviewer");
  await post(create,429);
  await post(create,201,guest);
  const watch={action:"watch",id,client:"editor",token:edit};
  const reader=await post(watch,200,guest);
  const event=async()=>JSON.parse((await reader.read()).value.trim());
  assert.equal((await event()).state.role,"editor");
  await migrate(review);
  assert.deepEqual((await rooms()).map(r=>r.role),["editor"]);
  assert.equal((await rooms())[0].token,edit);
  const cursor={...watch,action:"cursor",x:10,y:20,author:"Guest"};
  await post(cursor,403,host,"/api/rooms/cursor");
  await post(cursor,204,guest,"/api/rooms/cursor");
  const change={action:"change",id,token:owner,revision:0,change:{
    put:[{nodeId:"shape",type:"rect",width:50,height:50,left:120,top:200}],remove:[]}};
  await post({...change,token:review},403,guest);
  await post(change);
  assert.equal((await event()).revision,1);
  await post(change,409);
  await post({action:"comment",id,token:review,author:"Reviewer",text:"Approved"},200,guest);
  assert.equal((await event()).comments[0].text,"Approved");
  await reader.cancel();
  const links=await post({action:"invite",id,token:owner,name:"Temporary",role:"editor"});
  const invite=links.invites[0].token;
  await post({action:"rotate",id,token:owner,role:"editor"});
  assert.equal((await rooms())[0].token,review);
  await migrate(invite);
  assert.equal((await rooms())[0].token,invite);
  assert.equal((await post({action:"read",id,token:invite})).role,"editor");
  await post({action:"revoke",id,token:owner,invite});
  await post({action:"read",id,token:invite},404);
  assert.equal((await rooms())[0].token,review);
  await shared({action:"forget",id,token:review});
  await migrate(review);
  assert.deepEqual(await rooms(),[]);
  assert.equal((await rooms(host))[0].token,owner);
  const rejoin=await post({...watch,client:"again",token:review},200,guest);
  await rejoin.read();
  await rejoin.cancel();
  await mf.dispose();
  mf=start({GEMINI_API_KEY:"mock-key",AI_PER_USER_DAY:"1"});
  const ai={mode:"generate",prompt:"User sign-up",context:"",theme:"light",kind:"flowchart",level:"simple"};
  await post(ai,401,"invalid","/api/ai");
  const result=await post(ai,200,host,"/api/ai");
  assert.match(JSON.parse(result.text).code,/Start/);
  assert.equal(result.quota.remaining,9);
  await post(ai,429,host,"/api/ai");
  assert.equal(providerCalls,1);
  await mf.dispose();
  mf=start({GEMINI_API_KEY:"mock-key"});
  for(let remaining=8;remaining>=0;remaining--){
    const next=await post(ai,200,host,"/api/ai");
    assert.deepEqual(next.quota,{remaining,resetAt:result.quota.resetAt});
  }
  const blocked=await post(ai,429,host,"/api/ai");
  assert.equal(blocked.quota.remaining,0);
  assert.equal(providerCalls,10);
  const saved=await post({action:"read",id,token:review},200,guest);
  assert.equal((await rooms())[0].role,"reviewer");
  assert.equal(saved.revision,1);
  assert.equal(JSON.parse(saved.data).objects[0].left,120);
  assert.equal(saved.comments[0].text,"Approved");
  await post({action:"end",id,token:owner});
  assert.deepEqual(await rooms(),[]);
  assert.deepEqual(await rooms(host),[]);
  await post({action:"read",id,token:edit},404);
  // Reopen the same persistent Worker storage at each simulated instant.
  // Use separate signed identities and preserve the real auth and quota paths.
  const hour=3600000;
  const base=Date.now()-8*hour;
  const accounts=await Promise.all([0,1,2].map(async i=>({
    token:await sign("editor-"+i),first:base+i*hour
  })));
  async function at(time){
    await mf.dispose();
    mf=start({GEMINI_API_KEY:"mock-key"},time);
  }
  async function check(account,remaining,resetAt){
    const response=await post(ai,remaining<0?429:200,account.token,"/api/ai");
    assert.deepEqual(response.quota,{remaining:Math.max(0,remaining),resetAt});
  }
  const before=providerCalls;
  for(const account of accounts){
    await at(account.first);
    await check(account,9,account.first+5*hour);
  }
  await at(base+3*hour);
  for(let left=8;left>=-1;left--){
    await Promise.all(accounts.map(a=>check(a,left,a.first+5*hour)));
  }
  assert.equal(providerCalls-before,30);
  for(const [i,account] of accounts.entries()){
    const reset=account.first+5*hour;
    await at(reset-1);
    await check(account,-1,reset);
    await at(reset);
    for(let left=9;left>=0;left--) await check(account,left,reset+5*hour);
    await at(reset+60000);
    await check(account,-1,reset+5*hour);
    for(const later of accounts.slice(i+1)) await check(later,-1,later.first+5*hour);
  }
  assert.equal(providerCalls-before,60);
  console.log("Three accounts each received 10 previews twice, with independent five-hour resets.");
  console.log("Cloud auth, AI generation, quotas, room access, live edits, D1 restart and deletion passed.");
} finally {
  await mf.dispose();
  await rm(data,{recursive:true,force:true,maxRetries:3});
}
