import {useState} from "react";
import {FabricText,type FabricObject} from "fabric";
import {ArrowDown,ArrowUp,Eye,EyeOff,Lock,Unlock,LocateFixed,Pencil,X} from "lucide-react";
import {Action} from "./Toolbar";
import type {Editor} from "../lib/editor";

export function Layers({ed}:{ed:Editor}){
  const [query,setQuery]=useState("");
  const [editing,edit]=useState<string>();
  const [limit,setLimit]=useState(80);
  const items=ed.items;
  const labels=new Map(items.filter(o=>o.labelFor).map(o=>[o.labelFor,o]));
  const layers=items.filter(o=>!o.labelFor);
  const selected=new Set(ed.selected);
  const rows=layers.map((o,index)=>{
    const label=labels.get(o.nodeId);
    const text=o instanceof FabricText?o.text:label instanceof FabricText?label.text:"";
    const kind=o.connection?"Connector":o.type==="rect"?"Rectangle":o.type;
    const name=o.layerName||text.trim().slice(0,64)||kind+" "+(index+1);
    return {o,index,name,label,kind};
  }).reverse().filter(r=>(r.name+" "+r.kind).toLowerCase().includes(query.trim().toLowerCase()));
  function pick(o:FabricObject,multi=false){
    ed.setTool("select");
    const canAdd=multi&&!o.locked&&!o.connection&&ed.selected.every(item=>!item.connection&&!item.locked);
    ed.select(canAdd?(selected.has(o)?ed.selected.filter(item=>item!==o):[...ed.selected,o]):[o]);
  }
  return <aside className="ed-float ed-layers" aria-label="Layers">
    <div className="ed-row"><strong>Layers · {layers.length}</strong>
      <Action label="Close layers" icon={X} onClick={()=>ed.toggleLayers()}/></div>
    <input placeholder="Find a layer" aria-label="Find a layer" value={query} onChange={e=>{setQuery(e.target.value);setLimit(80);}}/>
    <div className="ed-layer-list">
      {rows.slice(0,limit).map(({o,index,name,label})=><div key={o.nodeId} className="ed-layer" data-selected={selected.has(o)}
        draggable={!editing&&!o.locked} onDragStart={e=>e.dataTransfer.setData("application/x-sketch-layer",o.nodeId)}
        onDragOver={e=>e.preventDefault()} onDrop={e=>{
          e.preventDefault();
          const id=e.dataTransfer.getData("application/x-sketch-layer");
          const item=layers.find(l=>l.nodeId===id);
          if(item) ed.moveLayer(item,index);
        }}>
        <div className="ed-row">
          {editing && editing===o.nodeId?<input autoFocus aria-label="Layer name" maxLength={64} defaultValue={name}
            onFocus={e=>e.target.select()} onKeyDown={e=>{
              if(e.key==="Enter") e.currentTarget.blur();
              if(e.key==="Escape"){e.currentTarget.value=name;edit(undefined);}
            }} onBlur={e=>{
              const next=e.target.value.trim();
              if(next && next!==name){o.layerName=next;ed.finish();}
              edit(undefined);
            }}/>:<button className="ed-layer-name" title={name} aria-pressed={selected.has(o)} disabled={!o.visible}
              onClick={e=>pick(o,e.shiftKey||e.ctrlKey||e.metaKey)}
              onDoubleClick={()=>{if(!o.locked) edit(o.nodeId);}}>{name}</button>}
          <Action label={(o.locked?"Unlock ":"Lock ")+name} icon={o.locked?Lock:Unlock}
            onClick={()=>{pick(o);ed.toggleLock();if(!o.visible) ed.select([]);}}/>
          <Action label={(o.visible?"Hide ":"Show ")+name} icon={o.visible?Eye:EyeOff} onClick={()=>{
            ed.select([]);
            o.set("visible",!o.visible);label?.set("visible",o.visible);ed.finish();
          }}/>
        </div>
        {selected.has(o)&&<div className="ed-row">
          <Action label="Move layer up" icon={ArrowUp} disabled={o.locked||index===layers.length-1} onClick={()=>ed.moveLayer(o,index+1)}/>
          <Action label="Move layer down" icon={ArrowDown} disabled={o.locked||index===0} onClick={()=>ed.moveLayer(o,index-1)}/>
          <Action label="Rename layer" icon={Pencil} disabled={o.locked} onClick={()=>edit(o.nodeId)}/>
          <Action label="Zoom to layer" icon={LocateFixed} onClick={()=>ed.view.fit([o])}/>
        </div>}
      </div>)}
      {!rows.length && <p>{layers.length?"No matching layers":"Draw a shape to add a layer."}</p>}
      {rows.length>limit && <button className="ed-action" onClick={()=>setLimit(limit+80)}>Show more</button>}
    </div>
    <small>Front to back · Shift-click to select multiple</small>
  </aside>;
}
