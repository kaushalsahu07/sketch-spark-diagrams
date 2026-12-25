import type { Canvas, FabricObject } from "fabric";
import type { Tool } from "./tools";
import type { Viewport } from "./viewport";

// Operations share the current canvas and commit through the editor's history.
export interface EditorContext {
  readonly canvas: Canvas;
  readonly view: Viewport;
  readonly items: FabricObject[];
  readonly selected: FabricObject[];
  readonly single?: FabricObject;
  readonly dark: boolean;
  readonly paint: string;
  started: boolean;
  select(items: FabricObject[]): void;
  setTool(tool: Tool): void;
  brush(): void;
  finish(): void;
}
