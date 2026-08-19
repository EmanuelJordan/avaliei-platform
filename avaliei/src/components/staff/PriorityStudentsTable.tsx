import { cn } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";
import { ArrowDown } from "lucide-react";

export type PriorityStudentRow = {
  id: string;
  name: string;
  className: string;
  avg: string; // já formatado (uma casa decimal)
  classId?: string;
};

interface PriorityStudentsTableProps {
  rows: PriorityStudentRow[];
  loading?: boolean;
  limit: number;
  expanded: boolean;
  onToggleExpand: () => void;
}

/**
 * Tabela editorial de alunos prioritários. Coluna "Ação" foi removida em
 * favor de uma coluna "Tendência" (↓ crítico / ↓ atenção) que adiciona
 * informação real em vez de um botão desabilitado.
 */
export default function PriorityStudentsTable({
  rows,
  loading,
  limit,
  expanded,
  onToggleExpand,
}: PriorityStudentsTableProps) {
  if (loading) {
    return (
      <div className="space-y-2">
        {[1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-10 w-full" />
        ))}
      </div>
    );
  }

  if (!rows?.length) {
    return (
      <p className="text-sm text-muted-foreground py-8 text-center italic">
        Nenhum aluno em situação de risco no período.
      </p>
    );
  }

  const visible = expanded ? rows : rows.slice(0, limit);
  const remaining = rows.length - limit;

  return (
    <div className="overflow-auto">
      <table className="w-full border-collapse">
        <thead>
          <tr className="border-b-2 border-foreground/80">
            <th scope="col" className="text-left font-display text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground py-2.5 pr-3">
              Aluno
            </th>
            <th scope="col" className="text-left font-display text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground py-2.5 pr-3 hidden sm:table-cell">
              Turma
            </th>
            <th scope="col" className="text-right font-display text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground py-2.5 pr-3">
              Média
            </th>
            <th scope="col" className="text-left font-display text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground py-2.5">
              Tendência
            </th>
          </tr>
        </thead>
        <tbody className="[&_tr:nth-child(even)]:bg-muted/30">
          {visible.map((row) => {
            const numericAvg = Number(row.avg);
            const tone = numericAvg < 5.0 ? "critical" : "warning";
            return (
              <tr key={row.id} className="border-b border-border/50 transition-colors hover:bg-primary/5">
                <td className="py-3 pr-3 text-sm font-medium text-foreground">{row.name}</td>
                <td className="py-3 pr-3 text-xs text-muted-foreground hidden sm:table-cell">
                  {row.className}
                </td>
                <td className="py-3 pr-3 text-right font-display text-sm font-bold tabular-nums text-destructive">
                  {row.avg}
                </td>
                <td className="py-3">
                  <TrendBadge tone={tone} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      {remaining > 0 && (
        <div className="flex justify-center pt-4">
          <button
            onClick={onToggleExpand}
            className="font-display text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground hover:text-foreground transition-colors duration-150 border-b border-dashed border-muted-foreground/40 hover:border-foreground pb-0.5"
          >
            {expanded ? "Mostrar menos" : `Mostrar mais (${remaining})`}
          </button>
        </div>
      )}
    </div>
  );
}

function TrendBadge({ tone }: { tone: "critical" | "warning" }) {
  const config = tone === "critical"
    ? { color: "text-destructive", label: "Crítico" }
    : { color: "text-warning", label: "Atenção" };
  return (
    <div className={cn("inline-flex items-center gap-1.5", config.color)}>
      <ArrowDown className="h-3 w-3" />
      <span className="text-[11px] font-medium uppercase tracking-wider">{config.label}</span>
    </div>
  );
}
