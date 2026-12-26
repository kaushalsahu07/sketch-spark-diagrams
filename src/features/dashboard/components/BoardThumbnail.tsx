import {memo,useEffect,useRef,useState} from "react";
import {renderPreview} from "@/components/render-preview";
import type {Library} from "@/storage/library";

// Process one visible thumbnail at a time, yielding to input between boards.
const jobs=new Set<()=>Promise<void>>();
let scheduled=false;
function schedule(){
  if(scheduled) return;
  scheduled=true;
  const run=async()=>{
    const next=jobs.values().next().value;
    if(next){
      jobs.delete(next);
      await next();
    }
    scheduled=false;
    if(jobs.size) schedule();
  };
  if(window.requestIdleCallback) window.requestIdleCallback(run,{timeout:350});
  else setTimeout(run,16);
}

export const BoardThumbnail=memo(function BoardThumbnail({library,id,revision}:{
  library:Library;id:string;revision:number;
}){
  const ref=useRef<HTMLSpanElement>(null);
  const [image,setImage]=useState("");
  const [message,setMessage]=useState("");
  useEffect(()=>{
    let disposed=false,url:string;
    setImage("");setMessage("");
    function show(blob:Blob){
      if(disposed) return;
      url=URL.createObjectURL(blob);
      setImage(url);
    }
    async function generate(){
      try{
        const board=await library.get(id);
        if(disposed || !board || board.revision!==revision) return;
        const el=document.createElement("canvas");
        const canvas=renderPreview(el,board.data);
        if(!canvas){setMessage("Blank board");return;}
        el.toBlob(blob=>{
          void canvas.dispose();
          if(!blob){if(!disposed) setMessage("Preview unavailable");return;}
          show(blob);
          void library.cacheThumbnail(id,revision,blob).catch(()=>{});
        });
      }catch{if(!disposed) setMessage("Preview unavailable");}
    }
    const observer=new IntersectionObserver(async ([entry])=>{
      if(!entry.isIntersecting) return;
      observer.disconnect();
      const cached=await library.thumbnail(id,revision).catch(()=>undefined);
      if(disposed) return;
      if(cached) return show(cached);
      jobs.add(generate);
      schedule();
    });
    observer.observe(ref.current);
    return ()=>{
      disposed=true;observer.disconnect();jobs.delete(generate);
      if(url) URL.revokeObjectURL(url);
    };
  },[library,id,revision]);
  return <span ref={ref} className="project-preview" aria-hidden="true">
    {image?<img alt="" src={image} className="absolute inset-0 h-full w-full object-contain"/>:<span>{message}</span>}
  </span>;
});
