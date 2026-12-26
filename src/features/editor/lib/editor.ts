import * as f from "fabric";
import { toast } from "sonner";
import { MAX_BENDS, type Route } from "../../../shared/validation/connectors.ts";
import { EditorClipboard } from "./clipboard";
import { DrawingGestures } from "./gestures";
import { attach, identify, protect, refreshConnections, routePath } from "./geometry";
import { boardHistory, type BoardStore } from "./history";
import { insertDiagram, type Placement } from "./placement";
import * as selection from "./selection";
import { ink, keys, type Tool } from "./tools";
import { Viewport } from "./viewport";

type Item = f.FabricObject;

export class Editor {
  readonly history: ReturnType<typeof boardHistory>;
  readonly view: Viewport;
  tool: Tool = "select";
  color = "#25273b";
  fill = "transparent";
  weight = 2;
  dash = false;
  radius = 8;
  font = "Arial";
  fontSize = 22;
  route: Route = "straight";
  dark = false;
  panel = false;
  layers = false;
  started = false;
  hover?: Item;
  landing?: f.Point;
  private readonly gestures = new DrawingGestures(this);
  private readonly clipboard = new EditorClipboard();
  private frame = 0;
  private disposed = false;

  constructor(readonly canvas: f.Canvas, private render: () => void, store?: BoardStore) {
    const c = canvas;
    c.freeDrawingBrush = new f.PencilBrush(c);
    this.history = boardHistory(c, msg => toast.error(msg), this.update, store);
    this.view = new Viewport(c, this.update, () => this.cancel());
    this.started = c.size() > 0;
    c.on("object:added", ({target}) => { this.decorate(target); this.update(); });
    c.on("object:removed", this.update);
    c.getObjects().forEach(o => this.decorate(o));
    const onSelection = () => {
      this.panel = !!c.getActiveObject() && window.innerWidth > 920;
      this.update();
    };
    c.on("selection:created", onSelection);
    c.on("selection:updated", onSelection);
    c.on("selection:cleared", onSelection);
    c.on("mouse:down", this.gestures.down);
    c.on("mouse:move", this.gestures.move);
    c.on("mouse:up", this.gestures.up);
    c.on("object:moving", ({e}) => { this.view.align(e.altKey); this.sync(); });
    c.on("object:scaling", this.sync);
    c.on("object:rotating", this.sync);
    c.on("text:changed", this.sync);
    c.on("object:modified", this.sync);
    c.on("text:editing:entered", this.update);
    c.on("text:editing:exited", this.update);
    this.setTool("select");
    if (c.size()) this.view.fit();
  }
  update = () => {
    if (this.frame || this.disposed) return;
    this.frame = requestAnimationFrame(() => { this.frame = 0; this.render(); });
  };
  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frame);
    this.view.dispose();
    this.history.dispose();
    void this.canvas.dispose();
  }
  private decorate(o: Item) {
    o.set({ transparentCorners: false, cornerSize: 9, touchCornerSize: 26, cornerStyle: "circle",
      cornerColor: "white", cornerStrokeColor: "#7154ed", borderColor: "#7154ed", padding: 3 });
    protect(o);
  }
  get items() { return this.canvas.getObjects().filter(o => !o.excludeFromExport); }
  get selected() { return this.canvas.getActiveObjects(); }
  get single() { return this.selected.length === 1 ? this.selected[0] : undefined; }
  get active() { return this.canvas.getActiveObject(); }
  get editing() { return this.active instanceof f.IText && this.active.isEditing; }
  get busy() { return this.gestures.busy; }
  get paint() { return ink(this.color, this.dark); }
  get linking() { return this.tool === "arrow" || this.tool === "line"; }
  get panelPosition() {
    if (!this.active) return "";
    const b = this.active.getBoundingRect(), v = this.view;
    const right = (b.left + b.width) * v.scale + v.transform[4];
    const bottom = (b.top + b.height) * v.scale + v.transform[5];
    if (this.canvas.width <= 760) return bottom > this.canvas.height * .53 ? "ed-up" : "";
    return right > this.canvas.width - 285 && b.left * v.scale + v.transform[4] > 350 ? "ed-left" : "";
  }
  get shapePreview() { return this.gestures.shapePreview; }
  get connectingFrom() { return this.gestures.connectingFrom; }

  sync = () => {
    refreshConnections(this.items);
    this.canvas.requestRenderAll();
    this.update();
  };
  finish() {
    this.sync();
    this.history.commit();
  }
  setTheme(dark: boolean) {
    this.dark = dark;
    this.history.setTheme(dark);
    this.canvas.backgroundColor = "";
    this.sync();
    this.brush();
    this.update();
  }
  brush() {
    const brush = this.canvas.freeDrawingBrush;
    brush.color = this.paint;
    brush.width = this.weight;
    if (brush instanceof f.PencilBrush) brush.strokeDashArray = this.dash ? [8,6] : null;
  }
  setTool(tool: Tool) {
    const c = this.canvas;
    this.cancel();
    if (tool !== "select") {
      this.started = true;
      c.discardActiveObject();
    }
    this.panel = tool !== "select" && !["hand","eraser","arrow","line"].includes(tool) && window.innerWidth > 920;
    this.tool = tool;
    this.view.hand = tool === "hand";
    c.selection = tool === "select";
    c.skipTargetFind = tool !== "select";
    c.isDrawingMode = tool === "draw";
    c.defaultCursor = tool === "select" ? "default" : tool === "hand" ? "grab" : "crosshair";
    c.setCursor(c.defaultCursor);
    this.brush();
    c.requestRenderAll();
    this.update();
  }
  cancel() { this.gestures.cancel(); }
  addBend(index:number, point:f.XY) {
    const link=this.single?.connection;
    if (!link || this.single.locked || (link.bends?.length??0)>=MAX_BENDS) return false;
    (link.bends??=[]).splice(index,0,{x:point.x,y:point.y});
    this.sync();
    return true;
  }
  bend(index:number, event: PointerEvent) {
    const link=this.single?.connection;
    if (!link?.bends?.[index] || this.single.locked) return;
    const {x,y}=this.canvas.getScenePoint(event);
    link.bends[index]={x,y};
    this.sync();
  }
  resetBend(index?:number) {
    const link=this.single?.connection;
    if (!link?.bends?.length || this.single.locked) return;
    if (index!==undefined) link.bends.splice(index,1);
    if (index===undefined || !link.bends.length) delete link.bends;
    this.finish();
  }
  retarget(side: "start" | "end", event: PointerEvent) {
    const link = this.single?.connection;
    if (!link) return;
    const point = this.canvas.getScenePoint(event);
    const hit = this.gestures.hit(point);
    const other = side === "start" ? link.end : link.start;
    // Keep the untouched end of an older, automatically routed connector in place.
    if (other.id && !other.anchor) {
      const nodes = new Map(this.items.filter(o=>o.nodeId).map(o=>[o.nodeId,o]));
      const {p,q} = routePath(link,nodes,this.single.strokeWidth);
      other.anchor = attach(side === "start" ? q : p,nodes.get(other.id)).anchor;
    }
    this.hover = hit && identify(hit) !== other.id ? hit : undefined;
    link[side] = attach(point,this.hover);
    this.sync();
  }
  select(objects: Item[]) {
    const c = this.canvas;
    c.discardActiveObject();
    if (objects.length === 1) c.setActiveObject(objects[0]);
    else if (objects.length) c.setActiveObject(new f.ActiveSelection(objects,{canvas:c}));
    c.requestRenderAll();
    this.update();
  }
  remove(objects = this.selected) { selection.remove(this, objects); }
  style(change: (o: Item) => void) { selection.style(this, change); }
  label(value: string) { selection.label(this, value); }
  toggleLock() { selection.toggleLock(this); }
  layer(front: boolean) { selection.layer(this, front); }
  align(axis:"x"|"y",ratio:number,reference?:selection.AlignTo){selection.align(this,axis,ratio,reference);}
  distribute(axis:"x"|"y",gap?:number){selection.distribute(this,axis,gap);}
  moveLayer(item:Item,index:number){selection.moveLayer(this,item,index);}
  stepLayer(direction:number){
    const item=this.single;
    if(item) this.moveLayer(item,this.items.filter(o=>!o.labelFor).indexOf(item)+direction);
  }
  toggleLayers(){
    this.layers=!this.layers;
    if(this.layers && window.innerWidth<=920) this.panel=false;
    this.update();
  }
  toggleMap(){
    this.view.map=!this.view.map;
    if(this.view.map && window.innerWidth<=920){this.panel=false;this.layers=false;}
    this.update();
  }
  selectAll(){
    this.setTool("select");
    this.select(this.items.filter(o=>o.visible && !o.locked && !o.connection && !o.labelFor));
  }
  group() { selection.group(this); }

  copy() { return this.clipboard.copy(this); }
  paste() { this.clipboard.paste(this); }
  insert(data: string, placement?: Placement, replace: Item[] = []) {
    insertDiagram(this, data, placement, replace);
  }
  duplicate() { if (this.copy()) this.paste(); }
  travel(redo = false) {
    this.setTool("select");
    this.select([]);
    if (redo) this.history.redo();
    else this.history.undo();
    this.update();
  }
  shortcut(e: KeyboardEvent) {
    if (this.editing || e.defaultPrevented || e.isComposing || e.altKey) return;
    if (e.target instanceof HTMLElement && (e.target.isContentEditable || e.target.closest("input,textarea,select,[role=menu],[role=dialog]"))) return;
    const key = e.key.toLowerCase();
    if (key === "escape") { this.setTool("select"); this.select([]); return; }
    if (this.busy) return;
    const cmd = e.ctrlKey || e.metaKey;
    if (cmd) {
      if (key === "z" || key === "y") this.travel(key === "y" || e.shiftKey);
      else if (key === "d") this.duplicate();
      else if (key === "c") this.copy();
      else if (key === "v") this.paste();
      else if (key === "x" && this.copy()) this.remove();
      else if (key === "g") this.group();
      else if (key === "a") this.selectAll();
      else if (key === "l" && e.shiftKey) this.toggleLayers();
      else return;
    } else if (key === " " && !(e.target instanceof HTMLButtonElement)) {
      this.view.space = true;
      this.canvas.setCursor("grab");
    } else if (key === "backspace" || key === "delete") this.remove();
    else if (key === "f" && e.shiftKey && this.selected.length) this.view.fit(this.selected);
    else if (key === "f") this.view.fit();
    else if (key === "m") this.toggleMap();
    else if (e.code==="BracketLeft"||e.code==="BracketRight"){
      const up=e.code==="BracketRight";
      if(this.selected.length && !this.selected.some(o=>o.locked)){
        if(e.shiftKey) this.layer(up);
        else this.stepLayer(up?1:-1);
      }
    }
    else if(e.shiftKey && (key==="h"||key==="v")) this.distribute(key==="h"?"x":"y");
    else if (key === "g") { this.view.grid = !this.view.grid; this.update(); }
    else if (key === "+" || key === "=" || key === "-") this.view.zoom(this.view.scale * (key === "-" ? .8 : 1.25));
    else if (key.startsWith("arrow") && this.active && !this.single?.locked && !this.single?.connection && !this.single?.labelFor) {
      const step = e.shiftKey ? 10 : 1;
      this.active.left += key === "arrowleft" ? -step : key === "arrowright" ? step : 0;
      this.active.top += key === "arrowup" ? -step : key === "arrowdown" ? step : 0;
      this.active.setCoords();
      this.finish();
    } else {
      const tool = (Object.keys(keys) as Tool[]).find(t => keys[t] === key) ??
        ({ "1":"select", "2":"draw", "0":"eraser" } as Record<string, Tool>)[key];
      if (!tool) return;
      this.setTool(tool);
    }
    e.preventDefault();
  }
}
