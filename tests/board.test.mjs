import { test } from "node:test";
import assert from "node:assert/strict";
import { Observable, Rect, Circle, util } from "fabric";
import { readProject } from "../src/shared/validation/project.ts";
import { createObjects } from "../src/features/editor/lib/rendering.ts";
import { boardHistory } from "../src/features/editor/lib/history.ts";

class Board extends Observable {
  objects = [];
  add(...items) {
    this.objects.push(...items);
    items.forEach(target => this.fire("object:added", {target}));
  }
  remove(...items) {
    this.objects = this.objects.filter(obj => !items.includes(obj));
    items.forEach(target => this.fire("object:removed", {target}));
  }
  getObjects() { return this.objects; }
  toJSON() { return { objects: this.objects.filter(obj => !obj.excludeFromExport).map(obj => obj.toObject()) }; }
  discardActiveObject() {}
  requestRenderAll() {}
  setViewportTransform() {}
}

function setup(t, saved, report = assert.fail) {
  globalThis.window = new EventTarget();
  const storage = new Map();
  if (saved) storage.set("canvasData", saved);
  Object.defineProperty(globalThis, "localStorage", {configurable: true, value: {
    getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value),
  }});
  const board = new Board();
  const history = boardHistory(board, report);
  t.after(() => history.dispose());
  return { board, history, storage };
}

test("unreadable saved data is backed up before the next edit", t => {
  const warnings = [];
  const { board, storage } = setup(t, "{broken", message => warnings.push(message));
  board.add(new Circle({radius: 8}));
  window.dispatchEvent(new Event("pagehide"));
  assert.equal(warnings.length, 1);
  const backup = [...storage.keys()].find(key => key.startsWith("canvasData.backup."));
  assert.equal(storage.get(backup), "{broken");
  assert.equal(JSON.parse(storage.get("canvasData")).objects.length, 1);
});

test("generated diagrams keep contrasting labels and shapes", () => {
  const project = readProject({objects:[
    {type:"text", text:"Start", fill:"white"},
    {type:"rect",width:75,height:30,fill:"black"},
  ]}, true);
  assert.equal(project.objects[0].options.fill, "#000000");
  assert.equal(project.objects[1].options.fill, "transparent");
  assert.equal(createObjects({objects:project.objects.slice(1)}, true)[0].stroke, "#ffffff");
});

test("undo restores the moved object and redo restores its position", async t => {
  const {board, history} = setup(t);
  board.add(new Rect({width: 10, height: 20, left: 8}), new Circle({radius: 5}));
  await Promise.resolve();
  board.objects[0].set("left", 90);
  board.fire("object:modified", {target: board.objects[0]});
  history.undo();
  assert.equal(board.objects.length, 2);
  assert.equal(board.objects[0].left, 8);
  history.redo();
  assert.equal(board.objects[0].left, 90);
  history.undo();
  board.objects[0].set("stroke", "#abcdef");
  history.commit();
  history.redo();
  assert.equal(board.objects[0].stroke, "#abcdef");
});

test("batch placement, clear, import and pagehide preserve history", async t => {
  const {board, history, storage} = setup(t);
  board.add(new Rect({width: 40, height: 20}), new Circle({radius: 30}));
  await Promise.resolve();
  board.remove(...board.objects);
  history.undo();
  assert.equal(board.objects.length, 2);
  assert.throws(() => history.importProject(readProject({objects:[{type:"image"}]})));
  assert.equal(board.objects.length, 2);
  history.importProject(readProject({objects:[{type:"circle",radius:10}]}));
  assert.equal(board.objects.length, 1);
  history.undo();
  assert.equal(board.objects.length, 2);
  history.undo();
  assert.equal(board.objects.length, 0);
  board.add(new Circle({radius: 5}), new Rect({excludeFromExport:true}));
  window.dispatchEvent(new Event("pagehide"));
  assert.equal(JSON.parse(storage.get("canvasData")).objects.length, 1);
});

test("unsupported objects and malformed geometry fail before placement", () => {
  for (const shape of [{type:"image"}, {type:"line"}, {type:"path",path:[["Q",1]]},
    {type:"circle", radius: -3}, {type:"rect",width:10,height:10,fill:"url(https://example.com)"}]) {
    assert.throws(() => readProject({objects:[shape]}));
  }
  assert.throws(() => readProject({objects:[]}, true));
  const project = readProject({objects:[{type:"circle", radius:12,clipPath:{type:"image"},stroke:"white"}]});
  assert.equal(createObjects(project, false)[0].stroke, "#000000");
  assert.equal(createObjects(project, true)[0].stroke, "#ffffff");
  assert.equal(createObjects(project, true)[0].clipPath, undefined);
});

test("shared SVG normalization preserves Fabric geometry for existing drawings", () => {
  for (const path of [
    "m1 2 h5 v6 l-2 -2 z m4 5 v2",
    "M0 0 L1 1 2 2 Q5 10 10 0 T20 0 C1 2 3 4 5 6 S9 10 11 12",
    "M0 0 A10 10 0 0 1 20 0",
  ]) {
    const project = readProject({objects:[{type:"path",path}]});
    const [object] = createObjects(project, false);
    const expected = util.makePathSimpler(util.parsePath(path));
    assert.equal(object.path.length, expected.length);
    expected.forEach(([command,...coords],i) => {
      assert.equal(object.path[i][0], command);
      coords.forEach((value,j) => assert.ok(Math.abs(object.path[i][j+1]-value)<1e-9));
    });
  }
});

test("invalid or oversized SVG path data cannot pass as a valid prefix", () => {
  for (const path of ["", "M0 0 L2", "M0 0 F", "M0 0 L1e999 2", "M999999 0 h2", "M0 0"+"z".repeat(50000)]) {
    assert.throws(() => readProject({objects:[{type:"path",path}]}));
  }
});

test("lines, polygons and freehand paths keep their locations after serialization", () => {
  const objects = createObjects(readProject({objects:[
    {type:"line",x1:20,x2:40,y1:60,y2:20},
    {type:"polygon",points:[{x:0,y:0},{x:0,y:3},{x:5,y:2}]},
    {type:"path",path:"M 1 2 L 4 5 Q 4 6 7 8 Z"},
  ]}), false);
  const restored = createObjects(readProject({objects:objects.map(obj => obj.toObject())}), false);
  assert.deepEqual(restored.map(obj=>obj.getBoundingRect()), objects.map(obj=>obj.getBoundingRect()));
});

test("invalid edits are reverted and never reach storage or undo history",async t=>{
  const messages=[];
  const {board,history,storage}=setup(t,undefined,msg=>messages.push(msg));
  board.add(new Rect({width:10,height:10}));
  await history.flush();
  board.objects[0].left=2000000;
  history.commit();
  await history.flush();
  assert.equal(board.objects[0].left,0);
  assert.match(messages[0],/reverted/);
  assert.equal(JSON.parse(storage.get("canvasData")).objects[0].left,0);
  history.undo();
  assert.equal(board.objects.length,0);
});
