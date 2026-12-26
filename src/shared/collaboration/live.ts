type Shape = { nodeId:string };
export type Drawing = { objects:Shape[] };
export type Change = { put:Shape[]; remove:string[]; order?:string[] };

const ids = (drawing:Drawing) => drawing.objects.map(o=>o.nodeId);
const index = (drawing:Drawing) => new Map(drawing.objects.map(o=>[o.nodeId,o]));

export function difference(before:Drawing, after:Drawing):Change {
  const old=index(before), next=index(after);
  const remove=ids(before).filter(id=>!next.has(id));
  const put=after.objects.filter(o=>old.get(o.nodeId)!==o && JSON.stringify(old.get(o.nodeId))!==JSON.stringify(o));
  // Appending a new shape must not reorder concurrent additions.
  const order=ids(after);
  const natural=[...ids(before).filter(id=>next.has(id)),...order.filter(id=>!old.has(id))];
  return order.some((id,i)=>id!==natural[i]) ? {put,remove,order} : {put,remove};
}

export function merge(base:Drawing,{put,remove,order}:Change):Drawing {
  const map=index(base);
  for(const id of remove) map.delete(id);
  for(const obj of put) map.set(obj.nodeId,obj);
  const objects:Shape[]=[];
  for(const id of order||[]) {
    const item=map.get(id);
    if(item) {objects.push(item);map.delete(id);}
  }
  return {objects:[...objects,...map.values()]};
}

// Apply a local edit only if its targets still match the editor's snapshot.
// An identical result can be a successful write whose response was lost.
export function rebaseChange(base:Drawing,current:Drawing,change:Change):Change {
  if(base===current) return change;
  const before=index(base), after=index(current);
  const desired=index(merge(base,change));
  const conflict=()=>{throw Error("Another editor changed this selection. Save a local copy and reopen the room.");};
  for(const id of [...change.remove,...change.put.map(o=>o.nodeId)]){
    const actual=JSON.stringify(after.get(id));
    if(actual!==JSON.stringify(before.get(id)) && actual!==JSON.stringify(desired.get(id))) conflict();
  }
  if(change.order && JSON.stringify(ids(base))!==JSON.stringify(ids(current)) &&
    JSON.stringify(change.order)!==JSON.stringify(ids(current))) conflict();
  return difference(current,merge(current,change));
}
