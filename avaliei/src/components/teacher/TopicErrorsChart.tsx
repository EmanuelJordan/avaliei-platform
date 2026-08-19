import { useMemo } from "react";
import { fmtNota } from "@/lib/utils";
import { perfBar } from "@/lib/perfColors";

interface Tema {
  key: string;
  label: string;
  /** média da turma no tema (0–10). */
  mediaTurma: number;
}

interface TopicErrorsChartProps {
  temas: Tema[];
}

/**
 * Erros por categoria (tema): barras horizontais do domínio médio da turma em
 * cada tema, do mais problemático ao mais dominado. Diz ao professor QUAIS
 * assuntos reensinar — e, ao contrário de "por questão", persiste ao longo do
 * ano.
 */
export default function TopicErrorsChart({ temas }: TopicErrorsChartProps) {
  const rows = useMemo(() => [...temas].sort((a, b) => a.mediaTurma - b.mediaTurma), [temas]);

  if (rows.length === 0) {
    return (
      <p className="text-sm text-muted-foreground py-10 text-center italic">
        Os temas aparecem quando há avaliações corrigidas.
      </p>
    );
  }

  return (
    <div className="space-y-2.5">
      {rows.map((t) => {
        const pct = Math.max(0, Math.min(1, t.mediaTurma / 10));
        return (
          <div key={t.key} className="flex items-center gap-3">
            <div className="w-28 flex-shrink-0 text-sm text-foreground truncate" title={t.label}>{t.label}</div>
            <div className="flex-1 min-w-0">
              <div className="h-6 rounded-md bg-muted overflow-hidden">
                <div
                  className="h-full rounded-md flex items-center justify-end px-2 transition-[width] duration-700"
                  style={{ width: `${Math.max(pct * 100, 9)}%`, backgroundColor: perfBar(pct) }}
                >
                  <span className="text-[11px] font-bold tabular-nums text-white drop-shadow-sm">{fmtNota(t.mediaTurma)}</span>
                </div>
              </div>
            </div>
          </div>
        );
      })}
      <p className="text-[11px] text-muted-foreground pt-2 border-t border-border mt-3">
        Domínio médio da turma por tema (0–10), agregando todas as avaliações. Os temas no topo são os que mais
        pedem retomada.
      </p>
    </div>
  );
}
