import {useEffect,useId,useRef,useState} from "react";
import {Search} from "lucide-react";
import {Dialog,DialogContent,DialogDescription,DialogTitle} from "@/components/ui/dialog";
import type {Editor} from "../lib/editor";
import {keys,type Tool} from "../lib/tools";

export type Destination="templates"|"help"|"export"|"ai"|"clear"|"share"|"room";
type Command={label:string;key?:string;run:()=>void};

export function CommandPalette({ed,live,open,close}:{ed:Editor;live:boolean;open:(panel:Destination)=>void;close:()=>void}){
  const [query,setQuery]=useState("");
  const [cursor,setCursor]=useState(0);
  const id=useId();
  const list=useRef<HTMLDivElement>(null);
  const selected=ed.selected;
  const commands:Command[]=[
    {label:ed.layers?"Close layers":"Show layers",key:"Ctrl Shift L",run:()=>ed.toggleLayers()},
    {label:"My templates (save or insert)",run:()=>open("templates")},
    {label:ed.view.map?"Hide minimap":"Show minimap",key:"M",run:()=>ed.toggleMap()},
    {label:"Fit board to screen",key:"F",run:()=>ed.view.fit()},
    {label:"Keyboard shortcuts",key:"?",run:()=>open("help")},
    {label:"Export or import",run:()=>open("export")},
    {label:"Ask AI",run:()=>open("ai")},
    {label:live?"Room and comments":"Share board",run:()=>open(live?"room":"share")},
    {label:"Select all",key:"Ctrl A",run:()=>ed.selectAll()},
    {label:"Toggle grid",key:"G",run:()=>{ed.view.grid=!ed.view.grid;ed.update();}},
    {label:"Toggle snap to grid",run:()=>{ed.view.snap=!ed.view.snap;ed.update();}},
    {label:"Toggle alignment guides",run:()=>{ed.view.guides=!ed.view.guides;ed.update();}},
    {label:"Reset zoom to 100%",run:()=>ed.view.zoom(1)},
    {label:"Paste",key:"Ctrl V",run:()=>ed.paste()},
    ...Object.entries(keys).map(([name,key])=>({label:"Tool: "+name,key:key.toUpperCase(),run:()=>ed.setTool(name as Tool)}))
  ];
  if(ed.history.canUndo) commands.push({label:"Undo",key:"Ctrl Z",run:()=>ed.travel()});
  if(ed.history.canRedo) commands.push({label:"Redo",key:"Ctrl Shift Z",run:()=>ed.travel(true)});
  if(ed.items.length) commands.push({label:"Clear board…",run:()=>open("clear")});
  if(selected.length){
    const locked=selected.some(o=>o.locked);
    commands.unshift(
      {label:"Zoom to selection",key:"Shift F",run:()=>ed.view.fit(selected)},
      {label:locked?"Unlock selection":"Lock selection",run:()=>ed.toggleLock()},
      {label:"Copy selection",key:"Ctrl C",run:()=>ed.copy()},
      {label:"Duplicate selection",key:"Ctrl D",run:()=>ed.duplicate()});
    if(!locked){
      commands.push({label:"Bring to front",key:"Shift ]",run:()=>ed.layer(true)},
        {label:"Send to back",key:"Shift [",run:()=>ed.layer(false)});
      if(selected.length>=2) ["left","horizontal centers","right","top","vertical centers","bottom"].forEach((name,i)=>
        commands.push({label:"Align "+name,run:()=>ed.align(i<3?"x":"y",(i%3)/2)}));
      if(selected.length>=3) commands.push(
        {label:"Distribute horizontally",key:"Shift H",run:()=>ed.distribute("x")},
        {label:"Distribute vertically",key:"Shift V",run:()=>ed.distribute("y")});
    }
  }
  const matches=commands.filter(c=>query.trim().toLowerCase().split(/\s+/).every(q=>c.label.toLowerCase().includes(q)));
  const active=Math.min(cursor,matches.length-1);
  useEffect(()=>{list.current?.children[active]?.scrollIntoView({block:"nearest"});},[active,query]);
  function choose(command?:Command){if(command){close();command.run();}}
  return <Dialog open onOpenChange={value=>{if(!value) close();}}>
    <DialogContent className="rounded-2xl p-4 gap-3 [&>button]:top-7">
      <DialogTitle className="sr-only">Command palette</DialogTitle>
      <DialogDescription className="sr-only">Search commands. Use arrow keys and Enter to choose.</DialogDescription>
      <div className="border-b pb-3 pr-9">
        <label className="flex h-10 items-center gap-3 rounded-lg bg-muted/60 px-3 focus-within:outline focus-within:outline-2 focus-within:outline-ring focus-within:outline-offset-0"><Search size={18} className="shrink-0 text-muted-foreground"/>
          <input autoFocus role="combobox" aria-label="Search commands" aria-controls={id} aria-expanded="true"
            aria-activedescendant={active>=0?id+active:undefined} className="w-full min-w-0 bg-transparent text-sm outline-none"
            placeholder="Find a command or tool…" value={query} onChange={e=>{setQuery(e.target.value);setCursor(0);}}
            onKeyDown={e=>{
              if(e.nativeEvent.isComposing||!matches.length) return;
              if(e.key==="Enter"){e.preventDefault();choose(matches[active]);}
              if(e.key==="ArrowDown"||e.key==="ArrowUp"){
                e.preventDefault();setCursor((active+(e.key==="ArrowDown"?1:-1)+matches.length)%matches.length);
              }
            }}/>
        </label>
      </div>
      <div role="listbox" aria-label="Commands" ref={list} id={id} className="max-h-[52dvh] overflow-y-auto pr-1 [scrollbar-gutter:stable]">
        {matches.map((command,i)=><button type="button" role="option" tabIndex={-1} key={command.label} id={id+i}
          aria-selected={active===i} onClick={()=>choose(command)}
          className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-sm hover:bg-muted aria-selected:bg-accent aria-selected:text-accent-foreground">
          <span className="truncate">{command.label}</span>{command.key && <kbd className="shrink-0 text-xs opacity-75">{command.key}</kbd>}
        </button>)}
      </div>
      {!matches.length && <p role="status" className="p-3 text-sm">No matching commands.</p>}
    </DialogContent>
  </Dialog>;
}
