import { useParams, Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { cn, fmtNota } from "@/lib/utils";
import StateWrapper from "@/components/StateWrapper";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import DistributionChart from "@/components/staff/DistributionChart";
import EvolutionChart from "@/components/teacher/EvolutionChart";
import StudentsAttentionTable from "@/components/teacher/StudentsAttentionTable";
import ApprovalDonut from "@/components/teacher/ApprovalDonut";
import TopicErrorsChart from "@/components/teacher/TopicErrorsChart";
import ClassTopicHeatmap from "@/components/teacher/ClassTopicHeatmap";
import ClassStudentsQuickAccess from "@/components/teacher/ClassStudentsQuickAccess";
import {
  useClassInsights, PanelTitle, ErrosPersistentes, Recomendacoes, fmtDataHora,
} from "@/components/teacher/ClassInsights";
import {
  BarChart3, TrendingUp, TrendingDown, AlertTriangle, Sigma, Play, FileText, ChevronRight,
  Grid3x3, Layers, Sparkles, Lightbulb, Loader2, RefreshCw, Users,
} from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { getClassDashboard, getClassStudents, getTeacherClasses } from "@/services/queries";
import { subjectAccentStyles } from "@/lib/subjectColors";
import { isPreviewMock, previewClassTopicMatrix } from "@/data/previewMock";

interface AssignmentRow {
  subject: { id: string; name: string } | null;
  class: { id: string; name: string; year: number | null } | null;
}
interface EnrolledRow {
  student: { id: string; name: string; email: string } | null;
}
interface InstanceRow {
  status: string;
  correction_finals: { total_score: number | null }[] | null;
}

function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
function buckets(xs: number[]) {
  const b = [
    { range: "0–2", count: 0 }, { range: "2–4", count: 0 }, { range: "4–6", count: 0 },
    { range: "6–8", count: 0 }, { range: "8–10", count: 0 },
  ];
  for (const x of xs) b[x < 2 ? 0 : x < 4 ? 1 : x < 6 ? 2 : x < 8 ? 3 : 4].count++;
  return b;
}

export default function ClassDashboard() {
  const { classId } = useParams();
  const { user } = useAuth();
  const demo = isPreviewMock();

  const { data: assignments, isLoading: loadingClass } = useQuery({
    queryKey: ["teacherClasses", user?.id],
    queryFn: () => getTeacherClasses(user!.id),
    enabled: !!user,
  });
  const { data: enrolled, isLoading: loadingStudents } = useQuery({
    queryKey: ["classStudents", classId],
    queryFn: () => getClassStudents(classId!),
    enabled: !!classId,
  });
  const { data: dashboard } = useQuery({
    queryKey: ["classDashboard", classId],
    queryFn: () => getClassDashboard(classId!),
    enabled: !!classId,
  });

  const insights = useClassInsights(classId ?? "", undefined);

  const assignment = ((assignments ?? []) as unknown as AssignmentRow[]).find((a) => a.class?.id === classId);

  // Visão por tema (heatmap aluno×tema + erros por categoria) — demo por ora.
  const topicMatrix = demo ? previewClassTopicMatrix : null;

  // Notas finais por aluno (KPIs, distribuição, donut).
  const instances = (dashboard?.instances ?? []) as unknown as InstanceRow[];
  const totals = useMemo(() => {
    if (topicMatrix) return topicMatrix.students.map((s) => s.total);
    return instances
      .flatMap((i) => i.correction_finals ?? [])
      .map((f) => f.total_score)
      .filter((s): s is number => typeof s === "number");
  }, [topicMatrix, instances]);

  if (loadingClass || loadingStudents) return <StateWrapper loading children={null} />;
  if (!assignment) return <StateWrapper error="Turma não encontrada." children={null} />;

  const className = assignment.class?.name ?? "";
  const classYear = String(assignment.class?.year ?? "");
  const subjectName = assignment.subject?.name ?? "";
  const accent = subjectAccentStyles(subjectName);

  const roster = ((enrolled ?? []) as unknown as EnrolledRow[])
    .map((cs) => ({ id: cs.student?.id ?? "", name: cs.student?.name ?? "" }))
    .filter((s) => s.id);

  // KPIs
  const media = totals.length ? totals.reduce((a, b) => a + b, 0) / totals.length : null;
  const mediana = median(totals);
  const aprovados = totals.filter((s) => s >= 6).length;
  const aprovacao = totals.length ? Math.round((aprovados / totals.length) * 100) : null;

  // Insight consolidado (resumo, recomendações, atenção, persistentes, evolução).
  const selected = insights.selected;
  const insight = selected?.status === "pronto" ? selected.insight_json : null;
  const consInsight = insights.consolidado?.insight_json ?? insight;
  const evolucao = consInsight?.evolucao ?? [];
  const prevMedia = evolucao.length >= 2 ? evolucao[evolucao.length - 2].media : null;
  const delta = media != null && prevMedia != null ? Math.round((media - prevMedia) * 10) / 10 : null;
  const emRisco = consInsight?.alunos_atencao?.length ?? null;

  const rows = insights.rows ?? [];

  return (
    <div className="max-w-6xl mx-auto space-y-6 animate-slide-up pb-4">
      {/* ── Cabeçalho ─────────────────────────────────────────────── */}
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground mb-1">
            <Link to="/teacher/profile" className="hover:text-foreground transition-colors">Turmas</Link>
            <ChevronRight className="h-3 w-3" />
            <span className="text-foreground font-medium">{className}</span>
          </div>
          <h1 className="font-display text-2xl font-bold text-foreground">{className}</h1>
          <div className="flex items-center gap-2 mt-1">
            {subjectName && (
              <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full border" style={accent.badge}>
                {subjectName}
              </span>
            )}
            <span className="text-sm text-muted-foreground">{classYear} · {roster.length} alunos</span>
          </div>
        </div>
        <div className="flex gap-2 flex-shrink-0">
          <Link to="/teacher/exams/create" className="flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:opacity-90 transition-opacity">
            <Play className="h-3.5 w-3.5" /> Criar Avaliação
          </Link>
          <Link to="/teacher/exams/applied" className="flex items-center gap-1.5 rounded-xl border border-input bg-card px-4 py-2 text-sm font-medium text-foreground hover:bg-muted transition-colors">
            <FileText className="h-3.5 w-3.5" /> Avaliações
          </Link>
        </div>
      </div>

      {/* ── Abas Turma × Aluno (chavinha central) ─────────────────── */}
      <Tabs defaultValue="turma" className="space-y-6">
        <div className="flex justify-center">
          <TabsList className="h-10 rounded-xl">
            <TabsTrigger value="turma" className="gap-1.5 rounded-lg px-5">
              <Layers className="h-3.5 w-3.5" /> Turma
            </TabsTrigger>
            <TabsTrigger value="aluno" className="gap-1.5 rounded-lg px-5">
              <Users className="h-3.5 w-3.5" /> Por aluno
            </TabsTrigger>
          </TabsList>
        </div>

        {/* ── Aba Turma ───────────────────────────────────────────── */}
        <TabsContent value="turma" className="space-y-6 mt-0 focus-visible:outline-none">
          {/* Resumo da turma */}
          <div className="elevated-card p-5 border-l-4 border-l-primary">
        <div className="flex items-center justify-between gap-3 mb-2 flex-wrap">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10">
              <Sparkles className="h-4 w-4 text-primary" />
            </div>
            <div>
              <p className="section-heading">Resumo da turma</p>
              <p className="text-[11px] text-muted-foreground">Gerado pela IA a partir dos seus pareceres · {subjectName}</p>
            </div>
            {selected?.parcial && (
              <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-warning/10 text-warning border border-warning/20">Parcial</span>
            )}
          </div>
          {selected && (
            <Button variant="outline" size="sm" onClick={insights.regenerate} disabled={insights.regenerating}>
              {insights.regenerating || selected.status === "gerando"
                ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                : <RefreshCw className="h-3.5 w-3.5 mr-1.5" />}
              Regenerar
            </Button>
          )}
        </div>
        {insights.isLoading ? (
          <div className="space-y-2"><Skeleton className="h-4 w-full" /><Skeleton className="h-4 w-4/5" /></div>
        ) : rows.length === 0 ? (
          <p className="text-sm text-muted-foreground leading-relaxed">
            Os insights nascem dos seus pareceres. Corrija e finalize uma prova desta turma — a IA monta aqui o raio-x dos erros.
          </p>
        ) : selected?.status === "gerando" ? (
          <p className="text-sm text-muted-foreground flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" /> Analisando os pareceres…</p>
        ) : selected?.status === "erro" ? (
          <p className="text-sm text-destructive">{selected.error_message || "A geração falhou."} Clique em Regenerar.</p>
        ) : insight ? (
          <>
            <p className="text-sm text-foreground leading-relaxed">{insight.resumo_executivo}</p>
            <p className="text-[11px] text-muted-foreground mt-2">
              {selected!.source_students_count > 0 && <>{selected!.source_reviews_count} pareceres de {selected!.source_students_count} alunos · </>}
              Gerado em {fmtDataHora(selected!.gerado_em)}
            </p>
          </>
        ) : null}
      </div>

          {/* Indicadores */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <KpiTile icon={BarChart3} color="primary" label="Média da turma" value={fmtNota(media)} delta={delta} deltaLabel="vs. prova anterior" />
            <KpiTile icon={Sigma} color="info" label="Mediana" value={fmtNota(mediana)} hint="metade da turma acima" />
            <KpiTile icon={TrendingUp} color="success" label="Aprovação" value={aprovacao != null ? `${aprovacao}%` : "—"} hint={totals.length ? `${aprovados} de ${totals.length} alunos` : undefined} />
            <KpiTile icon={AlertTriangle} color="destructive" label="Em atenção" value={emRisco != null ? String(emRisco) : "—"} hint={emRisco ? "sinalizados pelos pareceres" : undefined} />
          </div>

          {/* Distribuição + Aprovação */}
          <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
            <Card className="lg:col-span-3">
              <PanelTitle icon={BarChart3} title="Distribuição de notas" subtitle="Quantos alunos em cada faixa" />
              <div className="mt-3"><DistributionChart data={buckets(totals)} /></div>
            </Card>
            <Card className="lg:col-span-2">
              <PanelTitle icon={TrendingUp} title="Aprovação" subtitle="Acima × abaixo da média (6,0)" />
              <div className="mt-4"><ApprovalDonut aprovados={aprovados} total={totals.length} /></div>
            </Card>
          </div>

          {/* Erros por categoria (temas) */}
          <Card>
            <PanelTitle icon={Lightbulb} title="Erros por categoria" subtitle="Temas que mais pedem retomada, do mais frágil ao mais dominado" />
            <div className="mt-4">
              {topicMatrix ? (
                <TopicErrorsChart temas={topicMatrix.temas} />
              ) : (
                <p className="text-sm text-muted-foreground leading-relaxed">
                  O desempenho por tema aparece quando as correções são sincronizadas. Ative o <span className="font-medium text-foreground">Modo demo</span> para ver com dados de exemplo.
                </p>
              )}
            </div>
          </Card>

          {/* Evolução da turma */}
          {evolucao.length >= 2 && (
            <Card>
              <PanelTitle icon={TrendingUp} title="Evolução da turma" subtitle="Média por avaliação ao longo do ano" />
              <div className="mt-3"><EvolutionChart data={evolucao} /></div>
            </Card>
          )}

          {/* Erros persistentes */}
          {insight && <ErrosPersistentes insight={insight} />}

          {/* Recomendações */}
          {insight && insight.recomendacoes.length > 0 && (
            <Card>
              <PanelTitle icon={Lightbulb} title="Recomendações" subtitle="Em ordem de prioridade, com a justificativa da IA" />
              <div className="mt-4"><Recomendacoes insight={insight} /></div>
            </Card>
          )}
        </TabsContent>

        {/* ── Aba Por aluno ───────────────────────────────────────── */}
        <TabsContent value="aluno" className="space-y-6 mt-0 focus-visible:outline-none">
          {/* Alunos (acesso rápido) */}
          <Card>
            <PanelTitle icon={Layers} title="Alunos" subtitle={`${roster.length} matriculados — busque ou clique para abrir o perfil`} />
            <div className="mt-4"><ClassStudentsQuickAccess students={roster} /></div>
          </Card>

          {/* Alunos em atenção */}
          {insight && (
            <Card>
              <PanelTitle icon={AlertTriangle} title="Alunos em atenção" subtitle="Clique no nome para o perfil" />
              <div className="mt-2"><StudentsAttentionTable alunos={insight.alunos_atencao} /></div>
            </Card>
          )}

          {/* Mapa de calor aluno × tema */}
          <Card>
            <PanelTitle icon={Grid3x3} title="Mapa de calor — aluno × tema" subtitle="Quem domina cada tema · colunas do mais frágil ao mais dominado, linhas do maior ao menor desempenho" />
            <div className="mt-4">
              {topicMatrix ? (
                <ClassTopicHeatmap temas={topicMatrix.temas} students={topicMatrix.students} cells={topicMatrix.cells} />
              ) : (
                <p className="text-sm text-muted-foreground leading-relaxed">
                  O mapa de calor por tema acende com as correções sincronizadas (uma linha por aluno, uma coluna por tema, acumulando as provas do ano).
                </p>
              )}
            </div>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}

// ── Peças locais ──────────────────────────────────────────────────────────────
function Card({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn("elevated-card p-5", className)}>{children}</div>;
}

const KPI_COLORS: Record<string, string> = {
  primary: "bg-primary/10 text-primary",
  success: "bg-success/10 text-success",
  destructive: "bg-destructive/10 text-destructive",
  info: "bg-info/10 text-info",
  warning: "bg-warning/10 text-warning",
};

function KpiTile({ icon: Icon, color, label, value, delta, deltaLabel, hint }: {
  icon: React.ElementType; color: string; label: string; value: string;
  delta?: number | null; deltaLabel?: string; hint?: string;
}) {
  const up = delta != null && delta > 0;
  const down = delta != null && delta < 0;
  return (
    <div className="elevated-card p-5">
      <div className="flex items-center justify-between mb-3">
        <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">{label}</p>
        <div className={cn("h-8 w-8 rounded-lg flex items-center justify-center flex-shrink-0", KPI_COLORS[color])}>
          <Icon className="h-4 w-4" />
        </div>
      </div>
      <p className="font-display text-2xl font-bold text-foreground tabular-nums leading-none">{value}</p>
      {delta != null && Math.abs(delta) >= 0.05 ? (
        <p className={cn("text-xs mt-1.5 flex items-center gap-1 font-medium", up ? "text-success" : down ? "text-destructive" : "text-muted-foreground")}>
          {up ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
          {up ? "+" : ""}{fmtNota(delta)} {deltaLabel && <span className="text-muted-foreground font-normal">{deltaLabel}</span>}
        </p>
      ) : hint ? (
        <p className="text-xs mt-1.5 text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  );
}
