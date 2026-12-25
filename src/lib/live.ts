type Shape = { nodeId:string };
export type Drawing = { objects:Shape[] };
export type Change = { put:Shape[]; remove:string[]; order?:string[] };

const ids = (drawing:Drawing) => drawing.objects.map(o=>o.nodeId);
const index = (drawing:Drawing) => new Map(drawing.objects.map(o=>[o.nodeId,o]));

export function difference(before:Drawing, after:Drawing):Change {
  const old=index(before), next=index(after);
  const remove=ids(before).filter(id=>!next.has(id));
  const put=after.objects.filter(o=>JSON.stringify(old.get(o.nodeId))!==JSON.stringify(o));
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
