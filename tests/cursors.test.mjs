import {test} from "node:test";
import assert from "node:assert/strict";
import {Observable} from "fabric";
import {cursorInterval,interpolate,peerColor,MotionSpeed,CursorGlide} from "../src/features/rooms/lib/cursor-motion.ts";
import {trackActivity} from "../src/features/rooms/lib/track-activity.ts";
import {Session} from "../src/features/rooms/lib/session.ts";

test("cursor timing adapts to movement, room size and editing activity",()=>{
  assert.equal(cursorInterval(1,true,1000),Infinity);
  assert.equal(cursorInterval(2,false,50),150);
  assert.equal(cursorInterval(3,false,800),120);
  assert.equal(cursorInterval(4,true,50),167);
  assert.equal(cursorInterval(8,true,900),334);
  assert.ok(cursorInterval(12,false,50)>cursorInterval(2,false,50));
});

test("a pointer event just after a network flush cannot cause a false speed spike",()=>{
  const speed=new MotionSpeed();
  for(let i=0;i<20;i++) speed.observe({x:i*4,y:0},1,i*16);
  assert.ok(speed.value<300);
  speed.observe({x:80,y:0},1,305);
  assert.ok(speed.value<300);
  speed.observe({x:160,y:0},1,360);
  assert.ok(speed.value>650);
  speed.observe({x:170,y:0},1,1000);
  assert.equal(speed.value,0);
});

test("animation follows board coordinates and stops exactly at the latest sample",()=>{
  const start={x:40,y:-50},end={x:-40,y:50};
  assert.deepEqual(interpolate(start,end,-1),start);
  assert.deepEqual(interpolate(start,end,.5),{x:0,y:0});
  assert.deepEqual(interpolate(start,end,1.2),end);
  assert.equal(peerColor("peer-one"),peerColor("peer-one"));
  assert.notEqual(peerColor("peer-one"),peerColor("peer-two"));
});

test("pointer keeps moving between samples and carries speed through small timing variations",()=>{
  const glide=new CursorGlide({x:0,y:0});
  let previous=0;
  for(const time of [100,202,299,407,508]){
    const before=glide.sample(time);
    glide.retarget({x:time,y:0},time);
    assert.deepEqual(glide.sample(time),before);
    for(let dt=8;dt<=96;dt+=8){
      const {x}=glide.sample(time+dt);
      assert.ok(x>previous && x<time);
      previous=x;
    }
  }
  assert.equal(glide.moving(700),false);
  assert.equal(glide.sample(700).x,508);
});

test("pointer turns without overshooting, resumes after idle and respects reduced motion",()=>{
  const glide=new CursorGlide({x:0,y:0});
  glide.retarget({x:120,y:30},100);
  const turn=glide.sample(180);
  glide.retarget({x:-5,y:0},180);
  assert.deepEqual(glide.sample(180),turn);
  for(let t=181;t<400;t++){
    const next=glide.sample(t);
    assert.ok(next.x>=-5 && next.x<=turn.x && next.y>=0 && next.y<=turn.y);
  }
  glide.retarget({x:200,y:0},3000);
  assert.ok(glide.sample(3060).x<200);
  glide.retarget({x:50,y:50},3070,true);
  assert.deepEqual(glide.sample(3070),{x:50,y:50});
  assert.equal(glide.moving(3070),false);
});

function setup(t){
  const events=[];
  let now=0;
  t.mock.timers.enable({apis:["setTimeout"]});
  t.mock.method(performance,"now",()=>now);
  globalThis.window=Object.assign(new EventTarget(),{setTimeout});
  globalThis.document=Object.assign(new EventTarget(),{hidden:false});
  const canvas=Object.assign(new Observable(),{upperCanvasEl:new EventTarget()});
  const live={editors:2,cursor:event=>events.push(event),refreshQueuedPointer(){}};
  const ed={canvas,selected:[],editing:false,view:{scale:2,scene:{left:0,top:0,width:600,height:300}}};
  const stop=trackActivity(ed,live);
  t.after(()=>{stop();delete globalThis.document;delete globalThis.window;});
  const tick=ms=>{now+=ms;t.mock.timers.tick(ms);};
  const move=x=>canvas.fire("mouse:move",{scenePoint:{x,y:20}});
  tick(0);
  events.length=0;
  return {events,ed,live,tick,move,stop};
}

test("sends only the latest position, filters sub-threshold movement and stays idle",t=>{
  const {events,tick,move}=setup(t);
  move(10);move(20);move(30);
  tick(400);
  assert.deepEqual(events.map(e=>e.x),[30]);
  move(31);
  tick(400);
  assert.equal(events.length,1);
  move(32);
  tick(400);
  assert.deepEqual(events.map(e=>e.x),[30,32]);
  tick(30000);
  assert.equal(events.length,2);
});

