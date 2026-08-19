import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import ClassCard from "@/components/ClassCard";
import { Mail, School, Users, BookOpen, Plus, TrendingUp } from "lucide-react";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { getTeacherClasses, getClassIdsWithInsights } from "@/services/queries";
import { subjectAccentStyles } from "@/lib/subjectColors";
import { Class } from "@/types/school";

interface TeacherAssignmentRow {
  subject: { id: string; name: string; code: string | null } | null;
  class: {
    id: string;
    name: string;
    year: number | null;
    class_students?: { count: number }[];
  } | null;
}

interface TeacherProfileRow {
  name: string | null;
  email: string | null;
  schools: { name: string | null } | null;
}

export default function TeacherProfile() {
  const { user } = useAuth();
  const [schoolName, setSchoolName] = useState("");
  const [userEmail, setUserEmail] = useState("");
  const [userName, setUserName] = useState("");

  useEffect(() => {
    if (!user) return;
    supabase
      .from("users")
      .select("name, email, schools(name)")
      .eq("id", user.id)
      .single()
      .then(({ data }) => {
        const profile = data as unknown as TeacherProfileRow | null;
        setUserName(profile?.name ?? "");
        setUserEmail(profile?.email ?? "");
        setSchoolName(profile?.schools?.name ?? "");
      });
  }, [user]);

  const { data: assignments, isLoading } = useQuery({
    queryKey: ["teacherClasses", user?.id],
    queryFn: () => getTeacherClasses(user!.id),
    enabled: !!user,
  });

  const rows = (assignments ?? []) as unknown as TeacherAssignmentRow[];
  const subjectName = rows[0]?.subject?.name;
  const accent = subjectAccentStyles(subjectName);

  const classes: Class[] = [];
  const seen = new Set<string>();
  for (const a of rows) {
    const cls = a.class;
    if (!cls || seen.has(cls.id)) continue;
    seen.add(cls.id);
    classes.push({
      id: cls.id,
      teacher_id: user?.id ?? "",
      name: cls.name,
      subject: a.subject?.name ?? "",
      year: String(cls.year ?? ""),
      student_count: cls.class_students?.[0]?.count ?? 0,
    });
  }
  const totalStudents = classes.reduce((sum, c) => sum + c.student_count, 0);

  const { data: classesWithInsights } = useQuery({
    queryKey: ["classesWithInsights", user?.id, classes.map((c) => c.id).join(",")],
    queryFn: () => getClassIdsWithInsights(classes.map((c) => c.id), user!.id),
    enabled: classes.length > 0 && !!user,
  });

  const displayName = userName || userEmail.split("@")[0] || "Professor(a)";
  const initials = displayName
    .split(" ")
    .map((w) => w[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  return (
    <div className="max-w-5xl mx-auto space-y-7 animate-slide-up">
      {/* Profile hero */}
      <div className="elevated-card p-6 lg:p-8">
        <div className="flex flex-col sm:flex-row items-start sm:items-center gap-6">
          <div className="relative flex-shrink-0">
            <div
              className="h-20 w-20 rounded-2xl border-2 flex items-center justify-center text-2xl font-bold font-display overflow-hidden"
              style={{ ...accent.icon, ...accent.ring }}
            >
              {initials}
            </div>
            <span className="absolute -bottom-1 -right-1 h-4 w-4 rounded-full bg-success border-2 border-card" />
          </div>

          <div className="flex-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2 mb-2">
              <h1 className="font-display text-2xl font-bold text-foreground leading-tight">{displayName}</h1>
              <span
                className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full border"
                style={accent.badge}
              >
                {subjectName ? `Professor de ${subjectName}` : "Professor"}
              </span>
            </div>
            <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted-foreground">
              {userEmail && (
                <span className="flex items-center gap-1.5">
                  <Mail className="h-3.5 w-3.5 flex-shrink-0" />
                  {userEmail}
                </span>
              )}
              {schoolName && (
                <span className="flex items-center gap-1.5">
                  <School className="h-3.5 w-3.5 flex-shrink-0" />
                  {schoolName}
                </span>
              )}
            </div>
          </div>

          <Link
            to="/teacher/exams/create"
            className="flex-shrink-0 flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground hover:opacity-90 transition-opacity shadow-sm"
          >
            <Plus className="h-4 w-4" />
            Nova Avaliação
          </Link>
        </div>
      </div>

      {/* Stats row */}
      <div className="grid grid-cols-3 gap-4">
        <StatCard icon={BookOpen} label="Turmas" value={String(classes.length)} color="primary" />
        <StatCard icon={Users} label="Alunos" value={String(totalStudents)} color="success" />
        <StatCard
          icon={TrendingUp}
          label="Disciplina"
          value={subjectName ?? "—"}
          accentHex={accent.hex}
        />
      </div>

      {/* Classes section */}
      <div>
        <div className="flex items-center justify-between mb-5">
          <div>
            <h2 className="font-display text-base font-semibold text-foreground">Minhas Turmas</h2>
            <p className="text-sm text-muted-foreground mt-0.5">
              {classes.length} turma{classes.length !== 1 ? "s" : ""} ativa{classes.length !== 1 ? "s" : ""}
            </p>
          </div>
        </div>

        {isLoading ? (
          <div className="elevated-card p-16 flex items-center justify-center">
            <p className="text-sm text-muted-foreground">Carregando turmas…</p>
          </div>
        ) : classes.length === 0 ? (
          <div className="elevated-card p-16 flex flex-col items-center justify-center text-center">
            <div className="h-14 w-14 rounded-2xl bg-muted flex items-center justify-center mb-4">
              <Users className="h-7 w-7 text-muted-foreground" />
            </div>
            <p className="font-display font-semibold text-foreground mb-1">Nenhuma turma ainda</p>
            <p className="text-sm text-muted-foreground mb-5 max-w-xs">
              Você ainda não tem turmas cadastradas. Comece criando sua primeira avaliação.
            </p>
            <Link
              to="/teacher/exams/create"
              className="rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground hover:opacity-90 transition-opacity"
            >
              Criar primeira avaliação
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {classes.map((c) => (
              <ClassCard
                key={c.id}
                classData={c}
                accentHex={accent.hex}
                hasInsights={classesWithInsights?.has(c.id)}
              />
            ))}
          </div>
        )}
      </div>

    </div>
  );
}

type StatColor = "primary" | "success" | "info" | "warning";

function StatCard({
  icon: Icon,
  label,
  value,
  color = "primary",
  accentHex,
}: {
  icon: React.ElementType;
  label: string;
  value: string;
  color?: StatColor;
  accentHex?: string;
}) {
  const colorMap: Record<StatColor, string> = {
    primary: "bg-primary/10 text-primary",
    success: "bg-success/10 text-success",
    info: "bg-info/10 text-info",
    warning: "bg-warning/10 text-warning",
  };

  return (
    <div className="elevated-card p-5">
      <div
        className={`h-9 w-9 rounded-xl flex items-center justify-center flex-shrink-0 mb-4 ${accentHex ? "" : colorMap[color]}`}
        style={accentHex ? { backgroundColor: `${accentHex}1A`, color: accentHex } : undefined}
      >
        <Icon className="h-[18px] w-[18px]" />
      </div>
      <p className="font-display text-2xl font-bold text-foreground tabular-nums">{value}</p>
      <p className="text-xs text-muted-foreground font-medium uppercase tracking-wide mt-0.5">{label}</p>
    </div>
  );
}
