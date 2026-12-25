import * as f from "fabric";
import { toast } from "sonner";
import type { EditorContext } from "./editor-context";
import { bounds, identify, protect } from "./geometry";
import { fillable } from "./tools";

type Item = f.FabricObject;

export function remove(ed: EditorContext, objects = ed.selected) {
  const removed = new Set(objects.filter(o => !o.locked));
  if (!removed.size) return;
  const ids = new Set([...removed].map(o => o.nodeId).filter(Boolean));
  for (const o of ed.items) {
    if (o.connection && (ids.has(o.connection.start.id) || ids.has(o.connection.end.id))) {
      removed.add(o);
      if (o.nodeId) ids.add(o.nodeId);
    }
  }
  ed.items.filter(o => o.labelFor && ids.has(o.labelFor)).forEach(o => removed.add(o));
  ed.select([]);
  ed.canvas.remove(...removed);
  ed.finish();
}

export function style(ed: EditorContext, change: (o: Item) => void) {
  const items = ed.selected;
  for (const item of items) {
    if (item.locked) continue;
    change(item);
    item.setCoords();
  }
  if (items.length > 1) ed.select(items);
  ed.brush();
  ed.finish();
}

export function label(ed: EditorContext, value: string) {
  const obj = ed.single;
  if (!obj || (!obj.connection && !fillable(obj))) return;
  const id = identify(obj);
  const label = ed.items.find(o => o.labelFor === id);
  if (label && !value) ed.canvas.remove(label);
  else if (label instanceof f.IText) label.set("text", value);
  else if (value) {
    const text = new f.IText(value, { fontSize:15, fontFamily:"Arial", fill:obj.connection ? (ed.dark ? "#ffffff" : "#000000") : (obj.fill === "transparent" ? ed.paint : "#30294f"),
      backgroundColor:ed.dark ? "#111827" : "#ffffff" });
    text.labelFor = id;
    ed.canvas.add(text);
  }
  ed.finish();
}

export function toggleLock(ed: EditorContext) {
  const items = ed.selected;
  const lock = !items.every(o => o.locked);
  ed.select([]);
  items.forEach(o => { o.locked = lock; protect(o); });
  if (items.length === 1) ed.select(items);
  ed.finish();
}

export function layer(ed: EditorContext, front: boolean) {
  const selected = ed.selected;
  const ids = new Set(selected.map(o => o.nodeId).filter(Boolean));
  const items = [...selected,...ed.items.filter(o => o.labelFor && ids.has(o.labelFor))];
  ed.select([]);
  for (const o of front ? items : [...items].reverse()) {
    if (front) ed.canvas.bringObjectToFront(o);
    else ed.canvas.sendObjectToBack(o);
  }
  ed.select(selected);
  ed.finish();
}

export function align(ed: EditorContext, axis: "x" | "y", ratio: number) {
  const items = ed.selected;
  if (items.length < 2) return;
  ed.select([]);
  const area = bounds(items.map(o => o.getBoundingRect()));
  for (const o of items) {
    const b = o.getBoundingRect();
    if (axis === "x") o.left += area.left - b.left + ratio * (area.width - b.width);
    else o.top += area.top - b.top + ratio * (area.height - b.height);
    o.setCoords();
  }
  ed.select(items);
  ed.finish();
}

export function group(ed: EditorContext) {
  const items = ed.selected;
  const group = ed.single;
  if (!items.length || items.some(o => o.locked || o.connection || o.labelFor)) return;
  if (!(group instanceof f.Group) && (items.length < 2 || items.some(o => o instanceof f.Group))) return;
  const ids = new Set(items.map(o => o.nodeId).filter(Boolean));
  if (ed.items.some(o => ids.has(o.labelFor) || o.connection && (ids.has(o.connection.start.id) || ids.has(o.connection.end.id)))) {
    toast.info("Remove attached arrows and labels before changing this group.");
    return;
  }
  ed.select([]);
  ed.canvas.remove(...items);
  if (group instanceof f.Group) {
    const children = group.removeAll();
    ed.canvas.add(...children);
    ed.select(children);
  } else {
    const obj = new f.Group(items);
    ed.canvas.add(obj);
    ed.select([obj]);
  }
  ed.finish();
}
