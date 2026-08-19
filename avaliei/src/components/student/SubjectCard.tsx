import { Link } from "react-router-dom";
import { BookOpen, TrendingUp, TrendingDown, ArrowUpRight } from "lucide-react";
import { subjectSolidStyles } from "@/lib/subjectColors";
import { fmtNota } from "@/lib/utils";
import type { PreviewSubjectSummary } from "@/data/previewMock";

/**
 * Card de disciplina PREENCHIDO com a cor da matéria (identidade visual forte,
 * tom Descomplica) e texto branco. Clicar navega para a página da disciplina,
 * onde aparece o radar de conteúdos. Sem badge de pendência — painel de resultado.
 */
export default function SubjectCard({ subject }: { subject: PreviewSubjectSummary }) {
  const s = subjectSolidStyles(subject.name);
  const up = subject.delta != null && subject.delta > 0;
  const down = subject.delta != null && subject.delta < 0;
  const hasDelta = subject.delta != null && Math.abs(subject.delta) >= 0.05;

  return (
    <Link
      to={`/student/subjects?subject=${encodeURIComponent(subject.name)}`}
      className="group relative flex flex-col gap-4 overflow-hidden rounded-2xl p-5 shadow-sm ring-1 ring-black/5 transition-transform duration-150 hover:-translate-y-0.5 hover:shadow-md"
      style={s.card}
    >
      <ArrowUpRight className="absolute right-4 top-4 h-4 w-4 text-white/50 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />

      <div className="flex items-start gap-3">
        <div
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl"
          style={s.iconChip}
        >
          <BookOpen className="h-5 w-5" />
        </div>
        <div className="min-w-0 pr-5">
          <h3 className="truncate font-display text-[15px] font-semibold leading-tight text-white">{subject.name}</h3>
          <p className="truncate text-[11px] text-white/75">{subject.teacher}</p>
        </div>
      </div>

      <div className="flex items-end justify-between">
        <div>
          <p className="font-display text-3xl font-bold leading-none tabular-nums text-white">{fmtNota(subject.media)}</p>
          {hasDelta && (
            <span className="mt-1.5 inline-flex items-center gap-0.5 text-[11px] font-semibold tabular-nums text-white/85">
              {up ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
              {up ? "+" : ""}
              {fmtNota(subject.delta as number)}
            </span>
          )}
        </div>
        <div className="text-right text-[11px] text-white/80">
          <p>
            {subject.avaliacoes} avaliaç{subject.avaliacoes === 1 ? "ão" : "ões"}
          </p>
          <p className="mt-0.5">
            última <span className="font-semibold text-white">{fmtNota(subject.ultimaNota)}</span>
          </p>
        </div>
      </div>
    </Link>
  );
}
