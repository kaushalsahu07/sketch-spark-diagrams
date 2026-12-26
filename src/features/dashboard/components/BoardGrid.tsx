import {useEffect,useRef,useState,type ReactNode} from "react";

const pageSize=24;
export function BoardGrid<T>({items,render,filter}:{filter:string;items:T[];render:(item:T)=>ReactNode}){
  const [page,setPage]=useState(0);
  const grid=useRef<HTMLDivElement>(null);
  useEffect(()=>setPage(0),[filter]);
  function go(index:number){
    setPage(index);
    grid.current?.scrollIntoView({block:"start"});
  }
  const pages=Math.ceil(items.length/pageSize);
  const active=Math.max(0,Math.min(page,pages-1));
  return <>
    <div ref={grid} className="board-grid scroll-mt-20">{items.slice(active*pageSize,(active+1)*pageSize).map(render)}</div>
    {pages>1 && <div role="navigation" aria-label="Board pages" className="flex items-center justify-center gap-4 py-5">
      <button className="project-btn" disabled={!active} onClick={()=>go(active-1)}>Previous</button>
      <span aria-live="polite">{active+1} / {pages}</span>
      <button className="project-btn" disabled={active+1>=pages} onClick={()=>go(active+1)}>Next</button>
    </div>}
  </>;
}
