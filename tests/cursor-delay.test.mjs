import {test} from "node:test";
import assert from "node:assert/strict";
import {Observable} from "fabric";
import {Session} from "../src/features/rooms/lib/session.ts";
import {trackActivity} from "../src/features/rooms/lib/track-activity.ts";
import {CursorGlide} from "../src/features/rooms/lib/cursor-motion.ts";

for(const editors of [3,4,5]) test("slow round trips with "+editors+" active editors",async t=>{
  let now=0;
  t.mock.timers.enable({apis:["setTimeout"]});
  t.mock.method(performance,"now",()=>now);
  globalThis.window=Object.assign(new EventTarget(),{setTimeout});
  globalThis.document=Object.assign(new EventTarget(),{hidden:false});

  const peers=Array.from({length:editors},(_,i)=>{
    const live=new Session("id","token",()=>{});
    live.state={editors,role:"editor"};
    const canvas=Object.assign(new Observable(),{upperCanvasEl:new EventTarget()});
    const ed={canvas,selected:[],view:{scale:1,scene:{left:0,top:0,width:600,height:300}}};
    t.after(trackActivity(ed,live));
    return {live,canvas,speed:.3+i*.05,glides:new Map(),count:0};
  });
  t.after(()=>{delete globalThis.document;delete globalThis.window;});
  const previous=new Map();
  t.mock.method(globalThis,"fetch",(_,options)=>new Promise(resolve=>{
    const event=JSON.parse(options.body);
    const sender=peers.find(p=>p.live.client===event.client);
    sender.count++;
    // Model equal upload and download delays. The stream event and POST
    // acknowledgement reach their respective clients at the same time.
    const rtt=editors===4?[250,230,265,240,270,245][sender.count%6]:250;
    setTimeout(()=>{
      for(const peer of peers){
        if(peer===sender) continue;
        peer.live.receive({...event,type:"cursor"});
        if(event.x===null) continue;
        const glide=peer.glides.get(sender)??new CursorGlide(event);
        glide.retarget(event,now,false,event.glideMs);
        peer.glides.set(sender,glide);
      }
      resolve();
    },rtt);
  }));
  const delays=[],steps=[];
  for(now=0;now<=7200;now+=5){
    if(now<=6000 && now%10===0){
      for(const p of peers) p.canvas.fire("mouse:move",{scenePoint:{x:now*p.speed,y:20}});
    }
    t.mock.timers.tick(now?5:0);
    await new Promise(resolve=>setImmediate(resolve));
    // For constant motion, position error / speed gives visible lag in ms.
    // Compare consecutive frames after warmup, including packet boundaries.
    if(now>=2000 && now<=6000 && now%20===0){
      for(const peer of peers) for(const [sender,g] of peer.glides){
        const x=g.sample(now).x;
        delays.push(now-x/sender.speed);
        if(previous.has(g)) steps.push((x-previous.get(g))/(20*sender.speed));
        previous.set(g,x);
      }
    }
  }
  for(const p of peers){
    assert.equal(p.count,26);
    assert.equal(p.glides.size,editors-1);
    for(const [sender,g] of p.glides) assert.equal(g.sample(now).x,6000*sender.speed);
  }
  const avg=a=>a.reduce((s,v)=>s+v,0)/a.length;
  assert.ok(avg(delays)<400);
  assert.ok(Math.max(...delays)<425);
  assert.ok(Math.min(...steps)>0);
  const speedError=Math.sqrt(avg(steps.map(s=>(s-1)**2)));
  assert.ok(speedError<(editors===4 ? .2 : .08));
});


