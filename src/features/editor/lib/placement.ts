import type { FabricObject, XY } from "fabric";
import { readProject } from "../../../shared/validation/project.ts";
import { createObjects } from "./rendering";
import { bounds, fit } from "./geometry";
import { freeCenter } from "./diagram";
import type { EditorContext } from "./editor-context";

export type Placement = "center" | "right" | "below" | XY;

// Remap the entire batch before insertion so links and labels follow their copies.
export function relocate(items: FabricObject[], dx: number, dy: number) {
  const ids = new Map(items.filter(o => o.nodeId).map(o => [o.nodeId, crypto.randomUUID()]));
  for (const obj of items) {
    if (obj.nodeId) obj.nodeId = ids.get(obj.nodeId);
    if (obj.labelFor) obj.labelFor = ids.get(obj.labelFor);
    const link = obj.connection;
    if (link) {
      for (const point of [link.start, link.end]) point.id = ids.get(point.id);
      for (const point of [link.start, link.end, ...(link.bends ?? [])]) {
        point.x += dx;
        point.y += dy;
      }
    }
    obj.left += dx;
    obj.top += dy;
    obj.setCoords();
  }
}

export function insertDiagram(ed: EditorContext, data: string, placement?: Placement, replace: FabricObject[] = []) {
  const incoming=createObjects(readProject(JSON.parse(data)),ed.dark);
  if(!incoming.length || ed.items.length-replace.length+incoming.length>3000) throw Error("This diagram would exceed the board limit.");
  if(replace.some(o=>o.locked||!ed.items.includes(o))) throw Error("Selection changed. Reopen the assistant.");
  ed.select([]);
  const area=bounds(incoming.map(item=>item.getBoundingRect()));
  const current=ed.view.content;
  let dx=ed.items.length ? current.left+current.width+90-area.left : 0;
  let dy=ed.items.length ? current.top-area.top : 0;
  if(placement){
    const anchor=replace.length?bounds(replace.map(o=>o.getBoundingRect())):ed.view.scene;
    const preferred=typeof placement==="object"?{...placement}:
      {x:anchor.left+anchor.width/2,y:anchor.top+anchor.height/2};
    if(ed.items.length && placement==="right") preferred.x=current.left+current.width+area.width/2+80;
    if(ed.items.length && placement==="below") preferred.y=current.top+current.height+area.height/2+80;
    const removed=new Set(replace);
    const center=freeCenter(preferred,area,ed.items.filter(o=>!removed.has(o)).map(o=>o.getBoundingRect()));
    dx=center.x-area.width/2-area.left;
    dy=center.y-area.height/2-area.top;
  }
  relocate(incoming, dx, dy);
  ed.started=true;
  if(replace.length) ed.canvas.remove(...replace);
  ed.canvas.add(...incoming);
  ed.finish();
  if(placement){
    const target={...area,left:area.left+dx,top:area.top+dy};
    const {width,height}=ed.canvas;
    const {zoom,x,y}=fit(target,width,height,width<650?60:116);
    ed.canvas.setViewportTransform([zoom,0,0,zoom,x,y]);
  }else ed.view.fit();
}
