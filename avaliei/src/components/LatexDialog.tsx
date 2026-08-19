import { useState, useEffect, useRef } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Sparkles, Loader2, Send } from "lucide-react";
import { cn } from "@/lib/utils";
import katex from "katex";
import "katex/dist/katex.min.css";

const API_BASE = import.meta.env.VITE_API_BASE_URL || "";
const API_KEY = import.meta.env.VITE_API_SECRET_KEY || "";

interface LatexDialogProps {
  open: boolean;
  onClose: () => void;
  onInsert: (latex: string) => void;
  initialValue?: string;
  /** Aba aberta ao abrir o diálogo (símbolos por padrão; "ai" abre o assistente). */
  initialTab?: "symbols" | "ai";
}

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
  latex?: string;
}

/** Um símbolo da paleta: `glyph` é o rótulo visível; `snippet` é o LaTeX inserido.
 * Um `{}` vazio no snippet vira ponto do cursor após a inserção. */
interface Symbol {
  glyph: string;
  snippet: string;
  title?: string;
}

const EXAMPLES: Symbol[] = [
  { glyph: "Fração", snippet: "\\frac{}{}" },
  { glyph: "Raiz", snippet: "\\sqrt{}" },
  { glyph: "Potência", snippet: "x^{}" },
  { glyph: "Integral", snippet: "\\int_{}^{} f(x)\\,dx" },
  { glyph: "Somatório", snippet: "\\sum_{i=1}^{n} x_i" },
  { glyph: "Eq. 2º grau", snippet: "x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}" },
];

