import { useState, useEffect } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import {
  ArrowLeft,
  Loader2,
  AlertTriangle,
  Eye,
  EyeOff,
  CheckCircle2,
  Save,
  Flag,
  FileText,
} from "lucide-react";
import { toast } from "sonner";

const API_BASE = import.meta.env.VITE_API_BASE_URL as string;
const API_KEY = import.meta.env.VITE_API_SECRET_KEY as string;

interface Dimension {
  name: string;
  score: number;
  max_score: number;
  comment: string;
  confidence: number;
}

interface EssayCorrection {
  id: string;
  status: string;
  ai_score: number | null;
  ai_score_normalized: number | null;
  ai_feedback_json: {
    dimensions?: Dimension[];
    overall_comment?: string;
    raw_transcription?: string;
    error?: string;
  } | null;
  illegible_parts: string[] | null;
  reading_confidence: number | null;
  needs_human_review: boolean;
  final_score: number | null;
  teacher_feedback: string | null;
  error_message: string | null;
}

interface SubmissionDetail {
  submission_id: string;
  student_id: string;
  student_name: string;
  file_url: string;
  status: string;
  submitted_at: string;
  essay_title: string;
  max_grade: number;
  essay_correction: EssayCorrection | null;
}

function ConfidenceBadge({ value }: { value: number | null }) {
  if (value == null) return null;
  const pct = Math.round(value * 100);
  const cls =
    value >= 0.8
      ? "bg-success/20 text-success"
      : value >= 0.5
      ? "bg-warning/20 text-warning"
      : "bg-destructive/20 text-destructive";
  return (
    <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${cls}`}>
      Confiança de leitura: {pct}%
    </span>
  );
}

export default function EssayReviewDetail() {
  const { submissionId } = useParams<{ submissionId: string }>();
  const navigate = useNavigate();
  const { user, session } = useAuth();

  const [detail, setDetail] = useState<SubmissionDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [finalizing, setFinalizing] = useState(false);
  const [finalScore, setFinalScore] = useState<string>("");
  const [teacherFeedback, setTeacherFeedback] = useState("");
  const [showTranscription, setShowTranscription] = useState(false);

  function jwtHeaders(): Record<string, string> {
    const token = session?.access_token;
    if (token) return { Authorization: `Bearer ${token}`, "Content-Type": "application/json", "ngrok-skip-browser-warning": "true" };
    return { "X-API-Key": API_KEY, "Content-Type": "application/json", "ngrok-skip-browser-warning": "true" };
  }

  function apiKeyHeaders(): Record<string, string> {
    return { "X-API-Key": API_KEY, "Content-Type": "application/json", "ngrok-skip-browser-warning": "true" };
  }

  async function fetchWithFallback(url: string, options?: RequestInit): Promise<Response> {
    const res = await fetch(url, { ...options, headers: jwtHeaders() });
    if (res.status === 401 || res.status === 403) {
      return fetch(url, { ...options, headers: apiKeyHeaders() });
    }
    return res;
  }

  useEffect(() => {
    if (!user || !submissionId) return;
    fetchWithFallback(`${API_BASE}/teacher/essay-submissions/${submissionId}?teacher_id=${user.id}`)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((data: SubmissionDetail) => {
        setDetail(data);
        const correction = data.essay_correction;
        setFinalScore(
          String(correction?.final_score ?? correction?.ai_score_normalized ?? "")
        );
        setTeacherFeedback(correction?.teacher_feedback ?? "");
      })
      .catch((e) => {
        toast.error("Erro ao carregar redação.");
        console.error(e);
      })
      .finally(() => setLoading(false));
  }, [user, submissionId]);

  async function handleSaveDraft() {
    if (!user || !submissionId) return;
    const score = parseFloat(finalScore);
    if (isNaN(score) || score < 0 || score > (detail?.max_grade ?? 1000)) {
      toast.error(`Nota deve estar entre 0 e ${detail?.max_grade ?? 1000}.`);
      return;
    }
    setSaving(true);
    try {
      const res = await fetchWithFallback(
        `${API_BASE}/teacher/essay-submissions/${submissionId}?teacher_id=${user.id}`,
        {
          method: "PATCH",
          body: JSON.stringify({ final_score: score, teacher_feedback: teacherFeedback }),
        }
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      toast.success("Rascunho salvo!");
    } catch (e) {
      toast.error("Erro ao salvar rascunho.");
    } finally {
      setSaving(false);
    }
  }

  async function handleFinalize() {
    if (!user || !submissionId) return;
    // Save draft first to ensure latest score/feedback is stored
    const score = parseFloat(finalScore);
    if (isNaN(score) || score < 0 || score > (detail?.max_grade ?? 1000)) {
      toast.error(`Nota deve estar entre 0 e ${detail?.max_grade ?? 1000}.`);
      return;
    }
    setFinalizing(true);
    try {
      // Save draft
      await fetchWithFallback(
        `${API_BASE}/teacher/essay-submissions/${submissionId}?teacher_id=${user.id}`,
        {
          method: "PATCH",
          body: JSON.stringify({ final_score: score, teacher_feedback: teacherFeedback }),
        }
      );
      // Finalize
      const res = await fetchWithFallback(
        `${API_BASE}/teacher/essay-submissions/${submissionId}/finalize?teacher_id=${user.id}`,
        { method: "POST" }
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      toast.success("Correção finalizada! O aluno já pode ver o resultado.");
      navigate("/teacher/essays/review");
    } catch (e) {
      toast.error("Erro ao finalizar correção.");
    } finally {
      setFinalizing(false);
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[300px]">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  if (!detail) return null;

  const correction = detail.essay_correction;
  const dimensions = correction?.ai_feedback_json?.dimensions ?? [];
  const overallComment = correction?.ai_feedback_json?.overall_comment;
  const transcription = correction?.ai_feedback_json?.raw_transcription;
  const offTopic = (correction?.ai_feedback_json as any)?.off_topic === true;
  const isFinalized = detail.status === "finalized";

  return (
    <div className="max-w-7xl mx-auto space-y-4 animate-slide-up">
      {/* Header */}
      <div className="flex items-center gap-3">
        <button
          onClick={() => navigate("/teacher/essays/review")}
          className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors"
        >
          <ArrowLeft className="h-4 w-4" />
          Voltar
        </button>
        <div className="flex-1">
          <h1 className="font-display text-lg font-bold text-foreground">{detail.essay_title}</h1>
          <p className="text-sm text-muted-foreground">{detail.student_name} — enviado em {new Date(detail.submitted_at).toLocaleDateString("pt-BR")}</p>
        </div>
        {isFinalized && (
          <span className="px-3 py-1 rounded-full bg-success/20 text-success text-sm font-medium flex items-center gap-1.5">
            <CheckCircle2 className="h-4 w-4" />
            Finalizada
          </span>
        )}
      </div>

      {/* Alerts */}
      {correction?.needs_human_review && (
        <div className="elevated-card p-3 border-warning/30 bg-warning/5 flex items-center gap-3 text-sm text-warning">
          <AlertTriangle className="h-4 w-4 flex-shrink-0" />
          <span>⚠️ Parte da redação pode estar ilegível. Revise com atenção antes de finalizar.</span>
        </div>
      )}

      {correction?.illegible_parts && correction.illegible_parts.length > 0 && (
        <div className="elevated-card p-4 border-warning/30 bg-warning/5">
          <p className="text-sm font-medium text-warning mb-2">Trechos ilegíveis detectados:</p>
          <ul className="list-disc list-inside text-sm text-muted-foreground space-y-0.5">
            {correction.illegible_parts.map((part, i) => (
              <li key={i}>{part}</li>
            ))}
          </ul>
        </div>
      )}

      {offTopic && (
        <div className="elevated-card p-3 border-destructive/30 bg-destructive/5 flex items-center gap-3 text-sm text-destructive font-semibold">
          <AlertTriangle className="h-4 w-4 flex-shrink-0" />
          <span>FUGA DO TEMA — A IA detectou que a redação não aborda o tema proposto. Nota zerada automaticamente.</span>
        </div>
      )}

      {correction?.error_message && (
        <div className="elevated-card p-3 border-destructive/30 bg-destructive/5 flex items-center gap-3 text-sm text-destructive">
          <AlertTriangle className="h-4 w-4 flex-shrink-0" />
          <span>Erro na correção IA: {correction.error_message}</span>
        </div>
      )}

      {/* Main layout */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Left: PDF */}
        <div className="elevated-card p-3">
          <p className="text-xs font-medium text-muted-foreground mb-2 flex items-center gap-1.5">
            <FileText className="h-3.5 w-3.5" />
            Redação do aluno
          </p>
          <iframe
            src={detail.file_url}
            className="w-full rounded-lg border border-border"
            style={{ height: "600px" }}
            title="Redação do aluno"
          />
        </div>

        {/* Right: Correction */}
        <div className="space-y-4">
          {/* Reading confidence */}
          {correction && (
            <div className="elevated-card p-4">
              <div className="flex items-center justify-between mb-3">
                <p className="text-sm font-semibold text-foreground">Correção da IA</p>
                <ConfidenceBadge value={correction.reading_confidence} />
              </div>

              {/* Dimensions */}
              <div className="space-y-3">
                {dimensions.map((dim, i) => (
                  <div key={i} className="space-y-1">
                    <div className="flex items-center justify-between text-sm">
                      <span className="font-medium text-foreground">{dim.name}</span>
                      <span className="text-muted-foreground tabular-nums">
                        {dim.score}/{dim.max_score}
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-muted overflow-hidden">
                      <div
                        className="h-full rounded-full bg-primary transition-all"
                        style={{ width: `${dim.max_score > 0 ? (dim.score / dim.max_score) * 100 : 0}%` }}
                      />
                    </div>
                    {dim.comment && (
                      <p className="text-xs text-muted-foreground">{dim.comment}</p>
                    )}
                  </div>
                ))}
              </div>

              {overallComment && (
                <div className="mt-3 pt-3 border-t border-border">
                  <p className="text-xs font-medium text-muted-foreground mb-1">Comentário geral</p>
                  <p className="text-sm text-foreground">{overallComment}</p>
                </div>
              )}

              {/* Transcription toggle */}
              {transcription && (
                <button
                  onClick={() => setShowTranscription((s) => !s)}
                  className="mt-3 flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors"
                >
                  {showTranscription ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  {showTranscription ? "Ocultar" : "Ver"} transcrição da IA
                </button>
              )}
              {showTranscription && transcription && (
                <div className="mt-2 p-3 bg-muted/50 rounded-lg text-xs text-muted-foreground font-mono whitespace-pre-wrap max-h-48 overflow-y-auto">
                  {transcription}
                </div>
              )}
            </div>
          )}

          {/* Grade override */}
          <div className="elevated-card p-4 space-y-4">
            <p className="text-sm font-semibold text-foreground flex items-center gap-2">
              <Flag className="h-4 w-4 text-primary" />
              Nota e Feedback do Professor
            </p>

            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1.5">
                Nota Final (máx: {detail.max_grade})
              </label>
              <input
                type="number"
                min="0"
                max={detail.max_grade}
                step="0.1"
                value={finalScore}
                onChange={(e) => setFinalScore(e.target.value)}
                disabled={isFinalized}
                className="w-32 rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30 disabled:opacity-50"
                placeholder={String(correction?.ai_score_normalized ?? "")}
              />
              {correction?.ai_score_normalized != null && (
                <p className="text-xs text-muted-foreground mt-1">
                  Nota da IA: {correction.ai_score_normalized}/{detail.max_grade}
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1.5">
                Feedback para o aluno
              </label>
              <textarea
                value={teacherFeedback}
                onChange={(e) => setTeacherFeedback(e.target.value)}
                disabled={isFinalized}
                rows={4}
                placeholder="Comentários sobre a redação que o aluno verá..."
                className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/30 resize-y disabled:opacity-50"
              />
            </div>

            {!isFinalized && (
              <div className="flex gap-3">
                <button
                  onClick={handleSaveDraft}
                  disabled={saving || finalizing}
                  className="flex items-center gap-2 rounded-xl border border-border px-4 py-2.5 text-sm font-semibold text-foreground hover:bg-muted transition-colors disabled:opacity-50"
                >
                  {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                  Salvar Rascunho
                </button>
                <button
                  onClick={handleFinalize}
                  disabled={saving || finalizing}
                  className="flex items-center gap-2 rounded-xl bg-success px-4 py-2.5 text-sm font-semibold text-white hover:opacity-90 transition-opacity disabled:opacity-50"
                >
                  {finalizing ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                  Finalizar Correção
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
