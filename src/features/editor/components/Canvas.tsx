import { useContext, useEffect, useRef, useState, useReducer, useSyncExternalStore } from "react";
import {AuthPromptContext} from "@/cloud/account";
import * as f from "fabric";
import { Search, Layers3, LayoutTemplate, Sparkles, Undo2, Redo2, Moon, Sun, Download, Trash2, Check, Workflow, LayoutGrid, Users, MoreHorizontal } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useTheme } from "@/contexts/theme";
import { Editor } from "../lib/editor";
import { boardSession } from "@/storage/board-session";
import type { Board, Library } from "@/storage/library";
import { readProject } from "@/shared/validation/project";
import { toast } from "sonner";
import { GRID } from "../lib/viewport";
import { MAX_BENDS } from "@/shared/validation/connectors";
import { identify, obstacles, ports, routePath } from "../lib/geometry";
import { Toolbar, Action, Navigation } from "./Toolbar";
import { Layers } from "./Layers";
import { CommandPalette,type Destination } from "./CommandPalette";
import { TemplateDialog } from "@/features/dashboard/components/CustomTemplates";
import { Properties } from "./Properties";
import { AIAssistant } from "@/features/assistant/components/AIAssistant";
import { ShareDialog } from "@/features/rooms/components/ShareDialog";
import type { Session } from "@/features/rooms/lib/session";
import { LiveActivity } from "@/features/rooms/components/LiveActivity";
import { ExportPanel } from "@/features/export/components/ExportPanel";
import { Dialog, DialogTitle, DialogContent, DialogDescription } from "@/components/ui/dialog";
import "../editor.css";

function starter(ed: Editor) {
  const vertical = ed.canvas.width < 650;
  const names = ["Start","Process","Finish"];
  const nodes = names.map((_,i) => new f.Rect({
    left:vertical ? 0 : i*235, top:vertical ? i*130 : 0, width:144, height:56, rx:i===1?10:28, ry:i===1?10:28,
    stroke:["#8160da","#5596dc","#23a482"][i], strokeWidth:1.5, fill:["#e7ddff","#d6edff","#c7f5e1"][i],
  }));
  const labels = nodes.map((node,i) => {
    const label = new f.IText(names[i], {fontFamily:"Arial",fontSize:17,fontWeight:"bold",fill:["#5237b5","#195e91","#11664e"][i]});
    label.labelFor = identify(node);
    return label;
  });
  const arrows = nodes.slice(1).map((node,i) => {
    const path = new f.Path("M 0 0 L 1 1", {stroke:"#8878ca", strokeWidth:2, strokeLineCap:"round", fill:"transparent"});
    path.connection = {start:{...nodes[i].getCenterPoint(),id:identify(nodes[i])},end:{...node.getCenterPoint(),id:identify(node)},arrow:true,route:"straight"};
    return path;
  });
  ed.started = true;
  ed.canvas.add(...nodes,...arrows,...labels);
  ed.finish();
  ed.view.fit();
}

function Welcome({ed, ai}: {ed: Editor; ai: () => void}) {
  return <div className="ed-welcome">
    <svg className="ed-art" width="218" height="94" viewBox="0 0 218 94" fill="none" aria-hidden="true">
      <g stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M51 55C74 56 68 25 90 26m-6-5 6 5-6 5M129 26C157 24 139 63 167 60m-6-5 6 5-6 5"/>
        <g transform="rotate(-9 33 57)"><rect x="11" y="40" width="40" height="34" rx="9" fill="#c8bcff" stroke="#7354df"/>
          <path d="M22 54h18m-18 7h11" stroke="#7354df"/></g>
        <rect x="96" y="11" width="29" height="29" rx="5" transform="rotate(45 110.5 25.5)" fill="#ffdfa9" stroke="#dc9127"/>
        <circle cx="187" cy="59" r="19" fill="#a7edd9" stroke="#23a482"/>
        <path d="m180 59 5 5 9-11" stroke="#138565"/>
        <path d="m58 21-4-6m12 7 3-8m-18 16-8-3M141 74l3 8m-12-10-5 7" stroke="#9987ff"/>
      </g>
    </svg>
    <h1>Start with an idea</h1>
    <p>Pick a tool to draw, or try a starting point.</p>
    <div><Action label="Insert starter flowchart" icon={Workflow} onClick={() => starter(ed)}>Flowchart</Action>
      <Action label="Generate with AI" icon={Sparkles} onClick={ai}>Generate with AI</Action></div>
    <button className="ed-dismiss" onClick={() => {ed.started=true; ed.update();}}>Blank canvas</button>
  </div>;
}

