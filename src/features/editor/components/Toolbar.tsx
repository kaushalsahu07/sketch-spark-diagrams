import { useEffect, useState, type ReactNode } from "react";
import { MousePointer2, Hand, Pencil, Square, Circle, Diamond, Triangle, Pentagon, Hexagon, Star, Minus, ArrowUpRight,
  Type, Eraser, SlidersHorizontal, Plus, Scan, Grid2X2, Magnet, Map, CircleHelp, AlignVerticalJustifyCenter, ChevronDown,
  type LucideIcon } from "lucide-react";
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import type { Editor } from "../lib/editor";
import { keys, type Tool } from "../lib/tools";
import { bounds } from "../lib/geometry";

export function Action({ label, icon: Icon, onClick, active, disabled, children, className = "" }: {
  label: string; icon?: LucideIcon; onClick: () => void; active?: boolean; disabled?: boolean; children?: ReactNode; className?: string;
}) {
  return <button className={"ed-action " + className} title={label} aria-label={label} aria-pressed={active}
    disabled={disabled} onClick={e => { onClick(); if (e.detail) e.currentTarget.blur(); }}>
    {Icon && <Icon size={18} strokeWidth={1.8} />}{children}
  </button>;
}

const icons: Record<Tool, LucideIcon> = { select: MousePointer2, hand: Hand, draw:Pencil, rectangle:Square, circle:Circle,
  diamond:Diamond, triangle:Triangle, pentagon:Pentagon, hexagon:Hexagon, star:Star, line:Minus, arrow:ArrowUpRight, text:Type, eraser:Eraser };
const shapes: Tool[] = ["rectangle","circle","diamond","triangle","pentagon","hexagon","star"];
const title = (tool: Tool) => tool[0].toUpperCase() + tool.slice(1);

export function Toolbar({ ed }: { ed: Editor }) {
  const [compact, setCompact] = useState(() => typeof window !== "undefined" && window.matchMedia("(max-width: 760px)").matches);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 760px)");
    const onChange = () => setCompact(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  const shape = shapes.includes(ed.tool);
  const Shape = icons[shape ? ed.tool : "rectangle"];
  const button = (t: Tool) => <Action label={title(t) + " (" + keys[t].toUpperCase() + ")"} icon={icons[t]}
    active={ed.tool === t} onClick={() => ed.setTool(t)} />;
  return <div className="ed-dock ed-float" role="toolbar" aria-label="Drawing tools" onKeyDown={e=>{
    if(!["ArrowLeft","ArrowRight","ArrowUp","ArrowDown","Home","End"].includes(e.key)) return;
    const buttons=Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"));
    const index=buttons.indexOf(e.target as HTMLButtonElement);
    if(index<0) return;
    e.preventDefault();
    const delta=e.key==="ArrowLeft"||e.key==="ArrowUp"?-1:1;
    buttons[e.key==="Home"?0:e.key==="End"?buttons.length-1:(index+delta+buttons.length)%buttons.length].focus();
  }}>
    {button("select")}{button("hand")}<i />
    <DropdownMenu>
      <DropdownMenuTrigger className="ed-action" aria-label="Shapes" title="Shapes" aria-pressed={shape}>
        <Shape size={18}/><ChevronDown className="ed-chevron" size={10}/>
      </DropdownMenuTrigger>
      <DropdownMenuContent side={compact ? "top" : "right"} sideOffset={12} className="w-44 rounded-xl p-1.5">
        {shapes.map(t => { const Icon = icons[t]; return <DropdownMenuItem key={t} onSelect={() => ed.setTool(t)} className="gap-3 rounded-lg py-2">
          <Icon size={16}/>{title(t)}<kbd className="ml-auto text-xs opacity-60">{keys[t].toUpperCase()}</kbd>
        </DropdownMenuItem>; })}
      </DropdownMenuContent>
    </DropdownMenu>
    {button("arrow")}{button("line")}{button("draw")}{button("text")}{button("eraser")}
    <i/><Action label="Properties" active={ed.panel} icon={SlidersHorizontal} onClick={() => {ed.panel = !ed.panel; if(ed.panel && window.innerWidth<=920){ed.layers=false;ed.view.map=false;} ed.update();}}/>
  </div>;
}

