import { useParams, Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { cn, fmtNota } from "@/lib/utils";
import StateWrapper from "@/components/StateWrapper";
import StudentSkillRadar from "@/components/teacher/StudentSkillRadar";
import StudentEvolutionChart from "@/components/teacher/StudentEvolutionChart";
import StudentPerformanceStrip from "@/components/teacher/StudentPerformanceStrip";
import { getStudentDashboard } from "@/services/queries";
import { isPreviewMock } from "@/data/previewMock";
import {
  Check, AlertTriangle, TrendingUp, TrendingDown, FileText, Mail, Award,
  Radar as RadarIcon, LineChart as LineChartIcon, ChevronRight, ClipboardList,
} from "lucide-react";

export default function StudentDashboard() {
  const { studentId } = useParams();
  const [manualNote, setManualNote] = useState("");
  const demo = isPreviewMock();

  const { data, isLoading } = useQuery({
    queryKey: ["studentDashboard", studentId, demo],
    queryFn: () => getStudentDashboard(studentId!),
    enabled: !!studentId,
  });

  if (isLoading) return <StateWrapper loading children={null} />;
  if (!data) return <StateWrapper error="Aluno não encontrado." children={null} />;

  const initials = data.name.split(" ").map((n) => n[0]).slice(0, 2).join("").toUpperCase();
  const up = data.delta != null && data.delta > 0;
  const down = data.delta != null && data.delta < 0;
  const hasExams = data.exams.length > 0;

  return (
    <div className="max-w-6xl mx-auto space-y-6 animate-slide-up pb-4">
      {/* ── Cabeçalho do perfil ───────────────────────────────────── */}
      <div>
        {data.className && (
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground mb-2">
            <Link to="/teacher/profile" className="hover:text-foreground transition-colors">Turmas</Link>
            <ChevronRight className="h-3 w-3" />
            <span>{data.className}</span>
            <ChevronRight className="h-3 w-3" />
            <span className="text-foreground font-medium">{data.name}</span>
          </div>
        )}
        <div className="elevated-card p-6">
          <div className="flex flex-col lg:flex-row items-start lg:items-center gap-5">
            <div className="h-16 w-16 rounded-2xl bg-primary/10 border-2 border-primary/20 flex items-center justify-center text-xl font-bold font-display text-primary flex-shrink-0">
              {initials}
            </div>
            <div className="flex-1 min-w-0">
              <h1 className="font-display text-xl font-bold text-foreground">{data.name}</h1>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground mt-1">
                {data.email && <span className="flex items-center gap-1.5"><Mail className="h-3.5 w-3.5" />{data.email}</span>}
                {data.subjectName && <span>{data.subjectName}{data.className ? ` · ${data.className}` : ""}</span>}
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-6 gap-y-3 flex-shrink-0">
              <Stat label="Média" value={fmtNota(data.media)}
                foot={data.delta != null && Math.abs(data.delta) >= 0.05 ? (
                  <span className={cn("flex items-center gap-0.5 justify-center", up ? "text-success" : down ? "text-destructive" : "text-muted-foreground")}>
                    {up ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
                    {up ? "+" : ""}{fmtNota(data.delta)}
                  </span>
                ) : undefined}
              />
              {data.rankingTotal > 0 && <Stat label="Posição" value={`${data.rankingPos}º`} foot={<span className="text-muted-foreground">de {data.rankingTotal}</span>} />}
              <Stat label="Entregues" value={String(data.entregues)} />
              <Stat label="Pendentes" value={String(data.pendentes)} accent={data.pendentes > 0 ? "warning" : undefined} />
            </div>
          </div>
        </div>
      </div>

      {/* ── Perfil por tópico + Evolução ──────────────────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <Card>
          <PanelTitle icon={RadarIcon} title="Perfil por tópico" subtitle={data.mediaTurma > 0 ? "Aluno × média da turma" : "Domínio por área"} />
          <div className="mt-2">
            <StudentSkillRadar data={data.skills} showTurma={data.mediaTurma > 0} />
          </div>
        </Card>
        <Card>
          <PanelTitle icon={LineChartIcon} title="Evolução" subtitle="Nota do aluno ao longo das avaliações" />
          <div className="mt-2">
            <StudentEvolutionChart data={data.evolucao} />
          </div>
        </Card>
      </div>

      {/* ── Última prova por questão ──────────────────────────────── */}
      {data.questoes.length > 0 && (
        <Card>
          <PanelTitle icon={ClipboardList} title="Última prova · por questão" subtitle="Nota do aluno em cada questão" />
          <div className="mt-4">
            <StudentPerformanceStrip questoes={data.questoes} />
          </div>
        </Card>
      )}

      {/* ── Pontos fortes + Necessidades ──────────────────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <Card>
          <h4 className="flex items-center gap-2 text-sm font-semibold text-success mb-3">
            <span className="h-6 w-6 rounded-lg bg-success/10 flex items-center justify-center"><Check className="h-3.5 w-3.5" /></span>
            Pontos fortes
          </h4>
          <BulletList items={data.pontosFortes} color="success" empty="Sem destaques nesta avaliação." />
        </Card>
        <Card>
          <h4 className="flex items-center gap-2 text-sm font-semibold text-destructive mb-3">
            <span className="h-6 w-6 rounded-lg bg-destructive/10 flex items-center justify-center"><AlertTriangle className="h-3.5 w-3.5" /></span>
            Precisa de atenção
          </h4>
          <BulletList items={data.necessidades} color="destructive" empty="Nenhuma necessidade crítica sinalizada." />
        </Card>
      </div>

      {/* ── Histórico de avaliações ───────────────────────────────── */}
      {hasExams && (
        <Card>
          <PanelTitle icon={FileText} title="Histórico de avaliações" subtitle={`${data.exams.length} ${data.exams.length === 1 ? "avaliação" : "avaliações"}`} />
          <div className="divide-y divide-border mt-3">
            {data.exams.map((exam) => (
              <div key={exam.id} className="flex items-center justify-between py-3 first:pt-0 last:pb-0 gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="h-8 w-8 rounded-lg bg-muted flex items-center justify-center flex-shrink-0">
                    <FileText className="h-4 w-4 text-muted-foreground" />
                  </div>
                  <p className="text-sm font-medium text-foreground truncate">{exam.title}</p>
                </div>
                <ExamNota nota={exam.nota} max={exam.max} status={exam.status} />
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* ── Observação do professor ───────────────────────────────── */}
      <Card>
        <PanelTitle icon={Award} title="Observação do professor" subtitle="Registro pessoal sobre o aluno" />
        <textarea
          value={manualNote}
          onChange={(e) => setManualNote(e.target.value)}
          className="w-full rounded-xl border border-input bg-background px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring min-h-[80px] resize-none mt-3 mb-3"
          placeholder="Escreva uma observação sobre este aluno..."
        />
        <button
          className="rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:opacity-90 transition-opacity disabled:opacity-50"
          disabled={demo}
          title={demo ? "Desativado no modo demonstração" : undefined}
        >
          Salvar observação
        </button>
        {demo && <span className="ml-3 text-xs text-muted-foreground">Modo demonstração — não salva.</span>}
      </Card>
    </div>
  );
}

// ── Peças locais ──────────────────────────────────────────────────────────────
function Card({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn("elevated-card p-5", className)}>{children}</div>;
}

function PanelTitle({ icon: Icon, title, subtitle }: { icon: React.ElementType; title: string; subtitle?: string }) {
  return (
    <div className="flex items-center gap-2.5">
      <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-muted flex-shrink-0">
        <Icon className="h-4 w-4 text-muted-foreground" />
      </div>
      <div>
        <h4 className="text-sm font-display font-semibold text-foreground leading-tight">{title}</h4>
        {subtitle && <p className="text-[11px] text-muted-foreground">{subtitle}</p>}
      </div>
    </div>
  );
}

function Stat({ label, value, foot, accent }: { label: string; value: string; foot?: React.ReactNode; accent?: "warning" }) {
  return (
    <div className="text-center min-w-[54px]">
      <p className={cn("font-display text-2xl font-bold tabular-nums leading-none", accent === "warning" ? "text-warning" : "text-foreground")}>{value}</p>
      <p className="text-[10px] text-muted-foreground uppercase tracking-wide font-medium mt-1">{label}</p>
      {foot && <p className="text-[11px] font-semibold tabular-nums mt-0.5">{foot}</p>}
    </div>
  );
}

function BulletList({ items, color, empty }: { items: string[]; color: "success" | "destructive"; empty: string }) {
  if (items.length === 0) return <p className="text-sm text-muted-foreground italic">{empty}</p>;
  return (
    <ul className="space-y-2">
      {items.map((t, i) => (
        <li key={i} className="flex items-start gap-2.5 text-sm text-foreground">
          <span className={cn("mt-2 h-1.5 w-1.5 rounded-full flex-shrink-0", color === "success" ? "bg-success" : "bg-destructive")} />
          {t}
        </li>
      ))}
    </ul>
  );
}

function ExamNota({ nota, max, status }: { nota: number | null; max: number; status: string }) {
  if (nota == null) {
    return (
      <span className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-warning/10 text-warning border border-warning/20 flex-shrink-0">
        {status === "em_correcao" || status === "submitted" || status === "corrected" ? "Em correção" : "Pendente"}
      </span>
    );
  }
  const pct = max > 0 ? nota / max : 0;
  const cls = pct >= 0.7 ? "text-success" : pct >= 0.5 ? "text-warning" : "text-destructive";
  return (
    <span className={cn("font-display text-base font-bold tabular-nums flex-shrink-0", cls)}>
      {fmtNota(nota)}<span className="text-xs font-medium text-muted-foreground">/{max}</span>
    </span>
  );
}
