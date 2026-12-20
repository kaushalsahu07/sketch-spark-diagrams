import { Circle, Color, FabricObject, Path, Point, Polygon, Rect, Triangle, type XY } from "fabric";

export type Route = "straight" | "elbow" | "curve";
export type Endpoint = XY & { id?: string; anchor?: XY };
export type Link = { start: Endpoint; end: Endpoint; route: Route; arrow: boolean };
export type Bounds = { left: number; top: number; width: number; height: number };

declare module "fabric" {
  interface FabricObject {
    nodeId?: string;
    connection?: Link;
    locked?: boolean;
    labelFor?: string;
  }
}

FabricObject.customProperties = ["nodeId", "connection", "locked", "labelFor"];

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

export function routePath(link: Link, nodes: Map<string, FabricObject>, weight: number) {
  const source = link.start.id && nodes.get(link.start.id), target = link.end.id && nodes.get(link.end.id);
  const a = source?.getCenterPoint() ?? link.start, b = target?.getCenterPoint() ?? link.end;
  const p = port(source, a, b, link.start.anchor), q = port(target, b, a, link.end.anchor);
  const horizontal = Math.abs(b.x - a.x) >= Math.abs(b.y - a.y);
  const mid = p.midPointFrom(q);
  const c = horizontal ? new Point(mid.x, p.y) : new Point(p.x, mid.y);
  const d = horizontal ? new Point(mid.x, q.y) : new Point(q.x, mid.y);
  let path = 'M ' + p + ' ';
  if (link.route === "curve") path += 'C ' + c + ' ' + d + ' ' + q;
  else if (link.route === "elbow") path += 'L ' + c + ' L ' + d + ' L ' + q;
  else path += 'L ' + q;
  if (link.arrow && !p.eq(q)) {
    const prev = link.route === "straight" || d.eq(q) ? p : d;
    const angle = Math.atan2(q.y - prev.y, q.x - prev.x);
    const length = Math.min(10 + weight * 1.6, p.distanceFrom(q) * .45);
    const tip = (t: number) => new Point(q.x - Math.cos(t) * length, q.y - Math.sin(t) * length);
    path += ' M ' + tip(angle - .48) + ' L ' + q + ' L ' + tip(angle + .48);
  }
  return { path, mid, p, q };
}

export function refreshConnections(items: FabricObject[]) {
  const nodes = new Map(items.filter(o => o.nodeId).map(o => [o.nodeId, o]));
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
    const { path, mid } = routePath(obj.connection, nodes, obj.strokeWidth);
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
