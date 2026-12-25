import { useEffect, useRef, useState } from "react";
import { StaticCanvas } from "fabric";
import { bounds, fit } from "@/features/editor/lib/geometry";
import { readProject } from "@/shared/validation/project";
import { createObjects } from "@/features/editor/lib/rendering";

export function Preview({data}: {data:string}) {
  const ref=useRef<HTMLCanvasElement>(null);
  const [message,setMessage]=useState("");
  useEffect(()=>{
    const el=ref.current;
    let canvas:StaticCanvas;
    const observer=new IntersectionObserver(([entry])=>{
      if (!entry.isIntersecting) return;
      observer.disconnect();
      el.width=640;
      el.height=352;
      try {
        const objects=createObjects(readProject(JSON.parse(data)),false);
        if (!objects.length) { setMessage("Blank board"); return; }
        setMessage("");
        const width=640,height=352;
        canvas=new StaticCanvas(el,{width,height,enableRetinaScaling:false,renderOnAddRemove:false});
        const area=bounds(objects.map(o=>o.getBoundingRect()));
        const {zoom,x,y}=fit(area,width,height,34);
        canvas.add(...objects);
        canvas.setViewportTransform([zoom,0,0,zoom,x,y]);
        canvas.renderAll();
      } catch { setMessage("Preview unavailable"); }
    });
    observer.observe(el);
    return ()=>{observer.disconnect(); void canvas?.dispose();};
  },[data]);
  return <span className="project-preview" aria-hidden="true"><canvas ref={ref}/>{message && <span>{message}</span>}</span>;
}