// Paleta categorizada — cada botão insere o LaTeX no cursor (composável).
const PALETTE: { group: string; items: Symbol[] }[] = [
  {
    group: "Letras gregas",
    items: [
      { glyph: "α", snippet: "\\alpha" }, { glyph: "β", snippet: "\\beta" },
      { glyph: "γ", snippet: "\\gamma" }, { glyph: "δ", snippet: "\\delta" },
      { glyph: "ε", snippet: "\\epsilon" }, { glyph: "θ", snippet: "\\theta" },
      { glyph: "λ", snippet: "\\lambda" }, { glyph: "μ", snippet: "\\mu" },
      { glyph: "π", snippet: "\\pi" }, { glyph: "ρ", snippet: "\\rho" },
      { glyph: "σ", snippet: "\\sigma" }, { glyph: "τ", snippet: "\\tau" },
      { glyph: "φ", snippet: "\\phi" }, { glyph: "ω", snippet: "\\omega" },
      { glyph: "Δ", snippet: "\\Delta" }, { glyph: "Σ", snippet: "\\Sigma" },
      { glyph: "Π", snippet: "\\Pi" }, { glyph: "Ω", snippet: "\\Omega" },
      { glyph: "Φ", snippet: "\\Phi" }, { glyph: "Θ", snippet: "\\Theta" },
    ],
  },
  {
    group: "Operadores",
    items: [
      { glyph: "±", snippet: "\\pm" }, { glyph: "∓", snippet: "\\mp" },
      { glyph: "×", snippet: "\\times" }, { glyph: "÷", snippet: "\\div" },
      { glyph: "·", snippet: "\\cdot" }, { glyph: "≤", snippet: "\\leq" },
      { glyph: "≥", snippet: "\\geq" }, { glyph: "≠", snippet: "\\neq" },
      { glyph: "≈", snippet: "\\approx" }, { glyph: "≡", snippet: "\\equiv" },
      { glyph: "∝", snippet: "\\propto" }, { glyph: "∞", snippet: "\\infty" },
    ],
  },
  {
    group: "Conjuntos e lógica",
    items: [
      { glyph: "∈", snippet: "\\in" }, { glyph: "∉", snippet: "\\notin" },
      { glyph: "⊂", snippet: "\\subset" }, { glyph: "∪", snippet: "\\cup" },
      { glyph: "∩", snippet: "\\cap" }, { glyph: "∅", snippet: "\\emptyset" },
      { glyph: "∀", snippet: "\\forall" }, { glyph: "∃", snippet: "\\exists" },
      { glyph: "∧", snippet: "\\land" }, { glyph: "∨", snippet: "\\lor" },
      { glyph: "ℝ", snippet: "\\mathbb{R}" }, { glyph: "ℕ", snippet: "\\mathbb{N}" },
      { glyph: "ℤ", snippet: "\\mathbb{Z}" }, { glyph: "ℚ", snippet: "\\mathbb{Q}" },
    ],
  },
  {
    group: "Setas",
    items: [
      { glyph: "→", snippet: "\\to" }, { glyph: "←", snippet: "\\leftarrow" },
      { glyph: "↔", snippet: "\\leftrightarrow" }, { glyph: "⇒", snippet: "\\Rightarrow" },
      { glyph: "⇐", snippet: "\\Leftarrow" }, { glyph: "⇔", snippet: "\\Leftrightarrow" },
      { glyph: "↦", snippet: "\\mapsto" },
    ],
  },
  {
    group: "Cálculo",
    items: [
      { glyph: "∫", snippet: "\\int_{}^{}", title: "Integral definida" },
      { glyph: "∮", snippet: "\\oint" },
      { glyph: "∑", snippet: "\\sum_{}^{}", title: "Somatório" },
      { glyph: "∏", snippet: "\\prod_{}^{}" },
      { glyph: "∂", snippet: "\\partial" }, { glyph: "∇", snippet: "\\nabla" },
      { glyph: "lim", snippet: "\\lim_{x \\to }" },
      { glyph: "d/dx", snippet: "\\frac{d}{dx}" },
      { glyph: "∂/∂", snippet: "\\frac{\\partial }{\\partial }" },
    ],
  },
  {
    group: "Índices e raízes",
    items: [
      { glyph: "xⁿ", snippet: "^{}", title: "Expoente" },
      { glyph: "xₙ", snippet: "_{}", title: "Índice" },
      { glyph: "xₙⁿ", snippet: "_{}^{}" },
      { glyph: "√", snippet: "\\sqrt{}" },
      { glyph: "∛", snippet: "\\sqrt[3]{}" },
      { glyph: "a/b", snippet: "\\frac{}{}", title: "Fração" },
    ],
  },
  {
    group: "Física / vetores / unidades",
    items: [
      { glyph: "v⃗", snippet: "\\vec{}", title: "Vetor" },
      { glyph: "AB⃗", snippet: "\\overrightarrow{}", title: "Vetor sobre duas letras (ex.: AB)" },
      { glyph: "𝐯", snippet: "\\mathbf{}", title: "Vetor em negrito" },
      { glyph: "ẍ", snippet: "\\ddot{}", title: "2ª derivada temporal" },
      { glyph: "|x|", snippet: "\\left| \\right|" },
      { glyph: "°", snippet: "^{\\circ}" },
      { glyph: "m/s²", snippet: "\\,\\text{m/s}^2" },
      { glyph: "N", snippet: "\\,\\text{N}" },
      { glyph: "°C", snippet: "^{\\circ}\\text{C}" },
      { glyph: "×10ⁿ", snippet: "\\times 10^{}" },
      { glyph: "ħ", snippet: "\\hbar" },
      { glyph: "x̂", snippet: "\\hat{}" },
      { glyph: "x̄", snippet: "\\bar{}" },
      { glyph: "ẋ", snippet: "\\dot{}" },
    ],
  },
];

