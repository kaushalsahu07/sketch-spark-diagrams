import { useEffect, useLayoutEffect, useReducer, useRef } from "react";
import {PeerPointer} from "./PeerPointer";
import {trackActivity} from "../lib/track-activity";
import {peerColor as color} from "../lib/cursor-motion";
import type { Editor } from "@/features/editor/lib/editor";
import type { Session } from "../lib/session";
import { readProject } from "@/shared/validation/project";
import { createObjects } from "@/features/editor/lib/rendering";

export function LiveActivity({ed,live}:{ed:Editor;live:Session}){
  const connected=live.editors>1 && !live.error;
  useEffect(()=>{if(connected) return trackActivity(ed,live);},[ed,live,connected,live.author]);
  const following=live.cursors.get(live.following);
  const [cx,cy,scale]=following?.view??[];
  useLayoutEffect(()=>{
    if(scale===undefined || ed.busy || ed.editing) return;
    const c=ed.canvas;
    c.setViewportTransform([scale,0,0,scale,c.width/2-cx*scale,c.height/2-cy*scale]);
    ed.update();
  },[ed,cx,cy,scale]);
  useEffect(()=>{
    if(!live.following) return;
    const stop=()=>live.setFollowing("");
    const el=ed.canvas.upperCanvasEl;
    el.addEventListener("pointerdown",stop,true);
    el.addEventListener("wheel",stop,true);
    return ()=>{el.removeEventListener("pointerdown",stop,true);el.removeEventListener("wheel",stop,true);};
  },[ed,live,live.following]);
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
    let expiry=Infinity;
    const now=performance.now();
    let items:Map<string,Editor["single"]>;
    for(const p of live.cursors.values()){
      if(!p.selected.length && !p.preview.length) continue;
      const tint=color(p.client);
      // Fall back to the saved selection if the final drag packet was lost.
      const remaining=(p.receivedAt??now)+5000-now;
      const moving=p.preview.length>0 && remaining>0;
      if(moving) expiry=Math.min(expiry,remaining);
      if(!moving) items??=new Map(ed.items.map(o=>[o.nodeId,o]));
      let objects=moving?[]:p.selected.map(id=>items.get(id)).filter(o=>o?.visible);
      if(moving){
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
      ctx.setLineDash(moving?[6,4]:[]);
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
        const caption=p.typing?p.author+" · typing…":p.author;
        ctx.font="600 12px system-ui";
        ctx.fillStyle=tint;
        ctx.fillRect(left-1,top-21,ctx.measureText(caption).width+14,21);
        ctx.fillStyle="white";
        ctx.fillText(caption,left+6,top-6);
      }
    }
    if(Number.isFinite(expiry)){
      const timer=window.setTimeout(draw,Math.ceil(expiry));
      return ()=>clearTimeout(timer);
    }
  });
  return <div className="ed-overlay">
    <canvas ref={ref} width={ed.canvas.width} height={ed.canvas.height} aria-label="Collaborator selections and movement"/>
    {!live.hidePointers && Array.from(live.cursors.values(),p=>p.x!==null &&
      <PeerPointer key={p.client} ed={ed} peer={p}/>)}
    {live.following && <button className="follow-stop" onClick={()=>live.setFollowing("")}>
      Stop following {following?.author}
    </button>}
  </div>;
}
