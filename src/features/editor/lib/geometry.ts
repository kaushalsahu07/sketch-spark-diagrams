import { Circle, Color, FabricObject, Path, Point, Polygon, Rect, Triangle, type XY } from "fabric";

import type { Endpoint, Link, Route } from "../../../shared/validation/connectors.ts";
import { clear, compact, detour, halfway, inside, safeBend, type Box } from "./routing.ts";

export type Bounds = { left: number; top: number; width: number; height: number };

declare module "fabric" {
  interface FabricObject {
    nodeId?: string;
    connection?: Link;
    layerName?: string;
    locked?: boolean;
    labelFor?: string;
  }
}

// Preserve the editor's Fabric 6 coordinate convention for new and existing boards.
FabricObject.ownDefaults.originX = "left";
FabricObject.ownDefaults.originY = "top";

FabricObject.customProperties = ["nodeId", "connection", "locked", "labelFor", "layerName"];

export function bounds(items: Bounds[]): Bounds {
  if (!items.length) return { left: 0, top: 0, width: 0, height: 0 };
  const left = Math.min(...items.map(b => b.left));
  const top = Math.min(...items.map(b => b.top));
  return { left, top, width: Math.max(...items.map(b => b.left + b.width)) - left,
    height: Math.max(...items.map(b => b.top + b.height)) - top };
}

export function fit(box: Bounds, width: number, height: number, padding = 80) {
  const zoom = Math.max(.01, Math.min(1.5, Math.max(40, width - padding * 2) / Math.max(1, box.width),
    Math.max(40, height - padding * 2) / Math.max(1, box.height)));
  return { zoom, x: width / 2 - (box.left + box.width / 2) * zoom,
    y: height / 2 - (box.top + box.height / 2) * zoom };
}

export function guide(origin: number, size: number, candidates: [number, number][], threshold: number) {
  let distance = threshold;
  let match: { delta: number; position: number } | undefined;
  for (const [start, length] of candidates) {
    for (const position of [start, start + length / 2, start + length]) {
      for (const offset of [0, size / 2, size]) {
        const delta = position - origin - offset;
        if (Math.abs(delta) < distance) {
          distance = Math.abs(delta);
          match = { delta, position };
        }
      }
    }
  }
  return match;
}

export function identify(obj: FabricObject) {
  return obj.nodeId ??= crypto.randomUUID();
}

export function ports(obj: FabricObject) {
  const corners = obj.getCoords();
  return corners.map((p, i) => p.midPointFrom(corners[(i + 1) % 4]));
}

// Store a point relative to the shape, so resizing and rotating preserve the user's choice.
export function anchorPoint(node: FabricObject, anchor: XY) {
  const [origin, right, , bottom] = node.getCoords();
  return origin.add(right.subtract(origin).scalarMultiply(anchor.x))
    .add(bottom.subtract(origin).scalarMultiply(anchor.y));
}

export function attach(point: Point, node?: FabricObject): Endpoint {
  return node ? {x:point.x,y:point.y,id:identify(node),anchor:nearestAnchor(point,node)} : {x:point.x,y:point.y};
}

export function nearestAnchor(point: Point, node: FabricObject): XY | undefined {
  const [origin, right, , bottom] = node.getCoords();
  const w = right.distanceFrom(origin), h = bottom.distanceFrom(origin);
  if (!w || !h) return;
  const delta = point.subtract(origin);
  const project = (axis: Point) => delta.x * axis.x + delta.y * axis.y;
  const x = project(right.subtract(origin)) / w, y = project(bottom.subtract(origin)) / h;
  // Dropping in the very center keeps automatic routing available.
  if (Math.abs(x/w-.5) < .1 && Math.abs(y/h-.5) < .1) return;
  const u = Math.max(0,Math.min(w,x)), v = Math.max(0,Math.min(h,y));
  let nearest = Infinity;
  let result: XY | undefined;
  function candidate(px: number, py: number) {
    const distance = Math.hypot(x-px,y-py);
    if (distance >= nearest) return;
    nearest = distance;
    result = {x:Math.min(1,Math.max(0,px/w)), y:Math.min(1,Math.max(0,py/h))};
  }
  if (node instanceof Polygon || node instanceof Triangle) {
    const points = node instanceof Triangle ? [new Point(0,h),new Point(w/2,0),new Point(w,h)] :
      node.points.map(p => new Point(w*((p.x-node.pathOffset.x)/node.width+.5),h*((p.y-node.pathOffset.y)/node.height+.5)));
    points.forEach((a,i)=>{
      const d = points[(i+1)%points.length].subtract(a);
      const t = Math.min(1,Math.max(0,((x-a.x)*d.x+(y-a.y)*d.y)/(d.x*d.x+d.y*d.y || 1)));
      candidate(a.x+t*d.x,a.y+t*d.y);
    });
  } else {
    const rx = node instanceof Circle ? w/2 : node instanceof Rect ? w*Math.min(.5,node.rx/node.width) : 0;
    const ry = node instanceof Circle ? h/2 : node instanceof Rect ? h*Math.min(.5,node.ry/node.height) : 0;
    const cx = Math.max(rx,Math.min(w-rx,u)), cy = Math.max(ry,Math.min(h-ry,v));
    if (rx && ry && x!==cx && y!==cy) {
      const r = Math.hypot((x-cx)/rx,(y-cy)/ry);
      candidate(cx+(x-cx)/r,cy+(y-cy)/r);
    } else {
      candidate(cx,0); candidate(cx,h); candidate(0,cy); candidate(w,cy);
    }
  }
  return result;
}

