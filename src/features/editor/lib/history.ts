import type { Canvas } from "fabric";
import { MAX_OBJECTS, checkSize, readProject, type Project } from "../../../shared/validation/project.ts";
import { applyTheme, createObjects } from "./rendering.ts";

import { identify, refreshConnections } from "./geometry.ts";
import { inverse, payloadBytes, protectPeerEdits, pushStep, serialize, type Row, type Step } from "./history-steps";
import { merge, type Change } from "../../../shared/collaboration/live.ts";

export type BoardStore = { initial:string; live?:boolean; save:(data:string,before?:string) => Promise<void> };

export function boardHistory(canvas: Canvas, report: (message: string) => void, notify = () => {}, store?: BoardStore) {
  const snapshot = ():Row[] => {
    canvas.getObjects().forEach(identify);
    return canvas.toJSON().objects.map(obj=>({nodeId:obj.nodeId,json:JSON.stringify(obj)}));
  };
  const undo:Step[]=[], redo:Step[]=[];
  let rows=snapshot();
  let previous=serialize(rows);
  let baseline=previous;
  function resetSnapshot(){
    rows=snapshot();
    baseline=previous=serialize(rows);
  }
  let restoring = false;
  let pending = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let dark = canvas.backgroundColor === "#111827";
  let autosaveEnabled = true;

  const savedStatus = store?.live ? "Live" : "Saved locally";
  let status = store ? savedStatus : "Local board";
  let writing = Promise.resolve(true);
  let sequence = 0;
  function save() {
    clearTimeout(timer);
    timer = undefined;
    if (!autosaveEnabled) return;
    if (store) {
      const token = ++sequence;
      status = "Saving…";
      const before=baseline;
      baseline=previous;
      writing = store.save(previous,before).then(() => {
        if (sequence === token && !timer) { status=savedStatus; notify(); }
        return true;
      }, error => {
        if (sequence === token) {
          status="Save failed";
          report(error instanceof Error ? error.message : "Save failed. Export JSON to keep your work.");
          notify();
        }
        return false;
      });
      return;
    }
    try { localStorage.setItem("canvasData", previous); status = "Saved locally"; }
    catch { status = "Save failed"; report("Autosave failed. Export JSON to keep your work."); }
    notify();
  }

  function validate(value:string) {
    checkSize(value,store?.live);
    return readProject(JSON.parse(value));
  }

  function commit() {
    pending = false;
    const next=snapshot();
    const current=serialize(next);
    if(current===previous) return;
    const step=inverse(rows,next);
    try {
      checkSize(current,store?.live);
      const ids=new Set(next.map(row=>row.nodeId));
      if(ids.size!==next.length || next.length>MAX_OBJECTS) validate(current);
      const changed=new Set([...step.put.map(r=>r.nodeId),...step.remove]);
      readProject({objects:next.filter(r=>changed.has(r.nodeId)).map(r=>JSON.parse(r.json))});
    } catch(error) {
      replace(readProject(JSON.parse(previous)));
      report((error instanceof Error ? error.message : "Invalid drawing.")+" Last edit reverted.");
      notify();
      return;
    }
    pushStep(undo,step);
    rows=next;
    previous=current;
    redo.length = 0;
    clearTimeout(timer);
    status = autosaveEnabled ? "Saving…" : "Unsaved";
    timer = setTimeout(save, store?.live ? 80 : 300);
    notify();
  }

  // Batch synchronous events from multi-delete, clear and diagram placement.
  function changed({ target }: { target?: { excludeFromExport?: boolean } } = {}) {
    if (restoring || target?.excludeFromExport || pending) return;
    pending = true;
    queueMicrotask(() => { if (pending) commit(); });
  }

  function replace(project: Project) {
    const objects = createObjects(project, dark);
    restoring = true;
    try {
      canvas.discardActiveObject();
      canvas.remove(...canvas.getObjects());
      canvas.add(...objects);
      canvas.requestRenderAll();
    } finally { restoring = false; }
  }

  let saved: string | null = null;
  try {
    saved = store ? store.initial : localStorage.getItem("canvasData");
    if (saved) replace(readProject(JSON.parse(saved)));
    resetSnapshot();
  } catch {
    if (store) throw Error("Unable to open this board.");
    try {
      if (!saved) throw Error();
      const backup = "canvasData.backup." + Date.now();
      localStorage.setItem(backup, saved);
      report("Could not open the saved board. A copy was preserved in browser storage under " + backup);
    } catch {
      autosaveEnabled = false;
      status = "Unsaved";
      report("Autosave is disabled to protect existing data. Export JSON to keep your work.");
    }
  }

  // Rebuild only changed shapes. Untouched Fabric objects keep their caches,
  // controls and event subscriptions. Route connectors against the complete scene.
  function patch(change:Change){
    const fresh=createObjects(readProject({objects:change.put}),dark,false);
    const replacements=new Map(fresh.map(o=>[o.nodeId,o]));
    const removed=new Set(change.remove);
    const existing=canvas.getObjects();
    const items=new Map(existing.map(o=>[o.nodeId,o]));
    const prior=new Map(rows.map(r=>[r.nodeId,r]));
    const order=merge({objects:rows},change).objects;
    restoring=true;
    try{
      canvas.discardActiveObject();
      const discard=existing.filter(o=>removed.has(o.nodeId)||replacements.has(o.nodeId));
      if(discard.length) canvas.remove(...discard);
      const ordered=order.map(({nodeId},i)=>{
        const obj=replacements.get(nodeId)??items.get(nodeId);
        if(replacements.has(nodeId)) canvas.insertAt(i,obj);
        else if(change.order?.length && canvas.item(i)!==obj) canvas.moveObjectTo(obj,i);
        return obj;
      });
      refreshConnections(ordered);
      rows=ordered.map(obj=>replacements.has(obj.nodeId)||obj.connection||obj.labelFor
        ? {nodeId:obj.nodeId,json:JSON.stringify(obj.toObject())} : prior.get(obj.nodeId));
      previous=serialize(rows);
      canvas.requestRenderAll();
    }finally{restoring=false;}
  }

  function travel(from:Step[],to:Step[]){
    if(pending) commit();
    const step=from.at(-1);
    if(!step) return;
    try{
      const before=rows;
      const change={...step,put:step.put.map(row=>JSON.parse(row.json))};
      if(store?.live) validate(JSON.stringify(merge(JSON.parse(previous),change)));
      patch(change);
      pushStep(to,inverse(before,rows));
      from.pop();
      save();
    }catch{report("Could not restore this edit.");}
  }

  function flush() {
    if (pending) commit();
    if (timer) save();
    return writing;
  }

  const unsubscribe = [
    canvas.on("object:added", changed),
    canvas.on("object:removed", changed),
    canvas.on("object:modified", changed),
    canvas.on("text:changed", changed),
  ];
  window.addEventListener("pagehide", flush);
  return {
    get historyBytes(){return [...undo,...redo].reduce((total,s)=>total+payloadBytes(s),0);},
    get status() { return status; },
    get canUndo() { return undo.length > 0; },
    get canRedo() { return redo.length > 0; },
    undo: () => travel(undo, redo),
    redo: () => travel(redo, undo),
    commit, flush,
    retry(){ if(store?.live && status==="Save failed") save(); },
    remote(change:Change) {
      if (pending || timer || status!=="Live") return false;
      const selected=new Set(canvas.getActiveObjects().map(o=>o.nodeId));
      patch(change);
      for(const stack of [undo,redo]) protectPeerEdits(stack,change);
      baseline=previous;
      notify();
      return selected;
    },
    importProject(project: Project) {
      if (pending) commit();
      replace(project);
      canvas.setViewportTransform([1, 0, 0, 1, 0, 0]);
      commit();
    },
    setTheme(isDark: boolean) {
      if (pending) commit();
      if(store?.live && timer) save();
      dark = isDark;
      canvas.backgroundColor = dark ? "#111827" : "#ffffff";
      canvas.getObjects().forEach(obj => applyTheme(obj, dark));
      resetSnapshot();
      canvas.requestRenderAll();
    },
    dispose() {
      flush();
      unsubscribe.forEach(off => off());
      window.removeEventListener("pagehide", flush);
    },
  };
}
