import * as fabric from "fabric";

// Preserve the editor's Fabric 6 coordinate convention for new and existing boards.
fabric.FabricObject.ownDefaults.originX = "left";
fabric.FabricObject.ownDefaults.originY = "top";

export const MAX_BYTES = 5 * 1024 * 1024;
const kinds = new Set(["rect", "circle", "triangle", "polygon", "path", "line", "text", "itext", "textbox"]);
const numeric = ["left", "top", "width", "height", "radius", "rx", "ry", "scaleX", "scaleY",
  "angle", "skewX", "skewY", "strokeWidth", "fontSize", "opacity", "x1", "y1", "x2", "y2",
  "strokeMiterLimit", "strokeDashOffset", "lineHeight", "charSpacing", "startAngle", "endAngle"];
const color = /^(?:#[\da-f]{3,8}|[a-z]{1,24}|rgba?\([\d.,% ]{1,60}\))$/i;
const number = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && Math.abs(n) <= 1000000;

function check(valid: unknown): asserts valid {
  if (!valid) throw new Error("Invalid or unsupported drawing data");
}

// Only copy fields the editor uses. Never pass arbitrary JSON to Fabric constructors.
function readShape(value: unknown, generated: boolean) {
  check(value && typeof value === "object");
  const raw = value as Record<string, unknown>;
  check(typeof raw.type === "string");
  const type = raw.type.toLowerCase().replace("i-text", "itext");
  check(kinds.has(type));
  const options: Record<string, unknown> = {};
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
  return { objects: data.objects.map(item => readShape(item, generated)) };
}

export type Project = ReturnType<typeof readProject>;

export function applyTheme(obj: fabric.FabricObject, dark: boolean) {
  for (const key of ["fill", "stroke"] as const) {
    const paint = obj[key];
    if (typeof paint === "string" && /^(black|white|#000(000)?|#fff(fff)?)$/i.test(paint)) {
      obj.set(key, dark ? "#ffffff" : "#000000");
    }
  }
}

export function createObjects(project: Project, dark: boolean) {
  return project.objects.map(({ type, options }) => {
    const { path, points, text, x1, y1, x2, y2, ...props } = options;
    function create(): fabric.FabricObject {
      switch (type) {
        case "rect": return new fabric.Rect(props);
        case "circle": return new fabric.Circle(props);
        case "triangle": return new fabric.Triangle(props);
        case "line": return new fabric.Line([x1, y1, x2, y2] as [number, number, number, number], props);
        case "polygon": return new fabric.Polygon(points as fabric.XY[], props);
        case "path": return new fabric.Path(path as fabric.TSimplePathData, props);
        case "textbox": return new fabric.Textbox(text as string, props);
        default: return new fabric.IText(text as string, props);
      }
    }
    const obj = create();
    applyTheme(obj, dark);
    return obj;
  });
}
