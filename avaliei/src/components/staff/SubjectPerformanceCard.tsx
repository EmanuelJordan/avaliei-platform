import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { IconTile, toneColor, type DuoTone } from "@/components/staff/DuoIcon";

export type SubjectDifficulty = {
  skill: string;
  avgPct: number;
  count: number;
};

export type SubjectPerformanceItem = {
  subjectId: string;
  subjectName: string;
  avgPct: number;
  totalAnswers: number;
  topDifficulties: SubjectDifficulty[];
};

interface SubjectPerformanceCardProps {
  items: SubjectPerformanceItem[];
  /** quantas disciplinas mostrar antes do "ver mais" */
  maxVisible?: number;
}

const toneOf = (pct: number): DuoTone => (pct >= 70 ? "success" : pct >= 50 ? "warning" : "destructive");

/**
 * Disciplinas em fileiras chunky com icon-tile colorido pela acertividade e
 * barra grossa. Cada fileira expande para os tópicos que mais derrubaram a
 * turma. Mostra `maxVisible` (4) e revela o resto com "ver mais".
 */
export default function SubjectPerformanceCard({ items, maxVisible = 4 }: SubjectPerformanceCardProps) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);

  if (!items.length) {
    return (
      <p className="text-sm text-muted-foreground py-8 text-center font-medium">
        Sem dados de disciplinas no período.
      </p>
    );
  }

  const visible = showAll ? items : items.slice(0, maxVisible);
  const remaining = items.length - maxVisible;

  return (
    <>
      <ul className="space-y-2.5">
        {visible.map((item) => {
          const isExpanded = expandedId === item.subjectId;
          const tone = toneOf(item.avgPct);
          const color = toneColor(tone);
          return (
            <li key={item.subjectId}>
              <button
                type="button"
                onClick={() => setExpandedId(isExpanded ? null : item.subjectId)}
                className="duo-row duo-row-hover w-full text-left flex items-center gap-3 p-2.5 sm:p-3"
                aria-expanded={isExpanded}
              >
                <IconTile glyph="book" tone={tone} size={42} />
                <div className="flex-1 min-w-0">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="font-display text-[15px] font-extrabold text-foreground truncate">
                      {item.subjectName}
                    </span>
                    <span className="font-display text-lg font-extrabold tabular-nums shrink-0" style={{ color }}>
                      {item.avgPct}%
                    </span>
                  </div>
                  <div className="flex items-center gap-2 mt-1.5">
                    <div className="duo-bar-track flex-1">
                      <div className="duo-bar-fill" style={{ width: `${item.avgPct}%`, backgroundColor: color }} />
                    </div>
                    <span className="text-[10px] font-semibold tabular-nums text-muted-foreground shrink-0">
                      {item.totalAnswers} resp.
                    </span>
                  </div>
                </div>
                <ChevronDown
                  className={cn(
                    "h-5 w-5 text-muted-foreground transition-transform duration-200 shrink-0",
                    isExpanded && "rotate-180",
                  )}
                />
              </button>

              {isExpanded && (
                <div className="mt-2 ml-[14px] pl-4 border-l-2 border-border space-y-3 py-2 animate-fade-in">
                  <p className="font-display text-xs font-extrabold text-foreground">
                    Onde a turma mais tropeça
                  </p>
                  {item.topDifficulties.length === 0 ? (
                    <p className="text-xs text-muted-foreground font-medium pb-1">
                      Sem temas marcados nas questões desta disciplina.
                    </p>
                  ) : (
                    <ol className="space-y-2.5 pb-1">
                      {item.topDifficulties.map((diff, idx) => (
                        <li key={`${diff.skill}-${idx}`} className="flex items-center gap-3">
                          <span className="duo-medal" style={{ backgroundColor: "hsl(var(--muted-foreground))", width: "1.5rem", height: "1.5rem", fontSize: "0.72rem" }}>
                            {idx + 1}
                          </span>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-baseline justify-between gap-2 mb-1">
                              <span className="text-xs font-bold text-foreground truncate">{diff.skill}</span>
                              <span className="font-display text-xs font-extrabold tabular-nums text-foreground shrink-0">
                                {diff.avgPct}%
                              </span>
                            </div>
                            <div className="duo-bar-track" style={{ height: "0.45rem" }}>
                              <div
                                className="duo-bar-fill"
                                style={{ width: `${diff.avgPct}%`, backgroundColor: "hsl(var(--destructive))" }}
                              />
                            </div>
                          </div>
                        </li>
                      ))}
                    </ol>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {remaining > 0 && (
        <div className="flex justify-center pt-4">
          <button
            onClick={() => setShowAll((p) => !p)}
            className="font-display text-sm font-extrabold text-primary hover:opacity-80 transition-opacity"
          >
            {showAll ? "Ver menos" : `Ver mais ${remaining} disciplina${remaining > 1 ? "s" : ""}`}
          </button>
        </div>
      )}
    </>
  );
}
