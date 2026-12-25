import "fake-indexeddb/auto";
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDocument, PageSizes, PDFName } from "pdf-lib";
import { openLibrary, boardSession, empty, recoverDraft } from "../src/lib/library.ts";
import { templates } from "../src/lib/templates.ts";
import { parseFlow, flowProject, toMermaid, example } from "../src/lib/mermaid.ts";
import { createObjects, readProject } from "../src/lib/project.ts";
import { snapshot, exportDrawing } from "../src/lib/transfer.ts";
import { diagramPDF } from "../src/lib/pdf.ts";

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
