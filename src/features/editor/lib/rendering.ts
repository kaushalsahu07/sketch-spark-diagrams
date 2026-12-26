import * as fabric from "fabric";
import type { Project } from "../../../shared/validation/project.ts";
import { protect, refreshConnections } from "./geometry.ts";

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

export function createObjects(project: Project, dark: boolean, route=true): fabric.FabricObject[] {
  const result = project.objects.map(({ type, options }) => {
    const { path, points, text, objects, x1, y1, x2, y2, ...props } = options;
    function create(): fabric.FabricObject {
      switch (type) {
        case "group": return new fabric.Group(createObjects({ objects: objects as Project["objects"] }, dark), props);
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
  if(route) refreshConnections(result);
  return result;
}
