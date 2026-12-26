import "fake-indexeddb/auto";
import {openDB} from "idb";
import { Session, retryRoomDraft } from "../src/features/rooms/lib/session.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDocument, PageSizes, PDFName } from "pdf-lib";
import { boardSession, recoverDraft } from "../src/storage/board-session.ts";
import { openLibrary, empty } from "../src/storage/library.ts";
import { templates } from "../src/features/dashboard/lib/templates.ts";
import { parseFlow, flowProject, toMermaid, example } from "../src/shared/diagrams/mermaid.ts";
import { readProject } from "../src/shared/validation/project.ts";
import { createObjects } from "../src/features/editor/lib/rendering.ts";
import { snapshot, exportDrawing } from "../src/features/export/lib/transfer.ts";
import { diagramPDF } from "../src/features/export/lib/pdf.ts";

async function library(t) {
  const lib = await openLibrary(crypto.randomUUID());
  t.after(() => lib.db.close());
  return lib;
}
const drawing = left => JSON.stringify({objects:[{type:"rect",left,width:20,height:30}]});

test("migration is retryable and only imports the legacy drawing once", async t => {
  const lib = await library(t);
  const old = {canvasData:"broken",boardName:"Design"};
  const storage = {getItem:key => old[key]};
  await assert.rejects(lib.migrate(storage));
  old.canvasData = drawing(1);
  await Promise.all([lib.migrate(storage),lib.migrate(storage)]);
  const boards = await lib.list();
  assert.equal(boards.length,1);
  assert.equal(boards[0].data,old.canvasData);
  assert.equal(boards[0].name,"Design");
});

test("queued edits preserve metadata and 15 prior saves, with independent copies and conflict checks", async t => {
  const lib = await library(t);
  const board = await lib.create("Original");
  const session = boardSession(lib,board);
  await lib.update(board.id,{name:"Plan",starred:true});
  await Promise.all(Array.from({length:18},(_,i)=>session.save(drawing(i))));
  const latest = await lib.get(board.id);
  assert.equal(latest.name,"Plan");
  assert.ok(latest.starred);
  assert.equal(latest.data,drawing(17));
  await assert.rejects(lib.save(board,empty),/another tab/);
  const versions = await lib.versions(board.id);
  assert.deepEqual(versions.map(v=>v.revision),Array.from({length:15},(_,i)=>17-i));
  const copy = await lib.create("Copy",latest.data);
  await lib.update(copy.id,{trashed:true});
  await assert.rejects(lib.save(copy,empty));
  await lib.update(copy.id,{trashed:false});
  await lib.save(latest,versions[0].data);
  assert.equal((await lib.get(board.id)).data,drawing(16));
  assert.equal((await lib.get(copy.id)).data,drawing(17));
});

test("an interrupted save recovers separately without overwriting a newer board", async t => {
  const lib = await library(t);
  const board = await lib.create("Plan",drawing(2));
  const key = "sketchspark.pending."+board.id;
  const storage = new Map([[key,drawing(1)]]);
  const previous = Object.getOwnPropertyDescriptor(globalThis,"sessionStorage");
  Object.defineProperty(globalThis,"sessionStorage",{configurable:true,value:{
    getItem:k=>storage.get(k), removeItem:k=>storage.delete(k),
  }});
  t.after(()=>{if(previous) Object.defineProperty(globalThis,"sessionStorage",previous); else delete globalThis.sessionStorage;});
  await recoverDraft(lib,board);
  await recoverDraft(lib,board);
  assert.equal((await lib.get(board.id)).data,drawing(2));
  assert.deepEqual((await lib.list()).map(b=>b.data).sort(),[drawing(1),drawing(2)]);
});

test("all gallery templates validate with intact labels and connections", () => {
  assert.equal(templates.length,12);
  for(const template of templates){
    const {objects} = readProject(JSON.parse(template.data));
    const ids = new Set(objects.map(o=>o.options.nodeId).filter(Boolean));
    assert.ok(ids.size,template.name);
    for(const {options:o} of objects){
      if(o.labelFor) assert.ok(ids.has(o.labelFor));
      if(o.connection) assert.ok(ids.has(o.connection.start.id) && ids.has(o.connection.end.id));
    }
  }
});

test("Mermaid preserves branches, escaped labels and link types and rejects unsupported syntax", () => {
  const raw = JSON.parse(flowProject('graph LR; A([Start]) --> B{OK?}; B -- Yes --> C[Go] -.-> D((End)); B --- E[No]'));
  raw.objects.find(o=>o.labelFor==="node_C").text='Go "now" | #1; <next>';
  const {code,omitted} = toMermaid(raw.objects);
  assert.equal(omitted,0);
  const flow = parseFlow(code);
  assert.equal(flow.nodes[2].text,'Go "now" | #1; <next>');
  assert.equal(flow.edges[1].label,"Yes");
  assert.ok(flow.edges[2].dashed);
  assert.equal(flow.edges[3].arrow,false);
  for(const source of ["sequenceDiagram","graph LR; A --> A","graph LR; click A callback","graph LR; "+"A".repeat(76)]){
    assert.throws(()=>parseFlow(source));
  }
});

