import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { isPreviewMock, previewCorrectionSubmissions } from "@/data/previewMock";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";
import {
  RefreshCw, FileText, AlertTriangle, ClipboardCheck,
  ScanSearch, ChevronRight, Lock,
} from "lucide-react";

const API_BASE = import.meta.env.VITE_API_BASE_URL || "";
const API_KEY = import.meta.env.VITE_API_SECRET_KEY || "";

// ── Types ──────────────────────────────────────────────
interface SubmissionItem {
  submission_id: string;
  status: string;
  id_prova: string;
  exam_application_id?: string | null;
  exam_title?: string | null;
  id_aluno: string;
  nome_aluno: string;
  turma: string;
  result?: {
    questoes: Array<{
      id_questao: string;
      final?: { nota_final: number | null; parecer?: string | null; feedback_professor?: string | null } | null;
    }>;
  } | null;
  error_message?: string | null;
  created_at: string;
  updated_at: string;
}

interface ApplicationGroup {
  applicationId: string;
  examTitle: string;
  turma: string;
  updatedAt: string;
  total: number;
  lendo: number;        // enviada / interpretando_ia
  conferir: number;     // interpretada — aguardando "seguir para correção"
  corrigir: number;     // em_revisao_professor (+ legado corrigida_pela_ia)
  finalizadas: number;
  erros: number;
  questoesCorrigidas: number;
  questoesTotal: number;
}

// Questão completa = nota E parecer preenchidos (regra do finalize).
function countCorrigidas(sub: SubmissionItem): { done: number; total: number } {
  const questoes = sub.result?.questoes ?? [];
  let done = 0;
  for (const q of questoes) {
    const f = q.final;
    const parecer = (f?.parecer ?? f?.feedback_professor ?? "").trim();
    if (f?.nota_final != null && parecer) done += 1;
  }
  return { done, total: questoes.length };
}

