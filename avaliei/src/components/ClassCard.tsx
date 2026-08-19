import { cn, fmtNota } from "@/lib/utils";
import { Users, ArrowRight, Sparkles } from "lucide-react";
import { Link } from "react-router-dom";
import { Class } from "@/types/school";

interface ClassCardProps {
  classData: Class;
  average?: number;
  /** Cor de acento da disciplina; sem ela, mantém o azul primary. */
  accentHex?: string;
  /** Há insights de IA prontos para esta turma (gerados dos pareceres). */
  hasInsights?: boolean;
}

export default function ClassCard({ classData, average, accentHex, hasInsights }: ClassCardProps) {
  return (
    <Link
      to={`/teacher/class/${classData.id}/dashboard`}
      className="group elevated-card rounded-xl p-5 transition-all hover:shadow-lg hover:-translate-y-0.5"
    >
      <div className="flex items-start justify-between mb-3">
        <div
          className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10"
          style={accentHex ? { backgroundColor: `${accentHex}1A` } : undefined}
        >
          <Users
            className="h-5 w-5 text-primary"
            style={accentHex ? { color: accentHex } : undefined}
          />
        </div>
        <div className="flex items-center gap-2">
          {hasInsights && (
            <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20">
              <Sparkles className="h-2.5 w-2.5" /> Insights
            </span>
          )}
          <ArrowRight className="h-4 w-4 text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity" />
        </div>
      </div>
      <h3 className="font-display font-bold text-foreground mb-1">{classData.name}</h3>
      <p className="text-sm text-muted-foreground mb-3">{classData.subject} · {classData.year}</p>
      <div className="flex items-center justify-between">
        <span className="text-xs text-muted-foreground">{classData.student_count} alunos</span>
        {average !== undefined && (
          <span className={cn(
            "text-xs font-semibold px-2 py-0.5 rounded-full",
            average >= 7 ? "bg-success/10 text-success" : average >= 5 ? "bg-warning/10 text-warning" : "bg-destructive/10 text-destructive"
          )}>
            Média: {fmtNota(average)}
          </span>
        )}
      </div>
    </Link>
  );
}
