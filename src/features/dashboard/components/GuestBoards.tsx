import {useContext,useEffect,useState} from "react";
import {CloudUpload} from "lucide-react";
import {toast} from "sonner";
import {AccountContext} from "@/cloud/account";
import {Dialog,DialogContent,DialogTitle,DialogDescription} from "@/components/ui/dialog";
import {openLibrary,type BoardInfo,type Library} from "@/storage/library";
import {availableBoards,importBoards} from "@/storage/guest-import";

export function GuestBoards({account}:{account:Library}){
  const user=useContext(AccountContext);
  const [boards,setBoards]=useState<BoardInfo[]>([]);
  const [open,setOpen]=useState(false);
  const [busy,setBusy]=useState(false);
  const [selected,setSelected]=useState(new Set<string>());
  const [error,setError]=useState("");
  useEffect(()=>{
    let active=true;
    async function load(){
      const guest=await openLibrary();
      try{
        await guest.migrate(localStorage);
        const items=await availableBoards(guest,account);
        if(active)setBoards(items.sort((a,b)=>b.modified-a.modified));
      }finally{guest.db.close();}
    }
    load().catch(()=>{if(active)toast.warning("Couldn’t check this browser for offline boards.");});
    return ()=>{active=false;};
  },[account]);
  if(!boards.length)return null;
  async function submit(){
    if(busy||!selected.size)return;
    setBusy(true);setError("");
    try{
      const guest=await openLibrary();
      try{
        const result=await importBoards(guest,account,boards.filter(b=>selected.has(b.id)));
        setBoards(await availableBoards(guest,account));
        setOpen(false);
        if(result.failed||result.changed)toast.warning("Some boards changed or couldn’t be copied. Review the remaining boards and try again.");
        if(result.skipped)toast.message("Boards already in your account were skipped.");
        if(result.copied){
          const count=result.copied===1?"1 board":result.copied+" boards";
          if(account.sync?.isCurrent())toast.success(count+" synced to your account.");
          else toast.message(count+" saved locally in your account. Cloud sync will retry.");
        }
      }finally{guest.db.close();}
    }catch{setError("Couldn’t finish syncing. Check your connection and try again. Your offline boards are safe.");}
    finally{setBusy(false);}
  }
  return <div className="guest-boards">
    <CloudUpload aria-hidden="true"/>
    <div><strong>{boards.length} offline {boards.length===1?"board":"boards"} in this browser</strong>
      <p>Choose which boards to copy to your account.</p></div>
    <button className="project-btn" onClick={()=>{setSelected(new Set());setError("");setOpen(true);}}>Review offline boards</button>
    <Dialog open={open} onOpenChange={value=>{if(!busy)setOpen(value);}}>
      <DialogContent className="transfer guest-transfer">
        <DialogTitle>Sync offline boards</DialogTitle>
        <DialogDescription>Copy selected boards to {user?.email||"your account"} once. Originals stay in this browser. Future guest edits stay separate.</DialogDescription>
        <button className="project-btn" disabled={busy} onClick={()=>setSelected(new Set(selected.size===boards.length?[]:boards.map(b=>b.id)))}>
          {selected.size===boards.length?"Clear selection":"Select all"}
        </button>
        <div className="guest-list">{boards.map(board=><label key={board.id}>
          <input type="checkbox" disabled={busy} checked={selected.has(board.id)} onChange={e=>{
            const next=new Set(selected);
            if(e.target.checked)next.add(board.id);else next.delete(board.id);
            setSelected(next);
          }}/>
          <span>{board.name}<small>{new Date(board.modified).toLocaleString()}</small></span>
        </label>)}</div>
        <small>Matching boards are skipped. Different drawings with the same name get a new name.</small>
        {error && <p role="alert">{error}</p>}
        <div className="guest-actions">
          <button className="project-btn" disabled={busy} onClick={()=>setOpen(false)}>Not now</button>
          <button className="project-btn primary" disabled={busy||!selected.size} onClick={submit}>
            {busy?"Syncing…":"Sync selected ("+selected.size+")"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  </div>;
}
