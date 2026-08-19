import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import LatexRenderer from "@/components/LatexRenderer";
import { useAuth } from "@/contexts/AuthContext";
import { parseAnswerKey } from "@/lib/answerKey";
import { toast } from "sonner";
import {
  Loader2,
  ChevronLeft,
  ChevronRight,
  Pencil,
  Check,
  X,
  RefreshCw,
  FileWarning,
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
} from "lucide-react";
import { cn } from "@/lib/utils";

const API_BASE = import.meta.env.VITE_API_BASE_URL || "";
const API_KEY = import.meta.env.VITE_API_SECRET_KEY || "";

/** Status em que a IA ainda está LENDO (vale a pena re-buscar via polling). */
const READING_STATUSES = new Set(["enviada", "interpretando_ia"]);

interface ScanReviewQuestion {
  id_questao: string;
  numero: number | null;
  item_label: string | null;
  tipo_questao: string | null;
  enunciado: string;
  group_context: string | null;
  gabarito: string | null;
  gabarito_imagem: string | null;
  transcricao: string | null;
  letras_detectadas: string[] | null;
  precisao_leitura: number | null;
  confianca: number | null;
  nota_ia: number | null;
  valor_maximo: number | null;
  ajustada: boolean;
  nota_final: number | null;
  editado_por_professor: boolean;
  needs_human_review: boolean;
}

interface ScanReviewStudent {
  submission_id: string;
  student_id: string;
  student_name: string;
  status: string;
  error_message: string | null;
  scan_url: string | null;
  questoes: ScanReviewQuestion[];
}

