import {mkdtempSync,rmSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {test} from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {createRooms} from "../server/rooms/rooms.middleware.mjs";
import {flowProject,example} from "../src/shared/diagrams/mermaid.ts";

import {Session} from "../src/features/rooms/lib/session.ts";
import {difference,merge} from "../src/shared/collaboration/live.ts";

async function setup(t,dir=":memory:",env={}){
  let now=Date.now();
  const rooms=createRooms({ROOM_DATA_DIR:dir,...env},()=>now);
  const server=createServer(rooms);
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  const close=()=>{if(server.listening){rooms.close();server.closeAllConnections();server.close();}};
  t.after(close);
  const origin="http://127.0.0.1:"+server.address().port;
  async function post(body,source=origin){
    const res=await fetch(origin+"/api/rooms",{method:"POST",headers:{origin:source,"content-type":"application/json"},body:JSON.stringify(body)});
    return {status:res.status,...await res.json()};
  }
  async function watch(body){
    const response=await fetch(origin+"/api/rooms",{method:"POST",headers:{origin,"content-type":"application/json"},
      body:JSON.stringify({...body,action:"watch"}),signal:AbortSignal.timeout(5000)});
    const reader=response.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer="";
    return async()=>{
      while(!buffer.includes("\n")){
        const result=await reader.read();
        assert.equal(result.done,false);
        buffer+=result.value;
      }
      const i=buffer.indexOf("\n");
      const event=JSON.parse(buffer.slice(0,i));
      buffer=buffer.slice(i+1);
      return event;
    };
  }
  return {origin,post,watch,close,advance:ms=>{now+=ms;}};
}
const create={action:"create",name:"Approval",data:flowProject(example)};
test("reviewers comment, only editors and owners change objects and only owners end rooms",async t=>{
  const {post}=await setup(t);
  const {id,owner,edit,review,status}=await post(create);
  assert.equal(status,201);
  const read={action:"read",id,client:"guest",token:review};
  const first=await post(read);
  assert.equal(first.role,"reviewer");
  assert.ok(JSON.parse(first.data).objects.every(o=>o.nodeId));
  assert.equal(first.edit,undefined);
  assert.equal(first.owner,undefined);
  assert.equal((await post({...read,token:"unknown"})).status,404);
  assert.equal((await post({...read,action:"comment",author:"Guest",text:"Add an exception"})).status,200);
  const info=await post({...read,token:owner,revision:0,client:"host"});
  assert.equal(info.data,first.data);
  assert.equal(info.comments[0].text,"Add an exception");
  assert.equal(info.online,0);
  assert.equal(info.edit,edit);
  const clear={action:"change",revision:0,id,change:{put:[],remove:JSON.parse(first.data).objects.map(o=>o.nodeId)}};
  assert.equal((await post({...clear,token:review})).status,403);
  assert.equal((await post({...clear,token:edit})).revision,1);
  assert.equal((await post(read)).data,'{"objects":[]}');
  assert.equal((await post({...clear,revision:1,token:owner,change:{put:[{nodeId:"xyz",type:"image"}],remove:[]}})).status,400);
  assert.equal((await post({id,action:"end",token:edit})).status,403);
  assert.equal((await post({id,action:"end",token:owner})).status,200);
  assert.equal((await post(read)).status,404);
});
test("room creation validates origin and project, and links stay active beyond a day",async t=>{
  const {post,advance}=await setup(t);
  assert.equal((await post(create,"https://example.com")).status,403);
  assert.equal((await post({...create,data:'{"objects":[{"type":"image"}]}'})).status,400);
  const {id,owner}=await post(create);
  advance(86400001);
  assert.equal((await post({action:"read",id,token:owner,client:"host"})).status,200);
});
test("live streams deliver presence, cursors, concurrent edits, comments and shutdown",async t=>{
  const {post,watch}=await setup(t);
  const {id,owner,edit}=await post(create);
  const host={id,token:owner,client:"host"},guest={id,token:edit,client:"guest"};
  const a=await watch(host), b=await watch(guest);
  const base=JSON.parse((await a()).state.data);
  assert.equal((await b()).state.online,2);
  assert.equal((await a()).online,2);
  await post({...guest,action:"cursor",author:"Blue",x:23,y:-123});
  assert.deepEqual(await a(),{type:"cursor",author:"Blue",client:"guest",x:23,y:-123,selected:[],preview:[]});
  const activity={...guest,action:"cursor",author:"Blue",x:null,y:null,selected:["node_A"],
    preview:[{...base.objects.find(o=>o.nodeId==="node_A"),left:74}]};
  assert.equal((await post(activity)).status,200);
  const moving=await a();
  assert.deepEqual(moving.selected,activity.selected);
  assert.deepEqual(moving.preview,activity.preview);
  assert.deepEqual(JSON.parse((await post({...host,action:"read"})).data),base);
  assert.equal((await post({...activity,preview:[{type:"image"}]})).status,400);
  const left=structuredClone(base),right=structuredClone(base);
  left.objects.find(o=>o.nodeId==="node_A").left=111;
  right.objects.find(o=>o.nodeId==="node_B").top=222;
  const writes=[{...host,action:"change",revision:0,change:difference(base,left)},
    {...guest,action:"change",revision:0,change:difference(base,right)}];
  const replies=await Promise.all(writes.map(body=>post(body)));
  const stale=replies.findIndex(reply=>reply.status===409);
  assert.ok(stale>=0);
  assert.equal((await post({...writes[stale],revision:1})).status,200);
  for(const next of [a,b]){
    const one=await next(),two=await next();
    assert.equal(one.revision,1);
    assert.equal(two.revision,2);
    const result=merge(merge(base,one.change),two.change);
    assert.equal(result.objects.find(o=>o.nodeId==="node_A").left,111);
    assert.equal(result.objects.find(o=>o.nodeId==="node_B").top,222);
    assert.deepEqual(result,JSON.parse((await post({...host,action:"read"})).data));
  }
  await post({...guest,action:"comment",author:"Blue",text:"Done"});
  assert.equal((await a()).comments[0].text,"Done");
  await post({...host,action:"end"});
  assert.equal((await a()).type,"ended");
});
test("SQLite keeps the same invitations, board revision and comments across server restarts",async t=>{
  const dir=mkdtempSync(join(tmpdir(),"sketchspark-"));
  try{
    const first=await setup(t,dir);
    const {id,owner,edit,review}=await first.post(create);
    const read=token=>({id,action:"read",token});
    const base=JSON.parse((await first.post(read(edit))).data);
    base.objects.find(o=>o.nodeId==="node_A").left=412;
    const change={put:base.objects,remove:[]};
    assert.equal((await first.post({id,revision:0,action:"change",token:edit,change})).revision,1);
    await first.post({id,action:"comment",token:review,author:"Guest",text:"Saved"});
    first.close();
    const second=await setup(t,dir);
    second.advance(86400000*30);
    const restored=await second.post(read(owner));
    assert.deepEqual(JSON.parse(restored.data),base);
    assert.equal(restored.edit,edit);
    assert.equal(restored.review,review);
    assert.equal(restored.comments[0].text,"Saved");
    assert.equal(restored.online,0);
    assert.equal((await second.post({id,action:"change",token:review,change})).status,403);
    assert.equal((await second.post({id,revision:1,action:"change",token:edit,change})).revision,2);
    assert.equal((await second.post({id,action:"end",token:owner})).status,200);
    second.close();
    const third=await setup(t,dir);
    assert.equal((await third.post(read(edit))).status,404);
    third.close();
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test("stale and unversioned writes cannot resurrect a deleted shape",async t=>{
  const {post}=await setup(t);
  const {id,owner:token}=await post(create);
  const base=JSON.parse((await post({action:"read",id,token})).data);
  const change={action:"change",id,token,change:{put:[base.objects[0]],remove:[]}};
  assert.equal((await post(change)).status,400);
  assert.equal((await post({...change,revision:0,change:{put:[],remove:[base.objects[0].nodeId]}})).status,200);
  const conflict=await post({...change,revision:0});
  assert.equal(conflict.status,409);
  assert.equal(conflict.revision,1);
  assert.equal(JSON.parse(conflict.data).objects.length,base.objects.length-1);
});

test("owners can rotate shared links and revoke a single live invitation",async t=>{
  const {post,watch}=await setup(t);
  const {id,owner:token,edit,review}=await post(create);
  const owner={id,token}, invite={...owner,action:"invite",role:"reviewer",name:"Guest"};
  assert.equal((await post({...invite,token:edit})).status,403);
  const {invites:[guest]}=await post(invite);
  const read={id,action:"read",token:guest.token};
  assert.equal((await post(read)).role,"reviewer");
  assert.equal((await post(read)).invites,undefined);
  assert.equal((await post({...read,action:"change"})).status,403);
  const next=await watch({...read,client:"test"});
  assert.equal((await next()).type,"ready");
  const rotated=await post({...owner,action:"rotate",role:"editor"});
  assert.equal((await post({...read,token:edit})).status,404);
  assert.equal((await post({...read,token:rotated.edit})).role,"editor");
  assert.equal((await post({...owner,action:"revoke",invite:guest.token})).status,200);
  assert.equal((await next()).type,"ended");
  assert.equal((await post(read)).status,404);
  assert.equal((await post({...read,token:review})).status,200);
});

test("room budgets reset by day, cap permanent storage and require configured gateway credentials",async t=>{
  const {post,advance}=await setup(t,":memory:",{ROOMS_PER_USER_DAY:1,MAX_ROOMS:2});
  assert.equal((await post(create)).status,201);
  assert.equal((await post(create)).status,429);
  advance(86400000);
  assert.equal((await post(create)).status,201);
  assert.equal((await post(create)).status,507);
  const gated=await setup(t,":memory:",{GATEWAY_SECRET:"test-secret"});
  assert.equal((await gated.post(create)).status,403);
});

test("session automatically retries disjoint changes but stops a stale replacement",async t=>{
  const {post,origin}=await setup(t);
  const {id,owner,edit}=await post(create);
  const state=await post({id,token:edit,action:"read"});
  const session=new Session(id,edit,()=>{});
  session.receive({type:"ready",state});
  const base=JSON.parse(state.data),local=structuredClone(base),remote=structuredClone(base);
  remote.objects[0].left=120;
  local.objects[1].left=456;
  const change=difference(base,remote);
  await post({id,token:owner,action:"change",revision:0,change});
  session.receive({type:"change",revision:1,change});
  assert.equal(session.hasRemoteChanges,true);
  const original=globalThis.fetch;
  t.after(()=>{globalThis.fetch=original;});
  globalThis.fetch=(url,opts)=>original(new URL(url,origin),{...opts,headers:{...opts.headers,origin}});
  await session.store.save(JSON.stringify(local),JSON.stringify(base));
  const before=JSON.stringify(local);
  local.objects.shift();
  await assert.rejects(session.store.save(JSON.stringify(local),before),/Another editor/);
  const result=JSON.parse((await post({id,token:edit,action:"read"})).data);
  assert.equal(result.objects[0].left,120);
  assert.equal(result.objects[1].left,456);
});

test("the activity route is transient, rate-limited independently and cannot modify drawings",async t=>{
  const {origin,post,watch}=await setup(t);
  const {id,owner,edit}=await post(create);
  const host={id,token:owner,client:"host"},guest={id,token:edit,client:"guest"};
  const a=await watch(host),b=await watch(guest);
  const base=JSON.parse((await a()).state.data);
  await b();await a();
  const cursor=body=>fetch(origin+"/api/rooms/cursor",{
    method:"POST",headers:{origin,"content-type":"application/json"},body:JSON.stringify(body)
  });
  const change={...host,action:"change",revision:0,change:{put:[],remove:[base.objects[0].nodeId]}};
  assert.equal((await cursor(change)).status,400);
  for(let i=0;i<25;i++){
    const res=await cursor({...guest,action:"cursor",author:"Guest",x:i,y:10});
    assert.equal(res.status,i===24?429:204);
    if(i<24) assert.equal((await a()).x,i);
  }
  assert.equal((await post(change)).revision,1);
  assert.equal((await b()).type,"change");
});

test("shared card previews verify access and return drawing data without private links or comments",async t=>{
  const {post}=await setup(t);
  const {id,owner,review}=await post(create);
  const {invites:[guest]}=await post({action:"invite",id,token:owner,name:"Guest",role:"editor"});
  const preview=token=>post({id,token,action:"preview"});
  for(const token of [owner,review,guest.token]){
    const response=await preview(token);
    assert.equal(response.status,200);
    assert.deepEqual(Object.keys(response).sort(),["data","revision","status"]);
  }
  await post({action:"revoke",id,token:owner,invite:guest.token});
  assert.equal((await preview(guest.token)).status,404);
});

test("cursor events notify only the activity layer and burst edits reconcile together",()=>{
  let updates=0,activity=0,applied=0;
  const session=new Session("room","edit",()=>updates++);
  const data=JSON.stringify({objects:[]});
  session.receive({type:"ready",state:{role:"editor",data,revision:0}});
  const off=session.subscribeActivity(()=>activity++);
  session.receive({type:"cursor",client:"other",x:1,y:2,selected:[],preview:[]});
  off();
  for(let revision=1;revision<=10;revision++){
    session.receive({type:"change",revision,change:{put:[{nodeId:"rect",left:revision}],remove:[]}});
  }
  assert.equal(activity,1);
  assert.equal(updates,1);
  assert.equal(JSON.parse(session.state.data).objects[0].left,10);
  const ed={items:[],select(){},history:{status:"Live",remote(change){
    applied++;
    assert.deepEqual(change.put,[{nodeId:"rect",left:10}]);
    return new Set();
  }}};
  session.reconcile(ed);
  session.reconcile(ed);
  assert.equal(applied,1);
});

test("three simultaneous editors receive each other's free moves and exact drag previews",async t=>{
  const {origin,post,watch}=await setup(t);
  const {id,owner,edit}=await post(create);
  const peers=[];
  for(const client of ["host","blue","green"]){
    const body={id,client,token:client==="host"?owner:edit};
    const read=await watch(body);
    const {state}=await read();
    for(const peer of peers) assert.equal((await peer.read()).type,"presence");
    peers.push({body,read,shape:JSON.parse(state.data).objects.find(o=>o.nodeId==="node_A")});
  }
  for(const glideMs of [150,150,0,undefined]){
    const moves=peers.map(({body,shape},i)=>({...body,action:"cursor",author:body.client,
      x:100+i,y:50,glideMs,preview:glideMs===undefined?[{...shape,left:100+i}]:[]}));
    await Promise.all(moves.map(async move=>{
      const response=await fetch(origin+"/api/rooms/cursor",{method:"POST",
        headers:{origin,"content-type":"application/json"},body:JSON.stringify(move)});
      assert.equal(response.status,204);
    }));
    for(const {body,read} of peers){
      const received=[await read(),await read()];
      for(const move of moves.filter(m=>m.client!==body.client)){
        const event=received.find(e=>e.client===move.client);
        assert.equal(event.x,move.x);
        assert.equal(event.glideMs,glideMs);
        assert.deepEqual(event.preview,move.preview);
      }
    }
  }
});

test("editor presence excludes reviewers and validates transient typing and viewport events",async t=>{
  const {post,watch}=await setup(t);
  const {id,owner,edit,review}=await post(create);
  const host={id,token:owner,client:"host"};
  const a=await watch(host);
  assert.equal((await a()).state.editors,1);
  const viewer=await watch({id,token:review,client:"reader"});
  assert.equal((await viewer()).state.online,2);
  assert.equal((await a()).editors,1);
  const b=await watch({id,token:edit,client:"guest"});
  assert.equal((await b()).state.editors,2);
  assert.equal((await a()).editors,2);
  assert.equal((await viewer()).editors,2);
  const activity={...host,action:"cursor",x:11,y:22,author:"A",typing:true,view:[65,73,1.5]};
  assert.equal((await post({...activity,view:[1,2,0]})).status,400);
  assert.equal((await post({...activity,typing:"yes"})).status,400);
  for(const glideMs of [-1,99,301,"150"]) assert.equal((await post({...activity,glideMs})).status,400);
  assert.equal((await post({...activity,glideMs:150})).status,200);
  const received=await b();
  assert.equal(received.glideMs,150);
  assert.equal(received.typing,true);
  assert.deepEqual(received.view,activity.view);
  await post({...host,action:"comment",text:"OK",author:"A"});
  assert.equal((await viewer()).type,"comments");
  const saved=await post({...host,action:"read"});
  assert.equal(saved.revision,0);
  assert.equal(saved.view,undefined);
});
