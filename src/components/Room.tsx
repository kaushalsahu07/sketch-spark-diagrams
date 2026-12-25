import { useReducer, useEffect, useState } from "react";
import { toast } from "sonner";
import { useNavigate } from "react-router-dom";
import { Copy, Users, MessageCircle } from "lucide-react";
import { Canvas } from "./Canvas";
import { Preview } from "./Preview";
import { Dialog,DialogContent,DialogTitle,DialogDescription } from "./ui/dialog";
import type { Library } from "@/lib/library";
import type { Editor } from "@/lib/editor";
import { Session, request } from "@/lib/session";

const message=(error:unknown)=>error instanceof Error?error.message:"Could not reach the room.";
export function Share({ed,name,close}:{ed:Editor;name:string;close:()=>void}){
  const navigate=useNavigate();
  const [busy,setBusy]=useState(false);
  async function start(){
    setBusy(true);
    try{
      if(!await ed.history.flush()) throw Error("Save the board before sharing.");
      const {id,owner}=await request<{id:string;owner:string}>({action:"create",name,data:JSON.stringify(ed.canvas.toJSON())});
      navigate("/#room/"+id+"/"+owner);
    }catch(error){toast.error(message(error));setBusy(false);}
  }
  return <Dialog open onOpenChange={()=>{if(!busy) close();}}><DialogContent className="transfer">
    <DialogTitle>Start live collaboration</DialogTitle>
    <DialogDescription>Save a shared copy of “{name}” on this server. The same links keep working until you delete the room. Your original stays in My boards.</DialogDescription>
    <p className="text-sm">Anyone with a reviewer link can view and comment. Editors can draw together and see each other’s cursors, selections and movements live. You choose which link to copy inside the room.</p>
    <button className="project-btn primary" disabled={busy} onClick={start}><Users/>{busy?"Starting…":"Start room"}</button>
  </DialogContent></Dialog>;
}

export function Room({path,library,home}:{path:string;library:Library;home:()=>void}){
  const [id,token]=path.split("/");
  const [,update]=useReducer(n=>n+1,0);
  const [session]=useState(()=>new Session(id,token,update));
  const [author,setAuthor]=useState(session.author);
  const [text,setText]=useState("");
  const [busy,setBusy]=useState(false);
  const [confirm,setConfirm]=useState(false);
  const [inviteUrl,setInviteUrl]=useState("");
  useEffect(()=>session.watch(),[session]);
  const {state:room,error}=session;
  const role=room?.role, name=room?.name;
  useEffect(()=>{
    if(!role) return;
    library.rememberRoom({id,token,role,name}).catch(()=>toast.error("Could not remember this room. Keep the link to reopen it."));
  },[library,id,token,role,name]);
  async function run(task:()=>Promise<void>){
    if(busy) return;
    setBusy(true);
    try{await task();}catch(err){toast.error(message(err));}
    finally{setBusy(false);}
  }
  async function copy(key:string){
    const url=location.origin+"/#room/"+id+"/"+key;
    try{await navigator.clipboard.writeText(url);setInviteUrl(url);toast.success("Link copied");}
    catch{setInviteUrl(url);}
  }
  const controls=(ed?:Editor)=>room && <>
      <div className="room-actions"><b>{room.role} · {room.online} online</b>
        <button className="project-btn" disabled={busy} onClick={()=>run(async()=>{
          if(ed){
            await ed.history.flush();
            session.reconcile(ed);
          }
          await library.create(room.name,ed?JSON.stringify(ed.canvas.toJSON()):room.data);toast.success("Room copy saved in My boards");
        })}>Save local copy</button>
      </div>
      <p>Changes save automatically. Reopen this room from Shared boards in this browser.</p>
      {room.role==="owner" && <>
        <p>Keep this owner URL private. Anyone with an invite link can save a copy. Localhost links work only on this device.</p>
        <div className="room-actions">
          <button className="project-btn" onClick={()=>copy(room.review)}><Copy/>Reviewer link</button>
          <button className="project-btn" onClick={()=>copy(room.edit)}><Copy/>Editor link</button>
          <button className="project-btn text-red-500" disabled={busy} onClick={()=>{
            if(!confirm) return setConfirm(true);
            void run(async()=>{
              if(ed && !await ed.history.flush()) throw Error("Save a local copy of your unsynced changes before leaving.");
              await request({action:"end",id,token});
              await library.forgetRoom(id,token).catch(()=>toast.error("Could not remove the shortcut."));
              home();
            });
          }}>{confirm?"Permanently delete for everyone":"Delete room"}</button>
          {confirm && <><button onClick={()=>setConfirm(false)}>Cancel</button>
            <p role="alert">Deleting removes the shared board and comments and disables all links. Save a local copy first to keep the drawing.</p></>}
        </div>
        {inviteUrl && <input readOnly aria-label="Invite link" value={inviteUrl} onFocus={e=>e.target.select()}/>}
      </>}
    <aside>
      <h2 className="flex gap-2 items-center"><MessageCircle size={19}/>Comments ({room.comments.length})</h2>
      <form onSubmit={e=>{e.preventDefault(); void run(async()=>{
        await request({action:"comment",id,token,text,author});setText("");
      });}}>
        <label htmlFor="peer-name">Your display name</label>
        <input id="peer-name" aria-label="Display name" placeholder="Display name" maxLength={36} value={author} onChange={e=>{session.author=e.target.value;setAuthor(e.target.value);}}/>
        <textarea aria-label="Comment" placeholder="Leave feedback…" maxLength={600} value={text} onChange={e=>setText(e.target.value)}/>
        <button className="project-btn primary" disabled={busy||!!error||!author.trim()||!text.trim()}>Post comment</button>
      </form>
      {!room.comments.length && <p>No comments yet. Start the discussion.</p>}
      {room.comments.slice().reverse().map((c,i)=><article key={i}><strong>{c.author}</strong> <small>{new Date(c.time).toLocaleTimeString()}</small><div className="whitespace-pre-wrap">{c.text}</div></article>)}
    </aside></>;
  if(room && room.role!=="reviewer") return <Canvas board={session.board} library={library} home={home} live={session} roomControls={controls}/>;
  return <main className="transfer room-page">
    <header><button className="project-btn" onClick={home}>Shared boards</button><h1>{room?.name||"Shared room"}</h1></header>
    {error && <p role="alert">{error}</p>}
    {!room && !error && <p>Opening room…</p>}
    {room && <div className="room-grid"><section><Preview data={room.data}/></section><section>{controls()}</section></div>}
  </main>;
}
