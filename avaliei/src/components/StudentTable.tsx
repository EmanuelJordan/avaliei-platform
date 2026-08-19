import { User } from "@/types/school";
import { Link } from "react-router-dom";
import { cn, fmtNota } from "@/lib/utils";

interface StudentTableProps {
  students: { student: User; average?: number; status?: string }[];
  classId?: string;
}

export default function StudentTable({ students, classId }: StudentTableProps) {
  if (students.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
        <p className="text-sm">Nenhum aluno encontrado.</p>
      </div>
    );
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-border">
            <th className="text-left py-3 px-4 font-medium text-muted-foreground">Aluno</th>
            <th className="text-left py-3 px-4 font-medium text-muted-foreground">Email</th>
            <th className="text-center py-3 px-4 font-medium text-muted-foreground">Média</th>
            <th className="text-right py-3 px-4 font-medium text-muted-foreground"></th>
          </tr>
        </thead>
        <tbody>
          {students.map(({ student, average }) => (
            <tr key={student.id} className="border-b border-border/50 hover:bg-muted/30 transition-colors">
              <td className="py-3 px-4">
                <div className="flex items-center gap-3">
                  <div className="h-8 w-8 rounded-full gradient-primary flex items-center justify-center text-xs font-bold text-primary-foreground">
                    {student.name.split(" ").map(n => n[0]).slice(0, 2).join("")}
                  </div>
                  <span className="font-medium text-foreground">{student.name}</span>
                </div>
              </td>
              <td className="py-3 px-4 text-muted-foreground">{student.email}</td>
              <td className="py-3 px-4 text-center">
                {average !== undefined ? (
                  <span className={cn(
                    "font-semibold",
                    average >= 7 ? "text-success" : average >= 5 ? "text-warning" : "text-destructive"
                  )}>
                    {fmtNota(average)}
                  </span>
                ) : (
                  <span className="text-muted-foreground">—</span>
                )}
              </td>
              <td className="py-3 px-4 text-right">
                <Link
                  to={`/teacher/student/${student.id}/dashboard`}
                  className="text-xs font-medium text-primary hover:underline"
                >
                  Ver detalhes
                </Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
