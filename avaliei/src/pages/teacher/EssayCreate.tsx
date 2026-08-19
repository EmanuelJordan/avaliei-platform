import { useState, useEffect } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { getTeacherClasses, createEssayTemplate, getTeacherCorrectionCriteria, updateTeacherCorrectionCriteria } from "@/services/queries";
import {
  PenLine,
  Save,
  Send,
  Loader2,
  CalendarDays,
  GraduationCap,
  BookOpen,
  Type,
  Hash,
  Clock,
  CheckCircle2,
  Sparkles,
  Brain,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

export default function EssayCreate() {
  const { user } = useAuth();

  // Form state
  const [title, setTitle] = useState("");
  const [theme, setTheme] = useState("");
  const [classId, setClassId] = useState("");
  const [subjectId, setSubjectId] = useState("");
  const [maxGrade, setMaxGrade] = useState("1000");
  const [deadline, setDeadline] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  // Auto-dismiss saved overlay after 3 seconds
  useEffect(() => {
    if (!saved) return;
    const timer = setTimeout(() => setSaved(false), 3000);
    return () => clearTimeout(timer);
  }, [saved]);

  // Correction criteria state
  const [criteria, setCriteria] = useState("");
  const [criteriaLoaded, setCriteriaLoaded] = useState(false);
  const [savingCriteria, setSavingCriteria] = useState(false);

  // Data
  const [classes, setClasses] = useState<any[]>([]);
  const [loadingClasses, setLoadingClasses] = useState(true);

  useEffect(() => {
    if (!user) return;
    getTeacherClasses(user.id)
      .then((data) => {
        setClasses(data ?? []);
        setLoadingClasses(false);
      })
      .catch(() => setLoadingClasses(false));

    getTeacherCorrectionCriteria(user.id)
      .then((c) => {
        setCriteria(c);
        setCriteriaLoaded(true);
      })
      .catch(() => setCriteriaLoaded(true));
  }, [user]);

  async function handleSaveCriteria() {
    if (!user) return;
    setSavingCriteria(true);
    try {
      await updateTeacherCorrectionCriteria(user.id, criteria);
      toast.success("Critério de correção salvo!");
    } catch {
      toast.error("Erro ao salvar critério.");
    } finally {
      setSavingCriteria(false);
    }
  }

  const handleClassChange = (value: string) => {
    setClassId(value);
    const assignment = classes.find((a) => a.class?.id === value);
    setSubjectId(assignment?.subject?.id ?? "");
    setErrors((p) => {
      const n = { ...p };
      delete n.classId;
      return n;
    });
  };

  const validate = () => {
    const e: Record<string, string> = {};
    if (!title.trim()) e.title = "Título é obrigatório";
    if (!theme.trim()) e.theme = "Tema é obrigatório";
    if (!classId) e.classId = "Selecione uma turma";
    const grade = parseFloat(maxGrade);
    if (isNaN(grade) || grade <= 0) e.maxGrade = "Nota máxima inválida";
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const handleSubmit = async (status: "draft" | "published") => {
    if (!validate() || !user) return;

    setSaving(true);
    try {
      await createEssayTemplate({
        teacher_id: user.id,
        class_id: classId,
        subject_id: subjectId,
        title: title.trim(),
        theme: theme.trim(),
        instructions: undefined,
        max_grade: parseFloat(maxGrade),
        deadline: deadline || undefined,
        status,
      });

      setSaved(true);
      toast.success(
        status === "published"
          ? "Redação publicada com sucesso!"
          : "Rascunho salvo com sucesso!"
      );

      // Reset form after overlay dismisses
      setTimeout(() => {
        setTitle("");
        setTheme("");
        setInstructions("");
        setClassId("");
        setSubjectId("");
        setMaxGrade("1000");
        setDeadline("");
      }, 3000);
    } catch (err: any) {
      toast.error(err.message ?? "Erro ao salvar redação");
    } finally {
      setSaving(false);
    }
  };

  const selectedClass = classes.find((a) => a.class?.id === classId);

  return (
    <div className="page-container max-w-4xl">
      {/* Hero header */}
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-sidebar via-sidebar/90 to-primary/30 p-8 lg:p-10">
        <div className="absolute top-0 right-0 w-64 h-64 bg-primary/10 rounded-full blur-3xl -translate-y-1/2 translate-x-1/3" />
        <div className="absolute bottom-0 left-0 w-48 h-48 bg-primary/5 rounded-full blur-2xl translate-y-1/2 -translate-x-1/4" />
        <div className="relative flex items-start gap-5">
          <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-primary/20 backdrop-blur-sm border border-primary/10">
            <PenLine className="h-7 w-7 text-primary" />
          </div>
          <div>
            <h1 className="font-display text-2xl font-bold text-white tracking-tight">
              Criar Redação
            </h1>
            <p className="mt-1.5 text-sm text-white/50 max-w-md leading-relaxed">
              Defina o tema, as instruções e os critérios para a redação dos seus
              alunos. Publique quando estiver pronto.
            </p>
          </div>
        </div>
      </div>

      {/* Success overlay */}
      {saved && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 backdrop-blur-sm animate-fade-in pointer-events-none">
          <div className="elevated-card p-10 flex flex-col items-center gap-4 animate-slide-up">
            <div className="h-16 w-16 rounded-full bg-green-500/10 flex items-center justify-center">
              <CheckCircle2 className="h-8 w-8 text-green-500" />
            </div>
            <p className="font-display text-lg font-semibold text-foreground">
              Redação salva!
            </p>
          </div>
        </div>
      )}

      {/* Form */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Main column */}
        <div className="lg:col-span-2 space-y-5">
          {/* Title */}
          <div className="elevated-card p-6 space-y-4">
            <div className="flex items-center gap-2.5 text-sm font-semibold text-foreground">
              <div className="h-7 w-7 rounded-lg bg-primary/10 flex items-center justify-center">
                <Type className="h-3.5 w-3.5 text-primary" />
              </div>
              Informações Principais
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                Título da Redação
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value);
                  setErrors((p) => {
                    const n = { ...p };
                    delete n.title;
                    return n;
                  });
                }}
                placeholder="Ex: A importância da leitura na formação do cidadão"
                className={cn(
                  "w-full rounded-xl border bg-background px-4 py-3 text-sm text-foreground placeholder:text-muted-foreground/50 outline-none transition-all duration-200 focus:ring-2 focus:ring-primary/20 focus:border-primary/40",
                  errors.title && "border-destructive focus:ring-destructive/20"
                )}
              />
              {errors.title && (
                <p className="text-xs text-destructive">{errors.title}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                Tema
              </label>
              <input
                type="text"
                value={theme}
                onChange={(e) => {
                  setTheme(e.target.value);
                  setErrors((p) => {
                    const n = { ...p };
                    delete n.theme;
                    return n;
                  });
                }}
                placeholder="Ex: Sustentabilidade e meio ambiente"
                className={cn(
                  "w-full rounded-xl border bg-background px-4 py-3 text-sm text-foreground placeholder:text-muted-foreground/50 outline-none transition-all duration-200 focus:ring-2 focus:ring-primary/20 focus:border-primary/40",
                  errors.theme && "border-destructive focus:ring-destructive/20"
                )}
              />
              {errors.theme && (
                <p className="text-xs text-destructive">{errors.theme}</p>
              )}
            </div>
          </div>

          {/* AI Correction Criteria */}
          <div className="elevated-card p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5 text-sm font-semibold text-foreground">
                <div className="h-7 w-7 rounded-lg bg-primary/10 flex items-center justify-center">
                  <Brain className="h-3.5 w-3.5 text-primary" />
                </div>
                Critério de Correção da IA
              </div>
              <button
                onClick={handleSaveCriteria}
                disabled={savingCriteria || !criteriaLoaded}
                className="flex items-center gap-1.5 rounded-lg bg-primary/10 px-3 py-1.5 text-xs font-semibold text-primary hover:bg-primary/20 transition-colors disabled:opacity-50"
              >
                {savingCriteria ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <Save className="h-3 w-3" />
                )}
                Salvar Critério
              </button>
            </div>

            <textarea
              value={criteria}
              onChange={(e) => setCriteria(e.target.value)}
              disabled={!criteriaLoaded}
              rows={12}
              placeholder="Carregando..."
              className="w-full resize-y rounded-xl border border-border bg-background px-4 py-3 text-sm text-foreground placeholder:text-muted-foreground/50 outline-none transition-all duration-200 focus:ring-2 focus:ring-primary/20 focus:border-primary/40 disabled:opacity-50 font-mono leading-relaxed"
            />
            <p className="text-xs text-muted-foreground">
              Este texto instrui a IA sobre como avaliar as redações dos seus alunos. Edite conforme seus critérios e clique em "Salvar Critério". Será usado em todas as suas correções.
            </p>
          </div>
        </div>

        {/* Sidebar column */}
        <div className="space-y-5">
          {/* Class selector */}
          <div className="elevated-card p-6 space-y-4">
            <div className="flex items-center gap-2.5 text-sm font-semibold text-foreground">
              <div className="h-7 w-7 rounded-lg bg-violet-500/10 flex items-center justify-center">
                <GraduationCap className="h-3.5 w-3.5 text-violet-500" />
              </div>
              Turma
            </div>

            {loadingClasses ? (
              <div className="flex items-center justify-center py-6">
                <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
              </div>
            ) : classes.length === 0 ? (
              <p className="text-xs text-muted-foreground text-center py-4">
                Nenhuma turma encontrada
              </p>
            ) : (
              <div className="space-y-1.5">
                <select
                  value={classId}
                  onChange={(e) => handleClassChange(e.target.value)}
                  className={cn(
                    "w-full rounded-xl border bg-background px-4 py-3 text-sm text-foreground outline-none transition-all duration-200 focus:ring-2 focus:ring-primary/20 focus:border-primary/40 appearance-none cursor-pointer",
                    errors.classId &&
                      "border-destructive focus:ring-destructive/20",
                    !classId && "text-muted-foreground/50"
                  )}
                >
                  <option value="">Selecione a turma...</option>
                  {classes.map((a) => (
                    <option key={a.class?.id} value={a.class?.id}>
                      {a.class?.name} — {a.subject?.name}
                    </option>
                  ))}
                </select>
                {errors.classId && (
                  <p className="text-xs text-destructive">{errors.classId}</p>
                )}
              </div>
            )}

            {selectedClass && (
              <div className="rounded-lg bg-primary/5 border border-primary/10 px-3 py-2.5 space-y-1">
                <div className="flex items-center gap-2 text-xs text-foreground font-medium">
                  <BookOpen className="h-3.5 w-3.5 text-primary" />
                  {selectedClass.subject?.name}
                </div>
                <p className="text-[11px] text-muted-foreground">
                  {selectedClass.class?.name} · {selectedClass.class?.year}
                  {selectedClass.class?.grade_level &&
                    ` · ${selectedClass.class.grade_level}`}
                </p>
              </div>
            )}
          </div>

          {/* Grade & Deadline */}
          <div className="elevated-card p-6 space-y-4">
            <div className="flex items-center gap-2.5 text-sm font-semibold text-foreground">
              <div className="h-7 w-7 rounded-lg bg-emerald-500/10 flex items-center justify-center">
                <Hash className="h-3.5 w-3.5 text-emerald-500" />
              </div>
              Critérios
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                Nota Máxima
              </label>
              <input
                type="number"
                min="1"
                max="10000"
                step="0.5"
                value={maxGrade}
                onChange={(e) => {
                  setMaxGrade(e.target.value);
                  setErrors((p) => {
                    const n = { ...p };
                    delete n.maxGrade;
                    return n;
                  });
                }}
                className={cn(
                  "w-full rounded-xl border bg-background px-4 py-3 text-sm text-foreground outline-none transition-all duration-200 focus:ring-2 focus:ring-primary/20 focus:border-primary/40 tabular-nums",
                  errors.maxGrade &&
                    "border-destructive focus:ring-destructive/20"
                )}
              />
              {errors.maxGrade && (
                <p className="text-xs text-destructive">{errors.maxGrade}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide flex items-center gap-1.5">
                <CalendarDays className="h-3 w-3" />
                Prazo de Entrega
              </label>
              <input
                type="datetime-local"
                value={deadline}
                onChange={(e) => setDeadline(e.target.value)}
                className="w-full rounded-xl border bg-background px-4 py-3 text-sm text-foreground outline-none transition-all duration-200 focus:ring-2 focus:ring-primary/20 focus:border-primary/40"
              />
              {deadline && (
                <p className="text-[11px] text-muted-foreground flex items-center gap-1">
                  <Clock className="h-3 w-3" />
                  {new Date(deadline).toLocaleDateString("pt-BR", {
                    weekday: "long",
                    day: "numeric",
                    month: "long",
                    year: "numeric",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </p>
              )}
            </div>
          </div>

          {/* Actions */}
          <div className="elevated-card p-6 space-y-3">
            <div className="flex items-center gap-2.5 text-sm font-semibold text-foreground mb-1">
              <div className="h-7 w-7 rounded-lg bg-sky-500/10 flex items-center justify-center">
                <Sparkles className="h-3.5 w-3.5 text-sky-500" />
              </div>
              Ações
            </div>

            <button
              onClick={() => handleSubmit("published")}
              disabled={saving}
              className="w-full flex items-center justify-center gap-2.5 rounded-xl bg-primary px-4 py-3 text-sm font-semibold text-primary-foreground shadow-sm hover:bg-primary/90 active:scale-[0.98] transition-all duration-150 disabled:opacity-50 disabled:pointer-events-none"
            >
              {saving ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Send className="h-4 w-4" />
              )}
              Publicar Redação
            </button>

            <button
              onClick={() => handleSubmit("draft")}
              disabled={saving}
              className="w-full flex items-center justify-center gap-2.5 rounded-xl border border-border bg-card px-4 py-3 text-sm font-medium text-foreground hover:bg-muted active:scale-[0.98] transition-all duration-150 disabled:opacity-50 disabled:pointer-events-none"
            >
              <Save className="h-4 w-4" />
              Salvar Rascunho
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
