import { Canvas, Point, type XY } from "fabric";
import { bounds, fit, guide } from "./geometry.ts";

export const GRID = 20;
export const round = (n: number) => Math.round(n / GRID) * GRID;

export class Viewport {
  grid = true;
  snap = false;
  guides = true;
  map = false;
  space = false;
  hand = false;
  lines: { x?: number; y?: number } = {};
  private fingers = new Map<number, Point>();
  private drag?: Point;
  private stop = new AbortController();

  readonly canvas: Canvas;
  private update: () => void;

  constructor(canvas: Canvas, update: () => void, cancel: () => void) {
    this.canvas = canvas;
    this.update = update;
    const el = canvas.upperCanvasEl;
    const capture = { capture: true, signal: this.stop.signal };
    const local = (e: PointerEvent) => {
      const rect = el.getBoundingClientRect();
      return new Point(e.clientX - rect.left, e.clientY - rect.top);
    };
    el.addEventListener("pointerdown", e => {
      if (e.pointerType === "touch") this.fingers.set(e.pointerId, local(e));
      if (this.fingers.size === 2) cancel();
      if (!this.space && !this.hand && e.button !== 1 && this.fingers.size < 2) return;
      e.stopImmediatePropagation();
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      el.style.cursor = "grabbing";
      this.drag = local(e);
    }, capture);

    window.addEventListener("pointermove", e => {
      const old = this.fingers.get(e.pointerId);
      if (!old && !this.drag) return;
      const point = local(e);
      if (old) this.fingers.set(e.pointerId, point);
      if (old && this.fingers.size >= 2) {
        e.stopImmediatePropagation();
        const other = [...this.fingers.entries()].find(([id]) => id !== e.pointerId)[1];
        const before = old.midPointFrom(other), after = point.midPointFrom(other);
        this.zoom(this.scale * point.distanceFrom(other) / Math.max(1, old.distanceFrom(other)), before);
        this.pan(after.subtract(before));
      } else if (this.drag) {
        e.stopImmediatePropagation();
        this.pan(point.subtract(this.drag));
        this.drag = point;
      }
    }, capture);
    const release = (e: PointerEvent) => {
      this.fingers.delete(e.pointerId);
      this.drag = this.hand && this.fingers.size === 1 ? [...this.fingers.values()][0] : undefined;
      el.style.cursor = this.space || this.hand ? "grab" : canvas.defaultCursor;
    };
    window.addEventListener("pointerup", release, capture);
    window.addEventListener("pointercancel", e => { release(e); cancel(); }, capture);
    // Capturing child blur would cancel the first drag after a toolbar control loses focus.
    window.addEventListener("blur", () => {
      this.drag = undefined;
      this.space = false;
      this.fingers.clear();
      el.style.cursor = canvas.defaultCursor;
      cancel();
    }, { signal: this.stop.signal });

    el.addEventListener("wheel", e => {
      e.preventDefault();
      const delta = e.deltaY * (e.deltaMode === 1 ? 16 : 1);
      if (e.shiftKey) this.pan(new Point(-delta, 0));
      else this.zoom(this.scale * Math.exp(-delta * (e.ctrlKey ? .008 : .0015)), canvas.getViewportPoint(e));
    }, { passive: false, signal: this.stop.signal });
  }

  dispose() { this.stop.abort(); }
  get scale() { return this.canvas.getZoom(); }
  get transform() { return this.canvas.viewportTransform; }
  get scene() {
    return { left: -this.transform[4] / this.scale, top: -this.transform[5] / this.scale,
      width: this.canvas.width / this.scale, height: this.canvas.height / this.scale };
  }
  get content() { return bounds(this.canvas.getObjects().map(o => o.getBoundingRect())); }
  zoom(amount: number, point = this.canvas.getCenterPoint()) {
    this.canvas.zoomToPoint(point, Math.min(8, Math.max(.01, amount)));
    this.update();
  }
  pan(delta: Point) {
    this.canvas.relativePan(delta);
    this.update();
  }
  center({x,y}: XY) {
    const z = this.scale;
    this.canvas.setViewportTransform([z, 0, 0, z, this.canvas.width / 2 - x * z, this.canvas.height / 2 - y * z]);
    this.update();
  }
  fit(items=this.canvas.getObjects().filter(o=>o.visible&&!o.excludeFromExport)) {
    const c = this.canvas;
    const { zoom, x, y } = fit(bounds(items.map(o=>o.getBoundingRect())), c.width, c.height, c.width < 650 ? 60 : 116);
    c.setViewportTransform(items.length ? [zoom,0,0,zoom,x,y] : [1,0,0,1,0,0]);
    this.update();
  }
  align(alt: boolean) {
    const c = this.canvas, target = c.getActiveObject();
    this.lines = {};
    if (!target || alt) return;
    target.setCoords();
    const box = target.getBoundingRect();
    const active = new Set(c.getActiveObjects());
    const others = this.guides ? c.getObjects().filter(o => o.visible && !active.has(o) && !o.connection && !o.labelFor).map(o => o.getBoundingRect()) : [];
    const x = guide(box.left, box.width, others.map(b => [b.left, b.width]), 5 / this.scale);
    const y = guide(box.top, box.height, others.map(b => [b.top, b.height]), 5 / this.scale);
    target.set({ left: target.left + (x?.delta ?? (this.snap ? round(box.left) - box.left : 0)),
      top: target.top + (y?.delta ?? (this.snap ? round(box.top) - box.top : 0)) });
    target.setCoords();
    this.lines = { x: x?.position, y: y?.position };
  }
}
