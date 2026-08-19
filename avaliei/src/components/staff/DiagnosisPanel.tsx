import { cn, fmtNota } from "@/lib/utils";
import { CheckCircle2 } from "lucide-react";

export type ClassSummary = {
  id: string;
  name: string;
  avg: number | null;
  totalExams: number;
};

export type StudentSummary = {
  id: string;
  name: string;
  className: string;
  avg: string;
};

export type DiagnosisGroup = {
  topClasses: ClassSummary[];
  topStudents: StudentSummary[];
};

interface DiagnosisPanelProps {
  strengths: DiagnosisGroup;
  weaknesses: DiagnosisGroup;
}

/**
 * Painel de diagnóstico — lado a lado, Pontos Fortes × Pontos Fracos.
 * Atende ao requisito explícito de "clareza de pontos fracos e fortes".
 * Cada coluna tem 3 blocos: Turmas, Temas, Alunos.
 */
export default function DiagnosisPanel({ strengths, weaknesses }: DiagnosisPanelProps) {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      {/* PONTOS FORTES */}
      <article className="group relative bg-card border border-border rounded-xl p-6 md:p-7 transition-all duration-200 hover:shadow-[0_4px_16px_-6px_hsl(var(--success)/0.15)]">
        <div className="absolute inset-y-4 left-0 w-[3px] bg-success rounded-r-full" aria-hidden />
        <header className="flex items-center gap-2 mb-6">
          <span className="h-1.5 w-1.5 rounded-full bg-success" />
          <h3 className="font-display text-[11px] font-semibold uppercase tracking-[0.18em] text-success">
            Pontos Fortes
          </h3>
        </header>

        <div className="space-y-7">
          <DiagnosisBlock
            title="Turmas em destaque"
            items={strengths.topClasses.map((c) => ({
              id: c.id,
              primary: c.name,
              secondary: `${c.totalExams} avaliações`,
              value: fmtNota(c.avg),
              tone: "success",
            }))}
            emptyMessage="Sem turmas com desempenho acima do mínimo ainda."
          />
          <DiagnosisBlock
            title="Alunos destaque"
            items={strengths.topStudents.map((s) => ({
              id: s.id,
              primary: s.name,
              secondary: s.className,
              value: s.avg,
              tone: "success",
            }))}
            emptyMessage="Sem alunos com média ≥ 8,5 no período selecionado."
          />
        </div>
      </article>

      {/* PONTOS FRACOS */}
      <article className="group relative bg-card border border-border rounded-xl p-6 md:p-7 transition-all duration-200 hover:shadow-[0_4px_16px_-6px_hsl(var(--destructive)/0.15)]">
        <div className="absolute inset-y-4 left-0 w-[3px] bg-destructive rounded-r-full" aria-hidden />
        <header className="flex items-center gap-2 mb-6">
          <span className="h-1.5 w-1.5 rounded-full bg-destructive" />
          <h3 className="font-display text-[11px] font-semibold uppercase tracking-[0.18em] text-destructive">
            Pontos Fracos
          </h3>
        </header>

        <div className="space-y-7">
          <DiagnosisBlock
            title="Turmas em alerta"
            items={weaknesses.topClasses.map((c) => ({
              id: c.id,
              primary: c.name,
              secondary: `${c.totalExams} avaliações`,
              value: fmtNota(c.avg),
              tone: "destructive",
            }))}
            emptyMessage={
              <VictoryNote>Nenhuma turma abaixo do mínimo neste período.</VictoryNote>
            }
          />
          <DiagnosisBlock
            title="Alunos prioritários"
            items={weaknesses.topStudents.map((s) => ({
              id: s.id,
              primary: s.name,
              secondary: s.className,
              value: s.avg,
              tone: "destructive",
            }))}
            emptyMessage={
              <VictoryNote>Nenhum aluno em situação de risco.</VictoryNote>
            }
          />
        </div>
      </article>
    </div>
  );
}

type ItemTone = "success" | "destructive";

interface DiagnosisItem {
  id: string;
  primary: string;
  secondary: string;
  value: string;
  tone: ItemTone;
}

function DiagnosisBlock({
  title,
  items,
  emptyMessage,
}: {
  title: string;
  items: DiagnosisItem[];
  emptyMessage: React.ReactNode;
}) {
  return (
    <section>
      <p className="font-display text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground mb-3">
        {title}
      </p>
      {items.length === 0 ? (
        typeof emptyMessage === "string" ? (
          <p className="text-xs text-muted-foreground italic">{emptyMessage}</p>
        ) : (
          emptyMessage
        )
      ) : (
        <ul className="space-y-2">
          {items.map((item, idx) => (
            <DiagnosisRow key={item.id} rank={idx + 1} item={item} />
          ))}
        </ul>
      )}
    </section>
  );
}

function DiagnosisRow({ rank, item }: { rank: number; item: DiagnosisItem }) {
  const valueClass = cn(
    "font-display text-lg font-bold tabular-nums leading-none shrink-0",
    item.tone === "success" ? "text-success" : "text-destructive"
  );
  return (
    <li className="flex items-center gap-3 py-1.5">
      <span className="font-display text-xs font-bold tabular-nums text-muted-foreground/40 w-5 shrink-0">
        {String(rank).padStart(2, "0")}
      </span>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium text-foreground truncate">{item.primary}</p>
        <p className="text-[11px] text-muted-foreground truncate">{item.secondary}</p>
      </div>
      <span className={valueClass}>{item.value}</span>
    </li>
  );
}

function VictoryNote({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-2 rounded-md bg-success/5 border border-success/20 px-3 py-2.5">
      <CheckCircle2 className="h-4 w-4 text-success shrink-0 mt-0.5" />
      <p className="text-xs text-success/90 font-medium leading-snug">{children}</p>
    </div>
  );
}