test("selection exports retain only the selected nodes, owned labels and connecting link", async () => {
  const {objects} = JSON.parse(flowProject(example));
  const data = {objects:objects.filter(o=>!o.labelFor)};
  const items = createObjects(readProject(data),false);
  const selected = items.filter(o=>["node_B","node_C"].includes(o.nodeId));
  const labels = objects.filter(o=>o.labelFor);
  const canvas = {getObjects:()=>[...items,...labels],getActiveObjects:()=>selected,
    toJSON:()=>({objects:[...data.objects,...labels]})};
  const result = snapshot(canvas,true);
  assert.equal(result.objects.length,6);
  const json = await exportDrawing(result,"json","Branch",false);
  readProject(JSON.parse(await json.text()));
  const flow = parseFlow(await (await exportDrawing(result,"mmd","Branch",false)).text());
  assert.deepEqual(flow.nodes.map(n=>n.text),["Approved?","Publish"]);
  assert.equal(flow.edges[0].label,"Yes");
  assert.equal(snapshot(canvas,false).objects.length,objects.length);
});

test("PDF embeds the diagram on one A4 page with the board title", async () => {
  const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=";
  const doc = await PDFDocument.load(await diagramPDF(png,"Design"));
  assert.equal(doc.getPageCount(),1);
  assert.equal(doc.getTitle(),"Design");
  assert.equal(doc.getPage(0).getWidth(),PageSizes.A4[0]);
  assert.equal(doc.getPage(0).node.Resources().lookup(PDFName.of("XObject")).keys().length,1);
});
test("shared shortcuts survive reopening, keep the strongest role and stay separate from local boards",async()=>{
  const key=crypto.randomUUID();
  const first=await openLibrary(key);
  const room={name:"Planning",id:"abc",token:"read",role:"reviewer"};
  await first.rememberRoom(room);
  await first.rememberRoom({...room,token:"edit",role:"editor"});
  await first.rememberRoom({...room,token:"own",role:"owner"});
  await first.rememberRoom(room);
  await first.rememberRoom({...room,id:"def"});
  first.db.close();
  const next=await openLibrary(key);
  try{
    const rows=await next.sharedBoards();
    assert.equal(rows.length,2);
    assert.equal(rows.find(r=>r.id==="abc").token,"own");
    assert.equal(rows.find(r=>r.id==="def").role,"reviewer");
    assert.equal((await next.list()).length,0);
    await next.forgetRoom("abc","read");
    assert.equal((await next.sharedBoards()).length,2);
    await next.forgetRoom("abc","own");
    assert.equal((await next.sharedBoards()).length,1);
  }finally{next.db.close();}
});

test("shared drafts survive a failed save without storing links, retry clears only acknowledged work",async t=>{
  const lib=await library(t);
  await lib.db.put("metadata",true,"private"); // Legacy opt-out is ignored.
  await lib.rememberRoom({id:"id",token:"private-link",name:"Plan",role:"editor"});
  assert.equal((await lib.sharedBoards())[0].token,"private-link");
  const session=new Session("id","private-link",()=>{},lib);
  const data=JSON.stringify({objects:[{type:"rect",width:5,height:5,nodeId:"x"}]});
  session.receive({type:"ready",state:{name:"Plan",data:empty,revision:0}});
  const original=globalThis.fetch;
  t.after(()=>{globalThis.fetch=original;});
  globalThis.fetch=async()=>{throw Error("offline");};
  await assert.rejects(session.store.save(data,empty),/offline/);
  const drafts=await lib.roomDrafts();
  assert.equal(drafts[0].data,data);
  assert.ok(!JSON.stringify(drafts).includes("private-link"));
  await lib.removeRoomDraft(session.client,empty);
  assert.equal((await lib.roomDrafts()).length,1);
  globalThis.fetch=async(_,options)=>{
    assert.equal(JSON.parse(options.body).change.put[0].nodeId,"x");
    return Response.json({revision:1});
  };
  await session.store.save(data,data);
  assert.deepEqual(await lib.roomDrafts(),[]);
});

test("JSON export and library reject the same oversized UTF-8 drawing",async t=>{
  const lib=await library(t);
  const large={objects:Array.from({length:55},()=>({type:"text",text:"é".repeat(50000)}))};
  await assert.rejects(lib.create("Large",JSON.stringify(large)),/5 MiB/);
  await assert.rejects(exportDrawing(large,"json","Large",false),/5 MiB/);
});

