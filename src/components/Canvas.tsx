import { useEffect, useRef, useState, useCallback } from "react";
import { boardHistory } from "@/lib/history";
import * as fabric from "fabric";
import { Toolbar } from "./Toolbar";
import { AIAssistant } from "./AIAssistant";
import { ExportPanel } from "./ExportPanel";
import { toast } from "sonner";
import { useTheme } from "@/contexts/theme";

export type Tool = 
  | "select" 
  | "draw" 
  | "eraser" 
  | "rectangle" 
  | "circle" 
  | "line" 
  | "text" 
  | "arrow"
  | "triangle"
  | "ellipse"
  | "star"
  | "diamond"
  | "pentagon"
  | "hexagon";

// Stable keyboard shortcuts mapping
const ICON_SHORTCUTS: Record<string, string> = {
  select: '1',
  rectangle: 'r',
  diamond: 'd',
  circle: 'c',
  line: 'l',
  triangle: '3',
  draw: '2',
  text: 't',
  eraser: '0',
  star: 's',
  pentagon: 'p',
  hexagon: 'h'
};

// Pre-compute reverse mapping (key -> tool) once
const KEY_TO_TOOL: Record<string, string> = Object.entries(ICON_SHORTCUTS).reduce(
  (acc, [tool, key]) => {
    acc[key] = tool;
    return acc;
  },
  {} as Record<string, string>
);

// Shape tools set for O(1) lookup
const SHAPE_TOOLS = new Set(['rectangle', 'circle', 'line', 'triangle', 'star', 'pentagon', 'hexagon', 'diamond']);

