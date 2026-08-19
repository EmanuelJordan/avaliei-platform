import { Check } from "lucide-react";
import { cn } from "@/lib/utils";
import type { StaffCoverage } from "@/types/staff";

interface CoveragePanelProps {
  data: StaffCoverage;
}

/**
 * Cobertura curricular — matriz turma × disciplina mostrando o que ainda NÃO
 * foi avaliado no período. Diferente do resto do dashboard (que mede o
 * desempenho do que aconteceu), aqui o valor está no que falta acontecer.
 */
export default function CoveragePanel({ data }: CoveragePanelProps) {
  const { subjects, classes, gaps } = data;
  const covered = new Set(data.covered);
  const totalPairs = classes.length * subjects.length;
  const coveredCount = totalPairs - gaps.length;
  const pct = totalPairs > 0 ? Math.round((coveredCount / totalPairs) * 100) : 0;

  if (!classes.length || !subjects.length) {
    return (
      <p className="text-sm text-muted-foreground py-8 text-center italic">
        Sem turmas ou disciplinas no recorte selecionado.
      </p>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="font-display text-2xl font-bold tabular-nums text-foreground">{pct}%</span>
        <span className="text-sm text-muted-foreground">
          coberto — <span className="tabular-nums font-medium text-foreground/80">{coveredCount}</span> de{" "}
          <span className="tabular-nums font-medium text-foreground/80">{totalPairs}</span> avaliações previstas;{" "}
          <span className={cn("font-medium tabular-nums", gaps.length > 0 ? "text-destructive" : "text-success")}>
            {gaps.length}
          </span>{" "}
          {gaps.length === 1 ? "lacuna" : "lacunas"}
        </span>
      </div>

      <div className="overflow-x-auto -mx-1 px-1">
        <table className="border-collapse">
          <thead>
            <tr>
              <th className="sticky left-0 z-10 bg-card text-left font-display text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground py-2 pr-3">
                Turma
              </th>
              {subjects.map((s) => (
                <th
                  key={s.id}
                  className="px-1.5 py-2 text-center font-display text-[10px] font-semibold uppercase tracking-[0.1em] text-muted-foreground"
                  title={s.name}
                >
                  {s.short}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {classes.map((c) => (
              <tr key={c.id} className="border-t border-border/40">
                <td className="sticky left-0 z-10 bg-card py-1.5 pr-3 text-xs font-medium text-foreground whitespace-nowrap">
                  {c.name}
                </td>
                {subjects.map((s) => {
                  const has = covered.has(`${c.id}::${s.id}`);
                  return (
                    <td key={s.id} className="px-1.5 py-1.5 text-center">
                      <span
                        className={cn(
                          "inline-flex h-6 w-6 items-center justify-center rounded-md",
                          has ? "bg-success/10 text-success" : "bg-destructive/12 text-destructive ring-1 ring-inset ring-destructive/25",
                        )}
                        title={has ? `${c.name} · ${s.name}: avaliado` : `${c.name} · ${s.name}: sem avaliação`}
                        aria-label={has ? "avaliado" : "sem avaliação"}
                      >
                        {has ? <Check className="h-3.5 w-3.5" /> : <span className="text-sm leading-none">–</span>}
                      </span>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {gaps.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {gaps.map((g) => (
            <span
              key={`${g.classId}-${g.subjectId}`}
              className="inline-flex items-center gap-1.5 rounded-full border border-destructive/25 bg-destructive/5 px-2.5 py-1 text-[11px] text-foreground"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-destructive" />
              {g.className} · {g.subjectName}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
