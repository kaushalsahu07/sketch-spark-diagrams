import type { Canvas } from "fabric";
import { applyTheme, createObjects, readProject, type Project } from "./project.ts";

export type BoardStore = { initial:string; save:(data:string) => Promise<void> };

export function boardHistory(canvas: Canvas, report: (message: string) => void, notify = () => {}, store?: BoardStore) {
  const snapshot = () => JSON.stringify({ objects: canvas.toJSON().objects });
  const undo: string[] = [];
  const redo: string[] = [];
  let previous = snapshot();
  let restoring = false;
  let pending = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let dark = canvas.backgroundColor === "#111827";
  let autosaveEnabled = true;

  let status = store ? "Saved locally" : "Local board";
  let writing = Promise.resolve(true);
  let sequence = 0;
  function save() {
    clearTimeout(timer);
    timer = undefined;
    if (!autosaveEnabled) return;
    if (store) {
      const token = ++sequence;
      status = "Saving…";
      writing = store.save(previous).then(() => {
        if (sequence === token && !timer) { status="Saved locally"; notify(); }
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

  function commit() {
    pending = false;
    const current = snapshot();
    if (current === previous) return;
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
    timer = setTimeout(save, 300);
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
    previous = snapshot();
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
      replace(readProject(JSON.parse(target)));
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
    importProject(project: Project) {
      if (pending) commit();
      replace(project);
      canvas.setViewportTransform([1, 0, 0, 1, 0, 0]);
      commit();
    },
    setTheme(isDark: boolean) {
      if (pending) commit();
      dark = isDark;
      canvas.backgroundColor = dark ? "#111827" : "#ffffff";
      canvas.getObjects().forEach(obj => applyTheme(obj, dark));
      previous = snapshot();
      canvas.requestRenderAll();
    },
    dispose() {
      flush();
      unsubscribe.forEach(off => off());
      window.removeEventListener("pagehide", flush);
    },
  };
}
