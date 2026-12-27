import {AccountButton} from "@/cloud/AccountButton";
import {GuestBoards} from "./GuestBoards";
import { useCallback, useContext, useEffect, useState, useSyncExternalStore } from "react";
import {AuthPromptContext} from "@/cloud/account";
import { ArrowRight, Clock3, Copy, History, LayoutGrid, LayoutTemplate, Moon, MoreHorizontal,
  Pencil, Plus, RotateCcw, Search, Star, Sun, Trash2, Upload, HardDrive, FolderOpen, Users } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import { CustomTemplates } from "./CustomTemplates";
import { BoardGrid } from "./BoardGrid";
import { BoardThumbnail } from "./BoardThumbnail";
import { SharedBoards } from "./SharedBoards";
import { toast } from "sonner";
import { templates } from "../lib/templates";
import { empty, type BoardInfo as Board, type Library, type Version } from "@/storage/library";
import { useTheme } from "@/contexts/theme";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Preview } from "@/components/Preview";
import { ExportPanel } from "@/features/export/components/ExportPanel";

const pages = { "My boards":LayoutGrid, "Shared boards":Users, Starred:Star, Templates:LayoutTemplate, Trash:Trash2 };
type Page = keyof typeof pages;
const categories = ["All","My templates", ...new Set(templates.map(t=>t.category))];
const date=(time:number)=>new Date(time).toLocaleString(undefined,{month:"short",day:"numeric",year:"numeric",hour:"numeric",minute:"2-digit"});

function Versions({library,board,close,refresh}:{library:Library;board:Board;close:()=>void;refresh:()=>void}) {
  const [entries,setEntries]=useState<Version[]>();
  const [index,setIndex]=useState(0);
  useEffect(()=>{library.versions(board.id).then(setEntries).catch(()=>toast.error("Could not load version history."));},[library,board.id]);
  const current=entries?.[index];
  async function restore() {
    try {
      await library.save(board,current.data);
      refresh(); close();
      toast.success("Version restored. The previous drawing is in history.");
    } catch {toast.error("Could not restore this version. Refresh and try again.");}
  }
  return <Dialog open onOpenChange={close}><DialogContent className="transfer">
    <DialogTitle>Version history</DialogTitle>
    <DialogDescription>{board.name} (up to 15 previous saves)</DialogDescription>
    {current ? <>
      <select aria-label="Version" value={index} onChange={e=>setIndex(+e.target.value)}>
        {entries.map((v,i)=><option key={v.revision} value={i}>Version {v.revision+1}, {date(v.modified)}</option>)}
      </select>
      <Preview data={current.data}/>
      <button className="project-btn primary" onClick={restore}><RotateCcw/>Restore this version</button>
    </> : <p>{entries?"No earlier versions yet.":"Loading versions…"}</p>}
  </DialogContent></Dialog>;
}

