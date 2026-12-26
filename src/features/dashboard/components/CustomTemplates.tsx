import {useEffect,useState} from "react";
import {Pencil,Trash2} from "lucide-react";
import {toast} from "sonner";
import {Dialog,DialogContent,DialogTitle,DialogDescription} from "@/components/ui/dialog";
import {Preview} from "@/components/Preview";
import type {Library,CustomTemplate} from "@/storage/library";
import type {Editor} from "@/features/editor/lib/editor";
import {snapshot} from "@/features/export/lib/transfer";

type Props={library:Library;query?:string;onChoose:(template:CustomTemplate)=>void};
export function CustomTemplates({library,query="",onChoose}:Props){
  const [templates,setTemplates]=useState<CustomTemplate[]>();
  const [edit,setEdit]=useState<{item:CustomTemplate;remove:boolean}>();
  const [title,setTitle]=useState("");
  const [busy,setBusy]=useState(false);
  useEffect(()=>{
    library.templates().then(setTemplates).catch(()=>toast.error("Could not load your templates."));
  },[library]);
  async function change(){
    if(busy) return;
    setBusy(true);
    try{
      if(edit.remove) await library.deleteTemplate(edit.item.id);
      else await library.renameTemplate(edit.item.id,title);
      setTemplates(await library.templates());
      setEdit(undefined);
    }catch{toast.error("Could not update this template.");}
    finally{setBusy(false);}
  }
  if(!templates) return <p>Loading templates…</p>;
  const visible=templates.filter(item=>item.name.toLowerCase().includes(query.trim().toLowerCase()));
  return <>
    {!visible.length && <p className="py-3 text-sm">{templates.length?"No matching personal templates.":"Save a board or a selection from the editor to reuse it here."}</p>}
    <div className="grid gap-3" style={{gridTemplateColumns:"repeat(auto-fill,minmax(min(205px,100%),1fr))"}}>
      {visible.map(item=><article key={item.id} className="rounded-xl border p-2">
        <button className="block w-full text-left" onClick={()=>onChoose(item)}>
          <Preview data={item.data}/><strong className="block truncate px-1 pt-2 text-sm">{item.name}</strong>
        </button>
        <div className="flex gap-4 px-1 pt-2 text-xs">
          <button className="flex items-center gap-1 py-1" onClick={()=>{setTitle(item.name);setEdit({item,remove:false});}}><Pencil size={13}/>Rename</button>
          <button className="flex items-center gap-1 py-1 text-red-500" onClick={()=>setEdit({item,remove:true})}><Trash2 size={13}/>Delete</button>
        </div>
      </article>)}
    </div>
    {edit && <Dialog open onOpenChange={v=>{if(!v) setEdit(undefined);}}>
      <DialogContent className="transfer">
        <DialogTitle>{edit.remove?"Delete template?":"Rename template"}</DialogTitle>
        <DialogDescription>{edit.remove?"Deleting “"+edit.item.name+"” keeps boards created from it.":"Choose a name for this template."}</DialogDescription>
        <form onSubmit={e=>{e.preventDefault();void change();}}>
          {!edit.remove&&<input aria-label="Template name" value={title} maxLength={64} onChange={e=>setTitle(e.target.value)}/>}
          <div className="mt-3 flex justify-end gap-2">
            <button type="button" className="project-btn" onClick={()=>setEdit(undefined)}>Cancel</button>
            <button className="project-btn primary" disabled={busy||!edit.remove&&!title.trim()}>{edit.remove?"Delete":"Rename"}</button>
          </div>
        </form>
      </DialogContent>
    </Dialog>}
  </>;
}

export function TemplateDialog({library,ed,close,stale}:{library:Library;ed:Editor;close:()=>void;stale:()=>boolean}){
  const [title,setTitle]=useState("");
  const [selection,setSelection]=useState(!!ed.selected.length);
  const [version,setVersion]=useState(0);
  const [busy,setBusy]=useState(false);
  async function save(){
    if(!title.trim()||busy) return;
    setBusy(true);
    try{
      const data=JSON.stringify(snapshot(ed.canvas,selection));
      await library.saveTemplate(title,data);
      setTitle("");setVersion(n=>n+1);toast.success("Template saved on this device.");
    }catch(error){toast.error(error instanceof Error?error.message:"Could not save template.");}
    finally{setBusy(false);}
  }
  return <Dialog open onOpenChange={v=>{if(!v) close();}}>
    <DialogContent className="transfer max-w-2xl max-h-[85dvh] overflow-y-auto">
      <DialogTitle>My templates</DialogTitle>
      <DialogDescription>Templates stay in this browser. Choose one to insert a copy in open space.</DialogDescription>
      {!!ed.items.length && <form className="flex flex-wrap items-center gap-2" onSubmit={e=>{e.preventDefault();void save();}}>
        <input aria-label="New template name" className="min-w-0 flex-1" placeholder="Template name" maxLength={64} value={title} onChange={e=>setTitle(e.target.value)}/>
        <select aria-label="Save template from" value={selection?"selection":"board"} onChange={e=>setSelection(e.target.value==="selection")}>
          <option value="board">Whole board</option>
          {!!ed.selected.length && <option value="selection">Selection</option>}
        </select>
        <button disabled={busy||!title.trim()} className="project-btn primary">Save template</button>
      </form>}
      <CustomTemplates key={version} library={library} onChoose={item=>{
        if(stale()) return toast.error("Room changed. Reopen templates after syncing.");
        try{ed.insert(item.data,"center");close();}catch(error){toast.error(error.message);}
      }}/>
    </DialogContent>
  </Dialog>;
}