test("hidden tabs cancel pending updates, clear once and resume on visibility",t=>{
  const {events,tick,move,live,stop}=setup(t);
  move(31);
  document.hidden=true;
  document.dispatchEvent(new Event("visibilitychange"));
  move(65);
  tick(2000);
  assert.deepEqual(events,[{x:null,y:null,preview:[],selected:[]}]);
  document.hidden=false;
  document.dispatchEvent(new Event("visibilitychange"));
  tick(0);
  assert.ok(events[1].view);
  move(58);
  live.editors=1;
  tick(500);
  stop();
  live.editors=2;
  move(99);
  tick(500);
  assert.equal(events.length,2);
});

test("selection, typing and final drag state flush together ahead of slow motion",t=>{
  const {ed,events,move,tick}=setup(t);
  move(12);
  ed.selected=[{nodeId:"a"}];
  ed.editing=true;
  ed.canvas.fire("selection:created");
  ed.canvas.fire("text:editing:entered");
  tick(0);
  assert.equal(events.length,1);
  assert.equal(events[0].typing,true);
  assert.deepEqual(events[0].selected,["a"]);
  ed.editing=false;
  ed.shapePreview={toObject:()=>({type:"rect",width:10,height:20})};
  move(30);
  tick(170);
  assert.equal(events[1].preview.length,1);
  assert.equal(events[1].glideMs,undefined);
  ed.shapePreview=undefined;
  ed.canvas.fire("mouse:up");
  tick(0);
  assert.deepEqual(events[2].preview,[]);
});

test("slow connections keep one request in flight and discard obsolete cursor samples",async t=>{
  const requests=[];
  const session=new Session("id","token",()=>{});
  session.state={online:2,editors:1,role:"editor"};
  t.mock.method(globalThis,"fetch",(_,options)=>new Promise(resolve=>requests.push({resolve,x:JSON.parse(options.body).x})));
  const send=x=>session.cursor({x,y:3,selected:[],preview:[]});
  send(1);
  assert.equal(requests.length,0);
  session.state.editors=2;
  send(2);send(3);send(4);
  session.refreshQueuedPointer(99,3);
  assert.equal(requests.length,1);
  requests[0].resolve();
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(requests.map(r=>r.x),[2,4]);
  requests[1].resolve();
});

test("longer forecasts are zoom bounded and reset on turns and previews",()=>{
  const glide=new CursorGlide({x:0,y:0});
  glide.retarget({x:100,y:0},250,false,150,2);
  glide.retarget({x:200,y:0},500,false,150,2);
  const ahead=glide.sample(750).x;
  assert.ok(ahead>210 && ahead<=236);
  glide.retarget({x:200,y:100},750,false,150,2);
  assert.ok(glide.sample(1200).y<=110);
  glide.retarget({x:200,y:200},1200,false,undefined,2);
  assert.deepEqual(glide.sample(1800),{x:200,y:200});
});

test("steady movement uses fewer samples and settles exactly once",t=>{
  const {events,move,tick}=setup(t);
  for(let i=1;i<=60;i++){move(i*2);tick(15);}
  assert.equal(events.filter(e=>e.glideMs===150).length,6);
  tick(65);
  assert.equal(events.at(-1).x,120);
  assert.equal(events.at(-1).glideMs,0);
  const count=events.length;
  tick(3000);
  assert.equal(events.length,count);
});

test("prediction is bounded at zoom and returns to the confirmed point even if the stop is lost",()=>{
  const glide=new CursorGlide({x:0,y:0});
  glide.retarget({x:30,y:0},150,false,150,2);
  const projected=glide.sample(330);
  assert.ok(projected.x>30 && projected.x<=40);
  assert.deepEqual(glide.sample(800),{x:30,y:0});
  assert.equal(glide.moving(800),false);
});

test("sparse movement cannot bypass the throttle through the settle timer",t=>{
  const {events,move,tick}=setup(t);
  for(let i=1;i<=10;i++){move(i*5);tick(75);}
  assert.equal(events.length,5);
  assert.equal(events.at(-1).x,50);
});

test("small initial movements count toward continuous motion without extra sends",t=>{
  const {events,move,tick}=setup(t);
  move(30);tick(150);tick(450);
  move(31);tick(15);
  move(32);tick(1);
  assert.equal(events.length,2);
  assert.equal(events[1].glideMs,150);
});

test("late and missing updates do not reverse or freeze a continuing pointer",()=>{
  const glide=new CursorGlide({x:0,y:0});
  let last=0;
  for(const [time,x,gap] of [[150,30,260],[410,60,415],[825,120,125],[950,150,280]]){
    glide.retarget({x,y:0},time,false,150);
    for(let dt=1;dt<gap;dt++){
      const current=glide.sample(time+dt).x;
      assert.ok(current>last && current<=x+20);
      last=current;
    }
  }
  glide.retarget({x:160,y:0},1230,false,0);
  assert.deepEqual(glide.sample(1400),{x:160,y:0});
  assert.equal(glide.moving(1400),false);
});
