import { cn, fmtNota } from "@/lib/utils";
import { IconTile } from "@/components/staff/DuoIcon";
import type { StaffTeacherPerf } from "@/types/staff";

interface TeachersBySubjectProps {
  rows: StaffTeacherPerf[];
}

interface TeacherInSubject {
  id: string;
  name: string;
  avg: number | null;
  classesCount: number;
  classesInAlert: number;
}

interface SubjectGroup {
  subject: string;
  teachers: TeacherInSubject[];
}

/**
 * Professores agrupados por disciplina: um card por matéria (ex.: "Matemática")
 * e, dentro dele, os nomes dos professores daquela disciplina. Um professor que
 * leciona mais de uma disciplina aparece no card de cada uma (o campo `subject`
 * vem como lista separada por vírgula).
 */
export default function TeachersBySubject({ rows }: TeachersBySubjectProps) {
  const groups = groupBySubject(rows);

  if (!groups.length) {
    return (
      <p className="text-sm text-muted-foreground py-8 text-center italic">
        Sem professores no recorte selecionado.
      </p>
    );
  }

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
      {groups.map((g) => (
        <div key={g.subject} className="elevated-card p-5 md:p-6">
          <header className="flex items-center gap-3 mb-4">
            <IconTile glyph="cap" tone="primary" size={40} />
            <div className="min-w-0">
              <h3 className="font-display text-base font-extrabold text-foreground leading-tight truncate">
                {g.subject}
              </h3>
              <p className="text-[11px] font-semibold text-muted-foreground">
                {g.teachers.length} {g.teachers.length === 1 ? "professor" : "professores"}
              </p>
            </div>
          </header>

          <ul className="space-y-1.5">
            {g.teachers.map((t) => (
              <li key={t.id} className="flex items-center gap-3 py-1.5">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary font-display text-[11px] font-bold">
                  {initials(t.name)}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-foreground truncate">{t.name}</p>
                  <p className="text-[11px] font-semibold text-muted-foreground truncate">
                    {t.classesCount} {t.classesCount === 1 ? "turma" : "turmas"}
                    {t.classesInAlert > 0 && (
                      <span className="text-destructive">
                        {" · "}
                        {t.classesInAlert} em alerta
                      </span>
                    )}
                  </p>
                </div>
                <span
                  className={cn(
                    "font-display text-lg font-extrabold tabular-nums leading-none shrink-0",
                    mediaToneClass(t.avg),
                  )}
                >
                  {fmtNota(t.avg)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

/** Quebra o `subject` (lista "A, B") e agrupa os professores por disciplina. */
function groupBySubject(rows: StaffTeacherPerf[]): SubjectGroup[] {
  const bySubject = new Map<string, TeacherInSubject[]>();
  for (const t of rows) {
    const subjects = String(t.subject || "")
      .split(",")
      .map((s) => s.trim())
      .filter((s) => s && s !== "—");
    const labels = subjects.length ? subjects : ["Sem disciplina"];
    for (const subject of labels) {
      const arr = bySubject.get(subject) ?? [];
      arr.push({
        id: t.id,
        name: t.name,
        avg: t.avg,
        classesCount: t.classesCount,
        classesInAlert: t.classesInAlert,
      });
      bySubject.set(subject, arr);
    }
  }
  return Array.from(bySubject.entries())
    .map(([subject, teachers]) => ({
      subject,
      teachers: teachers.sort((a, b) => a.name.localeCompare(b.name, "pt-BR")),
    }))
    .sort((a, b) => a.subject.localeCompare(b.subject, "pt-BR"));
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