function Overlay({ed}: {ed:Editor}) {
  const v = ed.view, [z,,, ,x,y] = v.transform;
  const connector = ed.single?.connection;
  const ends = connector && !ed.single.locked && routePath(connector,new Map(ed.items.filter(o=>o.nodeId).map(o=>[o.nodeId,o])),ed.single.strokeWidth,obstacles(ed.items));
  const spacing = GRID * z * (z < .12 ? 16 : z < .5 ? 4 : 1);
  return <>
    {v.grid && <div className="ed-grid" style={{backgroundSize:spacing+"px "+spacing+"px",backgroundPosition:(x-spacing/2)+"px "+(y-spacing/2)+"px"}}/>}
    <div className="ed-overlay">
    {ends && ends.handles.map((p,i)=><button key={"add-"+i} className="ed-endpoint ed-add-bend"
      style={{left:x+p.x*z,top:y+p.y*z}} aria-label={"Add bend on segment "+(i+1)}
      aria-disabled={ends.bends.length>=MAX_BENDS} title="Click or drag to add a bend"
      onPointerDown={e=>{
        if(e.button!==0 || !ed.addBend(i,p)) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        e.preventDefault();
      }}
      onPointerMove={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId)) ed.bend(i,e.nativeEvent);}}
      onLostPointerCapture={()=>ed.finish()}
      onClick={e=>{if(e.detail===0 && ed.addBend(i,p)) ed.finish();}}/>)}
    {ends && ends.bends.map((p,i)=><button key={"bend-"+i} className="ed-endpoint ed-bend"
      style={{left:x+p.x*z,top:y+p.y*z}} title="Drag to move, double-click to remove"
      aria-label={"Move bend "+(i+1)}
      onPointerDown={e=>{if(e.button===0){e.currentTarget.setPointerCapture(e.pointerId); e.preventDefault();}}}
      onPointerMove={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId)) ed.bend(i,e.nativeEvent);}}
      onLostPointerCapture={()=>ed.finish()}
      onKeyDown={e=>{
        if(e.key==="Delete" || e.key==="Backspace"){e.preventDefault();ed.resetBend(i);}
        if(e.key.startsWith("Arrow")){
          e.preventDefault();
          const step=e.shiftKey?10:1;
          const bend=connector.bends[i];
          bend.x+=e.key==="ArrowLeft"?-step:e.key==="ArrowRight"?step:0;
          bend.y+=e.key==="ArrowUp"?-step:e.key==="ArrowDown"?step:0;
          ed.finish();
        }
      }}
      onDoubleClick={()=>ed.resetBend(i)}/>)}
    {ends && (["start","end"] as const).map(side => {
      const p = side === "start" ? ends.p : ends.q;
      return <button key={side} style={{ left:x+p.x*z,top:y+p.y*z }} className="ed-endpoint" title={"Drag "+side+" to reconnect"}
        aria-label={"Move connector "+side}
        onPointerDown={e => {e.currentTarget.setPointerCapture(e.pointerId); e.preventDefault();}}
        onPointerMove={e => {if(e.currentTarget.hasPointerCapture(e.pointerId)) ed.retarget(side,e.nativeEvent);}}
        onLostPointerCapture={() => {ed.hover=undefined; ed.finish();}}/>;
    })}
    {v.lines.x !== undefined && <div className="ed-guide vertical" style={{left:x+v.lines.x*z}}/>}
    {v.lines.y !== undefined && <div className="ed-guide horizontal" style={{top:y+v.lines.y*z}}/>}
    {[ed.connectingFrom,ed.hover].filter(Boolean).map((o,i) => ports(o).map((p,j) =>
      <span className="ed-port" key={i+"-"+j} style={{left:x+p.x*z,top:y+p.y*z}}/>))}
    {ed.landing && <span className="ed-port ed-landing" style={{left:x+ed.landing.x*z,top:y+ed.landing.y*z}}/>}
    </div>
  </>;
}

