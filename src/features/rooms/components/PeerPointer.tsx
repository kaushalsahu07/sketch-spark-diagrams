import {useCallback,useLayoutEffect,useRef} from "react";
import {MousePointer2} from "lucide-react";
import type {Editor} from "../../editor/lib/editor";
import type {Cursor} from "../lib/session";
import {CursorGlide,peerColor,type Position} from "../lib/cursor-motion";

// Interpolate in board coordinates. A local zoom or pan reprojects the
// current sample without restarting the animation or repainting Fabric.
export function PeerPointer({ed,peer}:{ed:Editor;peer:Cursor}){
  const ref=useRef<HTMLDivElement>(null);
  const position=useRef<Position>({x:peer.x,y:peer.y});
  const glide=useRef<CursorGlide>();
  if(!glide.current) glide.current=new CursorGlide(position.current);
  const paint=useCallback(()=>{
    const el=ref.current;
    const [z,,,,tx,ty]=ed.view.transform;
    const x=tx+position.current.x*z, y=ty+position.current.y*z;
    const {width,height}=ed.canvas;
    const outside=x<0||x>width||y<0||y>height;
    const left=outside?Math.max(12,Math.min(width-28,x)):x;
    const top=outside?Math.max(12,Math.min(height-28,y)):y;
    el.style.transform="translate3d("+(left-3)+"px,"+(top-3)+"px,0)";
    el.dataset.edge=outside?"yes":"no";
    el.style.setProperty("--direction",outside?(Math.atan2(y-top,x-left)*180/Math.PI+135)+"deg":"0deg");
    el.dataset.side=left>width-170?"left":"right";
    el.dataset.above=top>height-55?"yes":"no";
  },[ed]);
  useLayoutEffect(paint);
  useLayoutEffect(()=>{
    const el=ref.current;
    const now=performance.now();
    const age=now-(peer.receivedAt??now);
    const motion=glide.current;
    motion.retarget({x:peer.x,y:peer.y},now,matchMedia("(prefers-reduced-motion: reduce)").matches,peer.glideMs,ed.canvas.getZoom());
    let frame=0;
    function step(time:number){
      position.current=motion.sample(time);
      paint();
      if(motion.moving(time)) frame=requestAnimationFrame(step);
    }
    step(now);
    el.style.opacity=age<5000?"1":"0";
    const timer=window.setTimeout(()=>{el.style.opacity="0";},Math.max(0,5000-age));
    return ()=>{cancelAnimationFrame(frame);clearTimeout(timer);};
  },[peer,paint,ed]);
  const color=peerColor(peer.client);
  return <div ref={ref} className="peer-pointer" style={{color}} aria-hidden="true">
    <MousePointer2 fill="currentColor" stroke="white" size={21}/>
    <span style={{background:color}}>{peer.author}{peer.typing?" · typing…":""}</span>
  </div>;
}
