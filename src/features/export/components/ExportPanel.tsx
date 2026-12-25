import { useMemo, useRef, useState } from "react";
import type { Canvas } from "fabric";
import { ArrowDownToLine, FileJson, FileText, Braces, Image, Upload, FileCode, Copy } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Preview } from "@/components/Preview";
import { MAX_BYTES, readProject } from "@/shared/validation/project";
import { example, flowProject, toMermaid } from "@/shared/diagrams/mermaid";
import { download, exportDrawing, snapshot, type Format } from "../lib/transfer";
import { toast } from "sonner";

type Props = {
  canvas?:Canvas; name?:string; dark?:boolean;
  onImport:(data:string,title:string,mermaid:boolean)=>Promise<void> | void;
  onClose:()=>void;
};
const formats = [
  ["png","PNG",Image],["svg","SVG",FileCode],["pdf","PDF",FileText],
  ["json","JSON",FileJson],["mmd","Mermaid",Braces],
] as const;

export function ExportPanel({canvas,name="Imported board",dark,onImport,onClose}:Props) {
  const [title,setTitle]=useState(name);
  const [tab,setTab]=useState<"export"|"json"|"mermaid">(canvas?"export":"mermaid");
  const [format,setFormat]=useState<Format>("png");
  const [selection,setSelection]=useState(false);
  const [source,setSource]=useState(example);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const input=useRef<HTMLInputElement>(null);
  const count=canvas?.getActiveObjects().length || 0;
  const data=useMemo(()=>canvas && snapshot(canvas,selection),[canvas,selection]);
  const preview=useMemo<{data?:string;code?:string;omitted?:number;error?:string}>(()=>{
    try {
      if (tab==="mermaid") return {data:flowProject(source)};
      if (tab==="export" && format==="mmd") return toMermaid(data.objects);
    } catch(e) { return {error:e.message}; }
    return {};
  },[tab,format,source,data]);
  function switchTab(next:typeof tab) { setTab(next); setError(""); }
  async function run(action:()=>Promise<void>) {
    setError("");
    setBusy(true);
    try { await action(); } catch(e) { setError(e instanceof Error?e.message:"Please try again."); }
    finally { setBusy(false); }
  }
  async function read(file?:File) {
    if (!file) return;
    await run(async()=>{
      if (file.size>(tab==="json"?MAX_BYTES:120000)) throw Error("This file is too large.");
      const content=await file.text();
      if (!input.current) return;
      const filename=file.name.replace(/\.[^.]*$/,"");
      if (tab==="mermaid") {setSource(content); setTitle(filename); return;}
      try { readProject(JSON.parse(content)); }
      catch {throw Error("Choose a valid SketchSpark JSON file. No changes were made.");}
      await onImport(content,filename,false);
    });
  }
  const submit=()=>run(async()=>{
    const filename=title.trim() || "SketchSpark";
    if (tab==="mermaid") {
      await onImport(preview.data,filename,true);
      return;
    }
    download(await exportDrawing(data,format,filename,dark),filename+"."+format);
    toast.success("Export ready");
  });

  return <Dialog open onOpenChange={open=>{if(!open && !busy) onClose();}}>
    <DialogContent className="transfer">
      <DialogTitle>{canvas?"Export & import":"Import a board"}</DialogTitle>
      <DialogDescription>{canvas?"Choose a file format or bring a diagram onto your canvas.":"Create a new board from Mermaid code or a saved project."}</DialogDescription>
      <div className="project-tabs">
        {canvas && <button aria-pressed={tab==="export"} onClick={()=>switchTab("export")}>Export</button>}
        <button aria-pressed={tab==="mermaid"} onClick={()=>switchTab("mermaid")}>Import Mermaid</button>
        <button aria-pressed={tab==="json"} onClick={()=>switchTab("json")}>Import JSON</button>
      </div>
      {(tab==="export" || tab==="mermaid" && !canvas) && <label>{tab==="export"?"File name":"Board name"}
        <input value={title} maxLength={64} onChange={e=>setTitle(e.target.value)}/></label>}
      {tab==="export" ? <>
        {count>0 && <div className="project-tabs">
          <button aria-pressed={!selection} onClick={()=>setSelection(false)}>Full board</button>
          <button aria-pressed={selection} onClick={()=>setSelection(true)}>Selection ({count})</button>
        </div>}
        <div className="formats">{formats.map(([key,label,Icon])=><button key={key} aria-pressed={format===key}
          onClick={()=>{setFormat(key);setError("");}}><Icon size={21}/>{label}</button>)}</div>
        {format==="mmd" && preview.code && <>
          <textarea aria-label="Mermaid output" readOnly value={preview.code}/>
          <button className="project-btn" onClick={()=>run(async()=>{await navigator.clipboard.writeText(preview.code);toast.success("Copied Mermaid code");})}><Copy/>Copy code</button>
          <small>Exports node labels and connected links. Layout and styling are recalculated.{preview.omitted>0 && " Skipped "+preview.omitted+" unsupported or unconnected objects."}</small>
        </>}
        {format==="pdf" && <small>One A4 page, fitted to the diagram in portrait or landscape.</small>}
        {format==="json" && <small>Save editable shapes, styles, labels and connections.</small>}
      </> : <>
        {tab==="mermaid" ? <>
          <small>Paste a Mermaid flowchart or graph. Use TD, TB, BT, LR or RL. Shapes and connectors stay editable.</small>
          <textarea aria-label="Mermaid input" spellCheck={false} value={source} maxLength={30000}
            onChange={e=>{setSource(e.target.value);setError("");}}/>
          {preview.data && <Preview data={preview.data}/>}
        </> : <small>{canvas?"Replaces the current canvas. You can undo this change.":"Choose a SketchSpark JSON export up to 5 MB."}</small>}
        <input type="file" hidden ref={input} accept={tab==="json"?".json":".mmd,.mermaid,.txt,.md"} onChange={e=>{read(e.target.files?.[0]);e.target.value="";}}/>
        <button className="project-btn" disabled={busy} onClick={()=>input.current?.click()}><Upload/>Choose {tab==="json"?"JSON":"Mermaid"} file</button>
      </>}
      {(error || preview.error) && <small role="alert">{error||preview.error}</small>}
      {tab!=="json" && <button className="project-btn primary" disabled={busy || !!preview.error || tab==="export" && !data?.objects.length && format!=="json"} onClick={submit}>
        <ArrowDownToLine/>{busy?"Working…":tab==="mermaid"?(canvas?"Insert diagram":"Create board"):"Export as "+(format==="mmd"?"Mermaid":format.toUpperCase())}</button>}
    </DialogContent>
  </Dialog>;
}
