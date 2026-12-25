import { useState } from "react";
import { toast } from "sonner";
import { useNavigate } from "react-router-dom";
import { Users } from "lucide-react";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import type { Editor } from "@/features/editor/lib/editor";
import { request, roomMessage } from "../lib/session";

export function ShareDialog({ed,name,close}:{ed:Editor;name:string;close:()=>void}){
  const navigate=useNavigate();
  const [busy,setBusy]=useState(false);
  async function start(){
    setBusy(true);
    try{
      if(!await ed.history.flush()) throw Error("Save the board before sharing.");
      const {id,owner}=await request<{id:string;owner:string}>({action:"create",name,data:JSON.stringify(ed.canvas.toJSON())});
      navigate("/#room/"+id+"/"+owner);
    }catch(error){toast.error(roomMessage(error));setBusy(false);}
  }
  return <Dialog open onOpenChange={()=>{if(!busy) close();}}><DialogContent className="transfer">
    <DialogTitle>Start live collaboration</DialogTitle>
    <DialogDescription>Save a shared copy of “{name}” on this server. The same links keep working until you delete the room. Your original stays in My boards.</DialogDescription>
    <p className="text-sm">Anyone with a reviewer link can view and comment. Editors can draw together and see each other’s cursors, selections and movements live. You choose which link to copy inside the room.</p>
    <button className="project-btn primary" disabled={busy} onClick={start}><Users/>{busy?"Starting…":"Start room"}</button>
  </DialogContent></Dialog>;
}