export function Dashboard({library,open}:{library:Library;open:(id:string)=>void}) {
  const prompt=useContext(AuthPromptContext);
  const [boards,setBoards]=useState<Board[]>([]);
  const {hash}=useLocation();
  const navigate=useNavigate();
  const [localPage,setPage]=useState<Page>("My boards");
  const shared=hash==="#shared";
  const page=shared?"Shared boards":localPage;
  const [query,setQuery]=useState("");
  const [category,setCategory]=useState("All");
  const [sort,setSort]=useState("recent");
  const [importing,setImporting]=useState(false);
  const [history,setHistory]=useState<Board>();
  const [deleting,setDeleting]=useState<Board>();
  const [rename,setRename]=useState<Board>();
  const [pending,setPending]=useState(false);
  const {theme,toggleTheme}=useTheme();
  const sync=library.sync;
  const status=useSyncExternalStore(sync?.subscribe??(()=>()=>{}),sync?.snapshot??(()=>""));
  const refresh=useCallback(()=>{library.summaries().then(setBoards).catch(()=>toast.error("Could not load boards."));},[library]);
  useEffect(()=>{
    if(shared || page==="Templates") return;
    refresh();
    const reload=()=>sync?void sync.schedule():refresh();
    const off=sync?.subscribe(()=>{if(sync.snapshot()!=="Syncing…")refresh();});
    window.addEventListener("focus",reload);
    return ()=>{off?.();window.removeEventListener("focus",reload);};
  },[refresh,page,shared,sync]);
  const go=(p:Page)=>{
    if(p==="Shared boards") navigate("#shared");
    else {if(shared) navigate("/");setPage(p);}
    setQuery("");setCategory("All");
  };
  async function create(name:string,data=empty,duplicate=false) {
    if (pending) return;
    setPending(true);
    try {
      const board=await library.create(name,data);
      if (duplicate) {refresh();toast.success("Copy created");}
      else open(board.id);
    } catch {toast.error("Could not create the board. Check available browser storage.");}
    finally {setPending(false);}
  }
  async function deleteBoard(){
    if(!deleting || pending) return;
    setPending(true);
    try{
      await library.deleteTrashedBoard(deleting.id);
      toast.success("Board permanently deleted");
      setDeleting(undefined);
    }catch{
      toast.error("Could not delete the board. Check that it’s still in Trash.");
    }finally{
      refresh();
      setPending(false);
    }
  }
  async function duplicate(board:Board){
    try{
      const source=await library.get(board.id);
      if(!source) throw Error();
      await create(board.name.slice(0,57)+" (copy)",source.data,true);
    }catch{toast.error("Could not load the original board.");}
  }
  const blank=()=>{
    let title="Untitled board", i=2;
    while(boards.some(b=>b.name===title)) title="Untitled board "+i++;
    return create(title);
  };
  async function update(board:Board,patch:Parameters<Library["update"]>[1]) {
    try {
      await library.update(board.id,patch);
      refresh();
      if (patch.trashed) toast("Moved to Trash",{action:{label:"Undo",onClick:()=>update(board,{trashed:false})}});
      if (patch.trashed===false) toast.success("Restored to My boards");
      if (patch.name) setRename(undefined);
    } catch {toast.error("Could not update this board.");}
  }
  const matches=(s:string)=>s.toLowerCase().includes(query.trim().toLowerCase());
  const visible=boards.filter(b=>b.trashed===(page==="Trash") && (page!=="Starred" || b.starred) && matches(b.name))
    .sort((a,b)=>sort==="name"?a.name.localeCompare(b.name):sort==="old"?a.modified-b.modified:b.modified-a.modified);
  const gallery=page==="Templates";
  const quickStart=page==="My boards" && !query.trim();
  const designs=gallery?templates.filter(t=>(category==="All"||category===t.category) && matches(t.name+" "+t.category)):templates.slice(0,4);
  const ThemeIcon=theme==="dark"?Sun:Moon;
  return <main className="projects">
    <aside>
      <div className="workspace-brand">
        <svg width="34" height="34" viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="10" fill="#7150ec"/>
          <path d="m6 22 5-11 3 10 5-13 3 13 4-7" stroke="white" strokeWidth="2.6" strokeLinejoin="round" strokeLinecap="round" fill="none"/>
          <circle cx="25" cy="7" r="2.2" fill="#fada8d"/></svg>SketchSpark
      </div>
      <nav aria-label="Workspace">{(Object.keys(pages) as Page[]).map(p=>{
        const Icon=pages[p];
        return <button key={p} aria-current={page===p?"page":undefined} onClick={()=>go(p)}><Icon/>{p}</button>;
      })}</nav>
      <div className="storage-note"><HardDrive/><div><strong>{sync?"Cloud workspace":"Local workspace"}</strong>
        <p>{sync?"Personal boards sync across your devices.":prompt?"Guest boards stay in this browser.":"Boards save here. Open a board to start a live room."}</p>
        {prompt && <button className="auth-link" onClick={()=>prompt("signup")}>Create account</button>}
      </div></div>
    </aside>
    <section className="workspace">
      <header>
        {sync && <button className="project-btn" title="Sync personal boards" disabled={status==="Syncing…"} onClick={()=>void sync.schedule()}>{status}</button>}
        <label className="project-search"><Search/><input aria-label="Search" type="search" value={query} placeholder={gallery?"Search templates":"Search boards"}
          onChange={e=>setQuery(e.target.value)}/></label>
        <button className="project-btn theme-toggle" onClick={toggleTheme} aria-label="Toggle theme"><ThemeIcon/></button>
        <button className="project-btn" onClick={()=>setImporting(true)}><Upload/>Import</button>
        <button className="project-btn primary" disabled={pending} onClick={blank}><Plus/>New board</button>
        <AccountButton/>
      </header>
      <div className="project-content">
        <h1>{page}</h1>
        {sync && page==="My boards" && <GuestBoards account={library}/>}
        {quickStart && <div className="project-section"><h2>Start creating</h2>
          <button className="browse" onClick={()=>go("Templates")}>All templates<ArrowRight/></button></div>}
        {gallery && <div className="categories">{categories.map(c=><button key={c} aria-pressed={category===c} onClick={()=>setCategory(c)}>{c}</button>)}</div>}
        {gallery && (category==="All"||category==="My templates") && <>
          <div className="project-section"><h2>My templates</h2></div>
          <CustomTemplates library={library} query={query} onChoose={item=>create(item.name,item.data)}/>
          {category==="All" && <div className="project-section project-section-divided"><h2>Built-in templates</h2></div>}
        </>}
        {(quickStart || gallery && category!=="My templates") && <div className={gallery?"gallery":"quick-start"}>
          {quickStart && <button disabled={pending} onClick={blank}><span className="new-tile"><Plus/></span>Blank board</button>}
          {designs.map(t=><button key={t.name} disabled={pending} onClick={()=>create(t.name,t.data)}>
            <Preview data={t.data}/><span>{t.name}</span>{gallery && <small>{t.category}</small>}
          </button>)}
        </div>}
        {gallery && category!=="My templates" && !designs.length && <p>No templates match your search.</p>}
        {shared && (prompt?<p>Sign in to create or join shared boards. You can keep drawing offline in My boards.</p>:<SharedBoards library={library} query={query}/>)}
        {!gallery && !shared && <>
          <div className="project-section">
            <div className="project-section-title">
              <h2>{query.trim()?"Search results":page==="My boards"?"Recent boards":page==="Trash"?"Deleted boards":"Starred boards"}</h2>
              <span className="section-count">{visible.length}</span>
            </div>
            <select aria-label="Sort boards" value={sort} onChange={e=>setSort(e.target.value)}>
              <option value="recent">Last edited</option><option value="old">Oldest first</option><option value="name">Name A to Z</option>
            </select>
          </div>
          <BoardGrid filter={JSON.stringify([page,query,sort])} items={visible} render={b=><article key={b.id}>
              <button className="board-cover" aria-label={(b.trashed?"Restore ":"Open ")+b.name}
                onClick={()=>b.trashed?update(b,{trashed:false}):open(b.id)}>
                <BoardThumbnail library={library} id={b.id} revision={b.revision}/>
              </button>
              <footer>
                <div><strong title={b.name}>{b.name}</strong><small><Clock3/>{date(b.modified)}</small></div>
                {b.trashed ? <>
                  <button aria-label="Restore board" title="Restore board" onClick={()=>update(b,{trashed:false})}><RotateCcw/></button>
                  <button className="trash-delete" aria-label={"Delete "+b.name+" permanently"} title="Delete permanently" onClick={()=>setDeleting(b)}><Trash2/>Delete</button>
                </> : <>
                  <button aria-label={b.starred?"Unstar":"Star"} aria-pressed={b.starred} onClick={()=>update(b,{starred:!b.starred})}><Star/></button>
                  <DropdownMenu>
                    <DropdownMenuTrigger aria-label={"Options for "+b.name}><MoreHorizontal/></DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-48">
                      <DropdownMenuItem onSelect={()=>setRename(b)}><Pencil className="mr-2 w-4"/>Rename</DropdownMenuItem>
                      <DropdownMenuItem onSelect={()=>duplicate(b)}><Copy className="mr-2 w-4"/>Duplicate</DropdownMenuItem>
                      <DropdownMenuItem onSelect={()=>setHistory(b)}><History className="mr-2 w-4"/>Version history</DropdownMenuItem>
                      <DropdownMenuItem className="text-danger" onSelect={()=>update(b,{trashed:true})}><Trash2 className="mr-2 w-4"/>Move to Trash</DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </>}
              </footer>
            </article>}/>
          {!visible.length && <div className="project-empty">
            {query?<Search/>:page==="Trash"?<Trash2/>:page==="Starred"?<Star/>:<FolderOpen/>}
            <strong>{query?"No matching boards":page==="Trash"?"Trash is empty":page==="Starred"?"No starred boards":"Your boards will appear here"}</strong>
            <p>{query?"Try a different name.":page==="Trash"?"Recover boards you move to Trash.":page==="Starred"?"Star a board to find it here.":"Create a board or pick a template to get started."}</p>
          </div>}
        </>}
      </div>
    </section>
    {importing && <ExportPanel onClose={()=>setImporting(false)} onImport={(data,title)=>create(title,data)}/>}
    {history && <Versions library={library} board={history} close={()=>setHistory(undefined)} refresh={refresh}/>}
    <Dialog open={!!deleting} onOpenChange={open=>{if(!open&&!pending)setDeleting(undefined);}}>
      <DialogContent className="transfer">
        <DialogTitle>Delete board permanently?</DialogTitle>
        <DialogDescription>“{deleting?.name}” and all its saved versions will be removed from this browser. This cannot be undone.</DialogDescription>
        <div className="flex flex-wrap justify-end gap-2">
          <button className="project-btn" disabled={pending} onClick={()=>setDeleting(undefined)}>Cancel</button>
          <button className="project-btn trash-confirm" disabled={pending} onClick={deleteBoard}>{pending?"Deleting…":"Delete permanently"}</button>
        </div>
      </DialogContent>
    </Dialog>
    <Dialog open={!!rename} onOpenChange={v=>{if(!v)setRename(undefined);}}>
      <DialogContent className="transfer">
        <DialogTitle>Rename board</DialogTitle><DialogDescription>Choose a name for this project.</DialogDescription>
        {rename && <form onSubmit={e=>{e.preventDefault();update(rename,{name:rename.name.trim()});}}>
          <input aria-label="New name" maxLength={64} value={rename.name} onFocus={e=>e.target.select()} onChange={e=>setRename({...rename,name:e.target.value})}/>
          <button className="project-btn primary" disabled={!rename.name.trim()}>Save name</button>
        </form>}
      </DialogContent>
    </Dialog>
  </main>;
}
