import * as f from "fabric";

export const keys = { select: "v", hand: "h", draw: "p", rectangle: "r", circle: "c", diamond: "d",
  triangle: "3", pentagon: "5", hexagon: "6", star: "s", line: "l", arrow: "a", text: "t", eraser: "e" };
export type Tool = keyof typeof keys;
type Item = f.FabricObject;
export const textItem = (obj: Item) => obj instanceof f.FabricText;
export const fillable = (obj: Item) => obj && !textItem(obj) && !(obj instanceof f.Line || obj instanceof f.Path || obj instanceof f.Group);
export const isNode = (obj: Item) => obj && !obj.labelFor && !(obj instanceof f.Line || obj instanceof f.Path);
export function ink(color: string, dark: boolean) {
  if (color === "#25273b" || color === "#e5e9fa") return dark ? "#e5e9fa" : "#25273b";
  if (/^#(000000|ffffff)$/i.test(color)) return dark ? "#ffffff" : "#000000";
  return color;
}
