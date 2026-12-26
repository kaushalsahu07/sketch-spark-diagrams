import { useEffect, useLayoutEffect, useReducer, useRef } from "react";
import { MousePointer2 } from "lucide-react";
import { movementPreview } from "../lib/activity";
import type { Point } from "fabric";
import type { Editor } from "@/features/editor/lib/editor";
import type { Session } from "../lib/session";
import { readProject } from "@/shared/validation/project";
import { createObjects } from "@/features/editor/lib/rendering";

// Send previews independently of undo, persistence and the editor's selection.
function trackActivity(ed:Editor, live:Session){
  const canvas=ed.canvas;
  let point:Point, timer:number, transforming=false;
  let trail:number[][]=[];
  let last="";
  const send=()=>{
    timer=0;
    const selected=ed.selected.map(o=>o.nodeId).filter(Boolean);
    let preview:unknown[]=[];
    if(ed.shapePreview) preview=[ed.shapePreview.toObject()];
    else if(trail.length>1) {
      const xs=trail.map(p=>p[0]),ys=trail.map(p=>p[1]);
      preview=[{type:"path",path:trail.map(([x,y],i)=>[i?"L":"M",x,y]),stroke:ed.paint,
        strokeWidth:ed.weight,fill:"transparent",left:Math.min(...xs)-ed.weight/2,top:Math.min(...ys)-ed.weight/2}];
    } else if(transforming && selected.length){
      preview=movementPreview(ed.items,new Set(selected));
    }
    if(preview.length>200 || JSON.stringify(preview).length>75000) preview=[];
    const activity={x:point?.x??null,y:point?.y??null,selected,preview};
    const key=preview.length?"":JSON.stringify(activity);
    if(key && key===last) return;
    last=key;
    live.cursor(activity);
  };
  const schedule=()=>{if(!timer) timer=window.setTimeout(send,65);};
  const transform=()=>{transforming=true;schedule();};
  const finish=()=>{transforming=false;trail=[];schedule();};
  const hide=()=>{point=undefined;schedule();};
  const moveHandle=(e:PointerEvent)=>{
    if(e.buttons && ed.single?.connection){
      point=canvas.getScenePoint(e);
      transform();
    }
  };
  const off=[
    canvas.on("selection:created",schedule),canvas.on("selection:updated",schedule),
    canvas.on("selection:cleared",schedule),canvas.on("object:moving",transform),
    canvas.on("object:scaling",transform),canvas.on("object:rotating",transform),
    canvas.on("object:skewing",transform),canvas.on("mouse:up",finish),
    canvas.on("mouse:move",e=>{
      point=e.scenePoint;
      if(ed.busy && ed.tool==="draw"){
        if(trail.length>=500) trail=trail.filter((_,i)=>i%2===0);
        trail.push([point.x,point.y]);
      }
      schedule();
    })
  ];
  const surface=canvas.upperCanvasEl;
  surface.addEventListener("pointerleave",hide);
  window.addEventListener("pointermove",moveHandle);
  window.addEventListener("pointerup",finish);
  window.addEventListener("pointercancel",finish);
  window.addEventListener("blur",hide);
  schedule();
  return ()=>{
    clearTimeout(timer);
    off.forEach(fn=>fn());
    surface.removeEventListener("pointerleave",hide);
    window.removeEventListener("pointermove",moveHandle);
    window.removeEventListener("pointerup",finish);
    window.removeEventListener("pointercancel",finish);
    window.removeEventListener("blur",hide);
  };
}

const color=(client:string)=>"hsl("+(parseInt(client.slice(0,4),16)%360 || 0)+" 70% 38%)";

export function LiveActivity({ed,live}:{ed:Editor;live:Session}){
  useEffect(()=>trackActivity(ed,live),[ed,live,live.error,live.author]);
  const [,draw]=useReducer(n=>n+1,0);
  const cache=useRef(new WeakMap<unknown[],ReturnType<typeof createObjects>>());
  useLayoutEffect(()=>{cache.current=new WeakMap();},[ed.dark]);
  useEffect(()=>{
    let frame=0;
    const off=live.subscribeActivity(()=>{
      if(!frame) frame=requestAnimationFrame(()=>{frame=0;draw();});
    });
    return ()=>{off();cancelAnimationFrame(frame);};
  },[live]);
  const ref=useRef<HTMLCanvasElement>(null);
  const [z,,,,x,y]=ed.view.transform;
  // A separate transparent canvas keeps transient objects out of exports and hit testing.
  useLayoutEffect(()=>{
    const ctx=ref.current.getContext("2d");
    ctx.clearRect(0,0,ed.canvas.width,ed.canvas.height);
    if(!live.cursors.size) return;
    let items:Map<string,Editor["single"]>;
    for(const p of live.cursors.values()){
      if(!p.selected.length && !p.preview.length) continue;
      const tint=color(p.client);
      if(!p.preview.length) items??=new Map(ed.items.map(o=>[o.nodeId,o]));
      let objects=p.preview.length?[]:p.selected.map(id=>items.get(id)).filter(Boolean);
      if(p.preview.length){
        ctx.save();
        try{
          const preview=cache.current.get(p.preview)??createObjects(readProject({objects:p.preview}),ed.dark);
          cache.current.set(p.preview,preview);
          ctx.setTransform(z,0,0,z,x,y);
          ctx.globalAlpha=.78;
          for(const obj of preview){
            obj.objectCaching=false;
            obj.render(ctx);
          }
          objects=preview.filter(o=>!o.labelFor);
        } catch { continue; } finally {ctx.restore();}
      }
      let left=Infinity,top=Infinity;
      ctx.strokeStyle=tint;
      ctx.lineWidth=2;
      ctx.setLineDash(p.preview.length?[6,4]:[]);
      for(const obj of objects){
        ctx.beginPath();
        for(const pt of obj.getCoords()){
          const px=x+pt.x*z,py=y+pt.y*z;
          ctx.lineTo(px,py);
          top=Math.min(top,py);
          left=Math.min(left,px);
        }
        ctx.closePath();
        ctx.stroke();
      }
      if(objects.length){
        ctx.font="600 12px system-ui";
        ctx.fillStyle=tint;
        ctx.fillRect(left-1,top-21,ctx.measureText(p.author).width+14,21);
        ctx.fillStyle="white";
        ctx.fillText(p.author,left+6,top-6);
      }
    }
  });
  return <div className="ed-overlay">
    <canvas ref={ref} width={ed.canvas.width} height={ed.canvas.height} aria-label="Collaborator selections and movement"/>
    {Array.from(live.cursors.values(),p=>p.x!==null &&
      <div key={p.client} className="peer-pointer" style={{top:y+p.y*z,left:x+p.x*z,color:color(p.client)}}>
        <MousePointer2 fill="currentColor" stroke="white" size={21}/><span style={{background:color(p.client)}}>{p.author}</span>
      </div>)}
  </div>;
}
