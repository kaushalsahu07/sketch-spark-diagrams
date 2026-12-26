import { StaticCanvas } from "fabric";
import { bounds, fit } from "@/features/editor/lib/geometry";
import { readProject } from "@/shared/validation/project";
import { createObjects } from "@/features/editor/lib/rendering";

export function renderPreview(el:HTMLCanvasElement,data:string){
  const objects=createObjects(readProject(JSON.parse(data)),false);
  if(!objects.length) return;
  const width=640,height=352;
  const canvas=new StaticCanvas(el,{width,height,enableRetinaScaling:false,renderOnAddRemove:false});
  try{
    const area=bounds(objects.map(o=>o.getBoundingRect()));
    const {zoom,x,y}=fit(area,width,height,34);
    canvas.add(...objects);
    canvas.setViewportTransform([zoom,0,0,zoom,x,y]);
    canvas.renderAll();
    return canvas;
  }catch(error){void canvas.dispose();throw error;}
}
