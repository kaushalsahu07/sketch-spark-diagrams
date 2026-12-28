import {apiFetch} from "../../../cloud/api.ts";
import {useEffect,useRef,useState,type FormEvent} from "react";
import {Sparkles,Send,LoaderCircle} from "lucide-react";
import {FabricText} from "fabric";
import type {Editor} from "@/features/editor/lib/editor";
import {connectedDiagram} from "@/features/editor/lib/diagram";
import {simplifyLabels} from "../lib/labels";
import {Dialog,DialogContent,DialogTitle,DialogDescription} from "@/components/ui/dialog";

import {Preview} from "@/components/Preview";

import {flowProject,toMermaid} from "@/shared/diagrams/mermaid";

import {useTheme} from "@/contexts/theme";
import "../assistant.css";

type Props={ed:Editor;stale?:()=>boolean;onClose:()=>void};
type Placement="center"|"right"|"below"|"custom";

export function AIAssistant({ed,onClose,stale}:Props){
  const {canvas}=ed;
  const changed="The board changed or lost connection. Reopen the assistant after syncing.";
  const [source]=useState(()=>{
    const all=ed.items;
    const items=connectedDiagram(all,ed.selected);
    const scope=new Set(items);
    const data=JSON.stringify({objects:items.length?canvas.toJSON().objects.filter((_,i)=>scope.has(all[i])):[]});
    const count=items.filter(o=>!o.labelFor&&!o.connection).length;
    try{
      const {code,omitted}=toMermaid(JSON.parse(data).objects);
      if(!omitted && !items.some(o=>o.locked) && count<=14) return {items,data,count,code};
    }catch{ /* Unsupported selections can still be used for creating a new diagram. */ }
    return {items,data,count,code:""};
  });
  const [editing,setEditing]=useState(!!source.code);
  const [kind,setKind]=useState<"diagram"|"flowchart">("flowchart");
  const [level,setLevel]=useState<"simple"|"medium">(source.count>7?"medium":"simple");
  const [placement,setPlacement]=useState<Placement>("center");
  const [placing,setPlacing]=useState(false);
  const [prompt,setPrompt]=useState("");
  const [quota,setQuota]=useState<{remaining:number;resetAt:number}>();
  useEffect(()=>{
    if(!quota) return;
    const timer=setTimeout(()=>setQuota(undefined),Math.max(0,quota.resetAt-Date.now()));
    return ()=>clearTimeout(timer);
  },[quota]);
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const [flow,setFlow]=useState<{code:string;data:string}>();
  const [confirm,setConfirm]=useState(false);
  const [review,setReview]=useState<Awaited<ReturnType<typeof simplifyLabels>>>();
  const [excluded,setExcluded]=useState(new Set<string>());
  const [targets]=useState(()=>{
    const locked=new Set(ed.items.filter(o=>o.locked&&o.nodeId).map(o=>o.nodeId));
    return (source.items.length?source.items:ed.items)
      .filter((o):o is FabricText=>o instanceof FabricText && !o.locked && !locked.has(o.labelFor));
  });
  const {theme}=useTheme();
  const controller=useRef<AbortController>();
  useEffect(()=>()=>controller.current?.abort(),[]);
  const context=flow?.code??(editing?source.code:"");
  const suggestions=context?["Add error handling","Show missing decisions"]:
    kind==="diagram"?["Online store architecture","Team org chart","Library system"]:["User sign-up","Order delivery","Leave approval"];
  function showFlow(code:string){
    setFlow({code,data:flowProject(code)});
    setError("");
    setConfirm(false);
  }
  async function simplify(){
    setBusy(true);setError("");setExcluded(new Set());setConfirm(false);
    controller.current=new AbortController();
    try{
      const items:{text?:string}[]=flow?JSON.parse(flow.data).objects:targets;
      const labels=items.flatMap(o=>o.text?[o.text]:[]);
      setReview(await simplifyLabels(labels,async unknown=>{
        const res=await apiFetch("/api/ai",{method:"POST",headers:{"Content-Type":"application/json"},
          body:JSON.stringify({mode:"labels",labels:unknown}),
          signal:AbortSignal.any([controller.current.signal,AbortSignal.timeout(50000)])});
        if(!res.ok) throw Error(res.status===422?"AI label request blocked.":"AI unavailable. Local suggestions are still available.");
        return JSON.parse((await res.json()).text).labels;
      }));
    }finally{setBusy(false);}
  }
  function applyLabels(){
    const replacement=(text:string)=>excluded.has(text)?text:review.changes.get(text)??text;
    if(flow){
      const project=JSON.parse(flow.data);
      for(const o of project.objects) if(o.text) o.text=replacement(o.text);
      setFlow({...flow,data:JSON.stringify(project),code:toMermaid(project.objects).code});
      setReview(undefined);
    }else{
      if(stale?.() || targets.some(item=>item.locked||!ed.items.includes(item))) return setError(changed);
      canvas.discardActiveObject();
      for(const o of targets){
        const text=replacement(o.text);
        if(text!==o.text){o.set("text",text);o.setCoords();}
      }
      ed.finish();
      onClose();
    }
  }
  const canSimplify=!!flow || targets.some(o=>o.text.trim());
  const simplifyPrompt=canSimplify && /^(simplify|shorten) (the |my |all )?(diagram |flowchart )?labels[.!]?$/i.test(prompt.trim());
  async function submit(e:FormEvent){
    e.preventDefault();
    if(!prompt.trim()||busy) return;
    if(simplifyPrompt) return simplify();
    if(context.length>16000) return;
    setError("");
    setConfirm(false);
    setBusy(true);
    controller.current=new AbortController();
    try{
      const res=await apiFetch("/api/ai",{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({mode:"generate",prompt:prompt.trim(),theme,context,kind,level}),
        signal:AbortSignal.any([controller.current.signal,AbortSignal.timeout(50000)])});
      if(res.status===429){
        const detail=await res.json().catch(()=>null);
        if(detail?.quota){setQuota(detail.quota);return;}
        throw Error(detail?.text==="Daily AI request limit reached."?detail.text:"Please wait a minute before trying again.");
      }
      if(res.status===504) throw Error("AI generation timed out. You still have your preview credit. Try again.");
      if(!res.ok) throw Error(res.status===503?"AI is unavailable. Auto-layout works locally.":
        res.status===422?"Request or response blocked. Check the prompt and diagram labels.":"Could not process this request. Try again.");
      const {text,quota:usage}=await res.json();
      setQuota(usage);
      const result=JSON.parse(text);
      if(typeof result.code==="string"){
        showFlow(result.code);
        setPrompt("");
      }else throw Error("Could not read this diagram. Try again.");
    }catch(err){
      setError(err.name==="TimeoutError"?"The server took too long to respond. Please try again.":
        err instanceof SyntaxError?"Invalid response. Check the AI server.":err.message);
    }finally{setBusy(false);}
  }
  useEffect(()=>{
    if(!placing || !flow) return;
    const unsubscribe=canvas.on("mouse:down",({scenePoint})=>{
      if(stale?.()){setError(changed);setPlacing(false);return;}
      try{ed.insert(flow.data,scenePoint);onClose();}
      catch(err){setError(err.message);setPlacing(false);}
    });
    return ()=>{unsubscribe();};
  },[canvas,ed,placing,flow,onClose,stale]);
  function place(replace=false){
    if(!flow) return;
    if(stale?.()) return setError(changed);
    if(!replace && placement==="custom"){setPlacing(true);return;}
    try{
      ed.insert(flow.data,replace || placement==="custom"?"center":placement,replace?source.items:[]);
      onClose();
    }catch(err){setError(err.message);}
  }
  if(placing) return <div className="fixed z-40 top-20 left-1/2 -translate-x-1/2 flex items-center gap-3 rounded-xl bg-background text-foreground shadow-xl p-3 text-sm">
    Click a blank spot on the canvas <button onClick={()=>setPlacing(false)}>Cancel</button>
  </div>;
  if(review) return <Dialog open onOpenChange={open=>{if(!open) setReview(undefined);}}>
    <DialogContent className="transfer assistant">
      <DialogTitle>Simplify labels</DialogTitle>
      <DialogDescription>{review.unknown ? review.unknown+" unique labels needed AI help.":"Handled locally. No AI request needed."}
        {review.skipped>0 && " Long or multiline labels were skipped."}</DialogDescription>
      {error && <p role="alert">{error}</p>}
      {review.warning && <p role="alert">{review.warning}</p>}
      {!review.changes.size && <p>No label changes suggested.</p>}
      {[...review.changes].map(([before,after])=><label key={before} className="ai-check break-words">
        <input type="checkbox" className="shrink-0" checked={!excluded.has(before)} onChange={()=>{
          const next=new Set(excluded);
          if(!next.delete(before)) next.add(before);
          setExcluded(next);
        }}/>
        <span className="min-w-0">{before} → <strong>{after}</strong></span>
      </label>)}
      <div className="flex gap-2">
        <button className="project-btn" onClick={()=>setReview(undefined)}>Back</button>
        <button className="project-btn primary flex-1" disabled={excluded.size===review.changes.size} onClick={applyLabels}>Apply changes</button>
      </div>
    </DialogContent>
  </Dialog>;
  return <Dialog open onOpenChange={open=>{if(!open) onClose();}}>
    <DialogContent className="transfer assistant">
      <DialogTitle className="flex items-center gap-3"><span className="ai-mark"><Sparkles size={19}/></span>
        {flow?"Review diagram":"AI diagram builder"}</DialogTitle>
      <DialogDescription className="sr-only">Create a diagram or edit a selected workflow.</DialogDescription>
      {!flow && <>
        {source.code?<div className="ai-choice">
          <button aria-pressed={!editing} disabled={busy} onClick={()=>{setEditing(false);setPrompt("");setError("");}}>Create new</button>
          <button aria-pressed={editing} disabled={busy} onClick={()=>{setEditing(true);setPrompt("");setError("");}}>Edit selection</button>
        </div>:<small>{source.items.length?"Choose an unlocked diagram with up to 14 connected shapes to edit. Groups and freehand drawings are unsupported.":"To edit a diagram, select a shape on the canvas before opening Ask AI."}</small>}
        {editing && <div className="ai-source"><Preview data={source.data}/><div>
          <strong>{source.count} selected {source.count===1?"shape":"shapes"}</strong>
          <p>Includes connected steps and labels. Other diagrams stay unchanged.</p>
        </div></div>}
        <div className="ai-options">
          <label>Type<select disabled={busy} value={kind} onChange={e=>setKind(e.target.value as typeof kind)}>
            <option value="flowchart">Flowchart</option><option value="diagram">Diagram</option></select></label>
          <label>Detail<select disabled={busy} value={level} onChange={e=>setLevel(e.target.value as typeof level)}>
            <option value="simple" disabled={editing && source.count>7}>Simple (up to 7)</option>
            <option value="medium">Medium (up to 14)</option></select></label>
        </div>
      </>}
      {flow && <>
        <Preview data={flow.data}/>
        {!editing && <label>Placement<select value={placement} onChange={e=>setPlacement(e.target.value as Placement)}>
          <option value="center">Center (find blank space)</option><option value="right">Right of existing work</option>
          <option value="below">Below existing work</option><option value="custom">Choose on canvas</option>
        </select></label>}
        <div className="flex flex-wrap gap-2">
          {editing && <button className="project-btn primary" disabled={busy} onClick={()=>confirm?place(true):setConfirm(true)}>
            {confirm?"Confirm replacement":"Replace selection"}</button>}
          <button className={"project-btn"+(editing?"":" primary")} disabled={busy} onClick={()=>place()}>
            {editing?"Add as copy":"Add to canvas"}</button>
          <button className="project-btn" disabled={busy} onClick={()=>{setFlow(undefined);setConfirm(false);setError("");}}>Start over</button>
        </div>
      </>}
      <form onSubmit={submit}>
        <small role="status">{quota
          ? (quota.remaining===0?"Diagram limit reached":quota.remaining+" of 10 AI previews left")+" · Resets "+
            new Date(quota.resetAt).toLocaleString(undefined,{weekday:"short",hour:"numeric",minute:"2-digit"})
          : "10 AI previews every 5 hours, including edits."}</small>
        <label htmlFor="ai-request">{flow?"Refine this preview":editing?"What should change?":"What do you want to draw?"}</label>
        <textarea id="ai-request" aria-describedby="ai-privacy" disabled={busy} value={prompt} maxLength={6000}
          placeholder={context?"Add a retry step after a failed payment…":kind==="diagram"?"Show how a shopping app connects to its database…":"Show how a customer places an order…"}
          onChange={e=>{setPrompt(e.target.value);setConfirm(false);}} onKeyDown={e=>{if(e.key==="Enter"&&(e.ctrlKey||e.metaKey)) e.currentTarget.form?.requestSubmit();}}/>
        {!flow && <div className="ai-suggestions">{suggestions.map(item=>
          <button key={item} type="button" disabled={busy} onClick={()=>setPrompt(item)}>{item}</button>)}</div>}
        <small id="ai-privacy" className="rounded-lg bg-[var(--brand-tint)] p-3 leading-relaxed">
          An external AI provider processes your prompt and any included diagram details.
          {" "}<strong>Keep personal and confidential information out.</strong> Check results before use.
        </small>
        {context && <details><summary>Diagram details sent to AI</summary><pre className="whitespace-pre-wrap break-all text-xs">{context}</pre></details>}
        {context.length>16000 && <p role="alert">Select a smaller diagram.</p>}
        {error && <p role="alert">{error}</p>}
        <div className="flex gap-2 flex-wrap">
          <button type="submit" className="project-btn primary flex-1" disabled={busy||!prompt.trim()||(!simplifyPrompt&&context.length>16000)}>
            {busy?<LoaderCircle className="animate-spin"/>:<Send/>}{busy?"Working…":simplifyPrompt?"Review labels":flow?"Update preview":editing?"Preview changes":"Generate "+kind}
          </button>
          {!flow && editing && <button type="button" className="project-btn" disabled={busy} onClick={()=>{
            try{showFlow(source.code);}catch(err){setError(err.message);}
          }}>Auto-layout</button>}
        </div>
        {canSimplify && <details><summary>Label tools</summary>
          <p className="my-2">Check {flow?"this preview":source.items.length?"the selection":"board labels"} locally. Only unfamiliar labels go to the AI provider.</p>
          <button type="button" className="project-btn" disabled={busy} onClick={simplify}>Simplify labels</button>
        </details>}
      </form>
    </DialogContent>
  </Dialog>;
}
