import { Observable } from "fabric";
import { boardHistory } from "../src/features/editor/lib/history.ts";

// Real Fabric shapes, no browser paint. Compare medians on the same machine.
globalThis.window=new EventTarget();
class Board extends Observable {
  objects=[];
  getObjects(){return this.objects.slice();}
  getActiveObjects(){return [];}
  add(...items){this.objects.push(...items);}
  remove(...items){const removed=new Set(items);this.objects=this.objects.filter(x=>!removed.has(x));}
  insertAt(i,...items){this.objects.splice(i,0,...items);}
  moveObjectTo(obj,i){this.remove(obj);this.insertAt(i,obj);}
  discardActiveObject(){}
  requestRenderAll(){}
  toJSON(){return {objects:this.objects.map(o=>o.toObject())};}
}
const rect=i=>({nodeId:"n"+i,type:"rect",left:10*i,top:10,width:8,height:8});
for(const count of [100,500,1500]){
  const canvas=new Board();
  const initial=JSON.stringify({objects:Array.from({length:count},(_,i)=>rect(i))});
  const history=boardHistory(canvas,msg=>{throw Error(msg);},()=>{},{initial,live:true,save:async()=>{}});
  const sample=(n,task)=>{
    const values=Array.from({length:n},(_,i)=>{
      const start=performance.now();
      task(i);
      return performance.now()-start;
    });
    return values.sort((a,b)=>a-b)[Math.floor(n/2)].toFixed(2);
  };
  const local=sample(20,()=>{canvas.objects[0].left++;history.commit();});
  await history.flush();
  const remote=sample(9,i=>history.remote({put:[{...rect(1),top:21+i}],remove:[]}));
  console.log({count,localMs:local,remoteMs:remote,historyBytes:history.historyBytes});
  history.dispose();
}
