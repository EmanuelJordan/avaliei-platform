import ExamStatusBadge from "@/components/ExamStatusBadge";
import { Progress } from "@/components/ui/progress";
import {
  BookOpen,
  ChevronDown,
  FileText,
  MessageSquare,
  Clock,
  Play,
  Lock,
  CheckCircle2,
  CircleDashed,
  Quote,
  BarChart3,
} from "lucide-react";
import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { cn } from "@/lib/utils";
import { useAuth } from "@/contexts/AuthContext";
import { getStudentClasses, getStudentExams } from "@/services/queries";
import { subjectAccentStyles } from "@/lib/subjectColors";
import StateWrapper from "@/components/StateWrapper";
import SubjectRadar from "@/components/student/SubjectRadar";
import { isPreviewMock, previewStudentSubjects } from "@/data/previewMock";
import type { ExamInstanceStatus } from "@/types/school";

interface EnrollmentRow {
  class: {
    teacher_assignments?: {
      teacher: { name: string } | null;
      subject: { id: string; name: string } | null;
    }[];
  } | null;
}

interface StudentExamRow {
  id: string;
  status: string;
  exam_application: {
    status: string;
    applied_at: string | null;
    exam_template: {
      title: string;
      subject: { name: string } | null;
      exam_questions?: { points: number | null }[];
    } | null;
  } | null;
  correction_drafts: { total_score: number | null }[] | null;
  correction_finals: {
    total_score: number | null;
    final_note_to_student: string | null;
    per_question_json: unknown;
  }[] | null;
}

interface SubjectExam {
  id: string;
  title: string;
  status: string;
  score: number | null;
  maxScore: number;
  date: string;
  applicationStatus: "open" | "closed";
  finalNote: string | null;
  perQuestion: { question_number: number; score: number; max_score: number; feedback: string }[];
}

interface SubjectEntry {
  id: string;
  name: string;
  teacher: string;
  exams: SubjectExam[];
  topics?: { topic: string; value: number }[];
}