interface ScanReviewDialogProps {
  applicationId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

function statusInfo(status: string): { label: string; cls: string; spin: boolean } {
  switch (status) {
    case "enviada":
    case "interpretando_ia":
      return { label: "IA lendo…", cls: "bg-amber-500/15 text-amber-600 border-amber-500/30", spin: true };
    case "interpretada":
      return { label: "Lido — aguardando correção", cls: "bg-blue-500/15 text-blue-600 border-blue-500/30", spin: false };
    case "corrigindo_ia":
      return { label: "Corrigindo…", cls: "bg-amber-500/15 text-amber-600 border-amber-500/30", spin: true };
    case "corrigida_pela_ia":
      return { label: "Corrigida", cls: "bg-emerald-500/15 text-emerald-600 border-emerald-500/30", spin: false };
    case "em_revisao_professor":
      return { label: "Em revisão", cls: "bg-blue-500/15 text-blue-600 border-blue-500/30", spin: false };
    case "finalizada":
      return { label: "Finalizada", cls: "bg-emerald-500/15 text-emerald-600 border-emerald-500/30", spin: false };
    case "erro":
      return { label: "Erro", cls: "bg-red-500/15 text-red-600 border-red-500/30", spin: false };
    default:
      return { label: status, cls: "bg-muted text-muted-foreground border-border", spin: false };
  }
}

function isMc(q: ScanReviewQuestion): boolean {
  return q.tipo_questao === "multipla_escolha";
}

function qLabel(q: ScanReviewQuestion): string {
  const n = q.numero ?? "";
  return `Q${n}${q.item_label ?? ""}`;
}

/** Letras marcadas pelo aluno conforme a IA (estruturado ou parseado da string). */
function mcDetected(q: ScanReviewQuestion): string {
  if (q.letras_detectadas && q.letras_detectadas.length) {
    return q.letras_detectadas.join(", ").toUpperCase();
  }
  const t = q.transcricao || "";
  const m = t.match(/detectada:\s*(.*)$/i);
  if (m) {
    const v = m[1].trim();
    if (!v || v.startsWith("(")) return "";
    return v.toUpperCase();
  }
  return "";
}

export default function ScanReviewDialog({ applicationId, open, onOpenChange }: ScanReviewDialogProps) {
  const { session } = useAuth();
  const navigate = useNavigate();
  const [students, setStudents] = useState<ScanReviewStudent[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  // Edição inline da leitura de UMA questão.
  const [editingQ, setEditingQ] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");
  const [saving, setSaving] = useState(false);
  const [sending, setSending] = useState(false);

  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const editingRef = useRef(false);
  editingRef.current = editingQ !== null || saving;

  const authFetch = useCallback(
    async (url: string, init?: RequestInit): Promise<Response> => {
      const token = session?.access_token;
      const base: Record<string, string> = { "ngrok-skip-browser-warning": "true", ...(init?.headers as Record<string, string>) };
      const doFetch = (h: Record<string, string>) => fetch(url, { ...init, headers: { ...base, ...h } });
      let res: Response | null = null;
      if (token) res = await doFetch({ Authorization: `Bearer ${token}` });
      if (!res || res.status === 401 || res.status === 403) res = await doFetch({ "X-API-Key": API_KEY });
      return res as Response;
    },
    [session?.access_token],
  );

  const fetchReview = useCallback(
    async (opts?: { silent?: boolean }) => {
      if (!applicationId) return;
      if (!opts?.silent) setLoading(true);
      try {
        const res = await authFetch(`${API_BASE}/exam-applications/${applicationId}/scan-review`);
        if (!res || !res.ok) throw new Error(`Erro ${res?.status ?? ""}`.trim());
        const data = (await res.json()) as { students: ScanReviewStudent[] };
        const list = data.students || [];
        setStudents(list);
        setSelectedId((prev) => (prev && list.some((s) => s.submission_id === prev) ? prev : list[0]?.submission_id ?? null));
      } catch (e) {
        console.error("Erro ao carregar conferência das provas:", e);
        if (!opts?.silent) toast.error("Não foi possível carregar a conferência das provas.");
      } finally {
        if (!opts?.silent) setLoading(false);
      }
    },
    [applicationId, authFetch],
  );

  // Carrega ao abrir; limpa ao fechar.
  useEffect(() => {
    if (open && applicationId) {
      setEditingQ(null);
      setEditValue("");
      fetchReview();
    } else if (!open) {
      setStudents([]);
      setSelectedId(null);
      setEditingQ(null);
    }
  }, [open, applicationId, fetchReview]);

  // Polling enquanto houver aluno em leitura — preenche as transcrições conforme
  // os jobs terminam. Pausado durante uma edição para não descartar o que o
  // professor está digitando.
  const anyReading = useMemo(() => students.some((s) => READING_STATUSES.has(s.status)), [students]);
  useEffect(() => {
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
    if (!open || !anyReading) return;
    pollRef.current = setInterval(() => {
      if (!editingRef.current) fetchReview({ silent: true });
    }, 7000);
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
      pollRef.current = null;
    };
  }, [open, anyReading, fetchReview]);

  const selected = useMemo(
    () => students.find((s) => s.submission_id === selectedId) ?? students[0] ?? null,
    [students, selectedId],
  );
  const selectedIdx = useMemo(
    () => students.findIndex((s) => s.submission_id === selected?.submission_id),
    [students, selected],
  );

  function goTo(delta: number) {
    if (!students.length) return;
    const next = Math.min(students.length - 1, Math.max(0, selectedIdx + delta));
    setSelectedId(students[next].submission_id);
    setEditingQ(null);
  }

  function startEdit(q: ScanReviewQuestion) {
    setEditingQ(q.id_questao);
    if (isMc(q)) {
      const det = q.letras_detectadas && q.letras_detectadas.length
        ? q.letras_detectadas.join(",")
        : mcDetected(q).toLowerCase().replace(/\s/g, "");
      setEditValue(det);
    } else {
      setEditValue(q.transcricao ?? "");
    }
  }

  function cancelEdit() {
    setEditingQ(null);
    setEditValue("");
  }

  // Salva a LEITURA conferida (transcrição/marcação) — SEM gerar nota. A nota só
  // nasce no "Seguir para correção".
  async function saveEdit(student: ScanReviewStudent, q: ScanReviewQuestion) {
    const mc = isMc(q);
    const body = mc
      ? { letras: editValue.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean) }
      : { transcricao: editValue };
    setSaving(true);
    try {
      const url = `${API_BASE}/teacher/submissions/${student.submission_id}/questions/${q.id_questao}/interpretacao`;
      const res = await authFetch(url, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res || !res.ok) {
        const txt = res ? await res.text().catch(() => "") : "";
        throw new Error(txt || `Erro ${res?.status ?? ""}`.trim());
      }
      const updated = (await res.json()) as ScanReviewQuestion;
      setStudents((prev) =>
        prev.map((s) =>
          s.submission_id === student.submission_id
            ? {
                ...s,
                questoes: s.questoes.map((item) => (item.id_questao === q.id_questao ? { ...item, ...updated } : item)),
              }
            : s,
        ),
      );
      setEditingQ(null);
      setEditValue("");
      toast.success("Leitura salva.");
    } catch (e) {
      console.error("Erro ao salvar leitura:", e);
      toast.error("Não foi possível salvar a leitura.");
    } finally {
      setSaving(false);
    }
  }