function groupByApplication(items: SubmissionItem[]): ApplicationGroup[] {
  const groups = new Map<string, ApplicationGroup>();
  for (const sub of items) {
    const key = sub.exam_application_id || `legado:${sub.id_prova}:${sub.turma}`;
    let g = groups.get(key);
    if (!g) {
      g = {
        applicationId: sub.exam_application_id || "",
        examTitle: sub.exam_title || "Prova",
        turma: sub.turma,
        updatedAt: sub.updated_at,
        total: 0, lendo: 0, conferir: 0, corrigir: 0, finalizadas: 0, erros: 0,
        questoesCorrigidas: 0, questoesTotal: 0,
      };
      groups.set(key, g);
    }
    g.total += 1;
    if (sub.updated_at > g.updatedAt) g.updatedAt = sub.updated_at;
    switch (sub.status) {
      case "enviada":
      case "interpretando_ia":
      case "corrigindo_ia": // legado em processamento — ainda não corrigível
        g.lendo += 1;
        break;
      case "interpretada":
        g.conferir += 1;
        break;
      // corrigida_pela_ia (legado) tem result_json completo — o workspace aceita.
      case "em_revisao_professor":
      case "corrigida_pela_ia":
        g.corrigir += 1;
        break;
      case "finalizada":
        g.finalizadas += 1;
        break;
      case "erro":
        g.erros += 1;
        break;
    }
    if (["em_revisao_professor", "corrigida_pela_ia", "finalizada"].includes(sub.status)) {
      const { done, total } = countCorrigidas(sub);
      g.questoesCorrigidas += done;
      g.questoesTotal += total;
    }
  }
  return Array.from(groups.values()).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

const TABS = [
  { value: "andamento", label: "Em andamento" },
  { value: "finalizadas", label: "Finalizadas" },
] as const;

function shortDate(d: string) {
  return new Date(d).toLocaleDateString("pt-BR", { day: "2-digit", month: "short" });
}

// ── Page ───────────────────────────────────────────────
export default function CorrectionReview() {
  const { user, session } = useAuth();
  const navigate = useNavigate();
  const [teacherId, setTeacherId] = useState<string | null>(null);
  const [schoolId, setSchoolId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<string>("andamento");
  const [submissions, setSubmissions] = useState<SubmissionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const pollingRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (!user?.id) return;
    setTeacherId(user.id);
    supabase.from("users").select("school_id").eq("id", user.id).single()
      .then(({ data }) => { if (data?.school_id) setSchoolId(data.school_id); });
  }, [user?.id]);

  const fetchSubmissions = useCallback(async (silent = false) => {
    if (isPreviewMock()) {
      setSubmissions(previewCorrectionSubmissions as SubmissionItem[]);
      setLoading(false);
      return;
    }
    if (!teacherId || !schoolId) return;
    if (!silent) setLoading(true);
    try {
      const url = `${API_BASE}/teacher/submissions?id_escola=${schoolId}&id_professor=${teacherId}&limit=200`;
      const res = await fetch(url, {
        headers: {
          "ngrok-skip-browser-warning": "true",
          ...(API_KEY ? { "X-API-Key": API_KEY } : {}),
          ...(session?.access_token ? { "Authorization": `Bearer ${session.access_token}` } : {}),
        },
      });
      if (!res.ok) throw new Error(`Erro ${res.status}`);
      const data = await res.json();
      setSubmissions(Array.isArray(data?.items) ? data.items : []);
    } catch (e: unknown) {
      if (!silent) toast.error("Erro ao carregar: " + (e instanceof Error ? e.message : "Falha na conexão"));
    } finally {
      if (!silent) setLoading(false);
    }
  }, [teacherId, schoolId, session?.access_token]);

  useEffect(() => { fetchSubmissions(); }, [fetchSubmissions]);

  useEffect(() => {
    if (pollingRef.current) clearInterval(pollingRef.current);
    pollingRef.current = setInterval(() => fetchSubmissions(true), 7000);
    return () => { if (pollingRef.current) clearInterval(pollingRef.current); };
  }, [fetchSubmissions]);

  const groups = useMemo(() => groupByApplication(submissions), [submissions]);
  const visible = useMemo(() => {
    if (activeTab === "finalizadas") {
      return groups.filter(g => g.total > 0 && g.finalizadas === g.total);
    }
    return groups.filter(g => g.finalizadas < g.total);
  }, [groups, activeTab]);

  return (
    <div className="space-y-5 animate-fade-in">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-xl font-bold text-foreground">Correções</h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            Você corrige questão por questão — nota e parecer. Os pareceres alimentam os insights da turma.
          </p>
        </div>
        <button
          onClick={() => fetchSubmissions()}
          disabled={loading}
          className="flex items-center gap-1.5 rounded-xl border border-input bg-card px-3 py-2 text-sm font-medium text-foreground hover:bg-muted transition-colors disabled:opacity-50"
        >
          <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
          Atualizar
        </button>
      </div>

      {/* Tabs */}
      <div className="flex border-b border-border gap-1">
        {TABS.map(tab => (
          <button
            key={tab.value}
            onClick={() => setActiveTab(tab.value)}
            className={cn(
              "relative px-4 py-2.5 text-sm font-medium transition-colors",
              activeTab === tab.value ? "text-primary" : "text-muted-foreground hover:text-foreground"
            )}
          >
            {tab.label}
            {activeTab === tab.value && (
              <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-primary rounded-t-full" />
            )}
          </button>
        ))}
      </div>

      {/* Applications */}
      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map(i => <Skeleton key={i} className="h-28 w-full rounded-xl" />)}
        </div>
      ) : visible.length === 0 ? (
        <div className="elevated-card p-12 flex flex-col items-center justify-center text-center text-muted-foreground">
          <FileText className="h-8 w-8 mb-3 opacity-30" />
          <p className="font-display font-semibold text-foreground mb-1">
            {activeTab === "finalizadas" ? "Nenhuma prova finalizada ainda" : "Nenhuma prova em correção"}
          </p>
          <p className="text-sm max-w-sm">
            {activeTab === "finalizadas"
              ? "Quando você finalizar a correção de uma prova, ela aparece aqui."
              : "Envie o PDF escaneado em Avaliações para começar uma correção."}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {visible.map(g => {
            const pct = g.questoesTotal > 0 ? (g.questoesCorrigidas / g.questoesTotal) * 100 : 0;
            const allDone = g.finalizadas === g.total;
            const canOpen = !!g.applicationId;
            return (
              <button
                key={g.applicationId || g.examTitle + g.turma}
                onClick={() => canOpen && navigate(`/teacher/corrections/${g.applicationId}`)}
                disabled={!canOpen}
                className={cn(
                  "elevated-card w-full text-left p-5 transition-all group",
                  canOpen ? "hover:ring-2 hover:ring-primary/40 cursor-pointer" : "opacity-70 cursor-default"
                )}
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="font-display font-semibold text-foreground leading-tight truncate">
                        {g.examTitle}
                      </p>
                      {allDone && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full border bg-emerald-100 text-emerald-700 border-emerald-200">
                          <Lock className="h-2.5 w-2.5" /> Finalizada
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {g.turma} · {g.total} {g.total === 1 ? "aluno" : "alunos"} · {shortDate(g.updatedAt)}
                    </p>

                    {/* Situação por etapa */}
                    <div className="flex items-center gap-3 mt-3 flex-wrap text-xs">
                      {g.lendo > 0 && (
                        <span className="flex items-center gap-1 text-info">
                          <span className="h-1.5 w-1.5 rounded-full bg-info animate-pulse" /> {g.lendo} em leitura
                        </span>
                      )}
                      {g.conferir > 0 && (
                        <span className="flex items-center gap-1 text-violet-600">
                          <ScanSearch className="h-3 w-3" /> {g.conferir} aguardando conferência
                        </span>
                      )}
                      {g.corrigir > 0 && (
                        <span className="flex items-center gap-1 text-primary font-medium">
                          <ClipboardCheck className="h-3 w-3" /> {g.corrigir} para corrigir
                        </span>
                      )}
                      {g.finalizadas > 0 && (
                        <span className="text-emerald-600">{g.finalizadas} finalizado{g.finalizadas > 1 ? "s" : ""}</span>
                      )}
                      {g.erros > 0 && (
                        <span className="flex items-center gap-1 text-destructive">
                          <AlertTriangle className="h-3 w-3" /> {g.erros} com erro
                        </span>
                      )}
                    </div>

                    {/* Progresso de questões corrigidas */}
                    {g.questoesTotal > 0 && (
                      <div className="flex items-center gap-3 mt-3">
                        <div className="flex-1 h-1.5 bg-muted rounded-full overflow-hidden max-w-xs">
                          <div
                            className={cn("h-full rounded-full transition-all", allDone ? "bg-success" : "bg-primary")}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        <span className="text-[11px] text-muted-foreground tabular-nums">
                          {g.questoesCorrigidas}/{g.questoesTotal} questões com parecer
                        </span>
                      </div>
                    )}
                  </div>

                  {canOpen && (
                    <span className="flex items-center gap-1 text-sm font-medium text-primary flex-shrink-0 mt-1 group-hover:translate-x-0.5 transition-transform">
                      {allDone ? "Rever" : "Corrigir"} <ChevronRight className="h-4 w-4" />
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
