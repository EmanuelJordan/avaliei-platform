import { useState, useEffect } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { getStudentEssays } from "@/services/queries";
import { useNavigate } from "react-router-dom";
import {
  PenLine,
  Clock,
  CheckCircle2,
  AlertCircle,
  ChevronRight,
  BookOpen,
  CalendarDays,
  FileText,
} from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import EssayResultModal from "@/components/EssayResultModal";

export default function StudentEssays() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [essays, setEssays] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [resultModal, setResultModal] = useState<{ submissionId: string; title: string; maxGrade: number } | null>(null);

  useEffect(() => {
    if (!user) return;
    getStudentEssays(user.id)
      .then((data) => {
        setEssays(data);
        setLoading(false);
      })
      .catch((err) => {
        console.error("[StudentEssays] error:", err);
        setLoading(false);
      });
  }, [user]);

  const getSubmission = (essay: any) => {
    const subs = essay.essay_submissions ?? [];
    return subs.find((s: any) => s.student_id === user?.id) ?? null;
  };

  const isExpired = (deadline: string | null) => {
    if (!deadline) return false;
    return new Date(deadline) < new Date();
  };

  const pendingCount = essays.filter(
    (e) => !getSubmission(e) && !isExpired(e.deadline)
  ).length;

  return (
    <div className="page-container max-w-5xl">
      {/* Header */}
      <section className="elevated-card relative overflow-hidden p-6 lg:p-8">
        <div className="absolute -top-16 -right-16 h-48 w-48 rounded-full bg-primary/[0.06] blur-3xl pointer-events-none" />
        <div className="relative flex items-start gap-5">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-primary/10 border border-primary/15">
            <PenLine className="h-6 w-6 text-primary" />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-widest text-primary/80">
              Atividades dissertativas
            </p>
            <h1 className="font-display text-2xl lg:text-3xl font-bold text-foreground tracking-tight mt-1">
              Minhas Redações
            </h1>
            <p className="text-sm text-muted-foreground mt-1.5 max-w-xl">
              Veja as redações disponíveis, anexe seu arquivo e acompanhe o status do envio.
            </p>
          </div>
          {!loading && essays.length > 0 && (
            <div className="hidden sm:flex flex-col items-end shrink-0">
              <span className="font-display text-3xl font-bold text-foreground tabular-nums tracking-tight">
                {pendingCount}
              </span>
              <span className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">
                Pendente{pendingCount !== 1 ? "s" : ""}
              </span>
            </div>
          )}
        </div>
      </section>

      {/* Essays list */}
      {loading ? (
        <div className="space-y-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="elevated-card p-5 flex items-center gap-4">
              <Skeleton className="h-11 w-11 rounded-xl" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-3 w-2/3" />
                <Skeleton className="h-2.5 w-1/2" />
              </div>
              <Skeleton className="h-6 w-20 rounded-full" />
            </div>
          ))}
        </div>
      ) : essays.length === 0 ? (
        <div className="elevated-card flex flex-col items-center text-center py-16 px-6">
          <div className="h-14 w-14 rounded-2xl bg-muted flex items-center justify-center mb-4">
            <FileText className="h-6 w-6 text-muted-foreground/50" />
          </div>
          <p className="text-sm font-medium text-foreground">Nenhuma redação disponível</p>
          <p className="text-xs text-muted-foreground mt-1 max-w-xs">
            Quando um professor publicar uma nova redação, ela aparecerá aqui.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {essays.map((essay) => {
            const submission = getSubmission(essay);
            const expired = isExpired(essay.deadline);
            const hasSubmitted = !!submission;
            const disabled = expired && !hasSubmitted;

            return (
              <button
                key={essay.id}
                onClick={() => navigate(`/student/essay/${essay.id}`)}
                disabled={disabled}
                className={cn(
                  "w-full elevated-card-hover p-5 flex items-center gap-4 text-left group",
                  disabled && "opacity-50 cursor-not-allowed"
                )}
              >
                {/* Status icon */}
                <div
                  className={cn(
                    "flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border",
                    hasSubmitted
                      ? "bg-success/10 border-success/20"
                      : expired
                      ? "bg-destructive/10 border-destructive/20"
                      : "bg-primary/10 border-primary/20"
                  )}
                >
                  {hasSubmitted ? (
                    <CheckCircle2 className="h-5 w-5 text-success" />
                  ) : expired ? (
                    <AlertCircle className="h-5 w-5 text-destructive" />
                  ) : (
                    <PenLine className="h-5 w-5 text-primary" />
                  )}
                </div>

                {/* Content */}
                <div className="flex-1 min-w-0">
                  <h3 className="font-display text-sm font-semibold text-foreground truncate">
                    {essay.title}
                  </h3>
                  <p className="text-xs text-muted-foreground line-clamp-2 mt-0.5">
                    {essay.theme}
                  </p>
                  <div className="flex items-center gap-3 mt-2">
                    <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                      <BookOpen className="h-3 w-3" />
                      {essay.subject?.name} · {essay.class?.name}
                    </span>
                    {essay.deadline && (
                      <span
                        className={cn(
                          "inline-flex items-center gap-1 text-[11px] tabular-nums",
                          expired ? "text-destructive" : "text-muted-foreground"
                        )}
                      >
                        <CalendarDays className="h-3 w-3" />
                        {new Date(essay.deadline).toLocaleDateString("pt-BR", {
                          day: "2-digit",
                          month: "short",
                        })}
                      </span>
                    )}
                  </div>
                </div>

                {/* Right side */}
                <div className="flex items-center gap-2 shrink-0">
                  {hasSubmitted ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-success/10 px-2.5 py-1 text-[11px] font-semibold text-success ring-1 ring-inset ring-success/20">
                      <CheckCircle2 className="h-3 w-3" />
                      Enviada
                    </span>
                  ) : expired ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-destructive/10 px-2.5 py-1 text-[11px] font-semibold text-destructive ring-1 ring-inset ring-destructive/20">
                      <Clock className="h-3 w-3" />
                      Expirada
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2.5 py-1 text-[11px] font-semibold text-primary ring-1 ring-inset ring-primary/20">
                      Pendente
                    </span>
                  )}
                  {(submission?.status === 'finalized' || submission?.status === 'reviewed') && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setResultModal({
                          submissionId: submission.id,
                          title: essay.title,
                          maxGrade: essay.max_grade,
                        });
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-success px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90 transition-opacity"
                    >
                      Ver Resultado
                    </button>
                  )}
                  <ChevronRight className="h-4 w-4 text-muted-foreground/40 group-hover:text-foreground group-hover:translate-x-0.5 transition-all" />
                </div>
              </button>
            );
          })}
        </div>
      )}

      {resultModal && (
        <EssayResultModal
          submissionId={resultModal.submissionId}
          essayTitle={resultModal.title}
          maxGrade={resultModal.maxGrade}
          onClose={() => setResultModal(null)}
        />
      )}
    </div>
  );
}
