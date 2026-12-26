import { useEffect, useRef, useState } from "react";
import type { StaticCanvas } from "fabric";
import {renderPreview} from "./render-preview";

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
        canvas=renderPreview(el,data);
        setMessage(canvas?"":"Blank board");
      } catch { setMessage("Preview unavailable"); }
    });
    observer.observe(el);
    return ()=>{observer.disconnect(); void canvas?.dispose();};
  },[data]);
  return <span className="project-preview" aria-hidden="true"><canvas ref={ref}/>{message && <span>{message}</span>}</span>;
}
