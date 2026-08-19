import { useState } from "react";
import { ChevronDown, AlertTriangle, Clock } from "lucide-react";
import { cn, fmtNota } from "@/lib/utils";
import type { StaffTeacherPerf } from "@/types/staff";

interface TeachersTableProps {
  rows: StaffTeacherPerf[];
}

/**
 * Desempenho por professor pela lente do coordenador: a média das turmas sob
 * responsabilidade e quantas estão em alerta. Cada linha expande para as turmas
 * do professor. Pendências de correção entram como sinal discreto — não é a
 * métrica central (isso seria gestão de processo, foco do diretor).
 */
export default function TeachersTable({ rows }: TeachersTableProps) {
  const [expandedId, setExpandedId] = useState<string | null>(null);

  if (!rows.length) {
    return (
      <p className="text-sm text-muted-foreground py-8 text-center italic">
        Sem professores no recorte selecionado.
      </p>
    );
  }

  return (
    <ul className="divide-y divide-border/60">
      {rows.map((t) => {
        const isOpen = expandedId === t.id;
        const st = teacherStatus(t);
        const mediaTone = mediaToneClass(t.avg);
        return (
          <li key={t.id}>
            <button
              type="button"
              onClick={() => setExpandedId(isOpen ? null : t.id)}
              className="w-full text-left group py-3.5"
              aria-expanded={isOpen}
            >
              <div className="flex items-center gap-3">
                <ChevronDown
                  className={cn(
                    "h-3.5 w-3.5 text-muted-foreground/60 transition-transform duration-200 shrink-0",
                    isOpen && "rotate-180",
                  )}
                />
                <span className="hidden sm:flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary font-display text-[11px] font-bold">
                  {initials(t.name)}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-foreground truncate group-hover:text-primary transition-colors">
                    {t.name}
                  </p>
                  <p className="text-[11px] text-muted-foreground truncate">{t.subject}</p>
                </div>

                <div className="flex items-center gap-4 md:gap-7 shrink-0">
                  <div className="hidden sm:block text-right w-14">
                    <p className="font-display text-sm font-bold tabular-nums text-foreground">{t.classesCount}</p>
                    <p className="text-[9px] uppercase tracking-wider text-muted-foreground/70">turmas</p>
                  </div>
                  <div className="text-right w-12">
                    <p className={cn("font-display text-sm font-bold tabular-nums", mediaTone)}>{fmtNota(t.avg)}</p>
                    <p className="text-[9px] uppercase tracking-wider text-muted-foreground/70">média</p>
                  </div>
                  <div className="hidden md:block text-right w-14">
                    {t.classesInAlert > 0 ? (
                      <span className="inline-flex items-center gap-1 text-destructive">
                        <AlertTriangle className="h-3 w-3" />
                        <span className="font-display text-sm font-bold tabular-nums">{t.classesInAlert}</span>
                      </span>
                    ) : (
                      <span className="font-display text-sm font-bold tabular-nums text-muted-foreground/40">—</span>
                    )}
                    <p className="text-[9px] uppercase tracking-wider text-muted-foreground/70">em alerta</p>
                  </div>
                  <StatusChip label={st.label} tone={st.tone} />
                </div>
              </div>
            </button>

            {isOpen && (
              <div className="ml-[26px] mb-4 pl-4 border-l border-border/80 animate-fade-in">
                <p className="font-display text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground mb-2.5">
                  Turmas do professor
                </p>
                <ul className="space-y-1.5">
                  {t.classes.map((c) => (
                    <li key={c.id} className="flex items-center justify-between gap-3 py-1">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={cn(
                            "h-1.5 w-1.5 rounded-full shrink-0",
                            c.status === "alerta" ? "bg-destructive" : c.status === "ok" ? "bg-success" : "bg-muted-foreground/40",
                          )}
                        />
                        <span className="text-sm text-foreground truncate">{c.name}</span>
                      </div>
                      <span className={cn("font-display text-sm font-bold tabular-nums", mediaToneClass(c.avg))}>
                        {fmtNota(c.avg)}
                      </span>
                    </li>
                  ))}
                </ul>
                {t.pending > 0 && (
                  <p className="mt-3 flex items-center gap-1.5 text-[11px] text-muted-foreground">
                    <Clock className="h-3 w-3 text-warning" />
                    {t.pending} {t.pending === 1 ? "correção pendente" : "correções pendentes"} de aprovação
                  </p>
                )}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

type ChipTone = "success" | "warning" | "destructive";

function teacherStatus(t: StaffTeacherPerf): { label: string; tone: ChipTone } {
  if (t.pending >= 4) return { label: "Atrasado", tone: "destructive" };
  if (t.classesInAlert > 0) return { label: "Atenção", tone: "warning" };
  return { label: "Em dia", tone: "success" };
}

function mediaToneClass(avg: number | null): string {
  if (avg === null) return "text-muted-foreground";
  if (avg >= 7) return "text-success";
  if (avg >= 6) return "text-warning";
  return "text-destructive";
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function StatusChip({ label, tone }: { label: string; tone: ChipTone }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider",
        tone === "success" && "bg-success/10 text-success",
        tone === "warning" && "bg-warning/10 text-warning",
        tone === "destructive" && "bg-destructive/10 text-destructive",
      )}
    >
      {label}
    </span>
  );
}
