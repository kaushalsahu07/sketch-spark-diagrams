import { useState, useRef, FormEvent, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Card } from "@/components/ui/card";
import { X, Send, Sparkles, MessageSquare, Wand2 } from "lucide-react";
import { Canvas as FabricCanvas } from "fabric";
import { toast } from "sonner";
import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/lib/utils";
import { readProject, type Project } from "@/lib/project";
import { useTheme } from "@/contexts/theme";
import { DiagramPreview } from "@/components/DiagramPreview";
import { useIsMobile } from "@/hooks/use-mobile";
import {
  Drawer,
  DrawerContent, DrawerTitle,
} from "@/components/ui/drawer";
import {
  Dialog,
  DialogContent, DialogTitle,
} from "@/components/ui/dialog";

interface AIAssistantProps {
  canvas: FabricCanvas | null;
  onClose: () => void;

}

interface Message {
  role: 'user' | 'assistant';
  content: string;
  timestamp: Date;

}

interface AIContentProps {
  onClose: () => void;
  mode: 'generate' | 'chat';
  setMode: (mode: 'generate' | 'chat') => void;
  canvas: FabricCanvas | null;

  isGenerating: boolean;
  setIsGenerating: (isGenerating: boolean) => void;
}

const AIContent = ({
  onClose,
  mode,
  setMode,
  canvas,

  isGenerating,
  setIsGenerating,
}: AIContentProps) => {
  // Separate states for CHAT and GENERATE modes
  const [generatePrompt, setGeneratePrompt] = useState("");
  const [chatPrompt, setChatPrompt] = useState("");
  const [generateMessages, setGenerateMessages] = useState<Message[]>([]);
  const [chatMessages, setChatMessages] = useState<Message[]>([]);

  // Pending diagram for preview
  const [pendingDiagram, setPendingDiagram] = useState<Project | null>(null);
  const { theme } = useTheme();

  // Autofocus textarea ONLY after message is sent
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    // Only focus textarea AFTER a message is sent (i.e. when input is cleared)
    if (!isGenerating && textareaRef.current) {
      textareaRef.current.focus();
    }
  }, [isGenerating]);

  const getCanvasDescription = () => {
    if (!canvas) return "Empty canvas";
    const objects = canvas.getObjects();
    const objectTypes = objects.map(obj => obj.type);
    const objectCounts = objectTypes.reduce((acc, type) => {
      acc[type] = (acc[type] || 0) + 1;
      return acc;
    }, {} as Record<string, number>);
    return `Canvas contains: ${Object.entries(objectCounts)
      .map(([type, count]) => `${count} ${type}${count > 1 ? 's' : ''}`)
      .join(', ')}`;
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const chat = mode === "chat";
    const prompt = (chat ? chatPrompt : generatePrompt).trim();
    if (!prompt || isGenerating) return;
    const append = (role: Message["role"], content: string) => {
      const update = chat ? setChatMessages : setGenerateMessages;
      update(prev => [...prev, { role, content, timestamp: new Date() }]);
    };
    setIsGenerating(true);
    append("user", prompt);
    try {
      const response = await fetch("/api/ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode, prompt, theme, context: getCanvasDescription() }),
        signal: AbortSignal.timeout(50000),
      });
      if (!response.ok) {
        append("assistant", response.status === 429 ? "Please wait a minute before trying again."
          : response.status === 503 ? "AI is not configured on this server."
          : "AI service unavailable. Please try again.");
        return;
      }
      const { text } = await response.json();
      if (typeof text !== "string") throw Error();
      if (chat) {
        append("assistant", text);
        setChatPrompt("");
      } else {
        const project = readProject(JSON.parse(text), true);
        setPendingDiagram(project);
        append("assistant", "Your diagram is ready to preview.");
        setGeneratePrompt("");
      }
    } catch {
      append("assistant", "Could not load a valid AI response. Please try again.");
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <div className="relative z-10 h-full flex flex-col">
      {/* Header */}
      <div className="flex justify-between items-center mb-4 sm:mb-6 flex-shrink-0">
        <div className="flex items-center gap-2 sm:gap-3">
          <div className="relative">
            <Sparkles className="h-4 w-4 sm:h-5 sm:w-5 text-primary animate-pulse" />
            <div className="absolute inset-0 bg-primary/20 blur-xl rounded-full animate-pulse" />
          </div>
          <h3 className="text-base sm:text-lg font-semibold bg-gradient-to-r from-primary via-primary/80 to-primary/60 
            bg-clip-text text-transparent tracking-tight">
            AI Assistant
          </h3>
        </div>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Close AI assistant"
          onClick={onClose}
          className="h-6 w-6 sm:h-7 sm:w-7 rounded-full text-muted-foreground 
            hover:text-primary hover:bg-primary/10 hover:scale-105
            transition-all duration-200"
        >
          <X className="h-3 w-3 sm:h-4 sm:w-4" />
        </Button>
      </div>

      {/* Mode Toggle */}
      <div className="flex gap-1 sm:gap-2 mb-3 sm:mb-4 p-1 bg-muted/30 rounded-lg flex-shrink-0">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setMode('generate')}
          className={cn(
            "flex-1 gap-1 sm:gap-2 rounded-md transition-all text-xs sm:text-sm h-8 sm:h-9",
            mode === 'generate' && "bg-background shadow-sm"
          )}
        >
          <Wand2 className="h-3 w-3 sm:h-4 sm:w-4" />
          Generate
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setMode('chat')}
          className={cn(
            "flex-1 gap-1 sm:gap-2 rounded-md transition-all text-xs sm:text-sm h-8 sm:h-9",
            mode === 'chat' && "bg-background shadow-sm"
          )}
        >
          <MessageSquare className="h-3 w-3 sm:h-4 sm:w-4" />
          Chat
        </Button>
      </div>

      {/* Mode specific: messages and inputs */}
      {mode === 'chat' && chatMessages.length > 0 && (
        <ScrollArea className="flex-1 mb-3 sm:mb-4 pr-2 sm:pr-4 min-h-0">
          <div className="space-y-3 sm:space-y-4">
            {chatMessages.map((message, index) => (
              <div
                key={index}
                className={cn(
                  "flex flex-col max-w-[85%] rounded-lg p-2 sm:p-3",
                  message.role === 'user'
                    ? "ml-auto bg-primary text-primary-foreground"
                    : "bg-muted/50 text-foreground"
                )}
              >
                <div className="text-xs sm:text-sm whitespace-pre-wrap">{message.content}</div>

                <span className="text-[9px] sm:text-[10px] opacity-70 mt-1">
                  {message.timestamp.toLocaleTimeString()}
                </span>
              </div>
            ))}
          </div>
        </ScrollArea>
      )}
      {mode === 'generate' && generateMessages.length > 0 && (
        <ScrollArea className="flex-1 mb-3 sm:mb-4 pr-2 sm:pr-4 min-h-0">
          <div className="space-y-3 sm:space-y-4">
            {generateMessages.map((message, index) => (
              <div
                key={index}
                className={cn(
                  "flex flex-col max-w-[85%] rounded-lg p-2 sm:p-3",
                  message.role === 'user'
                    ? "ml-auto bg-primary text-primary-foreground"
                    : "bg-muted/50 text-foreground"
                )}
              >
                <div className="text-xs sm:text-sm whitespace-pre-wrap">{message.content}</div>

                <span className="text-[9px] sm:text-[10px] opacity-70 mt-1">
                  {message.timestamp.toLocaleTimeString()}
                </span>
              </div>
            ))}
          </div>
        </ScrollArea>
      )}

      {/* Input form per mode */}
      {(mode === 'generate' || mode === 'chat') && (
        <form onSubmit={handleSubmit} className="space-y-3 sm:space-y-4 flex-shrink-0">
          <div className="relative group">
            <Textarea
              ref={textareaRef}
              maxLength={6000}
              disabled={isGenerating}
              placeholder={mode === 'generate'
                ? "Describe the diagram you want to create..."
                : "Ask me anything! I can help with your canvas..."}
              value={mode === 'generate' ? generatePrompt : chatPrompt}
              onChange={(e) => mode === 'generate' ? setGeneratePrompt(e.target.value) : setChatPrompt(e.target.value)}
              className={cn(
                "px-3 sm:px-4 py-2 sm:py-3 bg-background/50 dark:bg-gray-800/50 border-primary/20 dark:border-primary/10",
                "rounded-xl resize-none transition-all duration-200",
                "placeholder:text-muted-foreground/60 focus:ring-2 focus:ring-primary/20",
                "focus:border-primary/30 dark:focus:border-primary/20 text-xs sm:text-sm leading-relaxed",
                "group-hover:bg-background/70 dark:group-hover:bg-gray-800/70",
                mode === 'chat' ? 'min-h-[60px] sm:min-h-[80px]' : 'min-h-[80px] sm:min-h-[120px]'
              )}
            />
            <div className="absolute inset-0 -z-10 bg-gradient-to-b from-primary/5 to-transparent 
              dark:from-primary/10 rounded-xl blur-sm opacity-0 group-hover:opacity-100 transition-opacity" />
          </div>

          <Button
            type="submit"
            disabled={isGenerating || !(mode === 'generate' ? generatePrompt.trim() : chatPrompt.trim())}
            className={`w-full h-9 sm:h-11 transition-all duration-300 transform rounded-xl text-xs sm:text-sm
              ${isGenerating
                ? 'bg-primary/80 cursor-wait'
                : 'bg-gradient-to-r from-primary via-primary/90 to-primary/80 hover:scale-[1.02]'
              } text-primary-foreground shadow-lg shadow-primary/20 hover:shadow-primary/30
              disabled:opacity-60 disabled:hover:scale-100 disabled:cursor-not-allowed`}
          >
            {isGenerating ? (
              <div className="flex items-center gap-2 sm:gap-3">
                <div className="w-3 h-3 sm:w-5 sm:h-5 relative">
                  <div className="absolute inset-0 border-2 border-primary-foreground/30 border-t-primary-foreground 
                    rounded-full animate-spin" />
                  <div className="absolute inset-1 border border-primary-foreground/20 rounded-full animate-ping" />
                </div>
                <span className="animate-pulse">
                  {mode === 'generate' ? 'Generating...' : 'Thinking...'}
                </span>
              </div>
            ) : (
              <div className="flex items-center justify-center gap-1 sm:gap-2 group">
                <Send className="h-3 w-3 sm:h-4 sm:w-4 transition-transform duration-300 group-hover:translate-x-1" />
                <span>{mode === 'generate' ? 'Generate Diagram' : 'Send Message'}</span>
              </div>
            )}
          </Button>
        </form>
      )}

      {isGenerating && (
        <p className="mt-2 sm:mt-4 text-[10px] sm:text-xs text-center text-muted-foreground/80 animate-pulse">
          {mode === 'generate'
            ? 'Creating your visualization with AI magic ✨'
            : 'Analyzing your canvas and crafting a response...'}
        </p>
      )}

      {/* Diagram Preview Modal */}
      {pendingDiagram && (
        <DiagramPreview
          diagramJson={pendingDiagram}
          canvas={canvas}
          onAccept={() => setPendingDiagram(null)}
          onReject={() => {
            setPendingDiagram(null);
            toast.info('Diagram rejected. Try a different prompt!');
          }}
        />
      )}
    </div>
  );
};


