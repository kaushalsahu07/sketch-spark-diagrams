import "fake-indexeddb/auto";
import {test} from "node:test";
import assert from "node:assert/strict";
import {openLibrary} from "../src/storage/library.ts";
import {PersonalSync} from "../src/storage/personal-sync.ts";

function setup(t){
  const remote=new Map();
  let online=true;
  async function request({action,id,base,revision,...board}){
    if(!online)throw Error("offline");
    const row=remote.get(id);
    if(action==="list")return Response.json([...remote].map(([id,{tag}])=>({id,tag})));
    if(action==="read")return row?Response.json(row):Response.json({missing:true},{status:404});
    if((row?.tag??null)!==base)return Response.json({},{status:409});
    if(action==="delete"){remote.delete(id);return Response.json({});}
    const tag=crypto.randomUUID();
    remote.set(id,{board:{id,...board},tag});
    return Response.json({tag});
  }
  async function device(){
    const db=await openLibrary(crypto.randomUUID());
    t.after(()=>db.db.close());
    db.sync=new PersonalSync(db,"test",()=>{},request);
    return db;
  }
  return {remote,device,connect:value=>{online=value;}};
}
const drawing='{"objects":[{"type":"rect","width":30,"height":15}]}';

test("initial upload preserves local IDs and history, then syncs metadata, trash, restore and deletion",async t=>{
  const {device,remote}=setup(t);
  const a=await device(),b=await device();
  const sync=a.sync;
  a.sync=undefined;
  const old=await a.create("Existing");
  await a.save(old,drawing);
  a.sync=sync;
  await sync.schedule();
  await sync.schedule();
  assert.equal(remote.size,1);
  assert.equal((await a.versions(old.id)).length,1);
  await b.sync.schedule();
  assert.equal((await b.get(old.id)).data,drawing);
  await b.update(old.id,{name:"Renamed",starred:true,trashed:true});
  await b.sync.schedule();
  await sync.schedule();
  const board=await a.get(old.id);
  assert.ok(board.trashed&&board.starred);
  assert.equal(board.name,"Renamed");
  await a.update(old.id,{trashed:false});
  await sync.schedule();
  await b.sync.schedule();
  assert.equal((await b.get(old.id)).trashed,false);
  await a.update(old.id,{trashed:true});
  await a.deleteTrashedBoard(old.id);
  await sync.schedule();
  await b.sync.schedule();
  assert.equal(remote.size,0);
  assert.equal(await b.get(old.id),undefined);
});

test("offline edits survive a conflicting save from another device",async t=>{
  const {device,remote,connect}=setup(t);
  const a=await device(),b=await device();
  const original=await a.create("Original");
  await a.sync.schedule();
  await b.sync.schedule();
  connect(false);
  await a.save(original,drawing);
  await a.sync.schedule();
  assert.match(a.sync.snapshot(),/pending/);
  connect(true);
  await b.update(original.id,{name:"Newer"});
  await b.sync.schedule();
  await a.sync.schedule();
  await a.sync.schedule();
  assert.equal(remote.get(original.id).board.name,"Newer");
  assert.equal(remote.size,2);
  assert.equal((await a.list()).find(b=>b.id!==original.id).data,drawing);
  assert.equal(a.sync.snapshot(),"Saved to cloud");
});
