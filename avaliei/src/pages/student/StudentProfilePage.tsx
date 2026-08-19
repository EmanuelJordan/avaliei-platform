import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { cn, fmtNota } from "@/lib/utils";
import { useAuth } from "@/contexts/AuthContext";
import { getStudentHome, getStudentEssays } from "@/services/queries";
import { isPreviewMock } from "@/data/previewMock";
import { subjectAccentStyles } from "@/lib/subjectColors";
import StateWrapper from "@/components/StateWrapper";
import SubjectCard from "@/components/student/SubjectCard";
import SubjectRadar from "@/components/student/SubjectRadar";
import StudentEvolutionChart from "@/components/teacher/StudentEvolutionChart";
import {
  Sparkles,
  TrendingUp,
  TrendingDown,
  ClipboardCheck,
  Layers,
  School,
  Radar as RadarIcon,
  LineChart as LineChartIcon,
  Check,
  AlertTriangle,
  PenLine,
  ChevronRight,
} from "lucide-react";

function getInitials(name: string) {
  return (
    name
      .split(" ")
      .filter(Boolean)
      .map((w) => w[0])
      .slice(0, 2)
      .join("")
      .toUpperCase() || "AL"
  );
}

export default function StudentProfilePage() {
  const { user } = useAuth();
  const demo = isPreviewMock();

  const { data, isLoading } = useQuery({
    queryKey: ["studentHome", user?.id, demo],
    queryFn: () => getStudentHome(user!.id),
    enabled: !!user,
  });

  // Redações abertas — a única "pendência" que a home de resultado exibe.
  const { data: essays } = useQuery({
    queryKey: ["studentEssays", user?.id, demo],
    queryFn: () => getStudentEssays(user!.id),
    enabled: !!user,
  });
  const openEssays = ((essays ?? []) as Array<Record<string, unknown>>).filter((e) => {
    const subs = (e.essay_submissions as Array<{ student_id?: string }>) ?? [];
    const mine = subs.find((s) => s.student_id === user?.id);
    const deadline = e.deadline as string | null;
    const expired = deadline ? new Date(deadline) < new Date() : false;
    return !mine && !expired;
  });

  if (isLoading) return <StateWrapper loading children={null} />;
  if (!data) return <StateWrapper error="Não foi possível carregar seu painel." children={null} />;

  const firstName = data.name.split(" ")[0] || "Aluno";
  const up = data.delta != null && data.delta > 0;
  const down = data.delta != null && data.delta < 0;
  const hasDelta = data.delta != null && Math.abs(data.delta) >= 0.05;
  const mediaFmt = fmtNota(data.media);

  const status = up
    ? `Sua média geral é ${mediaFmt} e subiu ${fmtNota(data.delta as number)} desde a última avaliação. Mandou bem! 🎉`
    : down
    ? `Sua média geral é ${mediaFmt}. Bora dar um gás em ${data.piorDisciplina}? Você consegue. 💪`
    : `Sua média geral é ${mediaFmt}. Continue firme no ritmo! ✨`;

  const fortes = data.subjects.filter((s) => s.media >= 8).map((s) => s.name);
  const atencao = data.subjects.filter((s) => s.media < 6.5).map((s) => s.name);

  return (
    <div className="page-container max-w-6xl">
      {/* ── Saudação acolhedora ─────────────────────────────────────── */}
      <section className="elevated-card relative overflow-hidden p-6 lg:p-8">
        <div className="pointer-events-none absolute -right-16 -top-16 h-48 w-48 rounded-full bg-primary/[0.06] blur-3xl" />
        <div className="relative flex flex-col gap-5 sm:flex-row sm:items-center">
          <div className="relative h-16 w-16 shrink-0">
            <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-primary/15 bg-primary/10 font-display text-xl font-bold text-primary">
              {getInitials(data.name)}
            </div>
            <div className="absolute -bottom-1 -right-1 flex h-6 w-6 items-center justify-center rounded-full border border-border bg-card">
              <Sparkles className="h-3 w-3 text-primary" />
            </div>
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="font-display text-2xl font-bold tracking-tight text-foreground lg:text-3xl">
              Olá, {firstName}! <span className="inline-block">👋</span>
            </h2>
            <p className="mt-1.5 max-w-2xl text-sm text-muted-foreground">{status}</p>
            {(data.className || data.schoolName) && (
              <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-1.5">
                  <School className="h-3.5 w-3.5 text-muted-foreground/70" />
                  {[data.className, data.schoolName].filter(Boolean).join(" · ")}
                </span>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* ── Dados rápidos ───────────────────────────────────────────── */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="stat-card">
          <div className="flex items-center justify-between">
            <span className="stat-label">Média geral</span>
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-success/10">
              <TrendingUp className="h-4 w-4 text-success" />
            </div>
          </div>
          <p className="stat-value mt-2">
            {mediaFmt}
            <span className="text-base font-medium text-muted-foreground">/10</span>
          </p>
          {hasDelta ? (
            <p
              className={cn(
                "flex items-center gap-1 text-[11px] font-semibold tabular-nums",
                up ? "text-success" : "text-destructive"
              )}
            >
              {up ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
              {up ? "+" : ""}
              {fmtNota(data.delta as number)} desde a última
            </p>
          ) : (
            <p className="text-[11px] text-muted-foreground">Desempenho acumulado</p>
          )}
        </div>

        <div className="stat-card">
          <div className="flex items-center justify-between">
            <span className="stat-label">Avaliações feitas</span>
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10">
              <ClipboardCheck className="h-4 w-4 text-primary" />
            </div>
          </div>
          <p className="stat-value mt-2">{data.avaliacoesFeitas}</p>
          <p className="text-[11px] text-muted-foreground">Concluídas com nota</p>
        </div>

        <div className="stat-card">
          <div className="flex items-center justify-between">
            <span className="stat-label">Disciplinas</span>
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-info/10">
              <Layers className="h-4 w-4 text-info" />
            </div>
          </div>
          <p className="stat-value mt-2">{data.totalDisciplinas}</p>
          <p className="text-[11px] text-muted-foreground">Matérias no ano</p>
        </div>
      </section>

      {/* ── Minhas disciplinas (cards coloridos) ────────────────────── */}
      <section>
        <div className="mb-4 flex items-end justify-between">
          <div>
            <h3 className="section-heading">Minhas disciplinas</h3>
            <p className="mt-0.5 text-[11px] text-muted-foreground">Toque numa matéria para ver suas avaliações</p>
          </div>
          <Link to="/student/subjects" className="text-[11px] font-medium text-primary hover:underline">
            Ver todas
          </Link>
        </div>
        {data.subjects.length > 0 ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {data.subjects.map((s) => (
              <SubjectCard key={s.id} subject={s} />
            ))}
          </div>
        ) : (
          <div className="elevated-card flex flex-col items-center px-4 py-10 text-center">
            <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-muted">
              <Layers className="h-5 w-5 text-muted-foreground/60" />
            </div>
            <p className="text-sm font-medium text-foreground">Nenhuma disciplina ainda</p>
            <p className="mt-1 max-w-xs text-xs text-muted-foreground">
              Suas matérias aparecem aqui assim que a primeira avaliação for corrigida.
            </p>
          </div>
        )}
      </section>

      {/* ── Perfil por disciplina (radar) + destaques ───────────────── */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-5">
        <div className="elevated-card p-6 lg:col-span-3">
          <PanelHeader icon={RadarIcon} title="Perfil por disciplina" subtitle="Onde você mais se destaca" />
          <div className="mt-2">
            <SubjectRadar data={data.radar} />
          </div>
        </div>

        <div className="elevated-card flex flex-col p-6 lg:col-span-2">
          <PanelHeader icon={Sparkles} title="Seus destaques" subtitle="Leitura rápida do seu perfil" />
          <div className="mt-4 space-y-5">
            {fortes.length > 0 && (
              <div>
                <h4 className="mb-2.5 flex items-center gap-2 text-sm font-semibold text-success">
                  <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-success/10">
                    <Check className="h-3.5 w-3.5" />
                  </span>
                  Você brilha em
                </h4>
                <div className="flex flex-wrap gap-2">
                  {fortes.map((n) => (
                    <SubjectPill key={n} name={n} />
                  ))}
                </div>
              </div>
            )}
            {atencao.length > 0 && (
              <div>
                <h4 className="mb-2.5 flex items-center gap-2 text-sm font-semibold text-warning">
                  <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-warning/10">
                    <AlertTriangle className="h-3.5 w-3.5" />
                  </span>
                  Dá um carinho em
                </h4>
                <div className="flex flex-wrap gap-2">
                  {atencao.map((n) => (
                    <SubjectPill key={n} name={n} />
                  ))}
                </div>
              </div>
            )}
            {fortes.length === 0 && atencao.length === 0 && (
              <p className="text-sm italic text-muted-foreground">
                Complete mais avaliações para revelar seu perfil por disciplina.
              </p>
            )}
          </div>
        </div>
      </section>

      {/* ── Redações abertas (exceção acionável) ────────────────────── */}
      {openEssays.length > 0 && (
        <section className="elevated-card p-6">
          <PanelHeader icon={PenLine} title="Redações abertas" subtitle="Entregas em andamento — a única tarefa que aparece aqui" />
          <div className="mt-4 space-y-2">
            {openEssays.map((e) => {
              const subj = e.subject as { name?: string } | null;
              const deadline = e.deadline as string | null;
              return (
                <Link
                  key={String(e.id)}
                  to="/student/essays"
                  className="flex items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3 transition-colors hover:border-primary/30 hover:bg-muted/40"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10">
                      <PenLine className="h-4 w-4 text-primary" />
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-foreground">{String(e.title ?? "Redação")}</p>
                      <p className="truncate text-[11px] text-muted-foreground">
                        {subj?.name ?? ""}
                        {deadline ? ` · até ${new Date(deadline).toLocaleDateString("pt-BR")}` : ""}
                      </p>
                    </div>
                  </div>
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-semibold text-primary ring-1 ring-inset ring-primary/20">
                    Pendente <ChevronRight className="h-3 w-3" />
                  </span>
                </Link>
              );
            })}
          </div>
        </section>
      )}

      {/* ── Sua evolução ────────────────────────────────────────────── */}
      <section className="elevated-card p-6 lg:p-7">
        <PanelHeader icon={LineChartIcon} title="Sua evolução" subtitle="Média ao longo dos bimestres" />
        <div className="mt-4">
          <StudentEvolutionChart data={data.evolucao} />
        </div>
      </section>
    </div>
  );
}

// ── Peças locais ──────────────────────────────────────────────────────────────
function PanelHeader({ icon: Icon, title, subtitle }: { icon: React.ElementType; title: string; subtitle?: string }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <div>
        <h3 className="section-heading">{title}</h3>
        {subtitle && <p className="mt-0.5 text-[11px] text-muted-foreground">{subtitle}</p>}
      </div>
      <div className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-primary/15 bg-primary/10 sm:flex">
        <Icon className="h-4 w-4 text-primary" />
      </div>
    </div>
  );
}

function SubjectPill({ name }: { name: string }) {
  const accent = subjectAccentStyles(name);
  return (
    <span
      className="inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-semibold"
      style={accent.badge}
    >
      {name}
    </span>
  );
}
