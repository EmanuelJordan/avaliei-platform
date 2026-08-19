import { cn } from "@/lib/utils";
import { AlertTriangle, Users, Clock, TrendingUp, TrendingDown } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";

interface HeroMetricProps {
  score: string;
  totalClasses: number;
  totalStudents: number;
  totalExams: number;
  classesInAlert: number;
  studentsAtRisk: number;
  pendingCount: number;
  /** Variação da média vs. o período anterior (↑/↓ ao lado do número). */
  delta?: number | null;
  loading?: boolean;
}

/**
 * Seção 00 — hero editorial com o Índice de Saúde Acadêmica da escola.
 * Assimetria 8/4: número gigante à esquerda + 3 mini-chips à direita.
 * O número aterrissa com fade-up + scale (staff-hero-number).
 */
export default function HeroMetric({
  score,
  totalClasses,
  totalStudents,
  totalExams,
  classesInAlert,
  studentsAtRisk,
  pendingCount,
  delta,
  loading,
}: HeroMetricProps) {
  if (loading) {
    return (
      <div className="border-t-2 border-foreground/15 pt-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          <div className="lg:col-span-8 space-y-4">
            <Skeleton className="h-3 w-56" />
            <Skeleton className="h-24 w-48" />
            <Skeleton className="h-4 w-72" />
          </div>
          <div className="lg:col-span-4 space-y-3">
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
          </div>
        </div>
      </div>
    );
  }

  const isEmpty = score === "—" || score === "0.0";

  return (
    <div className="border-t-2 border-foreground/15 pt-8">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12">
        {/* Hero — número grande */}
        <div className="lg:col-span-8">
          <p className="staff-editorial-eyebrow">
            <span className="text-foreground/70">00</span>
            <span className="mx-2 text-muted-foreground/40">—</span>
            <span>ÍNDICE DE SAÚDE ACADÊMICA</span>
          </p>
          <div className="mt-4 flex items-baseline gap-3">
            {isEmpty ? (
              <span className="font-display text-4xl font-bold text-muted-foreground">—</span>
            ) : (
              <span className="staff-hero-number font-display text-6xl md:text-7xl font-bold tracking-tight text-foreground tabular-nums leading-none">
                {score}
              </span>
            )}
            {!isEmpty && (
              <span className="font-display text-2xl md:text-3xl font-semibold text-muted-foreground/60 tabular-nums">
                / 10
              </span>
            )}
            {!isEmpty && delta != null && delta !== 0 && <DeltaBadge delta={delta} />}
          </div>
          <p className="mt-5 staff-kicker not-italic text-muted-foreground">
            <span className="tabular-nums font-sans font-medium text-foreground/80">{totalClasses}</span> turmas
            <span className="mx-2 text-muted-foreground/40">·</span>
            <span className="tabular-nums font-sans font-medium text-foreground/80">{totalStudents}</span> alunos
            <span className="mx-2 text-muted-foreground/40">·</span>
            <span className="tabular-nums font-sans font-medium text-foreground/80">{totalExams}</span> avaliações
          </p>
        </div>

        {/* Mini chips empilhados à direita */}
        <div className="lg:col-span-4 space-y-3">
          <HeroChip
            label="Turmas em alerta"
            value={classesInAlert}
            icon={<AlertTriangle className="h-3.5 w-3.5" />}
            tone={classesInAlert > 0 ? "destructive" : "neutral"}
          />
          <HeroChip
            label="Alunos em risco"
            value={studentsAtRisk}
            icon={<Users className="h-3.5 w-3.5" />}
            tone={studentsAtRisk > 0 ? "warning" : "neutral"}
          />
          <HeroChip
            label="Pendências"
            value={pendingCount}
            icon={<Clock className="h-3.5 w-3.5" />}
            tone={pendingCount > 5 ? "warning" : "neutral"}
          />
        </div>
      </div>
    </div>
  );
}

function DeltaBadge({ delta }: { delta: number }) {
  const up = delta > 0;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-semibold tabular-nums self-center",
        up ? "bg-success/10 text-success" : "bg-destructive/10 text-destructive",
      )}
      title="Variação vs. o período anterior"
    >
      {up ? <TrendingUp className="h-3.5 w-3.5" /> : <TrendingDown className="h-3.5 w-3.5" />}
      {up ? "+" : ""}{delta.toFixed(1)}
    </span>
  );
}

interface HeroChipProps {
  label: string;
  value: number;
  icon: React.ReactNode;
  tone: "destructive" | "warning" | "neutral";
}

function HeroChip({ label, value, icon, tone }: HeroChipProps) {
  const toneClass = cn(
    "border-l-2 pl-4 py-2.5 flex items-center justify-between gap-3 transition-colors duration-200",
    tone === "destructive" && "border-l-destructive",
    tone === "warning" && "border-l-warning",
    tone === "neutral" && "border-l-foreground/20"
  );
  const valueToneClass = cn(
    "font-display text-2xl font-bold tabular-nums leading-none",
    tone === "destructive" && "text-destructive",
    tone === "warning" && "text-warning",
    tone === "neutral" && "text-foreground"
  );
  return (
    <div className={toneClass}>
      <div className="flex items-center gap-2 text-muted-foreground min-w-0">
        <span className="shrink-0 text-muted-foreground/60">{icon}</span>
        <span className="text-[10px] uppercase tracking-[0.14em] font-semibold truncate">{label}</span>
      </div>
      <span className={valueToneClass}>{value}</span>
    </div>
  );
}
