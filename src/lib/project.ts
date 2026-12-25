import * as fabric from "fabric";
import { MAX_BENDS, protect, refreshConnections, type Endpoint } from "./geometry.ts";

// Preserve the editor's Fabric 6 coordinate convention for new and existing boards.
fabric.FabricObject.ownDefaults.originX = "left";
fabric.FabricObject.ownDefaults.originY = "top";

export const MAX_BYTES = 5 * 1024 * 1024;
const kinds = new Set(["group", "rect", "circle", "triangle", "polygon", "path", "line", "text", "itext", "textbox"]);
const numeric = ["left", "top", "width", "height", "radius", "rx", "ry", "scaleX", "scaleY",
  "angle", "skewX", "skewY", "strokeWidth", "fontSize", "opacity", "x1", "y1", "x2", "y2",
  "strokeMiterLimit", "strokeDashOffset", "lineHeight", "charSpacing", "startAngle", "endAngle"];
const color = /^(?:#[\da-f]{3,8}|[a-z]{1,24}|rgba?\([\d.,% ]{1,60}\))$/i;
const number = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && Math.abs(n) <= 1000000;

function check(valid: unknown): asserts valid {
  if (!valid) throw new Error("Invalid or unsupported drawing data");
}

// Only copy fields the editor uses. Never pass arbitrary JSON to Fabric constructors.
const validId = (v: unknown): v is string => typeof v === "string" && /^[a-zA-Z0-9_-]{1,80}$/.test(v);

function endpoint(value: unknown): Endpoint {
  check(value && typeof value === "object" && "x" in value && "y" in value && number(value.x) && number(value.y));
  const point: Endpoint = {x:value.x,y:value.y};
  if ("id" in value && validId(value.id)) point.id = value.id;
  if ("anchor" in value && value.anchor !== undefined) {
    const a = value.anchor;
    check(a && typeof a === "object" && "x" in a && "y" in a &&
      number(a.x) && a.x >= 0 && a.x <= 1 && number(a.y) && a.y >= 0 && a.y <= 1);
    if (point.id) point.anchor = {x:a.x,y:a.y};
  }
  return point;
}

type Shape = { type: string; options: Record<string, unknown> };
function readShape(value: unknown, generated: boolean, child = false): Shape {
  check(value && typeof value === "object");
  const raw = value as Record<string, unknown>;
  check(typeof raw.type === "string");
  const type = raw.type.toLowerCase().replace("i-text", "itext");
  check(kinds.has(type));
  const options: Record<string, unknown> = {};
  if (!generated) {
    if (validId(raw.nodeId)) options.nodeId = raw.nodeId;
    if (raw.locked === true) options.locked = true;
    if (validId(raw.labelFor) && type === "itext" && !child) options.labelFor = raw.labelFor;
    if (raw.connection) {
      check(type === "path" && !child && typeof raw.connection === "object");
      const link = raw.connection as Record<string, unknown>;
      check(["straight", "elbow", "curve"].includes(String(link.route)) && typeof link.route === "string");
      const connection = { start: endpoint(link.start), end: endpoint(link.end), route: link.route, arrow: link.arrow === true };
      options.connection = connection;
      // Older projects recorded just one optional bend.
      const points=link.bends===undefined && link.bend!==undefined ? [link.bend] : link.bends;
      if (points!==undefined) {
        check(Array.isArray(points) && points.length<=MAX_BENDS);
        const bends=points.map(bend=>{
          check(bend && number(bend.x) && number(bend.y));
          return {x:bend.x,y:bend.y};
        });
        Object.assign(connection,{bends});
      }
    }
    if (Array.isArray(raw.strokeDashArray) && raw.strokeDashArray.length === 2 &&
      raw.strokeDashArray.every(n => number(n) && n > 0)) options.strokeDashArray = raw.strokeDashArray;
    if (typeof raw.backgroundColor === "string" && color.test(raw.backgroundColor)) options.backgroundColor = raw.backgroundColor;
  }
  if (type === "group") {
    check(!child && !generated && Array.isArray(raw.objects) && raw.objects.length > 0 && raw.objects.length <= 3000);
    options.objects = raw.objects.map(item => readShape(item, false, true));
  }
  for (const key of numeric) {
    if (raw[key] === undefined) continue;
    check(number(raw[key]));
    options[key] = raw[key];
  }
  for (const key of ["fill", "stroke"]) {
    if (raw[key] === undefined) continue;
    check(raw[key] === null || (typeof raw[key] === "string" && color.test(raw[key])));
    options[key] = raw[key];
  }
  for (const key of ["originX", "originY", "strokeLineCap", "strokeLineJoin", "fontWeight",
    "fontStyle", "fontFamily", "textAlign", "paintFirst", "fillRule", "direction"]) {
    const item = raw[key];
    if (typeof item === "string" && /^[\w -]{1,80}$/.test(item)) options[key] = item;
  }
  for (const key of ["flipX", "flipY", "strokeUniform", "underline", "linethrough", "overline"]) {
    if (typeof raw[key] === "boolean") options[key] = raw[key];
  }
  if (type === "line") check([raw.x1, raw.y1, raw.x2, raw.y2].every(number));
  if (type === "rect" || type === "triangle") check(number(raw.width) && number(raw.height));
  if (type === "circle") check(number(raw.radius) && raw.radius >= 0);
  if (type === "polygon") {
    check(Array.isArray(raw.points) && raw.points.length >= 3 && raw.points.length <= 10000);
    options.points = raw.points.map(point => {
      check(number(point?.x) && number(point?.y));
      return { x: point.x, y: point.y };
    });
  }
  if (type === "path") {
    if (typeof raw.path === "string") check(raw.path.length <= 100000);
    const path = typeof raw.path === "string" ? fabric.util.makePathSimpler(fabric.util.parsePath(raw.path)) : raw.path;
    check(Array.isArray(path) && path.length > 0 && path.length <= 50000);
    const lengths = new Map([["M",3],["L",3],["Q",5],["C",7],["Z",1]]);
    for (const command of path) {
      check(Array.isArray(command) && lengths.get(command[0]) === command.length && command.slice(1).every(number));
    }
    options.path = path;
  }
  if (["text", "textbox", "itext"].includes(type)) {
    check(typeof raw.text === "string" && raw.text.length <= 50000);
    options.text = raw.text;
    if (generated) options.fill = "#000000";
  } else if (generated) {
    options.fill = "transparent";
    if (!options.stroke || options.stroke === "transparent") options.stroke = "#000000";
    if (!options.strokeWidth) options.strokeWidth = 2;
  }
  return { type, options };
}

export function readProject(data: unknown, generated = false) {
  check(data && typeof data === "object" && "objects" in data && Array.isArray(data.objects));
  check(data.objects.length <= (generated ? 200 : 3000) && (!generated || data.objects.length > 0));
  const objects = data.objects.map(item => readShape(item, generated));
  const ids = new Set<string>();
  for (const { options } of objects) {
    if (validId(options.nodeId)) {
      check(!ids.has(options.nodeId));
      ids.add(options.nodeId);
    }
  }
  return { objects };
}

export type Project = ReturnType<typeof readProject>;

export function applyTheme(obj: fabric.FabricObject, dark: boolean) {
  if (obj instanceof fabric.Group) {
    obj.getObjects().forEach(child => applyTheme(child, dark));
    obj.set("dirty", true);
  }
  if (obj.labelFor && obj.backgroundColor) obj.set("backgroundColor", dark ? "#111827" : "#ffffff");
  for (const key of ["fill", "stroke"] as const) {
    const paint = obj[key];
    if (typeof paint === "string" && (paint === "#25273b" || paint === "#e5e9fa")) {
      obj.set(key, dark ? "#e5e9fa" : "#25273b");
    } else if (typeof paint === "string" && /^(black|white|#000(000)?|#fff(fff)?)$/i.test(paint)) {
      obj.set(key, dark ? "#ffffff" : "#000000");
    }
  }
}

export function createObjects(project: Project, dark: boolean): fabric.FabricObject[] {
  const result = project.objects.map(({ type, options }) => {
    const { path, points, text, objects, x1, y1, x2, y2, ...props } = options;
    function create(): fabric.FabricObject {
      switch (type) {
        case "group": return new fabric.Group(createObjects({ objects: objects as Shape[] }, dark), props);
        case "rect": return new fabric.Rect(props);
        case "circle": return new fabric.Circle(props);
        case "triangle": return new fabric.Triangle(props);
        case "line": return new fabric.Line([x1, y1, x2, y2] as [number, number, number, number], props);
        case "polygon": return new fabric.Polygon(points as fabric.XY[], props);
        case "path": return new fabric.Path(path as fabric.TSimplePathData, props);
        case "textbox": {
          const box=new fabric.Textbox(text as string,props);
          // Migrate short text created with the old 200px default. Keep wrapped
          // paragraphs and custom widths intact, including their line breaks.
          if (props.width!==200 || box.textLines.length!==1 || box.direction==="rtl" ||
              box.flipX || box.skewX || box.skewY || box.textAlign.startsWith("justify")) return box;
          const align=box.textAlign==="center"?"center":box.textAlign==="right"?"right":"left";
          const fitted=new fabric.IText(text as string,props);
          fitted.setPositionByOrigin(box.getPointByOrigin(align,"top"),align,"top");
          return fitted;
        }
        default: return new fabric.IText(text as string, props);
      }
    }
    const obj = create();
    applyTheme(obj, dark);
    protect(obj);
    return obj;
  });
  refreshConnections(result);
  return result;
}