export default function StudentSubjects() {
  const { user } = useAuth();

  const [searchParams] = useSearchParams();
  const subjectParam = searchParams.get("subject");
  const [expandedSubject, setExpandedSubject] = useState<string | null>(subjectParam);
  const [expandedExam, setExpandedExam] = useState<string | null>(null);

  const { data: enrollments, isLoading: loadingClasses } = useQuery({
    queryKey: ["studentClasses", user?.id],
    queryFn: () => getStudentClasses(user!.id),
    enabled: !!user,
  });

  const { data: examInstances, isLoading: loadingExams } = useQuery({
    queryKey: ["studentExams", user?.id],
    queryFn: () => getStudentExams(user!.id),
    enabled: !!user,
  });

  const demo = isPreviewMock();

  // Disciplinas reais das turmas do aluno (dedup por subject id)
  const realSubjects: SubjectEntry[] = [];
  {
    const seen = new Set<string>();
    for (const enrollment of (enrollments ?? []) as unknown as EnrollmentRow[]) {
      for (const ta of enrollment.class?.teacher_assignments ?? []) {
        const subj = ta.subject;
        if (!subj || seen.has(subj.id)) continue;
        seen.add(subj.id);
        realSubjects.push({
          id: subj.id,
          name: subj.name,
          teacher: ta.teacher?.name ?? "",
          exams: [],
        });
      }
    }
    realSubjects.sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
  }

  // Avaliações reais agrupadas por disciplina
  for (const inst of (examInstances ?? []) as unknown as StudentExamRow[]) {
    const app = inst.exam_application;
    const template = app?.exam_template;
    if (!template) continue;
    const subjectName = template.subject?.name ?? "";
    const entry = realSubjects.find((s) => s.name === subjectName);
    if (!entry) continue;

    const final = inst.correction_finals?.[0] ?? null;
    const draft = inst.correction_drafts?.[0] ?? null;
    const points = (template.exam_questions ?? [])
      .map((q) => q.points ?? 0)
      .reduce((a, b) => a + b, 0);

    entry.exams.push({
      id: inst.id,
      title: template.title,
      status: inst.status,
      score: final?.total_score ?? draft?.total_score ?? null,
      maxScore: points > 0 ? points : 10,
      date: app.applied_at ? format(new Date(app.applied_at), "dd/MM/yyyy") : "",
      applicationStatus: app.status === "open" ? "open" : "closed",
      finalNote: final?.final_note_to_student ?? null,
      perQuestion: (final?.per_question_json as SubjectExam["perQuestion"]) ?? [],
    });
  }

  // Modo demo: cenário multi-disciplina com tópicos (drill-down). Real: dados do Supabase.
  const subjects: SubjectEntry[] = demo ? previewStudentSubjects() : realSubjects;

  if (!demo && (loadingClasses || loadingExams)) {
    return (
      <div className="page-container max-w-5xl">
        <StateWrapper loading children={null} />
      </div>
    );
  }

  if (subjects.length === 0) {
    return (
      <div className="page-container max-w-5xl">
        <div>
          <h1 className="font-display text-2xl lg:text-3xl font-bold text-foreground tracking-tight">
            Disciplinas
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Acompanhe suas avaliações por disciplina
          </p>
        </div>
        <div className="elevated-card flex flex-col items-center text-center py-16 px-6">
          <div className="h-14 w-14 rounded-2xl bg-muted flex items-center justify-center mb-4">
            <BookOpen className="h-6 w-6 text-muted-foreground/50" />
          </div>
          <p className="text-sm font-medium text-foreground">Nenhuma disciplina encontrada</p>
          <p className="text-xs text-muted-foreground mt-1 max-w-xs">
            Quando você for matriculado em uma turma, suas disciplinas aparecerão aqui.
          </p>
        </div>
      </div>
    );
  }

  const allExams = subjects.flatMap((s) => s.exams);
  const correctedCount = allExams.filter((e) => e.status === "approved").length;
  const openCount = allExams.filter((e) => e.status === "open").length;
  const awaitingCount = allExams.filter((e) => e.status === "corrected").length;

  return (
    <div className="page-container max-w-5xl">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl lg:text-3xl font-bold text-foreground tracking-tight">
            Disciplinas
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Acompanhe suas avaliações por disciplina
          </p>
        </div>
        <span className="text-[11px] font-medium uppercase tracking-widest text-muted-foreground">
          {subjects.length} disciplina{subjects.length !== 1 ? "s" : ""}
        </span>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-3 gap-4">
        <div className="stat-card">
          <div className="flex items-center justify-between">
            <span className="stat-label">Corrigidas</span>
            <div className="h-8 w-8 rounded-lg bg-success/10 flex items-center justify-center">
              <CheckCircle2 className="h-4 w-4 text-success" />
            </div>
          </div>
          <p className="stat-value mt-2">{correctedCount}</p>
        </div>
        <div className="stat-card">
          <div className="flex items-center justify-between">
            <span className="stat-label">Em Aberto</span>
            <div className="h-8 w-8 rounded-lg bg-primary/10 flex items-center justify-center">
              <Play className="h-4 w-4 text-primary" />
            </div>
          </div>
          <p className="stat-value mt-2">{openCount}</p>
        </div>
        <div className="stat-card">
          <div className="flex items-center justify-between">
            <span className="stat-label">Aguardando</span>
            <div className="h-8 w-8 rounded-lg bg-warning/10 flex items-center justify-center">
              <CircleDashed className="h-4 w-4 text-warning" />
            </div>
          </div>
          <p className="stat-value mt-2">{awaitingCount}</p>
        </div>
      </div>

      {/* Subjects accordion */}
      <div className="space-y-3">
        {subjects.map((subject) => {
          const accent = subjectAccentStyles(subject.name);
          const completedCount = subject.exams.filter(
            (e) => e.status === "approved" || e.status === "corrected"
          ).length;
          const progressPercent =
            subject.exams.length > 0
              ? Math.round((completedCount / subject.exams.length) * 100)
              : 0;
          const isOpen = expandedSubject === subject.name;

          return (
            <div key={subject.id} className="elevated-card overflow-hidden">
              <button
                onClick={() => setExpandedSubject(isOpen ? null : subject.name)}
                className="w-full flex items-center justify-between p-6 text-left hover:bg-muted/30 transition-colors"
              >
                <div className="flex items-center gap-4 min-w-0">
                  <div
                    className="h-11 w-11 rounded-xl border flex items-center justify-center shrink-0"
                    style={{ ...accent.icon, ...accent.ring }}
                  >
                    <BookOpen className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-display text-base font-semibold text-foreground truncate">
                      {subject.name}
                    </h3>
                    <p className="text-[11px] text-muted-foreground truncate mt-0.5">
                      {subject.teacher} · {subject.exams.length} avaliação
                      {subject.exams.length !== 1 ? "(ões)" : ""}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-4 shrink-0 ml-3">
                  <div className="hidden sm:flex items-center gap-2 w-32">
                    <Progress value={progressPercent} className="h-1.5" />
                    <span className="text-[11px] font-medium text-muted-foreground tabular-nums w-8 text-right">
                      {progressPercent}%
                    </span>
                  </div>
                  <ChevronDown
                    className={cn(
                      "h-4 w-4 text-muted-foreground transition-transform duration-200",
                      isOpen && "rotate-180"
                    )}
                  />
                </div>
              </button>

              {isOpen && (
                <div className="border-t border-border bg-muted/20 px-6 py-5 animate-fade-in">
                  {/* Mobile progress */}
                  <div className="flex sm:hidden items-center gap-2 mb-4">
                    <Progress value={progressPercent} className="h-1.5 flex-1" />
                    <span className="text-[11px] font-medium text-muted-foreground tabular-nums">
                      {progressPercent}%
                    </span>
                  </div>

                  {/* Conteúdos da disciplina — radar por tópico (drill-down) */}
                  {(subject.topics?.length ?? 0) >= 3 && (
                    <div className="elevated-card p-5 mb-4">
                      <div className="flex items-center gap-2.5 mb-1">
                        <div
                          className="flex h-8 w-8 items-center justify-center rounded-lg border"
                          style={{ ...accent.icon, ...accent.ring }}
                        >
                          <BarChart3 className="h-4 w-4" />
                        </div>
                        <div>
                          <h4 className="text-sm font-display font-semibold text-foreground leading-tight">
                            Conteúdos da disciplina
                          </h4>
                          <p className="text-[11px] text-muted-foreground">
                            Seu domínio por tópico de {subject.name}
                          </p>
                        </div>
                      </div>
                      <SubjectRadar
                        data={(subject.topics ?? []).map((t) => ({ subject: t.topic, value: t.value }))}
                      />
                    </div>
                  )}

                  {subject.exams.length === 0 ? (
                    <p className="text-sm text-muted-foreground py-6 text-center">
                      Nenhuma avaliação nesta disciplina.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {subject.exams.map((exam) => {
                        const isOpenButClosed =
                          exam.status === "open" && exam.applicationStatus === "closed";
                        const canAnswer =
                          exam.status === "open" && exam.applicationStatus === "open";
                        const isExpanded = expandedExam === exam.id;

                        return (
                          <div key={exam.id}>
                            <button
                              onClick={() =>
                                setExpandedExam(isExpanded ? null : exam.id)
                              }
                              className="w-full flex items-center justify-between gap-3 bg-card border border-border rounded-xl p-4 text-left hover:border-primary/30 transition-colors"
                            >
                              <div className="flex items-center gap-3 min-w-0">
                                <div className="h-9 w-9 rounded-lg bg-muted flex items-center justify-center shrink-0">
                                  <FileText className="h-4 w-4 text-muted-foreground" />
                                </div>
                                <div className="min-w-0">
                                  <p className="text-sm font-medium text-foreground truncate">
                                    {exam.title}
                                  </p>
                                  <p className="text-[11px] text-muted-foreground">
                                    {exam.date}
                                  </p>
                                </div>
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                {isOpenButClosed && (
                                  <span className="hidden sm:inline-flex items-center gap-1 rounded-full bg-destructive/10 text-destructive ring-1 ring-inset ring-destructive/20 px-2 py-0.5 text-[10px] font-semibold">
                                    <Lock className="h-3 w-3" /> Encerrado
                                  </span>
                                )}
                                {exam.score !== null && (
                                  <span
                                    className={cn(
                                      "text-sm font-display font-bold tabular-nums tracking-tight",
                                      exam.score >= 7
                                        ? "text-success"
                                        : exam.score >= 5
                                        ? "text-warning"
                                        : "text-destructive"
                                    )}
                                  >
                                    {exam.score}
                                    <span className="text-muted-foreground/60 font-medium">
                                      /{exam.maxScore}
                                    </span>
                                  </span>
                                )}
                                <ExamStatusBadge status={exam.status as ExamInstanceStatus} />
                              </div>
                            </button>

                            {isExpanded && canAnswer && (
                              <div className="mt-2 animate-fade-in">
                                <button className="w-full flex items-center justify-center gap-2 bg-primary text-primary-foreground rounded-xl py-3 text-sm font-semibold hover:bg-primary/90 transition-colors shadow-sm">
                                  <Play className="h-4 w-4" /> Responder Avaliação
                                </button>
                              </div>
                            )}

                            {isExpanded && isOpenButClosed && (
                              <div className="mt-2 animate-fade-in">
                                <button
                                  disabled
                                  className="w-full flex items-center justify-center gap-2 bg-muted text-muted-foreground rounded-xl py-3 text-sm font-semibold cursor-not-allowed"
                                >
                                  <Lock className="h-4 w-4" /> Prazo Encerrado
                                </button>
                              </div>
                            )}

                            {isExpanded && exam.status === "corrected" && (
                              <div className="mt-2 bg-warning/5 border border-warning/20 rounded-xl p-4 animate-fade-in">
                                <div className="flex items-center gap-2 text-warning">
                                  <Clock className="h-4 w-4" />
                                  <p className="text-sm font-semibold">
                                    Aguardando aprovação do professor
                                  </p>
                                </div>
                                <p className="text-xs text-muted-foreground mt-1.5 leading-relaxed">
                                  Sua avaliação foi corrigida pela IA e está em revisão.
                                  Você verá a nota final assim que o professor aprovar.
                                </p>
                                {exam.score !== null && (
                                  <p className="text-xs text-muted-foreground mt-2 tabular-nums">
                                    Nota preliminar:{" "}
                                    <span className="font-semibold text-foreground">
                                      {exam.score}/{exam.maxScore}
                                    </span>
                                  </p>
                                )}
                              </div>
                            )}

                            {isExpanded && exam.status === "approved" && (
                              <div className="mt-2 elevated-card p-5 space-y-5 animate-fade-in">
                                {exam.finalNote && (
                                  <div>
                                    <div className="flex items-center gap-2 mb-2">
                                      <MessageSquare className="h-3.5 w-3.5 text-primary" />
                                      <p className="text-[11px] font-semibold uppercase tracking-widest text-muted-foreground">
                                        Feedback do Professor
                                      </p>
                                    </div>
                                    <div className="relative bg-muted/40 rounded-xl p-4 pl-8">
                                      <Quote className="absolute left-3 top-3 h-3.5 w-3.5 text-primary/40" />
                                      <p className="text-sm text-foreground leading-relaxed italic">
                                        {exam.finalNote}
                                      </p>
                                    </div>
                                  </div>
                                )}
                                {exam.perQuestion.length > 0 && (
                                  <div>
                                    <p className="text-[11px] font-semibold uppercase tracking-widest text-muted-foreground mb-2">
                                      Detalhes por questão
                                    </p>
                                    <div className="divide-y divide-border/60">
                                      {exam.perQuestion.map((q) => (
                                        <div
                                          key={q.question_number}
                                          className="flex items-start gap-3 py-2.5 text-xs"
                                        >
                                          <span className="font-display font-bold text-muted-foreground w-7 tabular-nums shrink-0">
                                            Q{q.question_number}
                                          </span>
                                          <span
                                            className={cn(
                                              "font-display font-bold tabular-nums shrink-0 w-12",
                                              q.max_score > 0 && q.score / q.max_score >= 0.7
                                                ? "text-success"
                                                : "text-warning"
                                            )}
                                          >
                                            {q.score}/{q.max_score}
                                          </span>
                                          <span className="text-muted-foreground leading-relaxed">
                                            {q.feedback}
                                          </span>
                                        </div>
                                      ))}
                                    </div>
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
