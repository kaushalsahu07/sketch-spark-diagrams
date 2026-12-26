import { useCallback, useReducer, useEffect, useState } from "react";
import { toast } from "sonner";
import { Copy, MessageCircle } from "lucide-react";
import { Canvas } from "@/features/editor/components/Canvas";
import { Preview } from "@/components/Preview";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import type { Library } from "@/storage/library";
import type { Editor } from "@/features/editor/lib/editor";
import {peerColor} from "../lib/cursor-motion";
import { Session, request, roomMessage, type Links } from "../lib/session";

function CursorControls({session}:{session:Session}){
  const list=useCallback(()=>Array.from(session.cursors.values()).filter(p=>p.view).map(p=>({id:p.client,name:p.author})),[session]);
  const [peers,setPeers]=useState(list);
  useEffect(()=>{
    let previous=JSON.stringify(list());
    return session.subscribeActivity(()=>{
      const next=list(),key=JSON.stringify(next);
      if(previous!==key){previous=key;setPeers(next);}
    });
  },[session,list]);
  return <div className="room-actions">
    <button className="project-btn" onClick={()=>session.togglePointers()}>
      {session.hidePointers?"Show cursors":"Hide cursors"}
    </button>
    {peers.filter(p=>session.cursors.has(p.id)).map(p=><button className="project-btn" key={p.id}
      aria-pressed={session.following===p.id} onClick={()=>session.setFollowing(session.following===p.id?"":p.id)}>
      <span aria-hidden="true" style={{background:peerColor(p.id),width:10,height:10,borderRadius:"50%"}}/>
      {session.following===p.id?"Stop following":"Follow"} {p.name}
    </button>)}
  </div>;
}