test("reopening the library keeps the pending batch and refuses to replay over a newer revision",async t=>{
  const dbName=crypto.randomUUID();
  const first=await openLibrary(dbName);
  const draft={room:"room",client:"tab",revision:4,modified:0,name:"Plan",data:drawing(30),before:drawing(10)};
  await first.saveRoomDraft(draft);
  await first.saveRoomDraft({...draft,data:drawing(60),before:drawing(30),revision:5});
  first.db.close();
  const reopened=await openLibrary(dbName);
  t.after(()=>reopened.db.close());
  const [pending]=await reopened.roomDrafts();
  assert.equal(pending.before,drawing(10));
  assert.equal(pending.data,drawing(60));
  const original=globalThis.fetch;
  t.after(()=>{globalThis.fetch=original;});
  globalThis.fetch=async(_,opts)=>{
    assert.equal(JSON.parse(opts.body).revision,4);
    return Response.json({}, {status:409});
  };
  await assert.rejects(retryRoomDraft(reopened,pending,"new-link"),/Room changed/);
  assert.equal((await reopened.roomDrafts()).length,1);
  globalThis.fetch=async()=>Response.json({revision:5});
  await retryRoomDraft(reopened,pending,"new-link");
  assert.deepEqual(await reopened.roomDrafts(),[]);
});

test("upgrade builds metadata from existing boards and invalidates old thumbnail revisions",async t=>{
  const name=crypto.randomUUID();
  const old=await openDB(name,1,{upgrade(db){
    db.createObjectStore("boards",{keyPath:"id"});
    db.createObjectStore("metadata");
    db.createObjectStore("versions",{keyPath:["id","revision"]}).createIndex("byBoard","id");
  }});
  const board={id:"a",revision:0,data:drawing(1),modified:1,starred:true,trashed:false,name:"Saved"};
  await old.add("boards",board);
  old.close();
  const lib=await openLibrary(name);
  t.after(()=>lib.db.close());
  const [info]=await lib.summaries();
  assert.equal("data" in info,false);
  assert.equal(info.name,board.name);
  assert.equal((await lib.get("a")).data,board.data);
  const image=new Blob(["thumb"]);
  await lib.cacheThumbnail("a",0,image);
  assert.equal((await lib.thumbnail("a",0)).size,5);
  await lib.update("a",{name:"Renamed",starred:false});
  await lib.save(info,drawing(2));
  await lib.cacheThumbnail("a",0,image);
  assert.equal(await lib.thumbnail("a",0),undefined);
  const [latest]=await lib.summaries();
  assert.equal(latest.revision,1);
  assert.equal(latest.name,"Renamed");
  assert.equal(latest.starred,false);
  assert.equal((await lib.versions("a"))[0].data,board.data);
});

test("custom templates persist separately, rename and delete without changing boards",async t=>{
  const name=crypto.randomUUID();
  const lib=await openLibrary(name);
  const board=await lib.create("Source",drawing(1));
  const template=await lib.saveTemplate("Reusable",board.data);
  await lib.save(board,drawing(2));
  await lib.renameTemplate(template.id,"Updated");
  lib.db.close();
  const reopened=await openLibrary(name);
  t.after(()=>reopened.db.close());
  const [saved]=await reopened.templates();
  assert.equal(saved.name,"Updated");
  assert.equal(saved.data,drawing(1));
  const copy=await reopened.create(saved.name,saved.data);
  await reopened.deleteTemplate(saved.id);
  assert.equal((await reopened.templates()).length,0);
  assert.equal((await reopened.get(copy.id)).data,drawing(1));
  assert.equal((await reopened.get(board.id)).data,drawing(2));
  await assert.rejects(reopened.saveTemplate("Empty",empty));
  await assert.rejects(reopened.saveTemplate("Invalid",'{"objects":[{"type":"image"}]}'));
});

test("layer names and visibility survive drawing validation and Fabric round trips",()=>{
  const objects=[{type:"rect",width:50,height:30,visible:false,layerName:"Request"}];
  const [rect]=createObjects(readProject({objects}),false);
  const [copy]=createObjects(readProject({objects:[rect.toObject()]}),true);
  assert.equal(copy.layerName,"Request");
  assert.equal(copy.visible,false);
  const generated=readProject({objects},true).objects[0].options;
  assert.equal(generated.visible,undefined);
  assert.equal(generated.layerName,undefined);
});

test("permanent deletion clears only the trashed board, its versions and thumbnail",async t=>{
  const lib=await library(t);
  const keep=await lib.create("Other board");
  const board=await lib.create("Delete me",drawing(1));
  await lib.save(board,drawing(2));
  await lib.cacheThumbnail(board.id,1,new Blob(["thumb"]));
  await lib.update(board.id,{trashed:true});
  await lib.update(board.id,{trashed:false});
  await assert.rejects(lib.deleteTrashedBoard(board.id),/no longer in Trash/);
  assert.equal((await lib.versions(board.id)).length,1);
  assert.ok(await lib.thumbnail(board.id,1));
  await lib.update(board.id,{trashed:true});
  await lib.deleteTrashedBoard(board.id);
  assert.equal(await lib.get(board.id),undefined);
  assert.equal(await lib.thumbnail(board.id,1),undefined);
  assert.deepEqual(await lib.versions(board.id),[]);
  assert.deepEqual((await lib.summaries()).map(item=>item.id),[keep.id]);
  assert.deepEqual(await lib.get(keep.id),keep);
});
