import {apiFetch} from "../../../cloud/api.ts";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Clock3, Search, Users, X } from "lucide-react";
import { toast } from "sonner";
import type { Library, SharedBoard, RoomDraft } from "@/storage/library";
import {loadShared,removeShortcut} from "@/storage/shared-sync";
import { retryRoomDraft, roomMessage } from "@/features/rooms/lib/session";
import { BoardGrid } from "./BoardGrid";
import { Preview } from "@/components/Preview";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";

const roles={owner:"Owner",editor:"Editor",reviewer:"Reviewer"};
const filters=["All","Created by me","Joined"] as const;
const opened=new Intl.DateTimeFormat(undefined,{month:"short",day:"numeric",year:"numeric",hour:"numeric",minute:"2-digit"});

function RoomCard({room,remove}:{room:SharedBoard;remove:()=>void}){
  const navigate=useNavigate();
  const ref=useRef<HTMLElement>(null);
  const [data,setData]=useState("");
  const [status,setStatus]=useState("Loading preview…");
  const {id,token,name,role}=room;
  useEffect(()=>{
    const controller=new AbortController();
    setData("");
    setStatus("Loading preview…");
    async function load(){
      try{
        const response=await apiFetch("/api/rooms",{method:"POST",headers:{"Content-Type":"application/json"},
          body:JSON.stringify({action:"preview",id,token}),signal:AbortSignal.any([controller.signal,AbortSignal.timeout(12000)])});
        if(response.status===404){setStatus("Room deleted or access unavailable");return;}
        if(!response.ok) throw Error();
        setData((await response.json()).data);
      }catch{if(!controller.signal.aborted) setStatus("Preview unavailable");}
    }
    const observer=new IntersectionObserver(([entry])=>{
      if(!entry.isIntersecting) return;
      observer.disconnect();
      void load();
    });
    observer.observe(ref.current);
    return ()=>{observer.disconnect();controller.abort();};
  },[id,token]);
  return <article ref={ref}>
    <button className="board-cover shared-cover" aria-label={"Open "+name+" as "+roles[role]}
      onClick={()=>navigate("#room/"+id+"/"+token)}>
      {data?<Preview data={data}/>:<span className="project-preview">{status}</span>}
      <span className="room-role">{roles[role]}</span>
    </button>
    <footer>
      <div><strong title={name}>{name}</strong><small><Clock3/>Opened {opened.format(room.opened)}</small></div>
      <button aria-label={"Remove "+name+" from Shared boards"} title="Remove shortcut" onClick={remove}><X/></button>
    </footer>
  </article>;
}