function MiniMap({ ed }: { ed: Editor }) {
  const view = ed.view, scene = view.scene;
  const boxes = ed.items.filter(o=>o.visible&&!o.labelFor).map(o => o.getBoundingRect());
  const [frozen,freeze]=useState<ReturnType<typeof bounds>>();
  const area = frozen??bounds([...boxes, scene]);
  const z = Math.min(156 / area.width, 88 / area.height);
  const x = 86 - (area.left + area.width/2)*z, y = 52 - (area.top + area.height/2)*z;
  const move=(e:React.PointerEvent<SVGSVGElement>)=>{
    const rect=e.currentTarget.getBoundingClientRect();
    view.center({x:((e.clientX-rect.left)*172/rect.width-x)/z,y:((e.clientY-rect.top)*104/rect.height-y)/z});
  };
  return <svg className="ed-map ed-float" width="172" height="104" viewBox="0 0 172 104" tabIndex={0}
    role="group" aria-label="Minimap" aria-description="Drag to pan. Use arrow keys to move, plus and minus to zoom, or Enter to fit."
    onPointerDown={e=>{
      if(!e.isPrimary||e.button!==0) return;
      e.currentTarget.setPointerCapture(e.pointerId);freeze(area);move(e);
    }} onPointerMove={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId)) move(e);}}
    onLostPointerCapture={()=>freeze(undefined)}
    onKeyDown={e=>{
      if(!e.key.startsWith("Arrow")&&e.key!=="Enter") return;
      e.preventDefault();e.stopPropagation();
      if(e.key==="Enter") return view.fit();
      const step=e.shiftKey ? .5 : .1;
      view.center({x:scene.left+scene.width*(.5+(e.key==="ArrowRight"?step:e.key==="ArrowLeft"?-step:0)),
        y:scene.top+scene.height*(.5+(e.key==="ArrowDown"?step:e.key==="ArrowUp"?-step:0))});
    }}>
    <title>Drag to navigate, arrow keys to pan, Enter to fit</title>
    {boxes.map((o,i) => <rect key={i} x={x+o.left*z} y={y+o.top*z} width={Math.max(2,o.width*z)} height={Math.max(2,o.height*z)} fill="currentColor" opacity=".38"/>)}
    <rect x={x+scene.left*z} y={y+scene.top*z} width={scene.width*z} height={scene.height*z} fill="#7458ff18" stroke="#7458ff"/>
  </svg>;
}

const shortcuts = [
  ["Command palette","Ctrl K"],["Layers","Ctrl Shift L"],["Minimap","M"],["Zoom to selection","Shift F"],
  ["Move layer down / up","[ / ]"],["Send to back / bring to front","Shift [ / ]"],
  ["Distribute horizontally / vertically","Shift H / V"],["Navigate toolbar","Arrow keys"],["Move / remove focused bend","Arrows / Delete"],["Keyboard shortcuts","?"],
  ["Select / pan","V / H"],["Draw / erase","P / E"],["Rectangle / circle / diamond","R / C / D"],
  ["Text / arrow / line","T / A / L"],["Move around","Space + drag"],["Zoom / fit","Wheel / F"],
  ["Toggle grid / bypass snap","G / Hold Alt"],["Constrain shape or line","Hold Shift"],["Multi-select","Shift + click"],
  ["Nudge / large nudge","Arrows / Shift + arrows"],["Undo / redo","Ctrl Z / Ctrl Shift Z"],
  ["Copy / cut / paste","Ctrl C / X / V"],["Duplicate / select all","Ctrl D / Ctrl A"],
  ["Group or ungroup","Ctrl G"],["Delete / cancel","Delete / Esc"],
];

export function Navigation({ed,help,onHelp}:{ed:Editor;help:boolean;onHelp:(open:boolean)=>void}) {
  const v = ed.view;
  const toggle = (k: "grid" | "guides" | "snap" | "map") => { v[k] = !v[k]; ed.update(); };
  return <>
    <div className="ed-zoom ed-float">
      <Action label="Zoom out (-)" icon={Minus} onClick={() => v.zoom(v.scale / 1.25)}/>
      <Action label="Reset zoom to 100%" onClick={() => v.zoom(1)}>{Math.round(v.scale * 100)}%</Action>
      <Action label="Zoom in (+)" icon={Plus} onClick={() => v.zoom(v.scale * 1.25)}/>
      <i/><Action label="Fit to content (F)" icon={Scan} onClick={() => v.fit()}/>
    </div>
    {v.map && <MiniMap ed={ed}/>}
    <div className="ed-nav ed-float">
      <Action label="Show grid (G)" icon={Grid2X2} active={v.grid} onClick={() => toggle("grid")}/>
      <Action label="Snap to grid" icon={Magnet} active={v.snap} onClick={() => toggle("snap")}/>
      <Action label="Alignment guides" icon={AlignVerticalJustifyCenter} active={v.guides} onClick={() => toggle("guides")}/>
      <Action label="Minimap" icon={Map} active={v.map} onClick={() => ed.toggleMap()}/>
      <i/><Action label="Keyboard shortcuts" icon={CircleHelp} onClick={() => onHelp(true)}/>
    </div>
    <Dialog open={help} onOpenChange={onHelp}><DialogContent className="max-h-[85dvh] overflow-auto rounded-2xl">
      <DialogTitle>Keyboard shortcuts</DialogTitle><DialogDescription>On Mac, use Command in place of Ctrl.</DialogDescription>
      <div>{shortcuts.map(([label, key]) => <div key={label} className="flex justify-between gap-2 border-b py-2 text-sm">
        {label}<kbd className="text-xs font-medium text-muted-foreground">{key}</kbd></div>)}</div>
    </DialogContent></Dialog>
  </>;
}
