import { toast } from "sonner";
import { MAX_OBJECTS } from "../../../shared/validation/project";
import * as f from "fabric";
import type { Link, Route } from "../../../shared/validation/connectors.ts";
import type { EditorContext } from "./editor-context";
import { anchorPoint, attach, nearestAnchor, obstacles, routePath } from "./geometry";
import { isNode, type Tool } from "./tools";
import { round } from "./viewport";

type Item = f.FabricObject;
type Mouse = f.TPointerEventInfo;

interface DrawingContext extends EditorContext {
  readonly tool: Tool;
  readonly linking: boolean;
  readonly active?: Item;
  readonly font: string;
  readonly fontSize: number;
  readonly weight: number;
  readonly dash: boolean;
  readonly fill: string;
  readonly radius: number;
  readonly route: Route;
  hover?: Item;
  landing?: f.Point;
  update(): void;
  remove(objects: Item[]): void;
}

export class DrawingGestures {
  private start?: f.Point;
  private drawing = false;
  private source?: Item;
  private preview?: Item;

  constructor(private readonly ed: DrawingContext) {}

  get busy() { return Boolean(this.start || this.drawing); }
  get shapePreview() { return this.preview; }
  get connectingFrom() { return this.source; }

  cancel() {
    const { ed } = this;
    this.drawing = false;
    if (this.preview) ed.canvas.remove(this.preview);
    this.start = this.source = this.preview = ed.hover = undefined;
    ed.landing = undefined;
    ed.view.lines = {};
    ed.update();
  }
  hit(p: f.Point, nodesOnly = true) {
    const { ed } = this;
    let closest: Item | undefined;
    let margin = 10 / ed.view.scale;
    const direct = ed.items.reverse().find(o => {
      if (o.labelFor || !o.visible) return false;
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
        const screen = p.transform(ed.view.transform);
        return !ed.canvas.isTargetTransparent(o, screen.x, screen.y);
      }
      return true;
    });
    return direct ?? closest;
  }
  private point(e: Mouse, target?: Item) {
    const { ed } = this;
    const p = e.scenePoint;
    if (target) return new f.Point(p);
    return ed.view.snap && !e.e.altKey ? new f.Point(round(p.x),round(p.y)) : new f.Point(p);
  }
  down = (e: Mouse) => {
    const { ed } = this;
    if (ed.view.space || ed.view.hand || ("button" in e.e && e.e.button !== 0)) return;
    if(ed.tool!=="select" && ed.tool!=="eraser" && ed.items.length>=MAX_OBJECTS){
      toast.error("Board is full. Remove an object before adding another.");
      ed.setTool("select");
      return;
    }
    ed.started = true;
    ed.update();
    this.drawing = ed.tool === "draw";
    this.source = ed.linking ? this.hit(e.scenePoint) : undefined;
    const p = this.point(e,this.source);
    if (ed.tool === "eraser") {
      const obj = this.hit(e.scenePoint, false);
      if (obj) ed.remove([obj]);
    } else if (ed.tool === "text") {
      const obj = new f.IText("Type here", { left:p.x, top:p.y, fontFamily:ed.font,
        fontSize:ed.fontSize, fill:ed.paint, cursorColor:ed.paint });
      ed.canvas.add(obj);
      ed.setTool("select");
      ed.canvas.setActiveObject(obj);
      obj.enterEditing();
      obj.selectAll();
    } else if (ed.tool !== "select" && ed.tool !== "draw") {
      this.start = p;
    }
  };
  move = (e: Mouse) => {
    const { ed } = this;
    if (ed.linking) {
      const hit = this.hit(e.scenePoint);
      ed.hover = hit;
      const anchor = hit && nearestAnchor(e.scenePoint,hit);
      ed.landing = anchor && anchorPoint(hit,anchor);
      ed.update();
    }
    if (!this.start) return;
    if (this.preview) ed.canvas.remove(this.preview);
    this.preview = this.shape(this.start, this.point(e,ed.hover), ed.hover, e.e.shiftKey);
    this.preview.set({ excludeFromExport: true, selectable:false, evented:false });
    ed.canvas.add(this.preview);
  };
  up = (e: Mouse) => {
    const { ed } = this;
    this.drawing = false;
    ed.view.lines = {};
    ed.update();
    if (!this.start) {
      if (ed.active instanceof f.ActiveSelection) {
        const allowed = ed.selected.filter(o => !o.connection && !o.labelFor && !o.locked);
        if (allowed.length !== ed.selected.length) ed.select(allowed);
      }
      return;
    }
    const target = ed.linking ? this.hit(e.scenePoint) : undefined;
    const start = this.start, end = this.point(e,target);
    if (start.distanceFrom(end) * ed.view.scale < 4) {
      if (ed.linking) { this.cancel(); return; }
      end.x += 128 / ed.view.scale;
      end.y += 96 / ed.view.scale;
    }
    const shape = this.shape(start, end, target, e.e.shiftKey);
    ed.setTool("select");
    ed.canvas.add(shape);
    ed.canvas.setActiveObject(shape);
    ed.finish();
  };
  private shape(a: f.Point, b: f.Point, target: Item | undefined, shift: boolean): Item {
    const { ed } = this;
    const opts = { stroke: ed.paint, strokeWidth:ed.weight, strokeUniform:true,
      strokeDashArray:ed.dash ? [8,6] : null, fill:ed.fill, strokeLineJoin:"round" as const };
    if (ed.linking) {
      if (shift && !target) {
        if (Math.abs(b.x-a.x) > Math.abs(b.y-a.y)) b.y = a.y;
        else b.x = a.x;
      }
      const connection: Link = { start: attach(a,this.source),
        end: attach(b,target !== this.source ? target : undefined),
        route:ed.route, arrow:ed.tool === "arrow" };
      const nodes = new Map(ed.items.filter(o => o.nodeId).map(o => [o.nodeId,o]));
      const obj = new f.Path(routePath(connection,nodes,ed.weight,obstacles(ed.items)).path,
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
    if (ed.tool === "rectangle") return new f.Rect({...opts,...position,width,height,rx:ed.radius,ry:ed.radius});
    if (ed.tool === "triangle") return new f.Triangle({...opts,...position,width,height});
    if (ed.tool === "circle") return new f.Circle({...opts,...position,radius:Math.max(width,height)/2});
    const sides = ed.tool === "star" ? 10 : ed.tool === "pentagon" ? 5 : ed.tool === "hexagon" ? 6 : 4;
    const pts = Array.from({length:sides}, (_,i) => {
      const angle = i * 2 * Math.PI / sides;
      const r = sides === 10 && i % 2 ? .45 : 1;
      return { x:width * r * Math.sin(angle)/2, y:-height * r * Math.cos(angle)/2 };
    });
    return new f.Polygon(pts,{...opts,...position});
  }
}
