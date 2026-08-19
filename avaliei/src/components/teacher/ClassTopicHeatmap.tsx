import { useMemo } from "react";
import { fmtNota, nomeCurto } from "@/lib/utils";
import { perfCell } from "@/lib/perfColors";

interface Tema {
  key: string;
  label: string;
  mediaTurma: number;
}
interface HeatStudent {
  student_id: string;
  nome: string;
  total: number;
}
interface TopicCell {
  student_id: string;
  tema: string;
  nota: number; // 0–10
  pct: number; // 0–1
}

interface ClassTopicHeatmapProps {
  temas: Tema[];
  students: HeatStudent[];
  cells: TopicCell[];
}

const LEGENDA = [
  { label: "Crítico", faixa: "< 4", pct: 0.2 },
  { label: "Baixo", faixa: "4–5,5", pct: 0.47 },
  { label: "Médio", faixa: "5,5–7", pct: 0.62 },
  { label: "Bom", faixa: "7–8,5", pct: 0.77 },
  { label: "Ótimo", faixa: "≥ 8,5", pct: 0.92 },
];

const firstName = (nome: string) => nomeCurto(nome);

/**
 * Mapa de calor aluno × tema. Colunas ordenadas do tema mais frágil da turma ao
 * mais dominado; linhas do aluno de maior para o de menor média. A cor mostra o
 * domínio e o número (0–10) fica sempre visível. Não envolve questão específica,
 * então acumula ao longo do ano.
 */
export default function ClassTopicHeatmap({ temas, students, cells }: ClassTopicHeatmapProps) {
  const cols = useMemo(() => [...temas].sort((a, b) => a.mediaTurma - b.mediaTurma), [temas]);
  const rows = useMemo(() => [...students].sort((a, b) => b.total - a.total), [students]);
  const cellByKey = useMemo(() => {
    const m = new Map<string, TopicCell>();
    for (const c of cells) m.set(`${c.student_id}::${c.tema}`, c);
    return m;
  }, [cells]);

  const gridTemplate = `minmax(120px, 1.2fr) repeat(${cols.length}, minmax(72px, 1fr))`;

  return (
    <div>
      <div className="overflow-x-auto -mx-1 px-1">
        <div className="min-w-[520px]">
          {/* Cabeçalho */}
          <div className="grid gap-1 mb-1" style={{ gridTemplateColumns: gridTemplate }}>
            <div className="sticky left-0 z-10 bg-card" />
            {cols.map((t) => (
              <div key={t.key} className="text-center px-0.5" title={`Média da turma: ${fmtNota(t.mediaTurma)}`}>
                <p className="text-[11px] font-bold text-foreground leading-tight">{t.label}</p>
                <p className="text-[10px] text-muted-foreground tabular-nums mt-0.5">{fmtNota(t.mediaTurma)}</p>
              </div>
            ))}
          </div>

          {/* Linhas */}
          <div className="space-y-1">
            {rows.map((s) => (
              <div key={s.student_id} className="grid gap-1 items-center" style={{ gridTemplateColumns: gridTemplate }}>
                <div className="sticky left-0 z-10 bg-card flex items-center gap-2 pr-2 min-w-0">
                  <span className="text-[13px] text-foreground truncate">{firstName(s.nome)}</span>
                  <span className="ml-auto text-[11px] font-semibold tabular-nums text-muted-foreground flex-shrink-0">
                    {fmtNota(s.total)}
                  </span>
                </div>
                {cols.map((t) => {
                  const cell = cellByKey.get(`${s.student_id}::${t.key}`);
                  const pct = cell?.pct ?? 0;
                  const { bg, fg } = perfCell(pct);
                  return (
                    <div
                      key={t.key}
                      className="h-9 rounded-md flex items-center justify-center text-xs font-semibold tabular-nums transition-colors"
                      style={{ backgroundColor: bg, color: fg }}
                      title={`${firstName(s.nome)} · ${t.label}: ${fmtNota(cell?.nota ?? 0)}/10`}
                    >
                      {fmtNota(cell?.nota ?? 0)}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Legenda */}
      <div className="flex items-center gap-x-4 gap-y-2 flex-wrap mt-4 pt-3 border-t border-border">
        <span className="text-[11px] font-medium text-muted-foreground uppercase tracking-wide">Domínio</span>
        {LEGENDA.map((l) => {
          const { bg } = perfCell(l.pct);
          return (
            <span key={l.label} className="flex items-center gap-1.5">
              <span className="h-3.5 w-3.5 rounded" style={{ backgroundColor: bg }} />
              <span className="text-[11px] text-muted-foreground">
                {l.label} <span className="text-muted-foreground/60">({l.faixa})</span>
              </span>
            </span>
          );
        })}
      </div>
    </div>
  );
}