export const Canvas = () => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const history = useRef<ReturnType<typeof boardHistory> | null>(null);
  const [fabricCanvas, setFabricCanvas] = useState<fabric.Canvas | null>(null);
  const [activeColor, setActiveColor] = useState("#1e40af");
  const [activeTool, setActiveTool] = useState<Tool>("select");
  const [strokeWidth, setStrokeWidth] = useState(2);
  const [showAI, setShowAI] = useState(false);
  const [showExport, setShowExport] = useState(false);
  const { theme } = useTheme();

  // Shape drawing state
  const [isDrawing, setIsDrawing] = useState(false);
  const [startPoint, setStartPoint] = useState<{ x: number; y: number } | null>(null);

  // Get theme-appropriate color
  const getThemeColor = useCallback((color: string) => {
    if (color !== "#000000" && color !== "#ffffff") {
      return color;
    }
    return theme === 'dark' ? '#ffffff' : '#000000';
  }, [theme]);

  useEffect(() => {
    if (!canvasRef.current) return;
    const canvas = new fabric.Canvas(canvasRef.current, {
      width: window.innerWidth,
      height: window.innerHeight,
      isDrawingMode: false,
    });

    canvas.freeDrawingBrush = new fabric.PencilBrush(canvas);
    history.current = boardHistory(canvas, message => toast.error(message));
    setFabricCanvas(canvas);

    const handleResize = () => {
      canvas.setDimensions({
        width: window.innerWidth,
        height: window.innerHeight,
      });
      canvas.renderAll();
    };

    window.addEventListener('resize', handleResize);

    return () => {
      window.removeEventListener('resize', handleResize);
      history.current?.dispose();
      history.current = null;
      void canvas.dispose();
    };
  }, []);

  useEffect(() => {
    history.current?.setTheme(theme === 'dark');
  }, [theme]);

  // Handle color and stroke width updates for drawing brush only
  useEffect(() => {
    if (!fabricCanvas) return;

    const themeColor = getThemeColor(activeColor);

    if (fabricCanvas.freeDrawingBrush) {
      fabricCanvas.freeDrawingBrush.color = themeColor;
      fabricCanvas.freeDrawingBrush.width = strokeWidth;
    }
    
    fabricCanvas.renderAll();
  }, [activeColor, strokeWidth, getThemeColor, fabricCanvas]);

  const handleColorChange = useCallback((color: string) => {
    setActiveColor(color);
    if (!fabricCanvas) return;
    const paint = getThemeColor(color);
    for (const obj of fabricCanvas.getActiveObjects()) {
      if (obj instanceof fabric.FabricText) obj.set({ fill: paint });
      else if (obj instanceof fabric.Path || obj instanceof fabric.Line || !obj.fill || obj.fill === 'transparent') {
        obj.set({ stroke: paint });
      } else obj.set({ fill: paint, stroke: paint });
    }
    fabricCanvas.getActiveObject()?.set('dirty', true);
    fabricCanvas.requestRenderAll();
    history.current?.commit();
  }, [fabricCanvas, getThemeColor]);

  // Helper function to create a regular polygon
  const createRegularPolygon = useCallback((centerX: number, centerY: number, sides: number, radius: number) => {
    const points: { x: number; y: number }[] = [];
    const angleStep = (2 * Math.PI) / sides;
    
    for (let i = 0; i < sides; i++) {
      const angle = i * angleStep - Math.PI / 2;
      points.push({
        x: centerX + radius * Math.cos(angle),
        y: centerY + radius * Math.sin(angle)
      });
    }
    
    return points;
  }, []);

  // Helper function to create a star shape
  const createStarPoints = useCallback((centerX: number, centerY: number, points: number, outerRadius: number, innerRadius: number) => {
    const starPoints: { x: number; y: number }[] = [];
    const angleStep = Math.PI / points;

    for (let i = 0; i < points * 2; i++) {
      const radius = i % 2 === 0 ? outerRadius : innerRadius;
      const angle = i * angleStep - Math.PI / 2;
      starPoints.push({
        x: centerX + radius * Math.cos(angle),
        y: centerY + radius * Math.sin(angle)
      });
    }

    return starPoints;
  }, []);

  // Helper function to create a diamond shape
  const createDiamondPoints = useCallback((centerX: number, centerY: number, width: number, height: number) => {
    return [
      { x: centerX, y: centerY - height / 2 },
      { x: centerX + width / 2, y: centerY },
      { x: centerX, y: centerY + height / 2 },
      { x: centerX - width / 2, y: centerY },
    ];
  }, []);

  // Check if current tool is a shape tool
  const isShapeTool = useCallback((tool: Tool): boolean => {
    return SHAPE_TOOLS.has(tool);
  }, []);

  // Create shape helper to reduce duplication
  const createShape = useCallback((
    activeTool: Tool,
    startPoint: { x: number; y: number },
    pointer: { x: number; y: number },
    options: { stroke: string; fill: string; strokeWidth: number; selectable: boolean; evented: boolean;
      hasControls?: boolean; hasBorders?: boolean; excludeFromExport?: boolean }
  ) => {
    const width = Math.abs(pointer.x - startPoint.x);
    const height = Math.abs(pointer.y - startPoint.y);
    const left = Math.min(pointer.x, startPoint.x);
    const top = Math.min(pointer.y, startPoint.y);
    const centerX = (pointer.x + startPoint.x) / 2;
    const centerY = (pointer.y + startPoint.y) / 2;

    switch (activeTool) {
      case 'rectangle':
        return new fabric.Rect({ left, top, width, height, ...options });
      case 'circle': {
        const radius = Math.sqrt(Math.pow(pointer.x - startPoint.x, 2) + Math.pow(pointer.y - startPoint.y, 2)) / 2;
        return new fabric.Circle({ left: centerX - radius, top: centerY - radius, radius, ...options });
      }
      case 'line':
        return new fabric.Line([startPoint.x, startPoint.y, pointer.x, pointer.y], {
          stroke: options.stroke,
          strokeWidth: options.strokeWidth,
          selectable: options.selectable,
          evented: options.evented,
          ...(options.excludeFromExport !== undefined ? { excludeFromExport: options.excludeFromExport } : {}),
          ...(options.hasControls !== undefined ? { hasControls: options.hasControls } : {}),
          ...(options.hasBorders !== undefined ? { hasBorders: options.hasBorders } : {}),
        });
      case 'triangle':
        return new fabric.Triangle({ left, top, width, height, ...options });
      case 'star': {
        const r = Math.max(width, height) / 2;
        const starPts = createStarPoints(0, 0, 5, r, r / 2);
        return new fabric.Polygon(starPts, { ...options, left: centerX - r, top: centerY - r });
      }
      case 'pentagon': {
        const r = Math.max(width, height) / 2;
        const pentPts = createRegularPolygon(0, 0, 5, r);
        return new fabric.Polygon(pentPts, { ...options, left: centerX - r, top: centerY - r });
      }
      case 'hexagon': {
        const r = Math.max(width, height) / 2;
        const hexPts = createRegularPolygon(0, 0, 6, r);
        return new fabric.Polygon(hexPts, { ...options, left: centerX - r, top: centerY - r });
      }
      case 'diamond': {
        const dPts = createDiamondPoints(0, 0, width, height);
        return new fabric.Polygon(dPts, { ...options, left: centerX - width / 2, top: centerY - height / 2 });
      }
      default:
        return null;
    }
  }, [createRegularPolygon, createStarPoints, createDiamondPoints]);

  // Setup shape and text drawing handlers
  useEffect(() => {
    if (!fabricCanvas) return;

    const handleMouseDown = (e: fabric.TPointerEventInfo) => {
      const pointer = e.scenePoint;
      
      // Handle text tool
      if (activeTool === 'text') {
        const textbox = new fabric.Textbox('Type here', {
          left: pointer.x,
          top: pointer.y,
          fontSize: 20,
          fill: getThemeColor(activeColor),
          width: 200,
          editingBorderColor: getThemeColor(activeColor),
          borderColor: getThemeColor(activeColor),
          cursorColor: getThemeColor(activeColor),
          selectable: true,
          evented: true,
        });
        fabricCanvas.add(textbox);
        fabricCanvas.setActiveObject(textbox);
        textbox.enterEditing();
        textbox.selectAll();
        fabricCanvas.renderAll();
        setActiveTool('select');
        return;
      }

      // Handle shape tools
      if (isShapeTool(activeTool)) {
        if (e.target) return;
        setIsDrawing(true);
        setStartPoint(pointer);
        return;
      }
    };

    const handleMouseMove = (e: fabric.TPointerEventInfo) => {
      if (!isDrawing || !startPoint || !isShapeTool(activeTool)) return;

      const pointer = e.scenePoint;
      
      // Remove any temporary shape
      const objects = fabricCanvas.getObjects();
      const tempShape = objects.find(obj => obj.excludeFromExport);
      if (tempShape) {
        fabricCanvas.remove(tempShape);
      }

      const shapeOptions = {
        fill: 'transparent',
        stroke: getThemeColor(activeColor),
        strokeWidth,
        selectable: false,
        evented: false,
        excludeFromExport: true,
      };

      const shape = createShape(activeTool, startPoint, pointer, shapeOptions);
      if (shape) {
        fabricCanvas.add(shape);
        fabricCanvas.renderAll();
      }
    };

    const handleMouseUp = (e: fabric.TPointerEventInfo) => {
      if (!isDrawing || !startPoint || !isShapeTool(activeTool)) return;
      
      const pointer = e.scenePoint;
      setIsDrawing(false);
      
      // Remove temporary shape
      const objects = fabricCanvas.getObjects();
      const tempShape = objects.find(obj => obj.excludeFromExport);
      if (tempShape) {
        fabricCanvas.remove(tempShape);
      }
      
      const width = Math.abs(pointer.x - startPoint.x);
      const height = Math.abs(pointer.y - startPoint.y);
      
      // Only create shape if it's big enough
      if (width < 3 && height < 3) {
        setStartPoint(null);
        return;
      }

      const finalShapeOptions = {
        fill: 'transparent',
        stroke: getThemeColor(activeColor),
        strokeWidth,
        selectable: true,
        evented: true,
        hasControls: true,
        hasBorders: true,
      };

      const finalShape = createShape(activeTool, startPoint, pointer, finalShapeOptions);
      if (finalShape) {
        fabricCanvas.add(finalShape);
        fabricCanvas.setActiveObject(finalShape);
        fabricCanvas.renderAll();
      }
      
      setStartPoint(null);
      setActiveTool('select');
    };

    fabricCanvas.on('mouse:down', handleMouseDown);
    fabricCanvas.on('mouse:move', handleMouseMove);
    fabricCanvas.on('mouse:up', handleMouseUp);

    return () => {
      fabricCanvas.off('mouse:down', handleMouseDown);
      fabricCanvas.off('mouse:move', handleMouseMove);
      fabricCanvas.off('mouse:up', handleMouseUp);
    };
  }, [fabricCanvas, activeTool, isDrawing, startPoint, activeColor, strokeWidth, createShape, isShapeTool, getThemeColor]);

  // Update tool setup
  useEffect(() => {
    if (!fabricCanvas) return;
    
    fabricCanvas.isDrawingMode = activeTool === "draw";
    fabricCanvas.selection = activeTool === "select";
    fabricCanvas.defaultCursor = activeTool === "eraser" ? 'crosshair' : 
                                activeTool === "select" ? 'default' : 'crosshair';
    fabricCanvas.skipTargetFind = activeTool !== "select" && activeTool !== "eraser";
    
    // Enable object interaction for select and eraser tools
    fabricCanvas.getObjects().forEach(obj => {
      obj.set({
        selectable: activeTool === 'select',
        evented: activeTool === 'select' || activeTool === 'eraser',
        hasControls: activeTool === 'select',
        hasBorders: activeTool === 'select',
      });
    });

    // Set up eraser tool
    const handleEraserClick = (e: fabric.TPointerEventInfo) => {
      if (activeTool !== 'eraser') return;
      const target = e.target;
      
      if (target) {
        fabricCanvas.remove(target);
        fabricCanvas.discardActiveObject();
        fabricCanvas.renderAll();
      }
    };

    fabricCanvas.on('mouse:down', handleEraserClick);
    return () => {
      fabricCanvas.off('mouse:down', handleEraserClick);
    };
  }, [activeTool, fabricCanvas]);

  // Handle tool selection
  const handleToolClick = useCallback((tool: Tool) => {
    setActiveTool(tool);
  }, []);

  // Handle canvas clear
  const handleClear = useCallback(() => {
    if (!fabricCanvas) return;
    fabricCanvas.clear();
    const canvasBackgroundColor = theme === 'dark' ? '#111827' : '#ffffff';
    fabricCanvas.backgroundColor = canvasBackgroundColor;
    fabricCanvas.renderAll();
    toast("Canvas cleared!");
  }, [fabricCanvas, theme]);

  // Handle zoom
  const handleZoom = useCallback((direction: 'in' | 'out') => {
    if (!fabricCanvas) return;
    const zoom = fabricCanvas.getZoom();
    const newZoom = direction === 'in' ? zoom * 1.1 : zoom * 0.9;
    fabricCanvas.setZoom(Math.min(Math.max(newZoom, 0.1), 5));
    fabricCanvas.renderAll();
  }, [fabricCanvas]);

  useEffect(() => {
    const handleShortcut = (e: KeyboardEvent) => {
      if (!fabricCanvas || isDrawing || showExport || showAI || e.defaultPrevented || e.isComposing || e.altKey) return;
      const target = e.target;
      if (target instanceof HTMLElement && (target.isContentEditable || target.closest("input, textarea, select, [role=menu], [role=dialog]"))) return;
      const active = fabricCanvas.getActiveObject();
      if (active instanceof fabric.IText && active.isEditing) return;
      const key = e.key.toLowerCase();
      if (e.ctrlKey || e.metaKey) {
        if (key !== 'z' && key !== 'y') return;
        e.preventDefault();
        if (key === 'y' || e.shiftKey) history.current?.redo();
        else history.current?.undo();
        return;
      }
      if (key === 'delete' || key === 'backspace') {
        const objects = fabricCanvas.getActiveObjects();
        if (!objects.length) return;
        e.preventDefault();
        fabricCanvas.discardActiveObject();
        fabricCanvas.remove(...objects);
        return;
      }
      if (Object.prototype.hasOwnProperty.call(KEY_TO_TOOL, key)) {
        setActiveTool(KEY_TO_TOOL[key] as Tool);
        e.preventDefault();
      }
    };
    window.addEventListener('keydown', handleShortcut);
    return () => window.removeEventListener('keydown', handleShortcut);
  }, [fabricCanvas, isDrawing, showAI, showExport]);

  return (
    <div className="relative w-full h-screen bg-gray-50 dark:bg-gray-900 overflow-hidden">
      <canvas ref={canvasRef} className="absolute inset-0" />
      
      {/* Responsive Floating Toolbar */}
      <div className="absolute top-2 left-1/2 transform -translate-x-1/2 z-10 
                      sm:top-2 sm:left-1/2 sm:transform sm:-translate-x-1/2
                      lg:top-4 lg:left-1/2 lg:transform lg:-translate-x-1/2">
        <Toolbar 
          activeTool={activeTool} 
          onToolClick={handleToolClick}
          onClear={handleClear}
          onUndo={() => history.current?.undo()}
          onRedo={() => history.current?.redo()}
          onZoom={handleZoom}
          onShowAI={() => { setActiveTool('select'); setShowAI(true); }}
          onShowExport={() => setShowExport(true)}
          activeColor={activeColor}
          onColorChange={handleColorChange}
          strokeWidth={strokeWidth}
          onStrokeWidthChange={width => {
            setStrokeWidth(width);
            for (const obj of fabricCanvas?.getActiveObjects() ?? []) {
              if (obj instanceof fabric.FabricText) continue;
              obj.set({ strokeWidth: width });
              obj.setCoords();
            }
            fabricCanvas?.requestRenderAll();
            history.current?.commit();
          }}
        />
      </div>

      {/* AI Assistant Panel - Responsive */}
      {showAI && (
        <div className="fixed inset-0 z-50 lg:relative lg:inset-auto">
          <AIAssistant 
            canvas={fabricCanvas}
            onClose={() => setShowAI(false)}
          />
        </div>
      )}

      {/* Export Panel - Responsive */}
      {showExport && (
        <div className="fixed inset-0 z-50 lg:relative lg:inset-auto">
          <ExportPanel 
            canvas={fabricCanvas}
            onImport={project => history.current?.importProject(project)}
            onClose={() => setShowExport(false)}
          />
        </div>
      )}
    </div>
  );
};
