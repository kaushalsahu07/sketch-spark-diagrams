import { test } from "node:test";
import assert from "node:assert/strict";
import { Path, Point, Rect } from "fabric";
import { DrawingGestures } from "../src/features/editor/lib/gestures.ts";
import { EditorClipboard } from "../src/features/editor/lib/clipboard.ts";
import { align, group, remove } from "../src/features/editor/lib/selection.ts";

function workspace(...items) {
  return {
    items, selected: [], commits: 0, tool: "rectangle", paint: "#25273b", weight: 2,
    view: { scale: 1, lines: {} },
    canvas: {
      add(...objects) { items.push(...objects); },
      remove(...objects) {
        for (const obj of objects) {
          assert.ok(items.includes(obj));
          items.splice(items.indexOf(obj), 1);
        }
      },
      setActiveObject(obj) { this.active = obj; },
    },
    get single() { return this.selected.length === 1 ? this.selected[0] : undefined; },
    select(objects) { this.selected = objects; },
    setTool(tool) { this.gestures?.cancel(); this.tool = tool; },
    update() {},
    finish() { this.commits++; },
  };
}

test("cancelling a shape drops the preview and completing a drag commits once", () => {
  const ed = workspace();
  const gestures = ed.gestures = new DrawingGestures(ed);
  const at = (x,y) => ({scenePoint:new Point(x,y), e:{button:0,shiftKey:true}});
  gestures.down(at(10,20));
  gestures.move(at(50,40));
  assert.equal(gestures.shapePreview.excludeFromExport, true);
  gestures.cancel();
  assert.equal(gestures.busy, false);
  assert.equal(ed.items.length, 0);
  assert.equal(ed.commits, 0);
  gestures.down(at(10,20));
  gestures.move(at(40,35));
  gestures.up(at(50,40));
  assert.equal(ed.commits, 1);
  assert.equal(ed.items.length, 1);
  assert.equal(ed.items[0].width, 40);
  assert.equal(ed.items[0].height, 40);
  assert.equal(ed.canvas.active, ed.items[0]);
  assert.equal(ed.tool, "select");
});

test("repeated pastes remap connected shapes, offset bends and preserve originals", () => {
  const a = new Rect({nodeId:"a",left:0,width:30,height:30});
  const b = new Rect({nodeId:"b",left:150,width:30,height:30});
  const edge = new Path("M30 15 L150 15", {nodeId:"edge",connection:{
    start:{id:"a",x:30,y:15}, end:{id:"b",x:150,y:15},
    arrow:true,route:"straight",bends:[{x:75,y:80}],
  }});
  const ed = workspace(a,b,edge);
  const clipboard = new EditorClipboard();
  ed.select([a,b]);
  assert.ok(clipboard.copy(ed));
  for (const offset of [24,48]) {
    clipboard.paste(ed);
    const [first,second,link] = ed.items.slice(-3);
    assert.deepEqual(ed.selected,[first,second]);
    assert.equal(first.left,offset);
    assert.equal(link.connection.start.id,first.nodeId);
    assert.equal(link.connection.end.id,second.nodeId);
    assert.deepEqual(link.connection.bends,[{x:75+offset,y:80+offset}]);
  }
  assert.equal(new Set(ed.items.map(o=>o.nodeId)).size,9);
  assert.deepEqual(edge.connection.bends,[{x:75,y:80}]);
  remove(ed);
  assert.equal(ed.items.length,6);
  assert.ok(ed.items.includes(edge));
  assert.equal(ed.commits,3);
});

test("alignment and grouping preserve selection and round-trip shape positions", () => {
  const a = new Rect({left:10,top:10,width:20,height:20});
  const b = new Rect({left:70,top:50,width:20,height:20});
  const ed = workspace(a,b);
  ed.select([a,b]);
  align(ed,"y",0);
  assert.equal(b.top,a.top);
  group(ed);
  assert.equal(ed.items.length,1);
  assert.equal(ed.single,ed.items[0]);
  group(ed);
  assert.deepEqual(ed.selected,[a,b]);
  assert.deepEqual(ed.items.map(o=>[o.left,o.top]),[[10,10],[70,10]]);
  assert.equal(ed.commits,3);
});

test("clipboard and shape creation stop at the board limit before inserting",()=>{
  const ed=workspace(new Rect({width:30,height:30}));
  const clipboard=new EditorClipboard();
  ed.select(ed.items);
  clipboard.copy(ed);
  ed.items.length=3000;
  clipboard.paste(ed);
  assert.equal(ed.items.length,3000);
  const gestures=ed.gestures=new DrawingGestures(ed);
  gestures.down({scenePoint:new Point(10,20),e:{button:0}});
  assert.equal(ed.tool,"select");
  assert.equal(ed.commits,0);
});
