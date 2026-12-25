import { Point, type XY } from "fabric";

export type Box = { left:number; top:number; right:number; bottom:number };

export function inside(p: XY, b: Box) {
  return p.x>b.left && p.x<b.right && p.y>b.top && p.y<b.bottom;
}

// Clip the segment against the open rectangle. Travel along a padded edge is safe.
export function crosses(a: XY, b: XY, box: Box) {
  if (Math.max(a.x,b.x)<=box.left || Math.min(a.x,b.x)>=box.right ||
      Math.max(a.y,b.y)<=box.top || Math.min(a.y,b.y)>=box.bottom) return false;
  if (a.x===b.x || a.y===b.y) return true;
  const x1=(box.left-a.x)/(b.x-a.x), x2=(box.right-a.x)/(b.x-a.x);
  const y1=(box.top-a.y)/(b.y-a.y), y2=(box.bottom-a.y)/(b.y-a.y);
  return Math.max(Math.min(x1,x2),Math.min(y1,y2),0)<Math.min(Math.max(x1,x2),Math.max(y1,y2),1);
}

export function clear(points:Point[], boxes:Box[]) {
  return !boxes.some(box=>points.some((p,i)=>i>0 && crosses(points[i-1],p,box)));
}

export function safeBend(p:Point, boxes:Box[]) {
  const hits=boxes.filter(b=>inside(p,b));
  if (!hits.length) return p;
  // Walk out of overlapping shapes in each direction and choose the nearest exit.
  const exits = [new Point(p),new Point(p),new Point(p),new Point(p)];
  for (const [i,exit] of exits.entries()) {
    let box: Box | undefined;
    while ((box=boxes.find(b=>inside(exit,b)))) {
      if (i<2) exit.x=i===0?box.left:box.right;
      else exit.y=i===2?box.top:box.bottom;
    }
  }
  return exits.reduce((a,b)=>a.distanceFrom(p)<=b.distanceFrom(p)?a:b);
}

export function compact(points:Point[]) {
  const result:Point[]=[];
  for (const p of points) {
    const a=result.at(-2), b=result.at(-1);
    if (b?.eq(p)) continue;
    if (a && b && ((a.x===b.x && b.x===p.x && (b.y-a.y)*(p.y-b.y)>=0) ||
              (a.y===b.y && b.y===p.y && (b.x-a.x)*(p.x-b.x)>=0))) result.pop();
    result.push(p);
  }
  return result;
}

export function halfway(points:Point[]) {
  let remaining=points.reduce((length,p,i)=>length+(i?p.distanceFrom(points[i-1]):0),0)/2;
  for(let i=1;i<points.length;i++) {
    const a=points[i-1], distance=a.distanceFrom(points[i]);
    if (distance && remaining<=distance) return a.lerp(points[i],remaining/distance);
    remaining-=distance;
  }
  return points[0];
}

// A* on obstacle edges, with a cost for turning to avoid unnecessary zigzags.
// Only materialize visited intersections. Bound the search on very dense boards.
export function detour(start:Point,end:Point,boxes:Box[]) {
  const axis=(values:number[])=>[...new Set(values)].sort((a,b)=>a-b);
  const xs=axis([start.x,end.x,...boxes.flatMap(b=>[b.left,b.right])]);
  const ys=axis([start.y,end.y,...boxes.flatMap(b=>[b.top,b.bottom])]);
  type Step={x:number;y:number;point:Point;cost:number;score:number;dir:number;prev?:Step};
  const queue:Step[]=[];
  const best=new Map<number,number>();
  function enqueue(x:number,y:number,dir:number,prev?:Step) {
    if (x<0 || x>=xs.length || y<0 || y>=ys.length) return;
    const point=new Point(xs[x],ys[y]);
    const cost=prev ? prev.cost+prev.point.distanceFrom(point)+(prev.dir && dir!==prev.dir?24:0) : 0;
    const key=(y*xs.length+x)*3+dir;
    if (cost >= (best.get(key) ?? Infinity)) return;
    if (prev && boxes.some(b=>crosses(prev.point,point,b))) return;
    best.set(key,cost);
    const score=cost+Math.abs(point.x-end.x)+Math.abs(point.y-end.y);
    let lo=0,hi=queue.length;
    while(lo<hi) {
      const mid=(lo+hi)>>>1;
      if (queue[mid].score>=score) lo=mid+1;
      else hi=mid;
    }
    queue.splice(lo,0,{x,y,point,cost,score,dir,prev});
  }
  enqueue(xs.indexOf(start.x),ys.indexOf(start.y),0);
  for(let i=0;queue.length && i<3000;i++) {
    const step=queue.pop()!;
    if (step.point.eq(end)) {
      const path:Point[]=[];
      for(let s:Step|undefined=step;s;s=s.prev) path.push(s.point);
      return compact(path.reverse());
    }
    const {x,y}=step;
    enqueue(x-1,y,1,step); enqueue(x+1,y,1,step);
    enqueue(x,y-1,2,step); enqueue(x,y+1,2,step);
  }
  // Try the outer lanes if the search budget was exhausted.
  const lanes=[
    ...[ys[0],ys[ys.length-1]].map(y=>[start,new Point(start.x,y),new Point(end.x,y),end]),
    ...[xs[0],xs[xs.length-1]].map(x=>[start,new Point(x,start.y),new Point(x,end.y),end]),
  ];
  return lanes.find(path=>clear(path,boxes)) ?? [start,end];
}
