import "fake-indexeddb/auto";
import {test} from "node:test";
import assert from "node:assert/strict";
import {openLibrary} from "../src/storage/library.ts";
import {PersonalSync} from "../src/storage/personal-sync.ts";
import {availableBoards,importBoards} from "../src/storage/guest-import.ts";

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
  async function device(name=crypto.randomUUID()){
    const db=await openLibrary(name);
    t.after(()=>db.db.close());
    db.sync=new PersonalSync(db,"test",()=>{},request);
    return db;
  }
  return {remote,device,connect:value=>{online=value;}};
}
const drawing='{"objects":[{"type":"rect","width":30,"height":15}]}';

async function guestLibrary(t){
  const guest=await openLibrary(crypto.randomUUID());
  t.after(()=>guest.db.close());
  return guest;
}

test("guest import is selective, account-specific and preserves originals, trash and unrelated cloud boards",async t=>{
  const {remote,device}=setup(t);
  const guest=await guestLibrary(t),account=await device();
  const existing=await account.create("Plan");
  const plan=await guest.create("Plan",drawing);
  await guest.update(plan.id,{starred:true});
  const other=await guest.create("Other");
  await guest.update((await guest.create("Trash")).id,{trashed:true});
  const before=await guest.list();
  const choices=await availableBoards(guest,account);
  assert.equal(choices.length,2);
  assert.equal((await importBoards(guest,account,choices.filter(b=>b.id===plan.id))).copied,1);
  assert.deepEqual(await guest.list(),before);
  assert.deepEqual(await account.get(existing.id),existing);
  assert.equal(remote.size,2);
  const copy=(await account.list()).find(b=>b.id!==existing.id);
  assert.equal(copy.name,"Plan (offline)");
  assert.equal(copy.starred,true);
  assert.equal(copy.data,drawing);
  assert.deepEqual((await availableBoards(guest,account)).map(b=>b.id),[other.id]);
  assert.equal((await availableBoards(guest,await setup(t).device())).length,2);
  const second=await device();
  await second.sync.schedule();
  assert.equal((await second.get(copy.id)).data,drawing);
});

test("existing matches, repeated imports and later account edits never create extra copies",async t=>{
  const {remote,device}=setup(t);
  const guest=await guestLibrary(t),account=await device();
  await account.create("Shared name",drawing);
  await guest.create("Shared name",drawing);
  await guest.create("Original");
  const choices=await availableBoards(guest,account);
  const first=await importBoards(guest,account,choices);
  assert.equal(first.skipped,1);
  assert.equal(first.copied,1);
  const copy=(await account.list()).find(b=>b.name==="Original");
  await account.save(copy,drawing);
  await account.update(copy.id,{name:"Renamed"});
  assert.equal((await importBoards(guest,account,choices)).copied,0);
  assert.equal(remote.size,2);
  assert.equal(remote.get(copy.id).board.name,"Renamed");
  assert.equal(remote.get(copy.id).board.data,drawing);
  assert.deepEqual(await availableBoards(guest,account),[]);
});

test("guest sync retries with the same ID after an interrupted upload",async t=>{
  const {remote,device,connect}=setup(t);
  const guest=await guestLibrary(t),account=await device();
  await guest.create("Draft",drawing);
  const choices=await availableBoards(guest,account);
  connect(false);
  await assert.rejects(importBoards(guest,account,choices));
  assert.deepEqual(await availableBoards(guest,account),choices);
  connect(true);
  const get=guest.get.bind(guest);
  guest.get=id=>{connect(false);return get(id);};
  assert.equal((await importBoards(guest,account,choices)).copied,1);
  assert.equal(remote.size,0);
  assert.deepEqual(await availableBoards(guest,account),[]);
  const [copy]=await account.list();
  guest.get=get;
  connect(true);
  await account.sync.schedule();
  assert.equal((await importBoards(guest,account,choices)).copied,0);
  assert.equal(remote.size,1);
  assert.equal(remote.get(copy.id).board.data,drawing);
});

test("changed or trashed guest selections are never uploaded without another review",async t=>{
  const {remote,device}=setup(t);
  const guest=await guestLibrary(t),account=await device();
  const a=await guest.create("A"),b=await guest.create("B");
  const choices=await availableBoards(guest,account);
  await guest.save(a,drawing);
  await guest.update(b.id,{trashed:true});
  assert.equal((await importBoards(guest,account,choices)).changed,2);
  assert.equal(remote.size,0);
});

test("simultaneous tabs commit only one guest copy and receipt",async t=>{
  const {remote,device}=setup(t);
  const guest=await guestLibrary(t),first=await device();
  const second=await device(first.db.name);
  await guest.create("Offline plan",drawing);
  const choices=await availableBoards(guest,first);
  const results=await Promise.all([first,second].map(account=>importBoards(guest,account,choices)));
  assert.equal(results[0].copied+results[1].copied,1);
  assert.equal(remote.size,1);
  assert.equal((await first.list()).length,1);
  assert.deepEqual(await availableBoards(guest,second),[]);
});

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
