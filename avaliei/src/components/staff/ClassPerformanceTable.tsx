import { fmtNota } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";
import { IconTile, toneColor, type DuoTone } from "@/components/staff/DuoIcon";

export type ClassPerformanceRow = {
  id: string;
  name: string;
  year?: string | number | null;
  grade_level?: string | null;
  avg: number | null;
  totalExams: number;
  belowMinPct: number;
  status: "alerta" | "ok" | "sem dados";
};

interface ClassPerformanceTableProps {
  rows: ClassPerformanceRow[];
  loading?: boolean;
}

const STATUS: Record<ClassPerformanceRow["status"], { tone: DuoTone; label: string }> = {
  alerta: { tone: "destructive", label: "Alerta" },
  ok: { tone: "success", label: "Estável" },
  "sem dados": { tone: "neutral", label: "Sem dados" },
};

/**
 * Desempenho por turma em fileiras "chunky" (não planilha): cada turma é um
 * objeto com icon-tile colorido por saúde, barra grossa de acertos, nota grande
 * e um chip de status preenchido.
 */
export default function ClassPerformanceTable({ rows, loading }: ClassPerformanceTableProps) {
  if (loading) {
    return (
      <div className="space-y-2.5">
        {[1, 2, 3, 4].map((i) => (
          <Skeleton key={i} className="h-16 w-full rounded-2xl" />
        ))}
      </div>
    );
  }

  if (!rows?.length) {
    return (
      <p className="text-sm text-muted-foreground py-8 text-center font-medium">
        Nenhuma turma com avaliações no período.
      </p>
    );
  }

  return (
    <ul className="space-y-2.5">
      {rows.map((row) => {
        const cfg = STATUS[row.status];
        const color = toneColor(cfg.tone);
        const healthPct = Math.max(0, Math.min(100, 100 - row.belowMinPct));
        const noData = row.status === "sem dados";
        return (
          <li
            key={row.id}
            className="duo-row duo-row-hover flex items-center gap-3 p-2.5 sm:p-3"
          >
            <IconTile glyph="book" tone={cfg.tone} size={42} />

            <div className="flex-1 min-w-0">
              <div className="flex items-baseline gap-2">
                <span className="font-display text-[15px] font-extrabold text-foreground truncate">
                  {row.name}
                </span>
                <span className="text-xs font-semibold text-muted-foreground shrink-0 hidden sm:inline">
                  {row.grade_level ?? "—"}
                </span>
              </div>
              {noData ? (
                <p className="text-xs font-medium text-muted-foreground mt-1.5">sem avaliações ainda</p>
              ) : (
                <div className="flex items-center gap-2 mt-1.5 max-w-[240px]">
                  <div className="duo-bar-track flex-1">
                    <div className="duo-bar-fill" style={{ width: `${healthPct}%`, backgroundColor: color }} />
                  </div>
                  <span className="text-[11px] font-bold tabular-nums text-muted-foreground w-8 text-right">
                    {healthPct}%
                  </span>
                </div>
              )}
            </div>

            <div className="text-right shrink-0">
              <div className="font-display text-xl font-extrabold tabular-nums leading-none" style={{ color }}>
                {fmtNota(row.avg)}
              </div>
              <div className="text-[10px] font-semibold text-muted-foreground mt-1 tabular-nums">
                {row.totalExams} aval.
              </div>
            </div>

            <span
              className="duo-chip shrink-0 hidden md:inline-flex"
              style={{ backgroundColor: color }}
            >
              {cfg.label}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
