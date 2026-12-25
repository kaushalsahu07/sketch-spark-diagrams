import { test } from "node:test";
import assert from "node:assert/strict";
import { Rect, Path, Group, Circle, Point, Polygon } from "fabric";
import { readProject } from "../src/shared/validation/project.ts";
import { createObjects, applyTheme } from "../src/features/editor/lib/rendering.ts";
import { anchorPoint, attach, bounds, fit, guide, identify, refreshConnections, routePath } from "../src/features/editor/lib/geometry.ts";
import { Viewport } from "../src/features/editor/lib/viewport.ts";
import { crosses, detour, safeBend } from "../src/features/editor/lib/routing.ts";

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

test("manual arrow keeps the rectangle bottom and Request top even when centers favor horizontal routing", () => {
  const box = new Rect({left:300,top:50,width:120,height:70,strokeWidth:0});
  const request = new Rect({left:100,top:210,width:120,height:60,rx:30,ry:30,strokeWidth:0});
  const arrow = new Path("M 0 0 L 1 1");
  arrow.connection = {start:attach(new Point(387,119),box),end:attach(new Point(160,210),request),route:"straight",arrow:true};
  const [a,b,edge] = restore([box,request,arrow]);
  const nodes = new Map([[a.nodeId,a],[b.nodeId,b]]);
  for (const route of ["straight","elbow","curve"]) {
    const {p,q} = routePath({...edge.connection,route},nodes,2);
    assert.ok(p.eq(new Point(387,120)));
    assert.ok(q.eq(new Point(160,210)));
  }
  a.set({scaleX:2,angle:90});
  a.setCoords();
  b.set({left:650});
  b.setCoords();
  const {p,q} = routePath(edge.connection,nodes,2);
  assert.ok(p.distanceFrom(new Point(230,224)) < .001);
  assert.ok(q.eq(new Point(710,210)));
  edge.connection.end.anchor.y = -1;
  assert.throws(()=>restore([a,b,edge]),/Invalid/);
});

test("manual anchors land on circle and diamond outlines while center drops stay automatic", () => {
  const circle = new Circle({left:0,top:0,radius:50,strokeWidth:0});
  const diamond = new Polygon([{x:0,y:50},{x:50,y:0},{x:100,y:50},{x:50,y:100}],{left:0,top:0,strokeWidth:0});
  for (const shape of [circle,diamond]) {
    const center = shape.getCenterPoint();
    assert.equal(attach(center,shape).anchor,undefined);
    const point = anchorPoint(shape,attach(new Point(80,80),shape).anchor);
    assert.ok(Math.abs(point.distanceFrom(center)-(shape===circle?50:Math.sqrt(1250)))<.001);
  }
});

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

test("a box with no ID reroutes existing connectors and moving it away restores the original route", () => {
  const block = new Rect({left:160,top:-20,width:70,height:170,strokeWidth:0});
  for (const route of ["straight","curve","elbow"]) {
    block.set({top:-20}).setCoords();
    const [a,b,edge] = diagram(route);
    const before = edge.path;
    refreshConnections([a,b,block,edge]);
    assert.notDeepEqual(edge.path,before);
    assert.ok(edge.path.some(cmd=>cmd[2]<-20 || cmd[2]>150));
    assert.equal(edge.path[0][1],111);
    assert.equal(edge.path[1][2],edge.path[0][2]);
    const restored=restore([a,b,block,edge]);
    assert.deepEqual(restored[3].path,edge.path);
    block.set({top:300}).setCoords();
    refreshConnections([a,b,block,edge]);
    assert.deepEqual(edge.path,before);
  }
});

test("manual bend survives serialization, holds the handle on the path and resets cleanly", () => {
  const [a,b,arrow] = diagram("straight");
  const before=arrow.path;
  arrow.connection.bend={x:180,y:240};
  const [left,right,edge]=restore([a,b,arrow]);
  const nodes=new Map([[left.nodeId,left],[right.nodeId,right]]);
  const {mid,p,q}=routePath(edge.connection,nodes,2);
  assert.deepEqual(mid,new Point(180,240));
  assert.deepEqual(edge.path.slice(0,3),[["M",p.x,p.y],["L",180,240],["L",q.x,q.y]]);
  assert.deepEqual(edge.connection.bends,[{x:180,y:240}]);
  delete edge.connection.bends;
  refreshConnections([left,right,edge]);
  assert.deepEqual(edge.path,before);
  arrow.connection.bend={x:Infinity,y:10};
  assert.throws(()=>restore([arrow]),/Invalid/);
});

test("multiple bends preserve order, separate handles, endpoints and the final arrow direction", () => {
  const [a,b,arrow]=diagram("straight");
  const points=[{x:140,y:160},{x:195,y:40},{x:240,y:120}];
  arrow.connection.bends=points;
  refreshConnections([a,b,arrow]);
  const [left,right,edge]=restore([a,b,arrow]);
  const nodes=new Map([[left.nodeId,left],[right.nodeId,right]]);
  const before=routePath(edge.connection,nodes,2);
  assert.equal(before.handles.length,4);
  assert.deepEqual(edge.path.slice(1,4),points.map(p=>["L",p.x,p.y]));
  edge.connection.bends[1].y=220;
  for (const route of ["straight","elbow","curve"]) {
    const after=routePath({...edge.connection,route},nodes,2);
    assert.deepEqual(after.bends.map(p=>p.y),[160,220,120]);
    assert.deepEqual(after.p,before.p);
    assert.deepEqual(after.q,before.q);
    assert.ok(after.handles.every(p=>Number.isFinite(p.x) && Number.isFinite(p.y)));
  }
  refreshConnections([left,right,edge]);
  assert.deepEqual(edge.path.slice(-3),arrow.path.slice(-3));
  for(const invalid of [[null],[{x:1,y:NaN}],Array(65).fill(points[0])]) {
    arrow.connection.bends=invalid;
    assert.throws(()=>restore([arrow]),/Invalid/);
  }
});

test("routing avoids a cluster of overlapping blockers and keeps bends outside it", () => {
  const boxes=[{left:20,right:95,top:-50,bottom:15},{left:70,right:110,top:-10,bottom:75},
    {left:120,right:140,top:-80,bottom:40}];
  const start=new Point(0,0), end=new Point(200,0);
  const points=detour(start,end,boxes);
  assert.ok(points.length>2);
  assert.deepEqual(points[0],start);
  assert.deepEqual(points.at(-1),end);
  for(let i=1;i<points.length;i++) {
    for(const box of boxes) assert.equal(crosses(points[i-1],points[i],box),false);
  }
  const bend=safeBend(new Point(85,0),boxes);
  assert.deepEqual(bend,new Point(110,0));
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
