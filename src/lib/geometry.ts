import { Color, FabricObject, Path, Point, type XY } from "fabric";

export type Route = "straight" | "elbow" | "curve";
export type Endpoint = XY & { id?: string };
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

function port(node: FabricObject | undefined, from: XY, toward: XY) {
  if (!node) return new Point(from);
  const choices = ports(node);
  const dx = toward.x - from.x, dy = toward.y - from.y;
  const score = (p: Point) => ((p.x - from.x) * dx + (p.y - from.y) * dy) /
    (Math.hypot(p.x - from.x, p.y - from.y) || 1);
  return choices.reduce((a, b) => score(a) > score(b) ? a : b);
}

export function routePath(link: Link, nodes: Map<string, FabricObject>, weight: number) {
  const source = link.start.id && nodes.get(link.start.id), target = link.end.id && nodes.get(link.end.id);
  const a = source?.getCenterPoint() ?? link.start, b = target?.getCenterPoint() ?? link.end;
  const p = port(source, a, b), q = port(target, b, a);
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