export function SharedBoards({library,query}:{library:Library;query:string}){
  const [rooms,setRooms]=useState<SharedBoard[]>();
  const [drafts,setDrafts]=useState<RoomDraft[]>([]);
  const [filter,setFilter]=useState<typeof filters[number]>("All");
  const [sort,setSort]=useState("recent");
  const [removing,setRemoving]=useState<SharedBoard>();
  const [failed,setFailed]=useState(false);
  const [offline,setOffline]=useState(false);
  const [refreshKey,setRefreshKey]=useState(0);
  useEffect(()=>{
    let generation=0;
    async function refresh(){
      const current=++generation;
      let cached=false;
      try{
        const [rows,pending]=await Promise.all([loadShared(library).catch(()=>{
          cached=true;
          return library.sharedBoards();
        }),library.roomDrafts()]);
        if(current!==generation)return;
        setRooms(rows);setDrafts(pending);setFailed(false);setOffline(cached);
      }catch{if(current===generation)setFailed(true);}
    }
    void refresh();
    window.addEventListener("focus",refresh);
    window.addEventListener("online",refresh);
    return ()=>{generation++;window.removeEventListener("focus",refresh);window.removeEventListener("online",refresh);};
  },[library,refreshKey]);
  async function retry(draft:RoomDraft){
    const room=rooms.find(r=>r.id===draft.room);
    if(!room) return;
    try{
      await retryRoomDraft(library,draft,room.token);
      setDrafts(await library.roomDrafts());
      toast.success("Room updated.");
    }catch(err){toast.error(roomMessage(err));}
  }
  async function recover(draft:RoomDraft){
    try{
      await library.create(draft.name+" (recovered)",draft.data);
      await library.removeRoomDraft(draft.client,draft.data);
      setDrafts(await library.roomDrafts());
      toast.success("Recovered a copy in My boards.");
    }catch{toast.error("Could not recover the draft. Check browser storage.");}
  }
  async function forget(){
    try{
      await removeShortcut(library,removing);
      setRooms(rows=>rows.filter(row=>row.id!==removing.id));
      setRefreshKey(n=>n+1);
      setRemoving(undefined);
    }catch{toast.error("Could not remove this shortcut.");}
  }
  if(failed) return <p role="alert">Could not load shared boards. Reload to try again.</p>;
  if(!rooms) return <p>Loading shared boards…</p>;
  const search=query.toLowerCase().trim();
  const visible=rooms.filter(r=>(filter==="All" || (filter==="Created by me")===(r.role==="owner")) &&
    r.name.toLowerCase().includes(search)).sort((a,b)=>sort==="name"?a.name.localeCompare(b.name):
      sort==="old"?a.opened-b.opened:b.opened-a.opened);
  return <>
    {offline && <p role="status">Showing saved shortcuts from this device. Cloud sync is unavailable.</p>}
    {drafts.map(d=><div className="room-actions" key={d.client}>
      <span>Unsynced: {d.name}, {opened.format(d.modified)}</span>
      {rooms.some(r=>r.id===d.room && r.role!=="reviewer") &&
        <button className="project-btn" onClick={()=>retry(d)}>Retry sync</button>}
      <button className="project-btn" onClick={()=>recover(d)}>Recover local copy</button>
    </div>)}
    <div className="categories">{filters.map(f=><button key={f} aria-pressed={filter===f} onClick={()=>setFilter(f)}>{f}</button>)}</div>
    <div className="project-section">
      <div className="project-section-title">
        <h2>{search?"Search results":"Rooms"}</h2>
        <span className="section-count">{visible.length}</span>
        {library.sync && <button className="project-btn" onClick={()=>setRefreshKey(n=>n+1)}>Refresh rooms</button>}
      </div>
      <select aria-label="Sort shared boards" value={sort} onChange={e=>setSort(e.target.value)}>
        <option value="recent">Last opened</option><option value="old">Oldest first</option><option value="name">Name A to Z</option>
      </select>
    </div>
    <BoardGrid filter={JSON.stringify([filter,query,sort])} items={visible}
      render={room=><RoomCard key={room.id} room={room} remove={()=>setRemoving(room)}/>}/>
    {!visible.length && <div className="project-empty">
      {search?<Search/>:<Users/>}
      <strong>{search?"No matching rooms":"No shared boards here yet"}</strong>
      <p>{search?"Try another board name.":filter==="Joined"?"Open an invitation link to join a room.":
        "Choose Share on a board to start a room, or open an invitation link."}</p>
    </div>}
    <Dialog open={!!removing} onOpenChange={v=>{if(!v)setRemoving(undefined);}}>
      <DialogContent className="transfer">
        <DialogTitle>Remove shortcut?</DialogTitle>
        <DialogDescription>“{removing?.name}” will disappear from {library.sync?"your account on all devices":"this browser"}. The room stays available. Keep your {removing?.role} link to reopen it.</DialogDescription>
        <div className="room-actions">
          <button className="project-btn" onClick={()=>setRemoving(undefined)}>Cancel</button>
          <button className="project-btn primary" onClick={forget}>Remove shortcut</button>
        </div>
      </DialogContent>
    </Dialog>
  </>;
}
