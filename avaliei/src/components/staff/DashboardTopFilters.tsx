import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { X } from "lucide-react";

export interface DashboardFilters {
  subjectId: string;
  classId: string;
  teacherId: string;
}

interface DashboardTopFiltersProps {
  filters: DashboardFilters;
  onChange: (filters: DashboardFilters) => void;
  subjects: { id: string; name: string }[];
  classes: { id: string; name: string }[];
  teachers: { id: string; name: string }[];
}

export default function DashboardTopFilters({ filters, onChange, subjects, classes, teachers }: DashboardTopFiltersProps) {
  const hasFilters = filters.subjectId || filters.classId || filters.teacherId;

  const update = (key: keyof DashboardFilters, value: string) => {
    onChange({ ...filters, [key]: value === "all" ? "" : value });
  };

  const clearAll = () => onChange({ subjectId: "", classId: "", teacherId: "" });

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Select value={filters.classId || "all"} onValueChange={(v) => update("classId", v)}>
        <SelectTrigger className="w-[140px] h-9 text-xs bg-card">
          <SelectValue placeholder="Turma" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">Todas turmas</SelectItem>
          {classes.map((c) => (
            <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
          ))}
        </SelectContent>
      </Select>

      <Select value={filters.subjectId || "all"} onValueChange={(v) => update("subjectId", v)}>
        <SelectTrigger className="w-[150px] h-9 text-xs bg-card">
          <SelectValue placeholder="Disciplina" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">Todas disciplinas</SelectItem>
          {subjects.map((s) => (
            <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
          ))}
        </SelectContent>
      </Select>

      <Select value={filters.teacherId || "all"} onValueChange={(v) => update("teacherId", v)}>
        <SelectTrigger className="w-[150px] h-9 text-xs bg-card">
          <SelectValue placeholder="Professor" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">Todos professores</SelectItem>
          {teachers.map((t) => (
            <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>
          ))}
        </SelectContent>
      </Select>

      {hasFilters && (
        <Button variant="ghost" size="sm" onClick={clearAll} className="h-9 text-xs text-muted-foreground">
          <X className="h-3.5 w-3.5 mr-1" /> Limpar
        </Button>
      )}
    </div>
  );
}
