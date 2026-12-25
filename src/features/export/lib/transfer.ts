import { StaticCanvas, type Canvas } from "fabric";
import { bounds, routePath } from "../../editor/lib/geometry.ts";
import { checkSize, readProject } from "../../../shared/validation/project.ts";
import { createObjects } from "../../editor/lib/rendering.ts";
import { toMermaid } from "../../../shared/diagrams/mermaid.ts";

export type Format = "png" | "svg" | "pdf" | "json" | "mmd";

// Fabric serializes active selections in scene coordinates. Keep connectors between
// selected nodes and all owned labels, without changing the editor's selection.
export function snapshot(canvas:Canvas, onlySelection:boolean) {
  const items=canvas.getObjects().filter(item=>!item.excludeFromExport);
  const raw=canvas.toJSON().objects;
  if (!onlySelection) return {objects:raw};
  const chosen=new Set(canvas.getActiveObjects());
  const ids=new Set([...chosen].map(o=>o.nodeId).filter(Boolean));
  const nodes=new Map(items.filter(o=>o.nodeId).map(o=>[o.nodeId,o]));
  items.forEach(o=>{
    if (o.connection && ids.has(o.connection.start.id) && ids.has(o.connection.end.id)) {
      chosen.add(o);
      if (o.nodeId) ids.add(o.nodeId);
    }
  });
  const objects=items.flatMap((obj,i)=>{
    if (!chosen.has(obj) && !(obj.labelFor && ids.has(obj.labelFor))) return [];
    if (!obj.connection) return [raw[i]];
    const {p,q}=routePath(obj.connection,nodes,obj.strokeWidth);
    const {start,end}=obj.connection;
    return [{...raw[i],connection:{...obj.connection,
      start:ids.has(start.id)?{...start,x:p.x,y:p.y}:{x:p.x,y:p.y},
      end:ids.has(end.id)?{...end,x:q.x,y:q.y}:{x:q.x,y:q.y}}}];
  });
  return {objects};
}

export function download(blob:Blob, name:string) {
  const link=document.createElement("a");
  link.href=URL.createObjectURL(blob);
  link.download=name;
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),10000);
}

export async function exportDrawing(data:ReturnType<typeof snapshot>, format:Format, name:string, dark:boolean) {
  if (format==="json") {
    const json=JSON.stringify(data);
    checkSize(json);
    readProject(JSON.parse(json));
    return new Blob([json],{type:"application/json"});
  }
  if (format==="mmd") return new Blob([toMermaid(data.objects).code],{type:"text/plain;charset=utf-8"});
  const items=createObjects(readProject(data),dark);
  if (!items.length) throw Error("Add an object before exporting.");
  const b=bounds(items.map(o=>o.getBoundingRect()));
  const x=Math.floor(b.left)-24,y=Math.floor(b.top)-24;
  const w=Math.ceil(b.width)+50,h=Math.ceil(b.height)+50;
  const scale=Math.min(format==="pdf"?4:2,4096/Math.max(w,h));
  const paper=dark?"#111827":"#ffffff";
  const scene=new StaticCanvas(document.createElement("canvas"),{
    width:Math.ceil(w*scale),height:Math.ceil(h*scale),enableRetinaScaling:false,renderOnAddRemove:false,
  });
  try {
    scene.add(...items);
    if (format==="svg") {
      const svg=scene.toSVG({viewBox:{x,y,width:w,height:h},width:String(w),height:String(h)})
        .replace("</defs>",'</defs><rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" fill="'+paper+'"/>');
      return new Blob([svg],{type:"image/svg+xml"});
    }
    scene.backgroundColor=paper;
    scene.setViewportTransform([scale,0,0,scale,-x*scale,-y*scale]);
    scene.renderAll();
    const png=await scene.toBlob({format:"png",multiplier:1});
    if (!png) throw Error("The browser could not render this board.");
    if (format==="png") return png;
    const {diagramPDF}=await import("./pdf.ts");
    const bytes=await diagramPDF(new Uint8Array(await png.arrayBuffer()),name,dark);
    return new Blob([new Uint8Array(bytes)],{type:"application/pdf"});
  } finally { await scene.dispose(); }
}