  // Manda todos os alunos JÁ LIDOS desta aplicação para a fase de correção (nota).
  async function seguirParaCorrecao() {
    if (!applicationId) return;
    setSending(true);
    try {
      const url = `${API_BASE}/exam-applications/${applicationId}/seguir-para-correcao`;
      const res = await authFetch(url, { method: "POST" });
      if (!res || !res.ok) {
        const txt = res ? await res.text().catch(() => "") : "";
        throw new Error(txt || `Erro ${res?.status ?? ""}`.trim());
      }
      const data = (await res.json()) as { queued: number; skipped: number };
      if (data.queued > 0) {
        toast.success(
          `${data.queued} aluno(s) liberado(s) para correção manual. Corrija em "Correções".`,
        );
        onOpenChange(false);
        navigate(`/teacher/corrections/${applicationId}`);
        return;
      }
      toast.info("Nenhum aluno pronto para correção ainda.");
      await fetchReview({ silent: true });
    } catch (e) {
      console.error("Erro ao seguir para correção:", e);
      toast.error("Não foi possível seguir para correção.");
    } finally {
      setSending(false);
    }
  }

  const prontosParaCorrigir = useMemo(
    () => students.filter((s) => s.status === "interpretada").length,
    [students],
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-6xl h-[92vh] p-0 overflow-hidden flex flex-col gap-0">
        <DialogHeader className="px-5 py-3 border-b border-border">
          <DialogTitle className="flex items-center gap-2 text-base">
            Conferir leitura da IA
          </DialogTitle>
          <DialogDescription className="text-xs">
            A IA só LEU o que cada aluno escreveu (ainda sem nota). Compare a prova (esquerda) com a
            leitura (direita) e edite se algo saiu errado. Quando estiver tudo certo, clique em
            "Seguir para correção" para iniciar a correção manual — você dá a nota e o parecer de
            cada questão.
          </DialogDescription>
        </DialogHeader>

        {/* Seletor de aluno */}
        <div className="flex items-center gap-2 px-4 py-2 border-b border-border bg-muted/30">
          <button
            type="button"
            onClick={() => goTo(-1)}
            disabled={selectedIdx <= 0}
            className="p-1.5 rounded-md hover:bg-muted disabled:opacity-40 disabled:cursor-not-allowed"
            aria-label="Aluno anterior"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <div className="flex-1 flex items-center gap-1.5 overflow-x-auto">
            {students.map((s) => {
              const si = statusInfo(s.status);
              const active = s.submission_id === selected?.submission_id;
              return (
                <button
                  key={s.submission_id}
                  type="button"
                  onClick={() => {
                    setSelectedId(s.submission_id);
                    setEditingQ(null);
                  }}
                  className={cn(
                    "flex items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                    active
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-card hover:bg-muted",
                  )}
                  title={si.label}
                >
                  <span className="truncate max-w-[140px]">{s.student_name}</span>
                  <span
                    className={cn(
                      "h-1.5 w-1.5 rounded-full",
                      s.status === "erro"
                        ? "bg-red-500"
                        : READING_STATUSES.has(s.status)
                        ? "bg-amber-500"
                        : "bg-emerald-500",
                    )}
                  />
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={() => goTo(1)}
            disabled={selectedIdx < 0 || selectedIdx >= students.length - 1}
            className="p-1.5 rounded-md hover:bg-muted disabled:opacity-40 disabled:cursor-not-allowed"
            aria-label="Próximo aluno"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => fetchReview()}
            className="p-1.5 rounded-md hover:bg-muted"
            aria-label="Atualizar"
            title="Atualizar"
          >
            <RefreshCw className="h-4 w-4" />
          </button>
        </div>

        {/* Corpo: PDF | leitura da IA */}
        {loading ? (
          <div className="flex-1 flex items-center justify-center text-muted-foreground gap-2">
            <Loader2 className="h-5 w-5 animate-spin" /> Carregando…
          </div>
        ) : !students.length ? (
          <div className="flex-1 flex items-center justify-center text-muted-foreground text-sm px-6 text-center">
            Nenhuma prova encontrada para esta aplicação. Suba o PDF escaneado primeiro.
          </div>
        ) : (
          <div className="flex-1 grid grid-cols-1 md:grid-cols-2 overflow-hidden">
            {/* Esquerda — prova escaneada */}
            <div className="border-r border-border min-h-0 flex flex-col">
              <div className="px-4 py-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground border-b border-border">
                Prova do aluno
              </div>
              {selected?.scan_url ? (
                <iframe
                  src={selected.scan_url}
                  title={`Prova de ${selected.student_name}`}
                  className="flex-1 w-full border-0"
                />
              ) : (
                <div className="flex-1 flex items-center justify-center text-muted-foreground text-sm gap-2">
                  <FileWarning className="h-4 w-4" /> PDF escaneado indisponível.
                </div>
              )}
            </div>

            {/* Direita — leitura da IA */}
            <div className="min-h-0 flex flex-col">
              <div className="px-4 py-2 flex items-center justify-between border-b border-border">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  Leitura e interpretação da IA
                </span>
                {selected && (
                  <span
                    className={cn(
                      "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold",
                      statusInfo(selected.status).cls,
                    )}
                  >
                    {statusInfo(selected.status).spin && <Loader2 className="h-3 w-3 animate-spin" />}
                    {statusInfo(selected.status).label}
                  </span>
                )}
              </div>

              <div className="flex-1 overflow-y-auto p-3 space-y-3">
                {selected?.status === "erro" && (
                  <div className="flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-600">
                    <AlertTriangle className="h-4 w-4 mt-0.5 flex-shrink-0" />
                    <span>{selected.error_message || "A correção desta prova falhou. Tente reprocessar na fila de correção."}</span>
                  </div>
                )}
                {selected?.questoes.map((q) => {
                  const reading = READING_STATUSES.has(selected.status) && q.transcricao == null;
                  const editing = editingQ === q.id_questao;
                  const mc = isMc(q);
                  const detected = mc ? mcDetected(q) : "";
                  const correctLetters = mc ? parseAnswerKey(q.gabarito).correct.join(", ").toUpperCase() : "";
                  return (
                    <div key={q.id_questao} className="rounded-lg border border-border bg-card p-3">
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-bold text-foreground">{qLabel(q)}</span>
                          <span className="text-[10px] uppercase tracking-wide text-muted-foreground">
                            {mc ? "objetiva" : "discursiva"}
                          </span>
                          {q.editado_por_professor && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-blue-500/30 bg-blue-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-blue-600">
                              <CheckCircle2 className="h-3 w-3" /> corrigido por você
                            </span>
                          )}
                        </div>
                        {!editing && !reading && (
                          <button
                            type="button"
                            onClick={() => startEdit(q)}
                            className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 text-[11px] font-medium hover:bg-muted"
                          >
                            <Pencil className="h-3 w-3" /> Editar
                          </button>
                        )}
                      </div>

                      <p className="text-xs text-muted-foreground mb-2 line-clamp-2">
                        <LatexRenderer text={q.enunciado} inline />
                      </p>

                      {/* Leitura / edição */}
                      {reading ? (
                        <p className="flex items-center gap-2 text-xs text-amber-600">
                          <Loader2 className="h-3.5 w-3.5 animate-spin" /> IA ainda lendo…
                        </p>
                      ) : editing ? (
                        <div className="space-y-2">
                          {mc ? (
                            <input
                              value={editValue}
                              onChange={(e) => setEditValue(e.target.value)}
                              placeholder="Letras marcadas (ex.: a ou a,c)"
                              className="w-full rounded-md border border-border bg-background px-2 py-1.5 text-sm font-mono uppercase focus:outline-none focus:ring-1 focus:ring-primary"
                            />
                          ) : (
                            <textarea
                              value={editValue}
                              onChange={(e) => setEditValue(e.target.value)}
                              rows={6}
                              placeholder="Transcreva o que o aluno realmente escreveu…"
                              className="w-full rounded-md border border-border bg-background px-2 py-1.5 text-sm font-mono whitespace-pre-wrap focus:outline-none focus:ring-1 focus:ring-primary"
                            />
                          )}
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={saving}
                              onClick={() => saveEdit(selected, q)}
                              className="inline-flex items-center gap-1 rounded-md bg-primary px-2.5 py-1 text-xs font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-60"
                            >
                              {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                              {saving ? "Salvando…" : "Salvar"}
                            </button>
                            <button
                              type="button"
                              disabled={saving}
                              onClick={cancelEdit}
                              className="inline-flex items-center gap-1 rounded-md border border-border px-2.5 py-1 text-xs font-medium hover:bg-muted disabled:opacity-60"
                            >
                              <X className="h-3.5 w-3.5" /> Cancelar
                            </button>
                          </div>
                        </div>
                      ) : mc ? (
                        <div className="text-sm">
                          <span className="text-muted-foreground">Marcação detectada: </span>
                          <span className="font-mono font-bold">{detected || "(em branco)"}</span>
                          {correctLetters && (
                            <span className="ml-2 text-[11px] text-muted-foreground">· gabarito: {correctLetters}</span>
                          )}
                        </div>
                      ) : (
                        <p className="text-sm font-mono whitespace-pre-wrap bg-muted/40 rounded-md p-2 leading-relaxed">
                          {q.transcricao && q.transcricao.trim() ? q.transcricao : <span className="text-muted-foreground">Sem resposta.</span>}
                        </p>
                      )}

                      {/* Qualidade da leitura — SEM nota (a correção é a próxima etapa). */}
                      {!reading && !editing && (
                        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
                          {q.precisao_leitura != null && <span>leitura {Math.round(q.precisao_leitura * 100)}%</span>}
                          {q.needs_human_review && (
                            <span className="inline-flex items-center gap-1 text-amber-600">
                              <AlertTriangle className="h-3 w-3" /> revisar leitura
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* Rodapé: seguir para correção (turma toda) */}
        {students.length > 0 && (
          <div className="flex items-center justify-between gap-3 px-5 py-3 border-t border-border bg-muted/30">
            <span className="text-xs text-muted-foreground">
              {prontosParaCorrigir > 0
                ? `${prontosParaCorrigir} aluno(s) lido(s), prontos para correção.`
                : "Aguardando a IA terminar a leitura…"}
            </span>
            <button
              type="button"
              onClick={seguirParaCorrecao}
              disabled={sending || prontosParaCorrigir === 0}
              className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowRight className="h-4 w-4" />}
              Seguir para correção{prontosParaCorrigir > 0 ? ` (${prontosParaCorrigir})` : ""}
            </button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
