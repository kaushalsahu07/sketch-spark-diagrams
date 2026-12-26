import type { Change } from "../../../shared/collaboration/live.ts";

export type Row={nodeId:string;json:string};
export type Step={put:Row[];remove:string[];order?:string[]};

export function serialize(rows:Row[]){
  return '{"objects":['+rows.map(row=>row.json).join(",")+']}';
}

// Keep only the values needed to reverse the edit. Store z-order only when
// appending restored objects would not reproduce the original stack.
export function inverse(before:Row[],after:Row[]):Step{
  const old=new Set(before.map(row=>row.nodeId));
  const current=new Map(after.map(row=>[row.nodeId,row.json]));
  const put=before.filter(row=>current.get(row.nodeId)!==row.json);
  const remove=after.filter(row=>!old.has(row.nodeId)).map(row=>row.nodeId);
  const natural=after.filter(row=>old.has(row.nodeId)).concat(put.filter(row=>!current.has(row.nodeId)));
  return natural.some((row,i)=>row.nodeId!==before[i].nodeId)
    ? {put,remove,order:before.map(row=>row.nodeId)} : {put,remove};
}

const sizes=new WeakMap<Step,number>();
export function payloadBytes(step:Step){
  const cached=sizes.get(step);
  if(cached!==undefined) return cached;
  const bytes=new TextEncoder().encode(serialize(step.put)).length+JSON.stringify([step.remove,step.order]).length;
  sizes.set(step,bytes);
  return bytes;
}

export function pushStep(stack:Step[],step:Step){
  stack.push(step);
  let size=0;
  for(let i=stack.length-1;i>=0;i--){
    size+=payloadBytes(stack[i]);
    if(stack.length-i>50 || size>16000000 && i<stack.length-1){
      stack.splice(0,i+1);
      break;
    }
  }
}

// A remote change owns its targets in every older state. Other parts of
// the same local edit remain undoable, even across a collaborator's deletion.
export function protectPeerEdits(stack:Step[],change:Change){
  const removed=new Set(change.remove);
  const touched=new Set([...removed,...change.put.map(o=>o.nodeId)]);
  for(let i=stack.length-1;i>=0;i--){
    const step=stack[i];
    const count=step.put.length+step.remove.length+(step.order?.length??0);
    step.put=step.put.filter(row=>!touched.has(row.nodeId));
    step.remove=step.remove.filter(id=>!touched.has(id));
    if(change.order?.length) delete step.order;
    else if(step.order && change.remove.length) step.order=step.order.filter(id=>!removed.has(id));
    if(count!==step.put.length+step.remove.length+(step.order?.length??0)) sizes.delete(step);
    if(!step.put.length && !step.remove.length && !step.order?.length) stack.splice(i,1);
  }
}
