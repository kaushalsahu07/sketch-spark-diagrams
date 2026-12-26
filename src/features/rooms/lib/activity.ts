import { ActiveSelection, util, type FabricObject } from "fabric";

// Fabric stores children of an active selection in group coordinates.
// Serialize just the moving objects and labels in scene coordinates.
export function movementPreview(items:FabricObject[],ids:Set<string>){
  if(ids.size>200) return [];
  const moving=items.filter(obj=>ids.has(obj.nodeId)||ids.has(obj.labelFor));
  if(moving.length>200) return [];
  return moving.map(obj=>{
    if(!(obj.group instanceof ActiveSelection)) return obj.toObject();
    const saved=util.saveObjectTransform(obj);
    try{
      util.addTransformToObject(obj,obj.group.calcOwnMatrix());
      return obj.toObject();
    }finally{obj.set(saved);}
  });
}