export const AIAssistant = ({ canvas, onClose }: AIAssistantProps) => {
  // Separate states for CHAT and GENERATE modes
  const [mode, setMode] = useState<'generate' | 'chat'>('generate');
  const [isGenerating, setIsGenerating] = useState(false);

  const contentProps: AIContentProps = {
    onClose,
    mode,
    setMode,
    canvas,

    isGenerating,
    setIsGenerating,
  };

  // Mobile view using Drawer
  const isMobile = useIsMobile();
  if (isMobile) {
    return (
      <Drawer open={true} onOpenChange={onClose}>
        <DrawerContent className="h-[85vh] max-h-[85vh]">
          <DrawerTitle className="sr-only">AI Assistant</DrawerTitle>
          <div className="p-4 h-full overflow-hidden">
            {/* Background gradient effect */}
            <div className="absolute inset-0 bg-gradient-to-br from-primary/5 to-transparent dark:from-primary/10" />
            <AIContent {...contentProps} />
          </div>
        </DrawerContent>
      </Drawer>
    );
  }

  // Desktop/Tablet view using Dialog for tablets and Card for desktop
  const isTablet = window.innerWidth >= 768 && window.innerWidth < 1024;
  if (isTablet) {
    return (
      <Dialog open={true} onOpenChange={onClose}>
        <DialogContent className="sm:max-w-[500px] md:max-w-[600px] max-h-[80vh] p-4 sm:p-6">
          <DialogTitle className="sr-only">AI Assistant</DialogTitle>
          {/* Background gradient effect */}
          <div className="absolute inset-0 bg-gradient-to-br from-primary/5 to-transparent dark:from-primary/10 rounded-lg" />
          <AIContent {...contentProps} />
        </DialogContent>
      </Dialog>
    );
  }

  // Desktop view
  return (
    <Card className="fixed z-40 right-4 bottom-4 w-96 h-[600px] max-h-[calc(100dvh-88px)] p-6 shadow-2xl border border-primary/20 dark:border-primary/10
      bg-white/90 dark:bg-gray-900/90 backdrop-blur-xl backdrop-saturate-150 
      transition-all duration-300 animate-in slide-in-from-bottom
      hover:shadow-primary/5 dark:shadow-lg dark:shadow-primary/10
      rounded-xl overflow-hidden">
      {/* Background gradient effect */}
      <div className="absolute inset-0 bg-gradient-to-br from-primary/5 to-transparent dark:from-primary/10" />
      <AIContent {...contentProps} />
    </Card>
  );
};
