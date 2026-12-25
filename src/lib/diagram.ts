import type {FabricObject, XY} from "fabric";
import type {Bounds} from "./geometry.ts";

// A diagram consists of nodes, their attached connectors and owned labels.
// Follow both ends so replacing a diagram cannot strand an external connector.
export function connectedDiagram(items:FabricObject[],selection:FabricObject[]) {
  const byId=new Map(items.filter(o=>o.nodeId).map(o=>[o.nodeId,o]));
  const adjacent=new Map<FabricObject,FabricObject[]>();
  function connect(a:FabricObject,id?:string){
    const b=id && byId.get(id);
    if(!b) return;
    for(const [from,to] of [[a,b],[b,a]]){
      if(!adjacent.has(from)) adjacent.set(from,[]);
      adjacent.get(from)!.push(to);
    }
  }
  for(const o of items){
    connect(o,o.labelFor);
    connect(o,o.connection?.start.id);
    connect(o,o.connection?.end.id);
  }
  const included=new Set(selection);
  for(const o of included) for(const neighbor of adjacent.get(o)??[]) included.add(neighbor);
  return items.filter(o=>included.has(o));
}

// Sweep the four axes away from the preferred center. Each existing object's
// padded bounds define an interval in which the new diagram cannot be centered.
export function freeCenter(preferred:XY,size:Pick<Bounds,"width"|"height">,items:Bounds[],gap=40){
  const boxes=items.map(b=>({
    x:b.left+b.width/2,y:b.top+b.height/2,
    width:(b.width+size.width)/2+gap,height:(b.height+size.height)/2+gap,
  }));
  function distance(horizontal:boolean,sign:number){
    const ranges=boxes.filter(b=>horizontal?Math.abs(b.y-preferred.y)<b.height:Math.abs(b.x-preferred.x)<b.width)
      .map(b=>{
        const center=sign*(horizontal?b.x-preferred.x:b.y-preferred.y);
        const radius=horizontal?b.width:b.height;
        return [center-radius,center+radius];
      }).sort((a,b)=>a[0]-b[0]);
    let offset=0;
    for(const [start,end] of ranges){
      if(start>=offset) break;
      offset=Math.max(offset,end);
    }
    return offset*sign;
  }
  const candidates=[{x:distance(true,1),y:0},{x:0,y:distance(false,1)},
    {x:distance(true,-1),y:0},{x:0,y:distance(false,-1)}];
  const nearest=candidates.sort((a,b)=>Math.hypot(a.x,a.y)-Math.hypot(b.x,b.y))[0];
  return {x:preferred.x+nearest.x,y:preferred.y+nearest.y};
}
