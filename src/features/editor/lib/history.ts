import type { Canvas } from "fabric";
import { checkSize, readProject, type Project } from "../../../shared/validation/project.ts";
import { applyTheme, createObjects } from "./rendering.ts";

import { identify } from "./geometry.ts";
import { merge, type Change } from "../../../shared/collaboration/live.ts";

export type BoardStore = { initial:string; live?:boolean; save:(data:string,before?:string) => Promise<void> };

export function boardHistory(canvas: Canvas, report: (message: string) => void, notify = () => {}, store?: BoardStore) {
  const snapshot = () => {
    if(store?.live) canvas.getObjects().forEach(identify);
    return JSON.stringify({ objects: canvas.toJSON().objects });
  };
  let baseline:string;
  const undo: string[] = [];
  const redo: string[] = [];
  let previous = snapshot();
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
    const current = snapshot();
    if (current === previous) return;
    try { validate(current); }
    catch(error) {
      replace(readProject(JSON.parse(previous)));
      report((error instanceof Error ? error.message : "Invalid drawing.")+" Last edit reverted.");
      notify();
      return;
    }
    undo.push(previous);
    let size = 0;
    for (let i = undo.length - 1; i >= 0; i--) {
      size += undo[i].length;
      if (undo.length - i > 50 || (size > 16000000 && i < undo.length - 1)) {
        undo.splice(0, i + 1);
        break;
      }
    }
    previous = current;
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
    baseline = previous = snapshot();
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

  function travel(from: string[], to: string[]) {
    if (pending) commit();
    const target = from[from.length - 1];
    if (!target) return;
    try {
      replace(validate(target));
      to.push(previous);
      from.pop();
      previous = snapshot();
      save();
    } catch { report("Could not restore this edit."); }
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
    get status() { return status; },
    get canUndo() { return undo.length > 0; },
    get canRedo() { return redo.length > 0; },
    undo: () => travel(undo, redo),
    redo: () => travel(redo, undo),
    commit, flush,
    retry(){ if(store?.live && status==="Save failed") save(); },
    remote(change:Change) {
      if (pending || timer || status!=="Live") return false;
      const rebase=(value:string)=>JSON.stringify(merge(JSON.parse(value),change));
      const selected=new Set(canvas.getActiveObjects().map(o=>o.nodeId));
      const updated=rebase(previous);
      replace(readProject(JSON.parse(updated)));
      // Keep peer edits in every local undo and redo state.
      for(const stack of [undo,redo]){
        let last=updated;
        for(let i=stack.length-1;i>=0;i--){
          const value=rebase(stack[i]);
          if(value===last) stack.splice(i,1);
          else last=stack[i]=value;
        }
      }
      baseline=previous=snapshot();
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
      baseline = previous = snapshot();
      canvas.requestRenderAll();
    },
    dispose() {
      flush();
      unsubscribe.forEach(off => off());
      window.removeEventListener("pagehide", flush);
    },
  };
}