function port(node: FabricObject | undefined, from: XY, toward: XY, anchor?: XY) {
  if (!node) return new Point(from);
  if (anchor) return anchorPoint(node,anchor);
  const choices = ports(node);
  const dx = toward.x - from.x, dy = toward.y - from.y;
  const score = (p: Point) => ((p.x - from.x) * dx + (p.y - from.y) * dy) /
    (Math.hypot(p.x - from.x, p.y - from.y) || 1);
  return choices.reduce((a, b) => score(a) > score(b) ? a : b);
}

export function obstacles(items: FabricObject[]) {
  return items.filter(o=>o.visible && !o.labelFor && !o.connection && !o.excludeFromExport &&
    !(o instanceof Path) && o.type!=="line").map(node=>({node,box:node.getBoundingRect()}));
}

function lead(p:Point,node:FabricObject | undefined,boxes:Box[]) {
  if (!node) return p;
  const {left,top,width,height}=node.getBoundingRect();
  const directions=[
    {distance:Math.abs(p.x-left),dx:-1,dy:0}, {distance:Math.abs(p.x-left-width),dx:1,dy:0},
    {distance:Math.abs(p.y-top),dx:0,dy:-1}, {distance:Math.abs(p.y-top-height),dx:0,dy:1},
  ];
  const {dx,dy}=directions.reduce((a,b)=>a.distance<b.distance?a:b);
  for (const gap of [22,12,6]) {
    const tip=new Point(p.x+dx*gap,p.y+dy*gap);
    if (clear([p,tip],boxes)) return tip;
  }
  return p;
}

function leg(a:Point,b:Point,route:Route,horizontal:boolean,boxes:Box[],source?:FabricObject,target?:FabricObject) {
  const mid=a.midPointFrom(b);
  const c=horizontal ? new Point(mid.x,a.y) : new Point(a.x,mid.y);
  const d=horizontal ? new Point(mid.x,b.y) : new Point(b.x,mid.y);
  const preferred=route==="straight"?[a,b]:[a,c,d,b];
  if (route==="curve") {
    const samples=Array.from({length:17},(_,i)=>{
      const t=i/16, u=1-t;
      return a.scalarMultiply(u**3).add(c.scalarMultiply(3*u*u*t))
        .add(d.scalarMultiply(3*u*t*t)).add(b.scalarMultiply(t**3));
    });
    if (clear(samples,boxes)) return {commands:'C '+c+' '+d+' '+b,mid,prev:d.eq(b)?a:d};
  } else if (clear(preferred,boxes)) {
    return {commands:preferred.slice(1).map(p=>'L '+p).join(' '),mid,
      prev:route==="straight" || d.eq(b)?a:d};
  }
  // Add blockers lazily so distant shapes don't inflate the search grid.
  const start=lead(a,source,boxes), end=lead(b,target,boxes);
  const blockers=new Set<Box>();
  let points=[start,end];
  for (let i=0;i<5;i++) {
    const hits=boxes.filter(box=>!blockers.has(box) && !clear(points,[box]));
    if (!hits.length && i) break;
    for(const box of i===4 ? boxes : hits) blockers.add(box);
    points=detour(start,end,[...blockers]);
  }
  points=compact([a,...points,b]);
  let commands="";
  for(let i=1;i<points.length;i++) {
    const p=points[i], prev=points[i-1], next=points[i+1];
    if (route==="curve" && next) {
      const radius=Math.min(8,p.distanceFrom(prev)/2,p.distanceFrom(next)/2);
      commands+=" L "+p.lerp(prev,radius/p.distanceFrom(prev))+" Q "+p+" "+p.lerp(next,radius/p.distanceFrom(next));
    } else commands+=" L "+p;
  }
  return {commands,mid:halfway(points),prev:points.at(-2)??a};
}

