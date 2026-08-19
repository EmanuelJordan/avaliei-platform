import { fmtNota } from "@/lib/utils";
import { perfCell } from "@/lib/perfColors";

interface StripQuestion {
  item_label: string;
  tipo_questao: string;
  nota: number;
  valor_maximo: number;
  topico?: string;
}

interface StudentPerformanceStripProps {
  questoes: StripQuestion[];
}

/** Desempenho do aluno questão a questão na última prova — chips coloridos. */
export default function StudentPerformanceStrip({ questoes }: StudentPerformanceStripProps) {
  if (questoes.length === 0) {
    return (
      <p className="text-sm text-muted-foreground py-6 text-center italic">
        Sem correção por questão nesta prova.
      </p>
    );
  }

  return (
    <div className="flex flex-wrap gap-2">
      {questoes.map((q) => {
        const pct = q.valor_maximo > 0 ? q.nota / q.valor_maximo : 0;
        const { bg, fg } = perfCell(pct);
        return (
          <div
            key={q.item_label}
            className="rounded-lg px-3 py-2 min-w-[64px] text-center"
            style={{ backgroundColor: bg, color: fg }}
            title={`${q.item_label}${q.topico ? ` · ${q.topico}` : ""}: ${fmtNota(q.nota)}/${q.valor_maximo}`}
          >
            <p className="text-[11px] font-bold leading-none opacity-90">{q.item_label}</p>
            <p className="text-sm font-bold tabular-nums leading-none mt-1">
              {fmtNota(q.nota)}<span className="text-[10px] font-medium opacity-75">/{q.valor_maximo}</span>
            </p>
          </div>
        );
      })}
    </div>
  );
}
