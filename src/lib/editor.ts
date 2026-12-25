import * as f from "fabric";
import { toast } from "sonner";
import { boardHistory, type BoardStore } from "./history";
import { createObjects, readProject } from "./project";
import { anchorPoint, attach, bounds, fit, identify, MAX_BENDS, nearestAnchor, obstacles, protect, refreshConnections, routePath, type Link, type Route } from "./geometry";
import { round, Viewport } from "./viewport";
import { freeCenter } from "./diagram";

export const keys = { select: "v", hand: "h", draw: "p", rectangle: "r", circle: "c", diamond: "d",
  triangle: "3", pentagon: "5", hexagon: "6", star: "s", line: "l", arrow: "a", text: "t", eraser: "e" };
export type Tool = keyof typeof keys;
type Item = f.FabricObject;
type Mouse = f.TPointerEventInfo;
export const textItem = (obj: Item) => obj instanceof f.FabricText;
export const fillable = (obj: Item) => obj && !textItem(obj) && !(obj instanceof f.Line || obj instanceof f.Path || obj instanceof f.Group);
export const isNode = (obj: Item) => obj && !obj.labelFor && !(obj instanceof f.Line || obj instanceof f.Path);
const ink = (color: string, dark: boolean) => color === "#25273b" || color === "#e5e9fa" ? (dark ? "#e5e9fa" : "#25273b") : /^#(000000|ffffff)$/i.test(color) ? dark ? "#ffffff" : "#000000" : color;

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
  started = false;
  hover?: Item;
  landing?: f.Point;
  private start?: f.Point;
  private source?: Item;
  private preview?: Item;
  private clipboard: Record<string, unknown>[] = [];
  private offset = 24;
  private frame = 0;
  private drawing = false;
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
    const selection = () => {
      this.panel = !!c.getActiveObject() && window.innerWidth > 920;
      this.update();
    };
    c.on("selection:created", selection);
    c.on("selection:updated", selection);
    c.on("selection:cleared", selection);
    c.on("mouse:down", this.down);
    c.on("mouse:move", this.move);
    c.on("mouse:up", this.up);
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
  get busy() { return Boolean(this.start || this.drawing); }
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
  get shapePreview() { return this.preview; }
  get connectingFrom() { return this.source; }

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
  cancel() {
    this.drawing = false;
    if (this.preview) this.canvas.remove(this.preview);
    this.start = this.source = this.preview = this.hover = undefined;
    this.landing = undefined;
    this.view.lines = {};
    this.update();
  }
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
    const hit = this.hit(point);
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
  private hit(p: f.Point, nodesOnly = true) {
    let closest: Item | undefined;
    let margin = 10 / this.view.scale;
    const direct = this.items.reverse().find(o => {
      if (o.labelFor) return false;
      if (nodesOnly && !isNode(o)) return false;
      if (!o.containsPoint(p)) {
        if (!nodesOnly) return false;
        const b = o.getBoundingRect();
        if (p.x < b.left-margin || p.x > b.left+b.width+margin ||
            p.y < b.top-margin || p.y > b.top+b.height+margin) return false;
        const anchor = nearestAnchor(p,o);
        if (anchor) {
          const distance = anchorPoint(o,anchor).distanceFrom(p);
          if (distance < margin) { closest = o; margin = distance; }
        }
        return false;
      }
      if (!nodesOnly && (o instanceof f.Path || o instanceof f.Line)) {
        const screen = p.transform(this.view.transform);
        return !this.canvas.isTargetTransparent(o, screen.x, screen.y);
      }
      return true;
    });
    return direct ?? closest;
  }
  private point(e: Mouse, target?: Item) {
    const p = e.scenePoint;
    if (target) return new f.Point(p);
    return this.view.snap && !e.e.altKey ? new f.Point(round(p.x),round(p.y)) : new f.Point(p);
  }
  private down = (e: Mouse) => {
    if (this.view.space || this.view.hand || ("button" in e.e && e.e.button !== 0)) return;
    this.started = true;
    this.update();
    this.drawing = this.tool === "draw";
    this.source = this.linking ? this.hit(e.scenePoint) : undefined;
    const p = this.point(e,this.source);
    if (this.tool === "eraser") {
      const obj = this.hit(e.scenePoint, false);
      if (obj) this.remove([obj]);
    } else if (this.tool === "text") {
      const obj = new f.IText("Type here", { left:p.x, top:p.y, fontFamily:this.font,
        fontSize:this.fontSize, fill:this.paint, cursorColor:this.paint });
      this.canvas.add(obj);
      this.setTool("select");
      this.canvas.setActiveObject(obj);
      obj.enterEditing();
      obj.selectAll();
    } else if (this.tool !== "select" && this.tool !== "draw") {
      this.start = p;
    }
  };
  private move = (e: Mouse) => {
    if (this.linking) {
      const hit = this.hit(e.scenePoint);
      this.hover = hit;
      const anchor = hit && nearestAnchor(e.scenePoint,hit);
      this.landing = anchor && anchorPoint(hit,anchor);
      this.update();
    }
    if (!this.start) return;
    if (this.preview) this.canvas.remove(this.preview);
    this.preview = this.shape(this.start, this.point(e,this.hover), this.hover, e.e.shiftKey);
    this.preview.set({ excludeFromExport: true, selectable:false, evented:false });
    this.canvas.add(this.preview);
  };
  private up = (e: Mouse) => {
    this.drawing = false;
    this.view.lines = {};
    this.update();
    if (!this.start) {
      if (this.active instanceof f.ActiveSelection) {
        const allowed = this.selected.filter(o => !o.connection && !o.labelFor && !o.locked);
        if (allowed.length !== this.selected.length) this.select(allowed);
      }
      return;
    }
    const target = this.linking ? this.hit(e.scenePoint) : undefined;
    const start = this.start, end = this.point(e,target);
    if (start.distanceFrom(end) * this.view.scale < 4) {
      if (this.linking) { this.cancel(); return; }
      end.x += 128 / this.view.scale;
      end.y += 96 / this.view.scale;
    }
    const shape = this.shape(start, end, target, e.e.shiftKey);
    this.setTool("select");
    this.canvas.add(shape);
    this.canvas.setActiveObject(shape);
    this.finish();
  };
  private shape(a: f.Point, b: f.Point, target: Item | undefined, shift: boolean): Item {
    const opts = { stroke: this.paint, strokeWidth:this.weight, strokeUniform:true,
      strokeDashArray:this.dash ? [8,6] : null, fill:this.fill, strokeLineJoin:"round" as const };
    if (this.linking) {
      if (shift && !target) {
        if (Math.abs(b.x-a.x) > Math.abs(b.y-a.y)) b.y = a.y;
        else b.x = a.x;
      }
      const connection: Link = { start: attach(a,this.source),
        end: attach(b,target !== this.source ? target : undefined),
        route:this.route, arrow:this.tool === "arrow" };
      const nodes = new Map(this.items.filter(o => o.nodeId).map(o => [o.nodeId,o]));
      const obj = new f.Path(routePath(connection,nodes,this.weight,obstacles(this.items)).path,
        {...opts, fill:"transparent", strokeLineCap:"round", perPixelTargetFind:true});
      obj.connection = connection;
      return obj;
    }
    if (shift) {
      const size = Math.max(Math.abs(b.x-a.x), Math.abs(b.y-a.y));
      b = new f.Point(a.x + (b.x < a.x ? -size : size), a.y + (b.y < a.y ? -size : size));
    }
    const width = Math.max(1, Math.abs(a.x-b.x)), height = Math.max(1, Math.abs(a.y-b.y));
    const position = { left:Math.min(a.x,b.x), top:Math.min(a.y,b.y) };
    if (this.tool === "rectangle") return new f.Rect({...opts,...position,width,height,rx:this.radius,ry:this.radius});
    if (this.tool === "triangle") return new f.Triangle({...opts,...position,width,height});
    if (this.tool === "circle") return new f.Circle({...opts,...position,radius:Math.max(width,height)/2});
    const sides = this.tool === "star" ? 10 : this.tool === "pentagon" ? 5 : this.tool === "hexagon" ? 6 : 4;
    const pts = Array.from({length:sides}, (_,i) => {
      const angle = i * 2 * Math.PI / sides;
      const r = sides === 10 && i % 2 ? .45 : 1;
      return { x:width * r * Math.sin(angle)/2, y:-height * r * Math.cos(angle)/2 };
    });
    return new f.Polygon(pts,{...opts,...position});
  }

  select(objects: Item[]) {
    const c = this.canvas;
    c.discardActiveObject();
    if (objects.length === 1) c.setActiveObject(objects[0]);
    else if (objects.length) c.setActiveObject(new f.ActiveSelection(objects,{canvas:c}));
    c.requestRenderAll();
    this.update();
  }
  remove(objects = this.selected) {
    const removed = new Set(objects.filter(o => !o.locked));
    if (!removed.size) return;
    const ids = new Set([...removed].map(o => o.nodeId).filter(Boolean));
    for (const o of this.items) {
      if (o.connection && (ids.has(o.connection.start.id) || ids.has(o.connection.end.id))) {
        removed.add(o);
        if (o.nodeId) ids.add(o.nodeId);
      }
    }
    this.items.filter(o => o.labelFor && ids.has(o.labelFor)).forEach(o => removed.add(o));
    this.select([]);
    this.canvas.remove(...removed);
    this.finish();
  }
  style(change: (o: Item) => void) {
    const items = this.selected;
    for (const item of items) {
      if (item.locked) continue;
      change(item);
      item.setCoords();
    }
    if (items.length > 1) this.select(items);
    this.brush();
    this.finish();
  }
  label(value: string) {
    const obj = this.single;
    if (!obj || (!obj.connection && !fillable(obj))) return;
    const id = identify(obj);
    const label = this.items.find(o => o.labelFor === id);
    if (label && !value) this.canvas.remove(label);
    else if (label instanceof f.IText) label.set("text", value);
    else if (value) {
      const text = new f.IText(value, { fontSize:15, fontFamily:"Arial", fill:obj.connection ? (this.dark ? "#ffffff" : "#000000") : (obj.fill === "transparent" ? this.paint : "#30294f"),
        backgroundColor:this.dark ? "#111827" : "#ffffff" });
      text.labelFor = id;
      this.canvas.add(text);
    }
    this.finish();
  }
  toggleLock() {
    const items = this.selected;
    const lock = !items.every(o => o.locked);
    this.select([]);
    items.forEach(o => { o.locked = lock; protect(o); });
    if (items.length === 1) this.select(items);
    this.finish();
  }
  layer(front: boolean) {
    const selected = this.selected;
    const ids = new Set(selected.map(o => o.nodeId).filter(Boolean));
    const items = [...selected,...this.items.filter(o => o.labelFor && ids.has(o.labelFor))];
    this.select([]);
    for (const o of front ? items : [...items].reverse()) {
      if (front) this.canvas.bringObjectToFront(o);
      else this.canvas.sendObjectToBack(o);
    }
    this.select(selected);
    this.finish();
  }
  align(axis: "x" | "y", ratio: number) {
    const items = this.selected;
    if (items.length < 2) return;
    this.select([]);
    const area = bounds(items.map(o => o.getBoundingRect()));
    for (const o of items) {
      const b = o.getBoundingRect();
      if (axis === "x") o.left += area.left - b.left + ratio * (area.width - b.width);
      else o.top += area.top - b.top + ratio * (area.height - b.height);
      o.setCoords();
    }
    this.select(items);
    this.finish();
  }
  group() {
    const items = this.selected;
    const group = this.single;
    if (!items.length || items.some(o => o.locked || o.connection || o.labelFor)) return;
    if (!(group instanceof f.Group) && (items.length < 2 || items.some(o => o instanceof f.Group))) return;
    const ids = new Set(items.map(o => o.nodeId).filter(Boolean));
    if (this.items.some(o => ids.has(o.labelFor) || o.connection && (ids.has(o.connection.start.id) || ids.has(o.connection.end.id)))) {
      toast.info("Remove attached arrows and labels before changing this group.");
      return;
    }
    this.select([]);
    this.canvas.remove(...items);
    if (group instanceof f.Group) {
      const children = group.removeAll();
      this.canvas.add(...children);
      this.select(children);
    } else {
      const obj = new f.Group(items);
      this.canvas.add(obj);
      this.select([obj]);
    }
    this.finish();
  }
  copy() {
    const items = this.selected;
    if (!items.length) return false;
    this.select([]);
    const ids = new Set(items.map(o => o.nodeId).filter(Boolean));
    const copies = new Set(items);
    for (const o of this.items) {
      if (o.connection && ids.has(o.connection.start.id) && ids.has(o.connection.end.id)) {
        copies.add(o);
        if (o.nodeId) ids.add(o.nodeId);
      }
    }
    const nodes = new Map(this.items.filter(o => o.nodeId).map(o => [o.nodeId,o]));
    this.clipboard = this.items.filter(o => copies.has(o) || o.labelFor && ids.has(o.labelFor)).map(o => {
      const data = o.toObject();
      if (o.connection) {
        const {p,q} = routePath(o.connection,nodes,o.strokeWidth);
        data.connection = { ...o.connection, bends:o.connection.bends?.map(point=>({...point})),
          start:{...o.connection.start,x:p.x,y:p.y},end:{...o.connection.end,x:q.x,y:q.y} };
      }
      return data;
    });
    this.offset = 24;
    this.select(items);
    return true;
  }
  paste() {
    if (!this.clipboard.length) return;
    const items = createObjects(readProject({objects:this.clipboard}),this.dark);
    const ids = new Map(items.filter(o => o.nodeId).map(o => [o.nodeId,crypto.randomUUID()]));
    for (const o of items) {
      if (o.nodeId) o.nodeId = ids.get(o.nodeId);
      if (o.labelFor) o.labelFor = ids.get(o.labelFor);
      if (o.connection) {
        for (const bend of o.connection.bends??[]) {
          bend.x+=this.offset; bend.y+=this.offset;
        }
        for (const pt of [o.connection.start,o.connection.end]) {
          pt.id = ids.get(pt.id);
          pt.x += this.offset;
          pt.y += this.offset;
        }
      }
      o.left += this.offset;
      o.top += this.offset;
      o.locked = false;
      protect(o);
    }
    this.offset += 24;
    this.setTool("select");
    this.canvas.add(...items);
    this.select(items.filter(o => !o.labelFor && (!o.connection || items.every(i => i.connection || i.labelFor))));
    this.finish();
  }
  insert(data:string,placement?:"center"|"right"|"below"|f.XY,replace:Item[]=[]) {
    const incoming=createObjects(readProject(JSON.parse(data)),this.dark);
    if(!incoming.length || this.items.length-replace.length+incoming.length>3000) throw Error("This diagram would exceed the board limit.");
    if(replace.some(o=>o.locked||!this.items.includes(o))) throw Error("Selection changed. Reopen the assistant.");
    this.select([]);
    const area=bounds(incoming.map(item=>item.getBoundingRect()));
    const current=this.view.content;
    let dx=this.items.length ? current.left+current.width+90-area.left : 0;
    let dy=this.items.length ? current.top-area.top : 0;
    if(placement){
      const anchor=replace.length?bounds(replace.map(o=>o.getBoundingRect())):this.view.scene;
      const preferred=typeof placement==="object"?{...placement}:
        {x:anchor.left+anchor.width/2,y:anchor.top+anchor.height/2};
      if(this.items.length && placement==="right") preferred.x=current.left+current.width+area.width/2+80;
      if(this.items.length && placement==="below") preferred.y=current.top+current.height+area.height/2+80;
      const removed=new Set(replace);
      const center=freeCenter(preferred,area,this.items.filter(o=>!removed.has(o)).map(o=>o.getBoundingRect()));
      dx=center.x-area.width/2-area.left;
      dy=center.y-area.height/2-area.top;
    }
    const ids=new Map(incoming.filter(o=>o.nodeId).map(o=>[o.nodeId,crypto.randomUUID()]));
    for(const obj of incoming) {
      if(obj.nodeId) obj.nodeId=ids.get(obj.nodeId);
      if(obj.labelFor) obj.labelFor=ids.get(obj.labelFor);
      for(const bend of obj.connection?.bends??[]) {
        bend.x+=dx;
        bend.y+=dy;
      }
      if(obj.connection) for(const point of [obj.connection.start,obj.connection.end]) {
        point.id=ids.get(point.id);
        point.x+=dx; point.y+=dy;
      }
      obj.left+=dx; obj.top+=dy; obj.setCoords();
    }
    this.started=true;
    if(replace.length) this.canvas.remove(...replace);
    this.canvas.add(...incoming);
    this.finish();
    if(placement){
      const target={...area,left:area.left+dx,top:area.top+dy};
      const {width,height}=this.canvas;
      const {zoom,x,y}=fit(target,width,height,width<650?60:116);
      this.canvas.setViewportTransform([zoom,0,0,zoom,x,y]);
    }else this.view.fit();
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
      else if (key === "a") {
        this.setTool("select");
        this.select(this.items.filter(o => !o.locked && !o.connection && !o.labelFor));
      } else return;
    } else if (key === " " && !(e.target instanceof HTMLButtonElement)) {
      this.view.space = true;
      this.canvas.setCursor("grab");
    } else if (key === "backspace" || key === "delete") this.remove();
    else if (key === "f") this.view.fit();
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
