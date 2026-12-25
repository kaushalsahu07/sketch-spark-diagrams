import { toast } from "sonner";
import { MAX_OBJECTS, readProject } from "../../../shared/validation/project.ts";
import type { EditorContext } from "./editor-context";
import { protect, routePath } from "./geometry";
import { relocate } from "./placement";
import { createObjects } from "./rendering";

export class EditorClipboard {
  private clipboard: Record<string, unknown>[] = [];
  private offset = 24;

  copy(ed: EditorContext) {
    const items = ed.selected;
    if (!items.length) return false;
    ed.select([]);
    const ids = new Set(items.map(o => o.nodeId).filter(Boolean));
    const copies = new Set(items);
    for (const o of ed.items) {
      if (o.connection && ids.has(o.connection.start.id) && ids.has(o.connection.end.id)) {
        copies.add(o);
        if (o.nodeId) ids.add(o.nodeId);
      }
    }
    const nodes = new Map(ed.items.filter(o => o.nodeId).map(o => [o.nodeId,o]));
    this.clipboard = ed.items.filter(o => copies.has(o) || o.labelFor && ids.has(o.labelFor)).map(o => {
      const data = o.toObject();
      if (o.connection) {
        const {p,q} = routePath(o.connection,nodes,o.strokeWidth);
        data.connection = { ...o.connection, bends:o.connection.bends?.map(point=>({...point})),
          start:{...o.connection.start,x:p.x,y:p.y},end:{...o.connection.end,x:q.x,y:q.y} };
      }
      return data;
    });
    this.offset = 24;
    ed.select(items);
    return true;
  }

  paste(ed: EditorContext) {
    if (!this.clipboard.length) return;
    if(ed.items.length+this.clipboard.length>MAX_OBJECTS){
      toast.error("Pasting would exceed the 3,000 object limit.");
      return;
    }
    const items = createObjects(readProject({objects:this.clipboard}),ed.dark);
    relocate(items, this.offset, this.offset);
    for (const o of items) {
      o.locked = false;
      protect(o);
    }
    this.offset += 24;
    ed.setTool("select");
    ed.canvas.add(...items);
    ed.select(items.filter(o => !o.labelFor && (!o.connection || items.every(i => i.connection || i.labelFor))));
    ed.finish();
  }
}
