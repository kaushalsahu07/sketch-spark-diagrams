import type {Editor} from "../../editor/lib/editor";
import type {Session,Activity} from "./session";
import {movementPreview} from "./activity";
import {cursorInterval,distance,MotionSpeed,type Position} from "./cursor-motion";

// One trailing update per interval. Build previews at send time, never on
// each pointer event. Selection and gesture boundaries bypass the interval.
export function trackActivity(ed:Editor,live:Session){
  const canvas=ed.canvas;
  const speed=new MotionSpeed();
  let point:Position, sent:Position;
  let sentAt=-Infinity, due=Infinity, timer:number;
  let paused=document.hidden, transforming=false, trail:number[][]=[];
  let last="", lastView="";
  let previousMove=-Infinity;
  let settleTimer:number, freeMove=false, gliding=false;
  function endMotion(){
    clearTimeout(settleTimer);
    previousMove=-Infinity;
    freeMove=false;
  }
  const viewport=():Activity["view"]=>{
    const {left,top,width,height}=ed.view.scene;
    return [left+width/2,top+height/2,ed.view.scale];
  };
  function cancel(){
    clearTimeout(timer);
    due=Infinity;
  }
  function send(){
    cancel();
    if(paused||document.hidden||live.editors<2||live.error) return;
    const selected=ed.selected.map(o=>o.nodeId).filter(Boolean);
    let preview:unknown[]=[];
    if(ed.shapePreview) preview=[ed.shapePreview.toObject()];
    else if(trail.length>1){
      const xs=trail.map(p=>p[0]),ys=trail.map(p=>p[1]);
      preview=[{type:"path",path:trail.map(([x,y],i)=>[i?"L":"M",x,y]),stroke:ed.paint,
        strokeWidth:ed.weight,fill:"transparent",left:Math.min(...xs)-ed.weight/2,top:Math.min(...ys)-ed.weight/2}];
    }else if(transforming && selected.length){
      preview=movementPreview(ed.items,new Set(selected));
    }
    if(preview.length>200 || preview.length && new TextEncoder().encode(JSON.stringify(preview)).length>75000) preview=[];
    const view=viewport();
    const glideMs=freeMove && point && !transforming && !preview.length && !ed.shapePreview && !trail.length
      ? cursorInterval(live.editors,false,speed.value) : 0;
    const activity:Activity={x:point?.x??null,y:point?.y??null,selected,preview,view,typing:ed.editing};
    const key=JSON.stringify([activity.x,activity.y,selected,view,activity.typing,live.author]);
    if(!preview.length && last===key && !(gliding && !glideMs)) return;
    if(glideMs || (gliding && !preview.length)) activity.glideMs=glideMs;
    gliding=!!glideMs;
    last=preview.length?"preview":key;
    lastView=view.join();
    sent=point;
    sentAt=performance.now();
    live.cursor(activity);
  }
  function schedule(immediate=false){
    if(paused||document.hidden||live.editors<2||live.error) return;
    const now=performance.now();
    const dragging=transforming||!!ed.shapePreview||trail.length>0;
    const delta=sent&&point?distance(sent,point,ed.view.scale):Infinity;
    const elapsed=now-sentAt;
    if(!immediate && !dragging && delta<3 && lastView===viewport().join() && (delta===0||elapsed<5000)) return;
    const next=immediate?now:Math.max(now,sentAt+cursorInterval(live.editors,dragging,speed.value));
    if(next>=due) return;
    cancel();
    due=next;
    timer=window.setTimeout(send,next-now);
  }
  const urgent=()=>{endMotion();schedule(true);};
  const transform=()=>{endMotion();transforming=true;schedule();};
  const finish=()=>{
    if(!transforming && !trail.length && last!=="preview" && !ed.shapePreview) return;
    transforming=false;trail=[];urgent();
  };
  const hide=()=>{point=undefined;urgent();};
  const pause=()=>{
    paused=true;
    endMotion();gliding=false;
    cancel();
    point=sent=undefined;
    transforming=false;trail=[];
    if(last) live.cursor({x:null,y:null,selected:[],preview:[]});
    last="";
  };
  const visibility=()=>{
    if(document.hidden) pause();
    else if(paused){paused=false;urgent();}
  };
  const moveHandle=(e:PointerEvent)=>{
    if(e.buttons && ed.single?.connection){
      point=canvas.getScenePoint(e);
      transform();
    }
  };
  const off=[
    canvas.on("mouse:down",endMotion),
    canvas.on("selection:created",urgent),canvas.on("selection:updated",urgent),
    canvas.on("selection:cleared",urgent),canvas.on("text:editing:entered",urgent),
    canvas.on("text:editing:exited",urgent),canvas.on("object:moving",transform),
    canvas.on("object:scaling",transform),canvas.on("object:rotating",transform),
    canvas.on("object:skewing",transform),canvas.on("mouse:up",finish),
    canvas.on("after:render",()=>{
      if(!live.following && lastView!==viewport().join()) schedule();
    }),
    canvas.on("mouse:move",e=>{
      point=e.scenePoint;
      const pressed=e.e && ("buttons" in e.e?e.e.buttons:e.e.touches.length);
      if(!paused && !pressed && !transforming && !ed.busy && !ed.shapePreview){
        // Finish a burst once, even if the last position is below the
        // distance threshold. A single move needs just one exact sample.
        const now=performance.now();
        const continuous=now-previousMove<60;
        if(continuous && gliding) live.refreshQueuedPointer(point.x,point.y);
        previousMove=now;
        const moved=!sent || distance(sent,point,ed.view.scale)>=3;
        if(moved||gliding){
          freeMove=continuous;
          clearTimeout(settleTimer);
          settleTimer=window.setTimeout(()=>{
            endMotion();
            if(gliding && !transforming && !ed.busy && !ed.shapePreview) send();
          },60);
        }
      }
      speed.observe(point,ed.view.scale,performance.now());
      if(ed.busy && ed.tool==="draw"){
        if(trail.length>=500) trail=trail.filter((_,i)=>i%2===0);
        trail.push([point.x,point.y]);
      }
      schedule();
    })
  ];
  const surface=canvas.upperCanvasEl;
  surface.addEventListener("pointerleave",hide);
  document.addEventListener("visibilitychange",visibility);
  document.addEventListener("freeze",pause);
  document.addEventListener("resume",visibility);
  window.addEventListener("pointermove",moveHandle);
  window.addEventListener("pointerup",finish);
  window.addEventListener("pointercancel",finish);
  window.addEventListener("blur",hide);
  urgent();
  return ()=>{
    cancel();
    endMotion();
    off.forEach(fn=>fn());
    surface.removeEventListener("pointerleave",hide);
    document.removeEventListener("visibilitychange",visibility);
    document.removeEventListener("freeze",pause);
    document.removeEventListener("resume",visibility);
    window.removeEventListener("pointermove",moveHandle);
    window.removeEventListener("pointerup",finish);
    window.removeEventListener("pointercancel",finish);
    window.removeEventListener("blur",hide);
  };
}
