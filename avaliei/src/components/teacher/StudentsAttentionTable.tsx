import { Link } from "react-router-dom";
import { AlertTriangle } from "lucide-react";
import { fmtNota, nomeCurto } from "@/lib/utils";
import type { InsightAlunoAtencao } from "@/types/insights";

interface StudentsAttentionTableProps {
  alunos: InsightAlunoAtencao[];
}

/** Alunos que precisam de atenção, com o motivo extraído dos pareceres. */
export default function StudentsAttentionTable({ alunos }: StudentsAttentionTableProps) {
  if (alunos.length === 0) {
    return (
      <p className="text-sm text-muted-foreground py-8 text-center italic">
        Nenhum aluno sinalizado pelos pareceres desta seleção.
      </p>
    );
  }

  return (
    <div className="divide-y divide-border">
      {alunos.map((a) => (
        <div key={a.student_id + a.motivo} className="flex items-start gap-3 py-3">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-warning/10 flex-shrink-0 mt-0.5">
            <AlertTriangle className="h-4 w-4 text-warning" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              {a.student_id ? (
                <Link
                  to={`/teacher/student/${a.student_id}/dashboard`}
                  className="text-sm font-semibold text-foreground hover:text-primary transition-colors"
                >
                  {nomeCurto(a.nome)}
                </Link>
              ) : (
                <span className="text-sm font-semibold text-foreground">{nomeCurto(a.nome)}</span>
              )}
              {a.nota_total != null && (
                <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-destructive/10 text-destructive tabular-nums">
                  {fmtNota(a.nota_total)}
                </span>
              )}
              {(a.questoes_criticas ?? []).length > 0 && (
                <span className="text-[11px] text-muted-foreground">
                  Questões {(a.questoes_criticas ?? []).join(", ")}
                </span>
              )}
            </div>
            <p className="text-sm text-muted-foreground mt-0.5 leading-relaxed">{a.motivo}</p>
          </div>
        </div>
      ))}
    </div>
  );
}
