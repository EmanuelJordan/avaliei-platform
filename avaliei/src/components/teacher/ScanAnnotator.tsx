import { useCallback, useEffect, useRef, useState } from "react";
import { Pen, Highlighter, Eraser, Undo2, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";

type Tool = "pen" | "marker" | "eraser";
interface Pt { x: number; y: number } // normalizado (0–1)
interface Stroke { tool: Tool; color: string; size: number; points: Pt[] }

const CORES = ["#ef4444", "#2563eb", "#16a34a", "#f59e0b", "#111827"];

/** Imagem de exemplo (resolução manuscrita) — só no modo demo, para o professor
 * testar as ferramentas de marcação. */
const SAMPLE_SVG = `
<svg xmlns='http://www.w3.org/2000/svg' width='760' height='1000' viewBox='0 0 760 1000'>
  <rect width='760' height='1000' fill='#fdfdfb'/>
  ${Array.from({ length: 22 }, (_, i) => `<line x1='40' y1='${150 + i * 38}' x2='720' y2='${150 + i * 38}' stroke='#dbe4ef' stroke-width='1'/>`).join("")}
  <line x1='90' y1='40' x2='90' y2='1000' stroke='#f2c9c9' stroke-width='1.5'/>
  <text x='120' y='80' font-family='Georgia, serif' font-size='26' fill='#1f2937'>Questão 3 — Derivada de f(x) = sen(x²)</text>
  <text x='120' y='115' font-family='Georgia, serif' font-size='15' fill='#6b7280'>Aluno: exemplo · valor 2,0</text>
  <g font-family='Comic Sans MS, Segoe Script, cursive' font-size='30' fill='#1e3a8a'>
    <text x='120' y='185'>f(x) = sen(x²)</text>
    <text x='120' y='262'>Uso a regra da cadeia:</text>
    <text x='120' y='340'>f '(x) = cos(x²) · 2x</text>
    <text x='120' y='418'>= 2x · cos(x²)</text>
    <text x='120' y='496'>Logo, f '(x) = -2x·cos(x²)</text>
    <text x='120' y='574'>R: f '(x) = -2x·cos(x²)</text>
  </g>
  <text x='120' y='650' font-family='Comic Sans MS, cursive' font-size='22' fill='#9ca3af'>(troquei o sinal no final)</text>
</svg>`;
const SAMPLE_URI = `data:image/svg+xml;utf8,${encodeURIComponent(SAMPLE_SVG)}`;

interface ScanAnnotatorProps {
  studentName?: string;
}

/**
 * Camada de marcação tipo Paint sobre o scan do aluno (protótipo — modo demo).
 * Caneta, marca-texto e borracha desenhadas num <canvas> sobreposto a uma
 * imagem de resolução de exemplo. Traços em coordenadas normalizadas (sobrevivem
 * a redimensionamento). Sem persistência — some ao recarregar.
 */
export default function ScanAnnotator({ studentName }: ScanAnnotatorProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const strokesRef = useRef<Stroke[]>([]);
  const curRef = useRef<Stroke | null>(null);
  const [tool, setTool] = useState<Tool>("pen");
  const [color, setColor] = useState(CORES[0]);
  const [size, setSize] = useState(3);
  const [count, setCount] = useState(0); // versão p/ habilitar Desfazer/Limpar

  const drawStroke = useCallback((ctx: CanvasRenderingContext2D, w: number, h: number, st: Stroke) => {
    if (st.points.length === 0) return;
    ctx.globalCompositeOperation = st.tool === "eraser" ? "destination-out" : "source-over";
    ctx.globalAlpha = st.tool === "marker" ? 0.3 : 1;
    ctx.strokeStyle = st.color;
    ctx.lineWidth = st.tool === "marker" ? st.size * 4 : st.tool === "eraser" ? st.size * 5 : st.size;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    st.points.forEach((p, i) => (i ? ctx.lineTo(p.x * w, p.y * h) : ctx.moveTo(p.x * w, p.y * h)));
    if (st.points.length === 1) ctx.lineTo(st.points[0].x * w + 0.1, st.points[0].y * h + 0.1);
    ctx.stroke();
  }, []);

  const redraw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    const cssW = canvas.clientWidth;
    const cssH = canvas.clientHeight;
    if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);
    for (const st of strokesRef.current) drawStroke(ctx, cssW, cssH, st);
    if (curRef.current) drawStroke(ctx, cssW, cssH, curRef.current);
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
  }, [drawStroke]);

  useEffect(() => {
    redraw();
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ro = new ResizeObserver(() => redraw());
    ro.observe(canvas);
    return () => ro.disconnect();
  }, [redraw]);

  const toNorm = (e: React.PointerEvent) => {
    const rect = (e.target as HTMLCanvasElement).getBoundingClientRect();
    return { x: (e.clientX - rect.left) / rect.width, y: (e.clientY - rect.top) / rect.height };
  };

  const onDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    curRef.current = { tool, color, size, points: [toNorm(e)] };
    redraw();
  };
  const onMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!curRef.current) return;
    curRef.current.points.push(toNorm(e));
    redraw();
  };
  const onUp = () => {
    if (curRef.current && curRef.current.points.length > 0) {
      strokesRef.current.push(curRef.current);
      setCount((c) => c + 1);
    }
    curRef.current = null;
    redraw();
  };

  const undo = () => { strokesRef.current.pop(); setCount((c) => Math.max(0, c - 1)); redraw(); };
  const clear = () => { strokesRef.current = []; setCount(0); redraw(); };

  return (
    <div className="flex flex-col">
      {/* Toolbar */}
      <div className="flex items-center gap-1.5 flex-wrap p-2 border-b border-border bg-muted/30">
        <ToolBtn active={tool === "pen"} onClick={() => setTool("pen")} icon={Pen} label="Caneta" />
        <ToolBtn active={tool === "marker"} onClick={() => setTool("marker")} icon={Highlighter} label="Marca-texto" />
        <ToolBtn active={tool === "eraser"} onClick={() => setTool("eraser")} icon={Eraser} label="Borracha" />

        <span className="w-px h-5 bg-border mx-1" />

        <div className="flex items-center gap-1">
          {CORES.map((c) => (
            <button
              key={c}
              onClick={() => { setColor(c); if (tool === "eraser") setTool("pen"); }}
              className={cn("h-5 w-5 rounded-full border transition-transform", color === c && tool !== "eraser" ? "ring-2 ring-offset-1 ring-foreground/40 scale-110" : "border-black/10")}
              style={{ backgroundColor: c }}
              title="Cor"
            />
          ))}
        </div>

        <span className="w-px h-5 bg-border mx-1" />

        <label className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
          Espessura
          <input type="range" min={1} max={8} value={size} onChange={(e) => setSize(Number(e.target.value))} className="w-16 accent-primary" />
        </label>

        <span className="flex-1" />

        <button onClick={undo} disabled={count === 0} className="flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-foreground hover:bg-muted disabled:opacity-40" title="Desfazer">
          <Undo2 className="h-3.5 w-3.5" /> Desfazer
        </button>
        <button onClick={clear} disabled={count === 0} className="flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-destructive hover:bg-destructive/10 disabled:opacity-40" title="Limpar">
          <Trash2 className="h-3.5 w-3.5" /> Limpar
        </button>
      </div>

      {/* Área do scan + canvas */}
      <div className="relative w-full bg-muted/20 overflow-auto" style={{ maxHeight: "calc(100vh - 20rem)" }}>
        <div className="relative w-full" style={{ aspectRatio: "760 / 1000" }}>
          <img
            src={SAMPLE_URI}
            alt={studentName ? `Resolução de ${studentName} (exemplo)` : "Resolução de exemplo"}
            className="absolute inset-0 w-full h-full object-contain pointer-events-none select-none"
            draggable={false}
          />
          <canvas
            ref={canvasRef}
            className="absolute inset-0 w-full h-full touch-none"
            style={{ cursor: tool === "eraser" ? "cell" : "crosshair" }}
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerLeave={onUp}
          />
        </div>
      </div>

      <p className="text-[11px] text-muted-foreground px-3 py-2 border-t border-border">
        Modo demonstração · marcações sobre uma resolução de exemplo — não são salvas.
      </p>
    </div>
  );
}

function ToolBtn({ active, onClick, icon: Icon, label }: { active: boolean; onClick: () => void; icon: React.ElementType; label: string }) {
  return (
    <button
      onClick={onClick}
      className={cn(
        "flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors",
        active ? "bg-primary/10 text-primary ring-1 ring-primary/30" : "text-muted-foreground hover:bg-muted hover:text-foreground",
      )}
      title={label}
    >
      <Icon className="h-3.5 w-3.5" />
      <span className="hidden sm:inline">{label}</span>
    </button>
  );
}