export default function LatexDialog({ open, onClose, onInsert, initialValue = "", initialTab = "symbols" }: LatexDialogProps) {
  const [latex, setLatex] = useState(initialValue);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<"symbols" | "ai">(initialTab);
  const [category, setCategory] = useState(PALETTE[0].group);
  const previewRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [chatLoading, setChatLoading] = useState(false);
  const chatScrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      setLatex(initialValue);
      setError("");
      setTab(initialTab);
      setCategory(PALETTE[0].group);
      setChatMessages([]);
      setChatInput("");
      setChatLoading(false);
    }
  }, [open, initialValue, initialTab]);

  const activeCategory = PALETTE.find((c) => c.group === category) ?? PALETTE[0];

  useEffect(() => {
    if (!previewRef.current) return;
    if (!latex.trim()) {
      previewRef.current.innerHTML = '<span class="text-muted-foreground text-sm">Pré-visualização da equação</span>';
      setError("");
      return;
    }
    try {
      katex.render(latex, previewRef.current, {
        throwOnError: true,
        displayMode: true,
      });
      setError("");
    } catch (e: any) {
      setError(e.message || "LaTeX inválido");
      previewRef.current.textContent = "";
    }
  }, [latex]);

  // Auto-scroll do chat
  useEffect(() => {
    if (chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, [chatMessages, chatLoading]);

  // Insere `snippet` na posição do cursor do textarea. Se houver `{}` vazio,
  // o cursor fica dentro das primeiras chaves; senão, ao fim do trecho inserido.
  const insertSnippet = (snippet: string) => {
    const el = textareaRef.current;
    const start = el?.selectionStart ?? latex.length;
    const end = el?.selectionEnd ?? latex.length;
    const next = latex.slice(0, start) + snippet + latex.slice(end);
    setLatex(next);

    const emptyBraces = snippet.indexOf("{}");
    const caret = emptyBraces >= 0 ? start + emptyBraces + 1 : start + snippet.length;
    requestAnimationFrame(() => {
      const t = textareaRef.current;
      if (t) {
        t.focus();
        t.setSelectionRange(caret, caret);
      }
    });
  };

  const handleInsert = () => {
    if (!latex.trim() || error) return;
    onInsert(latex.trim());
    onClose();
  };

  const handleSendChat = async () => {
    const text = chatInput.trim();
    if (!text || chatLoading) return;

    const userMsg: ChatMessage = { role: "user", content: text };
    const newMessages = [...chatMessages, userMsg];
    setChatMessages(newMessages);
    setChatInput("");
    setChatLoading(true);

    try {
      // O backend espera apenas {role, content}
      const payloadMessages = newMessages.map((m) => ({
        role: m.role,
        // Para mensagens do assistente, inclui o LaTeX no content para a IA
        // entender o contexto e poder modificá-lo na próxima rodada.
        content:
          m.role === "assistant" && m.latex
            ? `${m.content}\nLaTeX gerado: ${m.latex}`
            : m.content,
      }));

      const res = await fetch(`${API_BASE}/ai/latex-chat`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "ngrok-skip-browser-warning": "true",
          ...(API_KEY ? { "X-API-Key": API_KEY } : {}),
        },
        body: JSON.stringify({ messages: payloadMessages }),
      });

      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.detail || `Erro ${res.status}`);
      }

      const data = await res.json();
      const reply = (data.message as string) || "";
      const generatedLatex = (data.latex as string) || "";

      setChatMessages([
        ...newMessages,
        { role: "assistant", content: reply || "Equação gerada.", latex: generatedLatex || undefined },
      ]);

      if (generatedLatex) {
        setLatex(generatedLatex);
      }
    } catch (e: any) {
      setChatMessages([
        ...newMessages,
        { role: "assistant", content: `Erro: ${e.message || "falha ao consultar IA"}` },
      ]);
    } finally {
      setChatLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Inserir Equação</DialogTitle>
        </DialogHeader>

        <Tabs value={tab} onValueChange={(v) => setTab(v as "symbols" | "ai")} className="w-full">
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="symbols">Símbolos</TabsTrigger>
            <TabsTrigger value="ai">
              <Sparkles className="mr-1 h-3.5 w-3.5" /> Assistente IA
            </TabsTrigger>
          </TabsList>

          {/* Aba 1 — paleta de símbolos: modelos rápidos + uma categoria por vez */}
          <TabsContent value="symbols" className="mt-3 space-y-3">
            <div className="flex flex-wrap gap-1.5">
              {EXAMPLES.map((ex) => (
                <button
                  key={ex.glyph}
                  type="button"
                  onClick={() => insertSnippet(ex.snippet)}
                  className="rounded-full border border-border bg-muted/50 px-2.5 py-1 text-xs text-muted-foreground hover:text-foreground hover:border-primary/40 transition-colors"
                >
                  {ex.glyph}
                </button>
              ))}
            </div>

            {/* Seletor de categoria (chips roláveis) — mostra só a categoria ativa */}
            <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1 [scrollbar-width:thin]">
              {PALETTE.map((cat) => (
                <button
                  key={cat.group}
                  type="button"
                  onClick={() => setCategory(cat.group)}
                  className={cn(
                    "shrink-0 rounded-full px-3 py-1 text-xs font-medium transition-colors",
                    cat.group === category
                      ? "bg-primary text-primary-foreground"
                      : "bg-muted text-muted-foreground hover:text-foreground",
                  )}
                >
                  {cat.group}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap gap-1.5">
              {activeCategory.items.map((s, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => insertSnippet(s.snippet)}
                  title={s.title || s.snippet}
                  className="flex h-9 min-w-[2.25rem] items-center justify-center rounded-lg border border-border bg-muted/40 px-2 text-sm text-foreground hover:border-primary/50 hover:bg-primary/5 transition-colors"
                >
                  {s.glyph}
                </button>
              ))}
            </div>
          </TabsContent>

          {/* Aba 2 — assistente IA */}
          <TabsContent value="ai" className="mt-3">
            <div className="rounded-md border border-primary/30 bg-primary/5 p-3 space-y-2">
              <div className="flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5 text-primary" />
                <span className="text-xs font-medium text-foreground">Assistente IA</span>
                <span className="text-xs text-muted-foreground">
                  — descreva a equação, a IA gera o LaTeX
                </span>
              </div>

              {chatMessages.length > 0 && (
                <div
                  ref={chatScrollRef}
                  className="max-h-40 overflow-y-auto space-y-1.5 text-xs pr-1"
                >
                  {chatMessages.map((m, i) => (
                    <div
                      key={i}
                      className={cn(
                        "rounded-md px-2 py-1.5 leading-snug",
                        m.role === "user"
                          ? "bg-background border border-border ml-8"
                          : "bg-primary/10 mr-8"
                      )}
                    >
                      <span className="font-medium">
                        {m.role === "user" ? "Você" : "IA"}:
                      </span>{" "}
                      {m.content}
                      {m.latex && (
                        <div className="mt-1 font-mono text-[11px] text-muted-foreground break-all">
                          {m.latex}
                        </div>
                      )}
                    </div>
                  ))}
                  {chatLoading && (
                    <div className="rounded-md px-2 py-1.5 bg-primary/10 mr-8 flex items-center gap-1.5">
                      <Loader2 className="h-3 w-3 animate-spin" />
                      <span className="text-muted-foreground">Gerando equação…</span>
                    </div>
                  )}
                </div>
              )}

              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      handleSendChat();
                    }
                  }}
                  placeholder={
                    chatMessages.length === 0
                      ? "Ex: Equação de Bernoulli"
                      : "Peça uma modificação ou outra equação…"
                  }
                  disabled={chatLoading}
                  className="flex-1 rounded-md border border-input bg-background px-2.5 py-1 text-xs focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-50"
                />
                <Button
                  size="sm"
                  type="button"
                  onClick={handleSendChat}
                  disabled={!chatInput.trim() || chatLoading}
                  className="h-7 px-2.5 text-xs gap-1"
                >
                  {chatLoading ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <>
                      <Send className="h-3 w-3" />
                      Gerar
                    </>
                  )}
                </Button>
              </div>
            </div>
          </TabsContent>
        </Tabs>

        {/* Entrada e pré-visualização — comuns a ambas as abas */}
        <div className="space-y-3">
          <div>
            <label className="text-xs font-medium text-muted-foreground mb-1 block">Código LaTeX</label>
            <textarea
              ref={textareaRef}
              value={latex}
              onChange={(e) => setLatex(e.target.value)}
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-ring min-h-[72px] resize-none"
              placeholder="Ex: \frac{-b \pm \sqrt{b^2 - 4ac}}{2a}"
            />
            {error && <p className="text-xs text-destructive mt-1">{error}</p>}
          </div>

          <div>
            <label className="text-xs font-medium text-muted-foreground mb-1 block">Pré-visualização</label>
            <div
              ref={previewRef}
              className="rounded-md border border-border bg-muted/30 p-4 min-h-[60px] flex items-center justify-center overflow-x-auto"
            />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancelar</Button>
          <Button onClick={handleInsert} disabled={!latex.trim() || !!error}>Inserir</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
