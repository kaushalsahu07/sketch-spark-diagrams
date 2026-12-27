import { useCallback, useContext, useEffect, useState } from "react";
import {AuthPromptContext} from "@/cloud/account";
import { useLocation, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Canvas } from "@/features/editor/components/Canvas";
import { Dashboard } from "@/features/dashboard/components/Dashboard";
import { Room } from "@/features/rooms/components/Room";
import { recoverDraft } from "@/storage/board-session";
import { openLibrary, type Library, type Board } from "@/storage/library";
import "@/features/dashboard/projects.css";
import "@/features/rooms/rooms.css";
import {accountId} from "@/cloud/api";
import {PersonalSync} from "@/storage/personal-sync";
import {importShortcuts} from "@/storage/shared-sync";

async function loadLibrary() {
  const account=accountId();
  const library=await openLibrary(account?"sketchspark-projects-"+account:undefined);
  try {
    if(!account) await library.migrate(localStorage);
  } catch {
    toast.error("Could not migrate a saved drawing. The original data is still in browser storage.");
  }
  try {
    const prefix="sketchspark.pending.";
    const keys=Object.keys(sessionStorage).filter(key=>key.startsWith(prefix));
    for(const key of keys){
      const item=await library.get(key.slice(prefix.length));
      if(!item) continue;
      try { await recoverDraft(library,item); }
      catch { toast.error("Could not recover an interrupted save for "+item.name); }
    }
  }catch{ /* Session storage can be disabled independently of IndexedDB. */ }
  if(account){
    library.sync=new PersonalSync(library,account,message=>toast.warning(message));
    await Promise.all([library.sync.schedule(),importShortcuts(library).catch(()=>{
      toast.warning("Shared board links are still on this device. Open Shared boards when online to retry.");
    })]);
  }
  return library;
}

export default function Index() {
  const prompt=useContext(AuthPromptContext);
  const [library,setLibrary]=useState<Library>();
  const [board,setBoard]=useState<Board>();
  const [failed,setFailed]=useState(false);
  const {hash}=useLocation();
  const navigate=useNavigate();
  const id=hash.startsWith("#board/")?hash.slice(7):"";
  const shared=useCallback(()=>navigate("/#shared"),[navigate]);
  const home=useCallback(()=>navigate("/"),[navigate]);
  useEffect(()=>{
    const sync=library?.sync;
    if(!sync)return;
    const retry=()=>{void sync.schedule();};
    window.addEventListener("online",retry);
    return ()=>{window.removeEventListener("online",retry);sync.stop();};
  },[library]);
  useEffect(()=>{
    let active=true;
    loadLibrary().then(value=>{if(active) setLibrary(value); else value.db.close();})
      .catch(()=>setFailed(true));
    return ()=>{active=false;};
  },[]);
  useEffect(()=>{
    if (!library || !id) { setBoard(undefined); return; }
    let active=true;
    library.get(id).then(next=>{
      if (!active) return;
      if (next && !next.trashed) setBoard(next);
      else {toast.error("Board unavailable. Check the Trash.");home();}
    }).catch(()=>{if(active) home();});
    return ()=>{active=false;};
  },[library,id,home]);
  if(failed) return <main className="workspace-loading"><div className="workspace-loading-card"><strong>Storage unavailable</strong><p>Enable IndexedDB and reload to access your boards.</p></div></main>;
  if (!library || id && board?.id!==id) return <main className="workspace-loading" aria-busy="true">
    <div className="workspace-loading-card">
      <p>Opening workspace…</p>
      <div className="workspace-skeleton" aria-hidden="true" />
      <div className="workspace-skeleton short" aria-hidden="true" />
    </div>
  </main>;
  if (hash.startsWith("#room/") && prompt) return <main className="workspace-loading"><div className="workspace-loading-card">
    <p>Sign in to join this shared board.</p>
    <button className="project-btn primary" onClick={()=>prompt("login")}>Sign in</button>
    <button className="project-btn" onClick={home}>Back to dashboard</button>
  </div></main>;
  if (hash.startsWith("#room/")) return <Room key={hash} path={hash.slice(6)} library={library} home={shared}/>;
  if (id) return <Canvas key={board.id} board={board} library={library} home={home}/>;
  return <Dashboard library={library} open={key=>navigate("#board/"+key)}/>;
}