export function routePath(link: Link, nodes: Map<string, FabricObject>, weight: number,
  shapes=obstacles([...nodes.values()])) {
  const source = link.start.id ? nodes.get(link.start.id) : undefined;
  const target = link.end.id ? nodes.get(link.end.id) : undefined;
  const a = source?.getCenterPoint() ?? link.start, b = target?.getCenterPoint() ?? link.end;
  const p = port(source, a, b, link.start.anchor), q = port(target, b, a, link.end.anchor);
  const horizontal = Math.abs(b.x - a.x) >= Math.abs(b.y - a.y);
  const boxes:Box[]=[];
  for (const {node,box} of shapes) {
    const {left,top,width,height}=box;
    const raw={left,top,right:left+width,bottom:top+height};
    const owner=node===source || node===target;
    if (inside(p,raw) || inside(q,raw)) continue;
    const gap=owner?0:12+weight/2;
    const padded={left:left-gap,top:top-gap,right:raw.right+gap,bottom:raw.bottom+gap};
    boxes.push(inside(p,padded)||inside(q,padded)?raw:padded);
  }
  const bends=(link.bends??[]).map(point=>safeBend(new Point(point),boxes));
  const stops=[p,...bends,q];
  const segments=stops.slice(1).map((end,i)=>leg(stops[i],end,link.route,horizontal,boxes,
    i===0?source:undefined,i===bends.length?target:undefined));
  const handles=segments.map(segment=>segment.mid);
  const center=Math.floor(bends.length/2);
  const mid=bends.length%2 ? bends[center] : handles[center];
  let path='M '+p+' '+segments.map(segment=>segment.commands).join(' ');
  if (link.arrow && !p.eq(q)) {
    const prev = segments.reduce((prior,segment)=>segment.prev.eq(q)?prior:segment.prev,p);
    const angle = Math.atan2(q.y - prev.y, q.x - prev.x);
    const length = Math.min(10 + weight * 1.6, p.distanceFrom(q) * .45);
    const tip = (t: number) => new Point(q.x - Math.cos(t) * length, q.y - Math.sin(t) * length);
    path += ' M ' + tip(angle - .48) + ' L ' + q + ' L ' + tip(angle + .48);
  }
  return { path, mid, p, q, bends, handles };
}

export function refreshConnections(items: FabricObject[]) {
  if(!items.some(obj=>obj.connection||obj.labelFor)) return;
  const nodes = new Map(items.filter(o => o.nodeId).map(o => [o.nodeId!, o]));
  const shapes = obstacles(items);
  const labels = new Map(items.filter(o => o.labelFor).map(o => [o.labelFor, o]));
  for (const obj of items) {
    const label = labels.get(obj.nodeId);
    if (label && !obj.connection && !label.group) {
      const base = typeof obj.fill === "string" && obj.fill !== "transparent" ? obj.fill : "";
      if (base) {
        const [r,g,b] = new Color(base).getSource();
        label.set("fill", (r*299+g*587+b*114)/1000 > 145 ? "#30294f" : "#f6f5ff");
      } else label.set("fill", obj.stroke || "#25273b");
      label.set({ backgroundColor:"", evented:false, selectable:false, opacity:obj.opacity });
      label.setPositionByOrigin(obj.getCenterPoint(), "center", "center");
      label.setCoords();
    }
    if (!(obj instanceof Path) || !obj.connection || obj.group) continue;
    const { path, mid } = routePath(obj.connection, nodes, obj.strokeWidth, shapes);
    obj._setPath(path, true);
    obj.set({ dirty: true, perPixelTargetFind: true });
    obj.setCoords();
    if (label && !label.group) {
      label.set({opacity:obj.opacity, evented:false, selectable:false});
      label.setPositionByOrigin(mid, "center", "center");
      label.setCoords();
    }
  }
}

export function protect(obj: FabricObject) {
  const fixed = Boolean(obj.locked || obj.connection || obj.labelFor);
  obj.set({ lockMovementX: fixed, lockMovementY: fixed, lockScalingX: fixed, lockScalingY: fixed,
    lockRotation: fixed, hasControls: !fixed, hoverCursor: fixed ? "pointer" : "move" });
  if ("editable" in obj) obj.editable = !obj.locked;
}
