import {mkdtempSync,rmSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {test} from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {createRooms} from "../server/rooms.mjs";
import {flowProject,example} from "../src/lib/mermaid.ts";

import {difference,merge} from "../src/lib/live.ts";

async function setup(t,dir=":memory:"){
  let now=Date.now();
  const rooms=createRooms({ROOM_DATA_DIR:dir},()=>now);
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
  return {post,watch,close,advance:ms=>{now+=ms;}};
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
  const clear={action:"change",id,change:{put:[],remove:JSON.parse(first.data).objects.map(o=>o.nodeId)}};
  assert.equal((await post({...clear,token:review})).status,403);
  assert.equal((await post({...clear,token:edit})).revision,1);
  assert.equal((await post(read)).data,'{"objects":[]}');
  assert.equal((await post({...clear,token:owner,change:{put:[{nodeId:"xyz",type:"image"}],remove:[]}})).status,400);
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
  await Promise.all([post({...host,action:"change",change:difference(base,left)}),post({...guest,action:"change",change:difference(base,right)})]);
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
    assert.equal((await first.post({id,action:"change",token:edit,change})).revision,1);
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
    assert.equal((await second.post({id,action:"change",token:edit,change})).revision,2);
    assert.equal((await second.post({id,action:"end",token:owner})).status,200);
    second.close();
    const third=await setup(t,dir);
    assert.equal((await third.post(read(edit))).status,404);
    third.close();
  }finally{rmSync(dir,{recursive:true,force:true});}
});