export function Room({path,library,home}:{path:string;library:Library;home:()=>void}){
  const [id,token]=path.split("/");
  const [,update]=useReducer(n=>n+1,0);
  const [session]=useState(()=>new Session(id,token,update,library));
  const [author,setAuthor]=useState(session.author);
  useEffect(()=>{
    const timer=setTimeout(()=>{
      const name=author.trim()||"Guest";
      if(session.author!==name){session.author=name;update();}
    },350);
    return ()=>clearTimeout(timer);
  },[session,author]);
  const [text,setText]=useState("");
  const [busy,setBusy]=useState(false);
  const [confirm,setConfirm]=useState(false);
  const [label,setLabel]=useState("");
  const [inviteRole,setInviteRole]=useState("editor");
  const [inviteUrl,setInviteUrl]=useState("");
  const [pendingAccess,setPendingAccess]=useState<{action:"rotate"|"revoke";role?:string;invite?:string}>();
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
    try{await task();}catch(err){toast.error(roomMessage(err));}
    finally{setBusy(false);}
  }
  async function copy(key:string){
    const url=location.origin+"/#room/"+id+"/"+key;
    try{await navigator.clipboard.writeText(url);setInviteUrl(url);toast.success("Link copied");}
    catch{setInviteUrl(url);}
  }
  function manage(action:"invite"|"rotate"|"revoke",role?:string,invite?:string){
    if(action!=="invite"){
      setPendingAccess({action,role,invite});
      return;
    }
    executeManage(action,role,invite);
  }
  function executeManage(action:"invite"|"rotate"|"revoke",role?:string,invite?:string){
    void run(async()=>{
      const links=await request<Links>({action,id,token,role,invite,name:label});
      Object.assign(room,links);
      setInviteUrl("");
      setPendingAccess(undefined);
      if(action==="invite") setLabel("");
      toast.success(action==="invite"?"Invitation created. Copy the new link below.":"Old link disabled.");
    });
  }
  const controls=(ed?:Editor)=>room && <>
      <div className="room-actions"><b>{room.role} ({room.online} online)</b>
        <button className="project-btn" disabled={busy} onClick={()=>run(async()=>{
          if(ed){
            await ed.history.flush();
            session.reconcile(ed);
          }
          await library.create(room.name,ed?JSON.stringify(ed.canvas.toJSON()):room.data);toast.success("Room copy saved in My boards");
        })}>Save local copy</button>
      </div>
      {ed && <CursorControls session={session}/>}
      <p>Changes save automatically. Reopen this room from Shared boards.</p>
      {session.recoveryError && <p role="alert">{session.recoveryError}</p>}
      {room.role==="owner" && <>
        <p>Keep this owner URL private. Anyone with an invite link can save a copy. Localhost links work only on this device.</p>
        <div className="room-actions">
          <button className="project-btn" onClick={()=>copy(room.review)}><Copy/>Reviewer link</button>
          <button className="project-btn" onClick={()=>copy(room.edit)}><Copy/>Editor link</button>
          <button className="project-btn text-danger" disabled={busy} onClick={()=>{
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
        <details>
          <summary>Manage access</summary>
          <p>Replacing a shared link disconnects everyone using it. Individual invitations stay active.</p>
          <div className="room-actions">
            {["editor","reviewer"].map(r=><button className="project-btn" key={r} disabled={busy} onClick={()=>manage("rotate",r)}>Replace {r} link</button>)}
          </div>
          <p>Create a separate link for each person. Anyone with that link can use it until you revoke it.</p>
          <div className="room-actions">
            <input aria-label="Invitation name" placeholder="Invitation name" value={label} maxLength={48} onChange={e=>setLabel(e.target.value)}/>
            <select aria-label="Invitation role" value={inviteRole} onChange={e=>setInviteRole(e.target.value)}>
              <option value="editor">Editor</option><option value="reviewer">Reviewer</option>
            </select>
            <button className="project-btn" disabled={!label.trim()||busy} onClick={()=>manage("invite",inviteRole)}>Create link</button>
          </div>
          {room.invites?.map(i=><div key={i.token} className="room-actions">
            <span>{i.label} ({i.role})</span>
            <button className="project-btn" onClick={()=>copy(i.token)}>Copy</button>
            <button className="project-btn" disabled={busy} onClick={()=>manage("revoke",undefined,i.token)}>Revoke</button>
          </div>)}
        </details>
        {inviteUrl && <input readOnly aria-label="Invite link" value={inviteUrl} onFocus={e=>e.target.select()}/>}
      </>}
    <aside>
      <h2 className="flex gap-2 items-center"><MessageCircle size={19}/>Comments ({room.comments.length})</h2>
      <form onSubmit={e=>{e.preventDefault(); void run(async()=>{
        await request({action:"comment",id,token,text,author});setText("");
      });}}>
        <label htmlFor="peer-name">Your display name</label>
        <input id="peer-name" aria-label="Display name" placeholder="Display name" maxLength={36} value={author} onChange={e=>setAuthor(e.target.value)}/>
        <textarea aria-label="Comment" placeholder="Leave feedback…" maxLength={600} value={text} onChange={e=>setText(e.target.value)}/>
        <button className="project-btn primary" disabled={busy||!!error||!author.trim()||!text.trim()}>Post comment</button>
      </form>
      {!room.comments.length && <p>No comments yet. Start the discussion.</p>}
      {room.comments.slice().reverse().map((c,i)=><article key={i}><strong>{c.author}</strong> <small>{new Date(c.time).toLocaleTimeString()}</small><div className="whitespace-pre-wrap">{c.text}</div></article>)}
    </aside></>;
  const accessDialog = <Dialog open={!!pendingAccess} onOpenChange={open=>{if(!open&&!busy)setPendingAccess(undefined);}}>
    <DialogContent className="transfer max-w-md">
      <DialogTitle>{pendingAccess?.action==="rotate"?"Replace shared link?":"Revoke invitation?"}</DialogTitle>
      <DialogDescription>{pendingAccess?.action==="rotate"
        ? "Disable the shared "+pendingAccess.role+" link and disconnect everyone using it?"
        : "Disable this invitation and disconnect everyone using it?"}</DialogDescription>
      <div className="flex flex-wrap justify-end gap-2">
        <button className="project-btn" disabled={busy} onClick={()=>setPendingAccess(undefined)}>Cancel</button>
        <button className="project-btn trash-confirm" disabled={busy} onClick={()=>pendingAccess && executeManage(pendingAccess.action,pendingAccess.role,pendingAccess.invite)}>
          {pendingAccess?.action==="rotate"?"Replace link":"Revoke link"}
        </button>
      </div>
    </DialogContent>
  </Dialog>;
  if(room && room.role!=="reviewer") return <><Canvas board={session.board} library={library} home={home} live={session} roomControls={controls}/>{accessDialog}</>;
  return <main className="transfer room-page">
    <header><button className="project-btn" onClick={home}>Shared boards</button><h1>{room?.name||"Shared room"}</h1></header>
    {error && <p role="alert">{error}</p>}
    {!room && !error && <p>Opening room…</p>}
    {room && <div className="room-grid"><section><Preview data={room.data}/></section><section>{controls()}</section></div>}
    {accessDialog}
  </main>;
}
