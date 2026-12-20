import { useState, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { X, Download, Image, FileText, Upload, Save, AlertTriangle } from "lucide-react";
import { Canvas as FabricCanvas } from "fabric";
import { bounds } from "@/lib/geometry";
import { MAX_BYTES, readProject, type Project } from "@/lib/project";
import { toast } from "sonner";

interface ExportPanelProps {
  canvas: FabricCanvas | null;
  dark: boolean;
  name: string;
  onImport: (project: Project, title: string) => void;
  onClose: () => void;
}

export const ExportPanel = ({ name, dark, canvas, onClose, onImport }: ExportPanelProps) => {
  const [projectName, setProjectName] = useState(name);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const exportImage = (format: "svg" | "png") => {
    if (!canvas || !canvas.size()) {
      toast.info("Draw something first.");
      return;
    }
    const b = bounds(canvas.getObjects().map(o => o.getBoundingRect()));
    const x = Math.floor(b.left) - 32, y = Math.floor(b.top) - 32;
    const width = Math.ceil(b.width) + 66, height = Math.ceil(b.height) + 66;
    const paper = dark ? "#111827" : "#ffffff";
    const previous = canvas.backgroundColor;
    try {
      const link = document.createElement("a");
      link.download = (projectName.trim() || "SketchSpark") + "." + format;
      if (format === "svg") {
        const svg = canvas.toSVG({ viewBox:{x,y,width,height}, width:String(width), height:String(height) })
          .replace("</defs>", '</defs><rect x="'+x+'" y="'+y+'" width="'+width+'" height="'+height+'" fill="'+paper+'"/>');
        const url = URL.createObjectURL(new Blob([svg], {type:"image/svg+xml"}));
        link.href = url;
        setTimeout(() => URL.revokeObjectURL(url), 5000);
      } else {
        const [z,,,,tx,ty] = canvas.viewportTransform;
        canvas.backgroundColor = paper;
        const multiplier = Math.min(2, 4096 / Math.max(width,height)) / z;
        link.href = canvas.toDataURL({ format, multiplier, left: x*z+tx, top: y*z+ty, width:width*z, height:height*z });
      }
      link.click();
      toast.success("Exported the full diagram.");
    } catch {
      toast.error("Could not export the drawing. Try saving JSON.");
    } finally { canvas.backgroundColor = previous; }
  };

  const exportAsJSON = () => {
    if (!canvas) return;
    
    try {
      // Get the JSON representation of the canvas
      const json = JSON.stringify(canvas.toJSON());
      
      // Create a blob and download link
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      
      const link = document.createElement('a');
      link.download = `${projectName}.json`;
      link.href = url;
      link.click();
      
      URL.revokeObjectURL(url);
      toast.success("Project exported as JSON successfully! This file can be imported later with full editability.");
    } catch (error) {
      toast.error("Error exporting project. Please try again.");
      console.error("Export error:", error);
    }
  };

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!canvas || !e.target.files || e.target.files.length === 0) return;

    const file = e.target.files[0];
    
    e.target.value = "";
    if (!file.name.toLowerCase().endsWith(".json") || file.size > MAX_BYTES) {
      toast.error("Choose a JSON project up to 5 MB.");
      return;
    }
    try {
      const project = readProject(JSON.parse(await file.text()));
      if (!fileInputRef.current || canvas.disposed) return;
      onImport(project,file.name.slice(0, -5));
      toast.success("Project imported. Use Undo to restore the previous board.");
    } catch {
      toast.error("Could not import this file. Choose a valid SketchSpark project.");
    }
  };


  return (
    <div className="fixed inset-0 bg-black/20 dark:bg-slate-950/80 backdrop-blur-sm z-50 flex items-center justify-center">
      <Card className="w-full max-w-2xl max-h-[90vh] overflow-y-auto mx-4 bg-white dark:bg-slate-900 shadow-lg dark:shadow-slate-900/50 border dark:border-slate-800">
        <div className="p-6 space-y-6">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Download className="w-5 h-5 text-blue-600 dark:text-blue-400" />
              <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">Export & Import</h2>
            </div>
            <Button 
              variant="ghost" 
              size="icon" 
              aria-label="Close export panel" onClick={onClose}
              className="hover:bg-slate-100 dark:hover:bg-slate-800 rounded-full"
            >
              <X className="h-4 w-4 text-slate-500 dark:text-slate-400" />
            </Button>
          </div>

          <div className="space-y-4">
            <div className="space-y-2">
              <label className="text-sm font-medium text-slate-700 dark:text-slate-300">Project Name</label>
              <Input
                type="text"
                value={projectName}
                onChange={(e) => setProjectName(e.target.value)}
                className="bg-slate-50 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700 
                  focus:border-blue-500 dark:focus:border-blue-400 rounded-xl
                  text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Button
                onClick={() => exportImage("png")}
                className="bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700/80
                  text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700
                  rounded-xl p-4 flex items-center gap-3 transform transition-all duration-200
                  hover:scale-105 active:scale-95 shadow dark:shadow-slate-900/50"
              >
                <Image className="w-5 h-5 text-blue-600 dark:text-blue-400" />
                Export as PNG
              </Button>

              <Button
                onClick={() => exportImage("svg")}
                className="bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700/80
                  text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700
                  rounded-xl p-4 flex items-center gap-3 transform transition-all duration-200
                  hover:scale-105 active:scale-95 shadow dark:shadow-slate-900/50"
              >
                <FileText className="w-5 h-5 text-green-600 dark:text-green-400" />
                Export as SVG
              </Button>

              <Button
                onClick={exportAsJSON}
                className="bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700/80
                  text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700
                  rounded-xl p-4 flex items-center gap-3 transform transition-all duration-200
                  hover:scale-105 active:scale-95 shadow dark:shadow-slate-900/50"
              >
                <Save className="w-5 h-5 text-purple-600 dark:text-purple-400" />
                Export as JSON
              </Button>

              <div className="relative">
                <input
                  type="file"
                  ref={fileInputRef}
                  onChange={handleImport}
                  accept=".json"
                  className="hidden"
                />
                <Button
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700/80
                    text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700
                    rounded-xl p-4 flex items-center gap-3 transform transition-all duration-200
                    hover:scale-105 active:scale-95 shadow dark:shadow-slate-900/50"
                >
                  <Upload className="w-5 h-5 text-orange-600 dark:text-orange-400" />
                  Import from JSON
                </Button>
              </div>
            </div>

            <div className="p-4 bg-yellow-50 dark:bg-yellow-900/20 rounded-xl border border-yellow-200 dark:border-yellow-800/50">
              <div className="flex items-start gap-3">
                <AlertTriangle className="w-5 h-5 text-yellow-600 dark:text-yellow-400 flex-shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="text-sm font-medium text-yellow-800 dark:text-yellow-200">
                    Note on Export
                  </p>
                  <p className="text-sm text-yellow-700 dark:text-yellow-300/80">
                    PNG and SVG include all objects, even outside the current view. Choose JSON to keep editing later.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </Card>
    </div>
  );
};
