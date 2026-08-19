/**
 * Tipos compartilhados da área de Coordenação (staff).
 *
 * `StaffComputed` é o contrato único entre o cálculo real (useMemo em
 * StaffDashboard, sobre os dados do Supabase) e o mock de demonstração
 * (previewStaffMock). As três abas — Turmas · Alunos · Professores — consomem
 * este shape, então real e demo renderizam exatamente o mesmo layout.
 */
import type { ClassPerformanceRow } from "@/components/staff/ClassPerformanceTable";
import type { PriorityStudentRow } from "@/components/staff/PriorityStudentsTable";
import type { ClassSummary, StudentSummary } from "@/components/staff/DiagnosisPanel";
import type { SubjectPerformanceItem } from "@/components/staff/SubjectPerformanceCard";
import type { AlertItem } from "@/components/staff/AlertsList";

/** Um ponto da série de tendência da média da escola no tempo. */
export interface StaffTrendPoint {
  label: string;
  media: number;
}

/** Uma turma sob responsabilidade de um professor (linha expandida). */
export interface StaffTeacherClass {
  id: string;
  name: string;
  avg: number | null;
  status: "alerta" | "ok" | "sem dados";
}

/**
 * Desempenho de um professor pela lente do coordenador: a média das turmas
 * dele e quantas estão em alerta. Pendências entram como sinal leve, não como
 * métrica central de processo.
 */
export interface StaffTeacherPerf {
  id: string;
  name: string;
  subject: string;
  classesCount: number;
  avg: number | null;
  classesInAlert: number;
  examsApplied: number;
  pending: number;
  classes: StaffTeacherClass[];
}

/** Cobertura curricular — quais pares turma × disciplina ainda não têm avaliação. */
export interface StaffCoverage {
  subjects: { id: string; name: string; short: string }[];
  classes: { id: string; name: string }[];
  /** Pares cobertos, no formato `${classId}::${subjectId}`. */
  covered: string[];
  gaps: { classId: string; className: string; subjectId: string; subjectName: string }[];
}

/** Contrato de dados que alimenta o StaffDashboard (real e demo). */
export interface StaffComputed {
  avgScore: string;
  /** Variação da média vs. o ponto anterior da tendência (null quando indisponível). */
  avgDelta: number | null;
  classesInAlert: number;
  studentsAtRisk: number;
  pendingCount: number;
  totalStudents: number;
  totalExams: number;
  totalClasses: number;
  classPerformance: ClassPerformanceRow[];
  alerts: AlertItem[];
  subjectPerformance: SubjectPerformanceItem[];
  distribution: { range: string; count: number }[];
  atRiskStudents: PriorityStudentRow[];
  topPerformingClasses: ClassSummary[];
  worstPerformingClasses: ClassSummary[];
  topStudents: StudentSummary[];
  criticalStudents: StudentSummary[];
  trend: StaffTrendPoint[];
  teachersPerformance: StaffTeacherPerf[];
  coverage: StaffCoverage;
}

/** Pacote completo que o modo demo entrega ao StaffDashboard. */
export interface StaffPreviewBundle {
  scope: { type: "school"; schoolId: string; schoolName: string; classIds: string[]; studentIds: string[] };
  subjects: { id: string; name: string }[];
  classes: { id: string; name: string }[];
  teachers: { id: string; name: string }[];
  computed: StaffComputed;
}
