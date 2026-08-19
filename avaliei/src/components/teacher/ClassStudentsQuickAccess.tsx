import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Search, ChevronDown } from "lucide-react";
import { cn, nomeCurto } from "@/lib/utils";

interface QuickStudent {
  id: string;
  name: string;
}

interface ClassStudentsQuickAccessProps {
  students: QuickStudent[];
}

const COLLAPSED = 12; // ~2 linhas na maioria das larguras
const initials = (nome: string) => nome.split(" ").map((n) => n[0]).slice(0, 2).join("").toUpperCase();

/**
 * Acesso rápido aos alunos: busca por nome + grade compacta de avatares
 * clicáveis. Altura fixa (mostra ~2 linhas com "Ver todos") — não cresce a
 * página conforme a turma aumenta, ao contrário de uma tabela.
 */
export default function ClassStudentsQuickAccess({ students }: ClassStudentsQuickAccessProps) {
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState(false);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const base = q ? students.filter((s) => s.name.toLowerCase().includes(q)) : students;
    return base;
  }, [students, query]);

  const searching = query.trim().length > 0;
  const shown = searching || expanded ? filtered : filtered.slice(0, COLLAPSED);
  const hiddenCount = filtered.length - shown.length;

  return (
    <div>
      <div className="relative mb-4 max-w-sm">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Buscar aluno…"
          className="w-full rounded-xl border border-input bg-background pl-9 pr-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
        />
      </div>

      {shown.length === 0 ? (
        <p className="text-sm text-muted-foreground italic py-4">Nenhum aluno encontrado.</p>
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-2">
          {shown.map((s) => (
            <Link
              key={s.id}
              to={`/teacher/student/${s.id}/dashboard`}
              className="flex items-center gap-2.5 rounded-xl border border-border bg-card px-2.5 py-2 hover:border-primary/30 hover:bg-muted/40 transition-colors min-w-0"
              title={s.name}
            >
              <span className="h-8 w-8 rounded-full bg-primary/10 text-primary flex items-center justify-center text-[11px] font-bold flex-shrink-0">
                {initials(s.name)}
              </span>
              <span className="text-[13px] font-medium text-foreground truncate">{nomeCurto(s.name)}</span>
            </Link>
          ))}
        </div>
      )}

      {!searching && hiddenCount > 0 && (
        <button
          onClick={() => setExpanded(true)}
          className="mt-3 flex items-center gap-1 text-sm font-medium text-primary hover:underline"
        >
          Ver todos ({students.length})
          <ChevronDown className="h-3.5 w-3.5" />
        </button>
      )}
      {!searching && expanded && (
        <button
          onClick={() => setExpanded(false)}
          className={cn("mt-3 flex items-center gap-1 text-sm font-medium text-muted-foreground hover:text-foreground")}
        >
          Mostrar menos
        </button>
      )}
    </div>
  );
}