type Panel = Destination | "commands" | null;
export function Canvas({board,library,home,live,roomControls}: {board:Board;library:Library;home:()=>void;
  live?:Session;roomControls?:(ed:Editor)=>React.ReactNode}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [ed, setEditor] = useState<Editor>();
  const prompt=useContext(AuthPromptContext);
  const [, redraw] = useReducer(i => i + 1, 0);
  const [panel, setPanel] = useState<Panel>(null);
  const [name, setName] = useState(board.name);
  const sync=live?undefined:library.sync;
  const syncStatus=useSyncExternalStore(sync?.subscribe??(()=>()=>{}),sync?.snapshot??(()=>""));
  const [wide, setWide] = useState(() => typeof window === "undefined" || window.matchMedia("(min-width: 921px)").matches);
  const savedName = useRef(board.name);
  const {theme,toggleTheme} = useTheme();
  const dark = theme === "dark";
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 921px)");
    const onChange = () => setWide(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  useEffect(() => {
    const host = ref.current.parentElement;
    const canvas = new f.Canvas(ref.current, { width:host.clientWidth, height:host.clientHeight, preserveObjectStacking:true,
      enablePointerEvents:true, selectionColor:"#7654ed16", selectionBorderColor:"#7354eb", targetFindTolerance:5 });
    let editor:Editor;
    try { editor = new Editor(canvas, redraw,live?.store??boardSession(library,board)); }
    catch {
      void canvas.dispose();
      toast.error("Could not load this board. Restore an earlier version from My boards.");
      home();
      return;
    }
    setEditor(editor);
    const resize = new ResizeObserver(() => {
      if (host.clientWidth <= 920) editor.panel = false;
      canvas.setDimensions({width:host.clientWidth,height:host.clientHeight});
      editor.update();
    });
    resize.observe(host);
    return () => {resize.disconnect(); editor.dispose();};
  }, [board,library,home,live]);
  useEffect(()=>{
    if(!live || !ed) return;
    let down=false;
    const press=()=>{down=true;};
    const release=()=>{down=false;};
    window.addEventListener("pointerdown",press,true);
    window.addEventListener("pointerup",release,true);
    window.addEventListener("pointercancel",release,true);
    window.addEventListener("blur",release);
    const warn=(e:BeforeUnloadEvent)=>{
      if(ed.history.status!=="Live"){e.preventDefault();e.returnValue=true;}
    };
    window.addEventListener("beforeunload",warn);
    const sync=setInterval(()=>{
      if(!down && (!panel || panel==="room")) live.reconcile(ed);
    },50);
    return ()=>{
      window.removeEventListener("beforeunload",warn);
      clearInterval(sync);
      window.removeEventListener("pointerdown",press,true);
      window.removeEventListener("pointerup",release,true);
      window.removeEventListener("pointercancel",release,true);
      window.removeEventListener("blur",release);
    };
  },[ed,live,panel]);
  useEffect(() => { ed?.setTheme(dark); },[ed,dark]);
  useEffect(() => {
    if (!ed) return;
    const down = (e: KeyboardEvent) => {
      if (live?.ended) return;
      if (!panel){
        if(!ed.editing && !ed.busy && !e.defaultPrevented && !e.isComposing &&
          !(e.target instanceof HTMLElement && (e.target.isContentEditable||e.target.closest("input,textarea,select,[role=menu],[role=dialog]")))){
          const cmd=e.metaKey||e.ctrlKey;
          const key=e.key.toLowerCase();
          if((cmd && key==="k") || (!cmd && key==="?")){
            e.preventDefault();setPanel(cmd?"commands":"help");return;
          }
          if(key==="escape" && ed.layers){ed.toggleLayers();return;}
        }
        ed.shortcut(e);
      }
      else if (e.key==="Escape" && !e.defaultPrevented) setPanel(null);
    };
    const up = (e: KeyboardEvent) => {
      if (e.code==="Space") { ed.view.space=false; ed.canvas.setCursor(ed.canvas.defaultCursor); }
    };
    window.addEventListener("keydown",down);
    window.addEventListener("keyup",up);
    return () => { window.removeEventListener("keydown",down); window.removeEventListener("keyup",up); };
  }, [ed,panel,live]);

  function rename(value: string) {
    if(live) return;
    const next = value.trim().slice(0,64) || "Untitled board";
    setName(next);
    if (next === savedName.current) return;
    savedName.current = next;
    library.update(board.id,{name:next}).catch(()=>{
      if (savedName.current === next) savedName.current = "";
      toast.error("Could not save the name.");
    });
  }
  async function returnToBoards() {
    if (await ed.history.flush()) return home();
    toast.error("Changes haven't been saved. Export JSON before leaving.", {
      action: {label:"Leave anyway", onClick:home},
    });
  }
  const open = (value: Panel) => {
    ed.setTool("select");
    if(value==="clear" || value==="share") ed.select([]);
    setPanel(value);
  };
  const ai = () => open("ai");
  const close = () => setPanel(null);
  return <main className="editor">
    <div className="ed-surface"><canvas ref={ref} aria-label="Drawing canvas"/></div>
    {ed && live?.ended && <Dialog open><DialogContent className="transfer" onEscapeKeyDown={e=>e.preventDefault()} onInteractOutside={e=>e.preventDefault()}>
      <DialogTitle>Room access ended</DialogTitle>
      <DialogDescription>This tab can no longer sync. Keep a local copy before leaving.</DialogDescription>
      <button className="project-btn whitespace-nowrap" onClick={()=>library.create(name,JSON.stringify(ed.canvas.toJSON())).then(home).catch(()=>toast.error("Could not save a copy."))}>Save copy and leave</button>
      <button className="project-btn" onClick={home}>Leave room</button>
    </DialogContent></Dialog>}
    {ed && <>
      <Overlay ed={ed}/>
      {live && <LiveActivity ed={ed} live={live}/>}
      {panel==="room" && <Dialog open onOpenChange={close}><DialogContent className="transfer room-page live-panel">
        <DialogTitle>Live collaboration</DialogTitle>
        <DialogDescription>{live.error||"Everyone with an editor link can edit this board immediately."}</DialogDescription>
        {roomControls(ed)}
      </DialogContent></Dialog>}
      <header className="ed-header">
        <Action label={live?"Shared boards":"My boards"} icon={LayoutGrid} onClick={returnToBoards}/>
        <div className="ed-brand">
          <svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true">
            <rect width="32" height="32" rx="10" fill="#7150ec"/>
            <path d="m6 22 5-11 3 10 5-13 3 13 4-7" stroke="white" strokeWidth="2.6" strokeLinejoin="round" strokeLinecap="round" fill="none"/>
            <circle cx="25" cy="7" r="2.2" fill="#fada8d"/>
          </svg><b>SketchSpark</b>
        </div>
        <i/>
        <input className="ed-title" readOnly={!!live} aria-label="Board name" value={name} maxLength={64} style={{width:Math.max(9,name.length+1)+"ch"}}
          onChange={e=>setName(e.target.value)} onBlur={()=>rename(name)}
          onKeyDown={e => {if(e.key==="Enter") e.currentTarget.blur();}}/>
        <span className="ed-save" role="status">{ed.history.status==="Saved locally" && <Check size={13}/>}{live?.error || live?.recoveryError || (syncStatus && ed.history.status==="Saved locally"?syncStatus:ed.history.status)}</span>
        <div className="ed-spacer"/>
        <Action label="Command palette (Ctrl K)" className="ed-find" icon={Search} onClick={()=>setPanel("commands")}><kbd>Ctrl K</kbd></Action>
        <Action label="Layers (Ctrl Shift L)" className="ed-layers-toggle" icon={Layers3} active={ed.layers} onClick={()=>ed.toggleLayers()}/>
        <Action label="My templates" icon={LayoutTemplate} className="ed-templates" onClick={()=>open("templates")}/>
        <i/>
        <Action label="Undo (Ctrl Z)" icon={Undo2} disabled={!ed.history.canUndo} onClick={() => ed.travel()}/>
        <Action label="Redo (Ctrl Shift Z)" icon={Redo2} disabled={!ed.history.canRedo} onClick={() => ed.travel(true)}/>
        <Action label="Clear board" className="ed-clear" icon={Trash2} disabled={!ed.items.length} onClick={()=>open("clear")}/>
        <DropdownMenu>
          <DropdownMenuTrigger className="ed-action ed-more-mobile" aria-label="More board actions" title="More board actions">
            <MoreHorizontal size={18} strokeWidth={1.8}/>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-48 rounded-xl">
            <DropdownMenuItem className="ed-compact-item" onSelect={()=>setPanel("commands")}><Search className="mr-2 h-4 w-4"/>Command palette</DropdownMenuItem>
            <DropdownMenuItem className="ed-compact-item" onSelect={()=>ed.toggleLayers()}><Layers3 className="mr-2 h-4 w-4"/>Layers</DropdownMenuItem>
            <DropdownMenuItem className="ed-compact-item" onSelect={toggleTheme}>
              {dark ? <Sun className="mr-2 h-4 w-4"/> : <Moon className="mr-2 h-4 w-4"/>}
              {dark ? "Light mode" : "Dark mode"}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={()=>open("templates")}><LayoutTemplate className="mr-2 h-4 w-4"/>My templates</DropdownMenuItem>
            <DropdownMenuItem disabled={!ed.items.length} className="text-danger" onSelect={()=>open("clear")}><Trash2 className="mr-2 h-4 w-4"/>Clear board</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <i/>
        <Action label={dark?"Light mode":"Dark mode"} className="ed-theme" icon={dark?Sun:Moon} onClick={toggleTheme}/>
        {live?<Action label="Room and comments" icon={Users} className="ed-live" onClick={()=>open("room")}>
          <strong>{live.error?"!":live.state.online}</strong></Action>
          :<Action label="Share board" icon={Users} onClick={()=>open("share")}><span>Share</span></Action>}
        <Action label="Export or import" icon={Download} className="ed-export" onClick={()=>open("export")}><span>Export</span></Action>
        <Action label="Ask AI" icon={Sparkles} className="ed-ai" onClick={ai}><span>Ask AI</span></Action>
      </header>
      <Toolbar ed={ed}/>
      {prompt && (panel==="share" || panel==="ai") && <Dialog open onOpenChange={close}>
        <DialogContent className="transfer">
          <DialogTitle>Sign in to {panel==="share"?"share boards":"use AI"}</DialogTitle>
          <DialogDescription>Guest boards stay in this browser. After signing in, choose Review offline boards on your dashboard to copy this drawing to your account.</DialogDescription>
          <button className="project-btn primary" onClick={async()=>{
            if(await ed.history.flush()){home();prompt("login");}
          }}>Sign in</button>
          <button className="project-btn" onClick={close}>Keep editing offline</button>
        </DialogContent>
      </Dialog>}
      {!prompt && panel==="share" && <ShareDialog ed={ed} name={name} close={close}/>}
      <Navigation ed={ed} help={panel==="help"} onHelp={value=>setPanel(value?"help":null)}/>
      <span className="sr-only" aria-live="polite">{ed.tool} tool, {ed.selected.length} selected</span>
      {ed.layers && !panel && <Layers ed={ed}/>}
      {panel==="commands" && <CommandPalette ed={ed} live={!!live} open={open} close={close}/>}
      {panel==="templates" && <TemplateDialog ed={ed} library={library} close={close} stale={()=>!!live?.hasRemoteChanges}/>}
      {!live && !ed.started && !ed.items.length && !panel && <Welcome ed={ed} ai={ai}/>}
      {!panel && ed.panel && (!ed.layers || wide) && <Properties ed={ed}/>}
      {!panel && <div className="ed-hint">{ed.linking ? "Drag between shapes to connect them" :
        ed.tool==="hand" ? "Drag to pan, scroll to zoom" : ed.tool==="text" ? "Click to add text" :
        ed.tool==="eraser" ? "Click an object to erase it" : ed.tool!=="select" ? "Drag to draw, Esc to cancel" :
        ed.selected.length ? "Shift + click to select more" : "Hold Space to pan, scroll to zoom"}</div>}
      {!prompt && panel==="ai" && <AIAssistant ed={ed} onClose={close} stale={()=>!!live?.hasRemoteChanges}/>}
      {panel==="export" && <ExportPanel dark={dark} name={name} canvas={ed.canvas} onClose={close}
        onImport={(data, title, mermaid) => {
          if(live?.hasRemoteChanges) throw Error("Room changed. Reopen the import panel after syncing.");
          if (mermaid) ed.insert(data);
          else { ed.select([]); ed.history.importProject(readProject(JSON.parse(data))); rename(title); ed.started=true; ed.view.fit(); }
          close();
        }}/>}
      <Dialog open={panel==="clear"} onOpenChange={value => {if(!value) close();}}>
        <DialogContent className="transfer max-w-sm">
          <DialogTitle>Clear this board?</DialogTitle>
          <DialogDescription>This removes all objects, including locked ones. You can undo it until you reload.</DialogDescription>
          <div className="flex justify-end gap-2"><button className="project-btn" onClick={close}>Cancel</button>
            <button className="project-btn trash-confirm" onClick={() => {
              if(live?.hasRemoteChanges){toast.error("Room changed. Review before clearing.");close();return;}
              ed.canvas.remove(...ed.items); ed.finish(); ed.view.fit(); close();
            }}>Clear board</button></div>
        </DialogContent>
      </Dialog>
    </>}
  </main>;
}
