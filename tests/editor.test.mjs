import { test } from "node:test";
import assert from "node:assert/strict";
import { Rect, Path, Group, Circle } from "fabric";
import { createObjects, readProject, applyTheme } from "../src/lib/project.ts";
import { bounds, fit, guide, identify, refreshConnections, routePath } from "../src/lib/geometry.ts";
import { Viewport } from "../src/lib/viewport.ts";

const restore = items => createObjects(readProject({objects:items.map(item => item.toObject())}), false);

function diagram(route = "elbow") {
  const left = new Rect({left:10,top:10,width:100,height:50});
  const right = new Rect({left:300,top:50,width:100,height:50});
  const edge = new Path("M 0 0 L 1 1",{stroke:"#25273b",strokeWidth:2});
  edge.connection = {
    start:{id:identify(left),x:55,y:30},end:{id:identify(right),x:330,y:65},route,arrow:true
  };
  refreshConnections([left,right,edge]);
  return [left,right,edge];
}

test("connected arrows follow movement and resizing after JSON round-trip", () => {
  const [left,right,edge] = restore(diagram());
  assert.equal(edge.connection.start.id,left.nodeId);
  assert.equal(edge.connection.end.id,right.nodeId);
  assert.equal(edge.path[0][1],111);
  left.set({scaleX:1.5});
  left.setCoords();
  refreshConnections([left,right,edge]);
  assert.equal(edge.path[0][1],161.5);
  right.set({left:20,top:400});
  right.setCoords();
  refreshConnections([left,right,edge]);
  assert.equal(edge.path[0][2],61);
  assert.equal(edge.path[3][2],400);
  assert.equal(edge.hasControls,false);
});

test("straight and curved routing support a free endpoint and no arrowhead", () => {
  const [left,,edge] = diagram("curve");
  edge.connection.end = {x:450,y:120};
  edge.connection.arrow = false;
  const {path} = routePath(edge.connection,new Map([[left.nodeId,left]]),2);
  assert.match(path,/ C /);
  refreshConnections([left,edge]);
  assert.equal(edge.path.length,2);
  assert.deepEqual(edge.path[1].slice(-2),[450,120]);
  edge.connection.route="straight";
  refreshConnections([left,edge]);
  assert.deepEqual(edge.path[1],["L",450,120]);
});

test("malformed connections and ambiguous IDs fail validation", () => {
  const shapes = diagram().map(item=>item.toObject());
  shapes[2].connection.route = "unsupported";
  assert.throws(() => readProject({objects:shapes}));
  assert.throws(() => readProject({objects:[shapes[0],shapes[0]]}));
});

test("guides match edges or centers within screen tolerance", () => {
  assert.deepEqual(guide(49,100,[[100,20]],4),{delta:1,position:100});
  assert.equal(guide(49,100,[[100,20]],.5),undefined);
  assert.deepEqual(guide(-26,30,[[-10,20]],3),{delta:1,position:-10});
});

test("fit includes objects beyond the viewport in both directions", () => {
  const box = bounds([{left:-500,top:-500,width:20,height:30},{left:800,top:600,width:100,height:80}]);
  assert.deepEqual(box,{left:-500,top:-500,width:1400,height:1180});
  const {zoom,x,y} = fit(box,390,720,40);
  assert.ok(x + box.left*zoom >= 39.99);
  assert.ok(y + (box.top + box.height)*zoom < 681);
  assert.ok(zoom < 1);
});

test("two touch pointers zoom around their midpoint and pan together", t => {
  globalThis.window = new EventTarget();
  const el = Object.assign(new EventTarget(), {
    getBoundingClientRect: () => ({left:0,top:0}), setPointerCapture() {}, style:{},
  });
  let zoom = 1, anchor, shift;
  const canvas = {
    upperCanvasEl:el, getZoom:()=>zoom,
    zoomToPoint(point, amount) { anchor=point; zoom=amount; },
    relativePan(delta) { shift=delta; },
  };
  let canceled = false;
  const view = new Viewport(canvas, () => {}, () => { canceled=true; });
  t.after(() => { view.dispose(); delete globalThis.window; });
  function touch(target,type,id,x) {
    target.dispatchEvent(Object.assign(new Event(type), {
      pointerType:"touch", pointerId:id, clientX:x, clientY:50, button:0,
    }));
  }
  touch(el,"pointerdown",1,50);
  touch(el,"pointerdown",2,150);
  touch(window,"pointermove",2,250);
  assert.equal(canceled,true);
  assert.equal(zoom,2);
  assert.equal(anchor.x,100);
  assert.equal(shift.x,50);
  touch(window,"pointerup",2,250);
  touch(window,"pointerup",1,50);
});

test("groups, locks, dashed strokes and neutral ink survive restoration", () => {
  const group = new Group([new Rect({width:40,height:30,stroke:"#25273b",strokeDashArray:[8,6]}),
    new Circle({left:100,top:100,radius:20})],{left:-200,top:70});
  group.locked = true;
  const [restored] = restore([group]);
  assert.equal(restored.lockMovementX,true);
  assert.deepEqual(restored.getBoundingRect(),group.getBoundingRect());
  assert.deepEqual(restored.item(0).strokeDashArray,[8,6]);
  applyTheme(restored,true);
  assert.equal(restored.item(0).stroke,"#e5e9fa");
  applyTheme(restored,false);
  assert.equal(restored.item(0).stroke,"#25273b");
});
