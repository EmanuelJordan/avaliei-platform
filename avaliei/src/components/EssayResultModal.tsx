import { useState, useEffect } from "react";
import { getEssayCorrection } from "@/services/queries";
import {
  X,
  Loader2,
  Star,
  AlertTriangle,
  CheckCircle2,
  MessageSquare,
} from "lucide-react";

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
  ai_score_normalized: number | null;
  ai_feedback_json: {
    dimensions?: Dimension[];
    overall_comment?: string;
  } | null;
  illegible_parts: string[] | null;
  reading_confidence: number | null;
  final_score: number | null;
  teacher_feedback: string | null;
}

interface EssayResultModalProps {
  submissionId: string;
  essayTitle: string;
  maxGrade: number;
  onClose: () => void;
}

export default function EssayResultModal({
  submissionId,
  essayTitle,
  maxGrade,
  onClose,
}: EssayResultModalProps) {
  const [correction, setCorrection] = useState<EssayCorrection | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getEssayCorrection(submissionId)
      .then((data) => setCorrection(data as EssayCorrection | null))
      .catch(() => setError("Erro ao carregar resultado."))
      .finally(() => setLoading(false));
  }, [submissionId]);

  const dimensions = correction?.ai_feedback_json?.dimensions ?? [];
  const overallComment = correction?.ai_feedback_json?.overall_comment;
  const offTopic = (correction?.ai_feedback_json as any)?.off_topic === true;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm animate-fade-in">
      <div className="relative w-full max-w-xl mx-4 elevated-card p-6 max-h-[90vh] overflow-y-auto animate-slide-up">
        {/* Header */}
        <div className="flex items-start justify-between mb-5">
          <div>
            <h2 className="font-display text-lg font-bold text-foreground">{essayTitle}</h2>
            <p className="text-sm text-muted-foreground mt-0.5">Resultado da correção</p>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {loading && (
          <div className="flex items-center justify-center py-12">
            <Loader2 className="h-8 w-8 animate-spin text-primary" />
          </div>
        )}

        {error && (
          <div className="flex items-center gap-3 p-4 bg-destructive/10 rounded-xl text-sm text-destructive">
            <AlertTriangle className="h-4 w-4 flex-shrink-0" />
            {error}
          </div>
        )}

        {!loading && correction && (
          <div className="space-y-5">
            {/* Final score highlight */}
            <div className="rounded-2xl bg-primary/10 border border-primary/20 p-5 text-center">
              <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide mb-1">Nota Final</p>
              <p className="font-display text-4xl font-bold text-primary tabular-nums">
                {correction.final_score ?? correction.ai_score_normalized ?? "—"}
              </p>
              <p className="text-sm text-muted-foreground mt-1">de {maxGrade} pontos</p>
              {correction.ai_score_normalized != null && correction.final_score != null &&
                correction.final_score !== correction.ai_score_normalized && (
                  <p className="text-xs text-muted-foreground mt-1">
                    Nota IA: {correction.ai_score_normalized}/{maxGrade}
                  </p>
                )}
            </div>

            {/* Off-topic alert */}
            {offTopic && (
              <div className="rounded-xl bg-destructive/10 border border-destructive/20 p-4 text-center">
                <p className="text-sm font-bold text-destructive flex items-center justify-center gap-2">
                  <AlertTriangle className="h-4 w-4" />
                  FUGA DO TEMA
                </p>
                <p className="text-xs text-destructive/80 mt-1">
                  A redação não abordou o tema proposto. A nota foi zerada.
                </p>
              </div>
            )}

            {/* Reading confidence */}
            {correction.reading_confidence != null && (
              <div className="flex items-center gap-2 text-sm">
                <span className="text-muted-foreground">Confiança de leitura:</span>
                <span className={`font-medium ${
                  correction.reading_confidence >= 0.8 ? "text-success" :
                  correction.reading_confidence >= 0.5 ? "text-warning" : "text-destructive"
                }`}>
                  {Math.round(correction.reading_confidence * 100)}%
                </span>
              </div>
            )}

            {/* Illegible parts warning */}
            {correction.illegible_parts && correction.illegible_parts.length > 0 && (
              <div className="rounded-xl bg-warning/10 border border-warning/20 p-4">
                <p className="text-sm font-medium text-warning mb-2 flex items-center gap-1.5">
                  <AlertTriangle className="h-4 w-4" />
                  Trechos de difícil leitura
                </p>
                <ul className="list-disc list-inside text-sm text-muted-foreground space-y-0.5">
                  {correction.illegible_parts.map((part, i) => (
                    <li key={i}>{part}</li>
                  ))}
                </ul>
              </div>
            )}

            {/* Dimensions */}
            {dimensions.length > 0 && (
              <div>
                <p className="text-sm font-semibold text-foreground mb-3 flex items-center gap-1.5">
                  <Star className="h-4 w-4 text-primary" />
                  Avaliação por critério
                </p>
                <div className="space-y-3">
                  {dimensions.map((dim, i) => (
                    <div key={i} className="space-y-1.5">
                      <div className="flex items-center justify-between text-sm">
                        <span className="font-medium text-foreground">{dim.name}</span>
                        <span className="text-muted-foreground tabular-nums">
                          {dim.score}/{dim.max_score}
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-muted overflow-hidden">
                        <div
                          className="h-full rounded-full bg-primary"
                          style={{ width: `${dim.max_score > 0 ? (dim.score / dim.max_score) * 100 : 0}%` }}
                        />
                      </div>
                      {dim.comment && (
                        <p className="text-xs text-muted-foreground">{dim.comment}</p>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Overall comment */}
            {overallComment && (
              <div className="rounded-xl bg-muted/50 p-4">
                <p className="text-xs font-medium text-muted-foreground mb-1.5">Avaliação geral da IA</p>
                <p className="text-sm text-foreground">{overallComment}</p>
              </div>
            )}

            {/* Teacher feedback */}
            {correction.teacher_feedback && (
              <div className="rounded-xl border border-border p-4">
                <p className="text-xs font-medium text-muted-foreground mb-1.5 flex items-center gap-1.5">
                  <MessageSquare className="h-3.5 w-3.5" />
                  Feedback do professor
                </p>
                <p className="text-sm text-foreground">{correction.teacher_feedback}</p>
              </div>
            )}

            {/* Close button */}
            <div className="flex justify-end pt-2">
              <button
                onClick={onClose}
                className="flex items-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground hover:opacity-90 transition-opacity"
              >
                <CheckCircle2 className="h-4 w-4" />
                Fechar
              </button>
            </div>
          </div>
        )}

        {!loading && !correction && !error && (
          <div className="text-center py-8 text-muted-foreground text-sm">
            Resultado ainda não disponível.
          </div>
        )}
      </div>
    </div>
  );
}
