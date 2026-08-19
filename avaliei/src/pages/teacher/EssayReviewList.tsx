import { useState, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { useQuery } from "@tanstack/react-query";
import {
  ClipboardCheck,
  Loader2,
  AlertTriangle,
  RefreshCw,
  Eye,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";

const API_BASE = import.meta.env.VITE_API_BASE_URL as string;
const API_KEY = import.meta.env.VITE_API_SECRET_KEY as string;

interface EssaySubmissionItem {
  submission_id: string;
  student_id: string;
  student_name: string;
  essay_template_id: string;
  essay_title: string;
  class_name: string;
  max_grade: number;
  status: string;
  submitted_at: string;
  ai_score_normalized: number | null;
  final_score: number | null;
  needs_human_review: boolean;
  reading_confidence: number | null;
  correction_status: string | null;
  error_message: string | null;
}

const STATUS_CONFIG: Record<string, { label: string; className: string }> = {
  submitted: { label: "Aguardando", className: "bg-muted text-muted-foreground" },
  correcting: { label: "Corrigindo...", className: "bg-info/20 text-info" },
  corrected: { label: "Para Revisar", className: "bg-warning/20 text-warning" },
  reviewing: { label: "Em Revisão", className: "bg-primary/20 text-primary" },
  finalized: { label: "Finalizada", className: "bg-success/20 text-success" },
  failed: { label: "Erro IA", className: "bg-destructive/20 text-destructive" },
};

function StatusBadge({ status }: { status: string }) {
  const config = STATUS_CONFIG[status] ?? STATUS_CONFIG.submitted;
  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium ${config.className}`}>
      {status === "correcting" && <Loader2 className="h-3 w-3 animate-spin" />}
      {config.label}
    </span>
  );
}

async function fetchEssaySubmissions(userId: string, token?: string): Promise<EssaySubmissionItem[]> {
  const url = `${API_BASE}/teacher/essay-submissions?teacher_id=${userId}`;

  // Try JWT first, fallback to API key if JWT auth fails
  let res: Response | null = null;

  if (token) {
    res = await fetch(url, {
      headers: { "Content-Type": "application/json", "ngrok-skip-browser-warning": "true", "Authorization": `Bearer ${token}` },
    });
    if (res.status === 401 || res.status === 403) {
      res = null;
    }
  }

  if (!res) {
    res = await fetch(url, {
      headers: { "Content-Type": "application/json", "ngrok-skip-browser-warning": "true", "X-API-Key": API_KEY },
    });
  }

  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  return data.items ?? [];
}

export default function EssayReviewList() {
  const { user, session } = useAuth();
  const navigate = useNavigate();
  const [correctingIds, setCorrectingIds] = useState<Set<string>>(new Set());

  const hasCorrectingRef = correctingIds.size > 0;

  const { data: items = [], isLoading: loading, error: queryError, refetch } = useQuery({
    queryKey: ["essay-submissions", user?.id],
    queryFn: () => fetchEssaySubmissions(user!.id, session?.access_token),
    enabled: !!user,
    staleTime: 5 * 60 * 1000,
    gcTime: 30 * 60 * 1000,
    refetchOnWindowFocus: false,
    retry: 1,
    // Poll every 15s while corrections are in progress
    refetchInterval: (query) => {
      const data = query.state.data as EssaySubmissionItem[] | undefined;
      const hasActive = hasCorrectingRef || data?.some((i) => i.status === "correcting");
      return hasActive ? 15000 : false;
    },
  });

  const error = queryError ? "Erro ao carregar redações. Verifique se o servidor está rodando." : null;
  const hasCorrectingItems = items.some((i) => i.status === "correcting") || correctingIds.size > 0;

  const triggerCorrection = useCallback(async (submissionId: string) => {
    if (!user) return;
    setCorrectingIds((prev) => new Set(prev).add(submissionId));
    try {
      const token = session?.access_token;
      const headers: Record<string, string> = { "Content-Type": "application/json", "ngrok-skip-browser-warning": "true" };
      if (token) headers["Authorization"] = `Bearer ${token}`;
      else headers["X-API-Key"] = API_KEY;

      let res = await fetch(`${API_BASE}/essay-submissions/${submissionId}/correct`, {
        method: "POST",
        headers,
        body: JSON.stringify({ teacher_id: user.id }),
      });

      // Fallback to API key if JWT fails
      if (res.status === 401 || res.status === 403) {
        res = await fetch(`${API_BASE}/essay-submissions/${submissionId}/correct`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "ngrok-skip-browser-warning": "true", "X-API-Key": API_KEY },
          body: JSON.stringify({ teacher_id: user.id }),
        });
      }

      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      toast.success("Correção IA iniciada!");
      // Refresh list after a short delay
      setTimeout(() => refetch(), 2000);
    } catch (e) {
      toast.error("Erro ao iniciar correção.");
      console.error(e);
      setCorrectingIds((prev) => { const n = new Set(prev); n.delete(submissionId); return n; });
    }
  }, [user, session, refetch]);

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[300px]">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto space-y-6 animate-slide-up">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-xl font-bold text-foreground flex items-center gap-2">
            <ClipboardCheck className="h-5 w-5 text-primary" />
            Revisão de Redações
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            {items.length} submissão{items.length !== 1 ? "ões" : ""} encontrada{items.length !== 1 ? "s" : ""}
          </p>
        </div>
        <button
          onClick={() => refetch()}
          className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors"
        >
          <RefreshCw className="h-4 w-4" />
          Atualizar
        </button>
      </div>

      {error && (
        <div className="elevated-card p-4 border-destructive/30 bg-destructive/5 flex items-center gap-3">
          <AlertTriangle className="h-5 w-5 text-destructive flex-shrink-0" />
          <p className="text-sm text-destructive">{error}</p>
        </div>
      )}

      {hasCorrectingItems && (
        <div className="elevated-card p-3 border-info/30 bg-info/5 flex items-center gap-3 text-sm text-info">
          <Loader2 className="h-4 w-4 animate-spin flex-shrink-0" />
          <span>Correções em andamento — atualizando automaticamente a cada 15s.</span>
        </div>
      )}

      {items.length === 0 && !error ? (
        <div className="elevated-card p-16 flex flex-col items-center justify-center text-center">
          <div className="h-14 w-14 rounded-2xl bg-muted flex items-center justify-center mb-4">
            <ClipboardCheck className="h-7 w-7 text-muted-foreground" />
          </div>
          <p className="font-display font-semibold text-foreground mb-1">Nenhuma redação submetida ainda</p>
          <p className="text-sm text-muted-foreground max-w-xs">
            Os alunos ainda não enviaram redações. Verifique se há redações publicadas com prazo aberto.
          </p>
        </div>
      ) : (
        <div className="elevated-card overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border">
                <th className="text-left px-5 py-3.5 font-medium text-muted-foreground text-xs uppercase tracking-wide">Aluno</th>
                <th className="text-left px-5 py-3.5 font-medium text-muted-foreground text-xs uppercase tracking-wide">Redação</th>
                <th className="text-left px-5 py-3.5 font-medium text-muted-foreground text-xs uppercase tracking-wide hidden md:table-cell">Turma</th>
                <th className="text-left px-5 py-3.5 font-medium text-muted-foreground text-xs uppercase tracking-wide hidden lg:table-cell">Enviado em</th>
                <th className="text-left px-5 py-3.5 font-medium text-muted-foreground text-xs uppercase tracking-wide">Status</th>
                <th className="text-right px-5 py-3.5 font-medium text-muted-foreground text-xs uppercase tracking-wide">Nota IA</th>
                <th className="text-right px-5 py-3.5 font-medium text-muted-foreground text-xs uppercase tracking-wide">Ação</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {items.map((item) => (
                <tr
                  key={item.submission_id}
                  className={`hover:bg-muted/30 transition-colors ${item.needs_human_review ? "bg-warning/5" : ""}`}
                >
                  <td className="px-5 py-4">
                    <div className="font-medium text-foreground">{item.student_name || "—"}</div>
                    {item.needs_human_review && (
                      <div className="flex items-center gap-1 text-xs text-warning mt-0.5">
                        <AlertTriangle className="h-3 w-3" />
                        Verificar legibilidade
                      </div>
                    )}
                  </td>
                  <td className="px-5 py-4 text-foreground">{item.essay_title}</td>
                  <td className="px-5 py-4 text-muted-foreground hidden md:table-cell">{item.class_name}</td>
                  <td className="px-5 py-4 text-muted-foreground hidden lg:table-cell">
                    {new Date(item.submitted_at).toLocaleDateString("pt-BR", {
                      day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit"
                    })}
                  </td>
                  <td className="px-5 py-4">
                    <StatusBadge status={item.status} />
                    {item.error_message && (
                      <p className="text-xs text-destructive mt-0.5 max-w-[160px] truncate" title={item.error_message}>
                        {item.error_message}
                      </p>
                    )}
                  </td>
                  <td className="px-5 py-4 text-right text-foreground font-medium tabular-nums">
                    {item.ai_score_normalized != null
                      ? `${item.ai_score_normalized}/${item.max_grade}`
                      : "—"}
                  </td>
                  <td className="px-5 py-4 text-right">
                    {["corrected", "reviewing", "finalized"].includes(item.status) ? (
                      <button
                        onClick={() => navigate(`/teacher/essays/review/${item.submission_id}`)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:opacity-90 transition-opacity"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        {item.status === "finalized" ? "Ver" : "Revisar"}
                      </button>
                    ) : ["submitted", "failed"].includes(item.status) && !correctingIds.has(item.submission_id) ? (
                      <button
                        onClick={() => triggerCorrection(item.submission_id)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90 transition-opacity"
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        {item.status === "failed" ? "Tentar Novamente" : "Corrigir"}
                      </button>
                    ) : correctingIds.has(item.submission_id) || item.status === "correcting" ? (
                      <span className="inline-flex items-center gap-1.5 text-xs text-info">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        Corrigindo...
                      </span>
                    ) : (
                      <span className="text-xs text-muted-foreground">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
