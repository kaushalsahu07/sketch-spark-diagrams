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

export type AlignTo="selection"|"backmost"|"viewport";
export function align(ed: EditorContext, axis: "x" | "y", ratio: number, reference:AlignTo="selection") {
  const items = ed.selected;
  if (items.length < 2 || items.some(o=>o.locked || o.connection || o.labelFor)) return;
  ed.select([]);
  const selected=new Set(items);
  const area=bounds(items.map(o=>o.getBoundingRect()));
  const target=reference==="viewport"?ed.view.scene:reference==="backmost"
    ? ed.items.find(o=>selected.has(o)).getBoundingRect():area;
  const pos=axis==="x"?"left":"top",size=axis==="x"?"width":"height";
  for(const o of items){
    // Move the selection as one unit when aligning it to the visible canvas.
    const b=reference==="viewport"?area:o.getBoundingRect();
    o[pos]+=target[pos]+(target[size]-b[size])*ratio-b[pos];
    o.setCoords();
  }
  ed.select(items);
  ed.finish();
}

export function distribute(ed:EditorContext,axis:"x"|"y",gap?:number){
  const items=ed.selected;
  if(items.length<3 || items.some(o=>o.locked||o.connection||o.labelFor)) return;
  if(gap!==undefined && (!Number.isFinite(gap)||gap<0||gap>10000)) return;
  ed.select([]);
  const pos=axis==="x"?"left":"top",size=axis==="x"?"width":"height";
  const sorted=items.map(obj=>({obj,box:obj.getBoundingRect()})).sort((a,b)=>a.box[pos]-b.box[pos]);
  const last=sorted.at(-1).box;
  let cursor=sorted[0].box[pos];
  const occupied=sorted.reduce((sum,item)=>sum+item.box[size],0);
  const spacing=gap??Math.max(0,(last[pos]+last[size]-cursor-occupied)/(sorted.length-1));
  for(const {obj,box} of sorted){
    obj[pos]+=cursor-box[pos];
    obj.setCoords();
    cursor+=box[size]+spacing;
  }
  ed.select(items);
  ed.finish();
}

// Keep labels directly above their owners while moving through the layer stack.
export function moveLayer(ed:EditorContext,item:Item,index:number){
  if(item.locked||item.labelFor) return;
  const layers=ed.items.filter(o=>!o.labelFor);
  const from=layers.indexOf(item);
  if(from<0||from===index||index<0||index>=layers.length) return;
  const selected=ed.selected;
  ed.select([]);
  const label=ed.items.find(o=>o.labelFor && o.labelFor===item.nodeId);
  layers.splice(from,1);
  const remaining=ed.items.filter(o=>o!==item&&o!==label);
  const at=index===layers.length?remaining.length:remaining.indexOf(layers[index]);
  if(label) ed.canvas.moveObjectTo(label,ed.items.length-1);
  ed.canvas.moveObjectTo(item,at);
  if(label) ed.canvas.moveObjectTo(label,at+1);
  ed.select(selected);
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
