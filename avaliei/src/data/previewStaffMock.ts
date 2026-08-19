/**
 * Dados mockados de PREVIEW — "Modo demonstração" da área de COORDENAÇÃO.
 *
 * Cenário escola-inteira (o previewMock do professor é mono-turma): Colégio
 * Horizonte, 12 turmas, 6 disciplinas, 6 professores. Preenche as três abas do
 * StaffDashboard — Turmas · Alunos · Professores — mais a tendência da média e a
 * cobertura curricular, tudo determinístico e sem tocar no Supabase.
 *
 * Nada aqui importa de componentes: só de `@/types/staff` e utils. As
 * interceptações ficam no topo das funções de `services/staffQueries.ts`.
 */
import { fmtNota } from "@/lib/utils";
import type {
  StaffComputed,
  StaffCoverage,
  StaffPreviewBundle,
  StaffTeacherPerf,
  StaffTrendPoint,
} from "@/types/staff";

const MIN = 6.0;
const round1 = (x: number) => Math.round(x * 10) / 10;

export const STAFF_SCHOOL_ID = "stf-school-horizonte";
export const STAFF_SCHOOL_NAME = "Colégio Horizonte";

// ── Disciplinas ───────────────────────────────────────────────────────────────
const SUBJECTS = [
  { id: "stf-subj-mat", name: "Matemática", short: "Mat" },
  { id: "stf-subj-fis", name: "Física", short: "Fís" },
  { id: "stf-subj-his", name: "História", short: "His" },
  { id: "stf-subj-bio", name: "Biologia", short: "Bio" },
  { id: "stf-subj-qui", name: "Química", short: "Quí" },
  { id: "stf-subj-lp", name: "Língua Portuguesa", short: "LP" },
];

// ── Turmas (média/alunos/avaliações fixos) ────────────────────────────────────
interface ClassBase {
  id: string;
  name: string;
  grade: string;
  media: number;
  students: number;
  exams: number;
}
const CLASSES: ClassBase[] = [
  { id: "stf-cls-1a", name: "1º Ano A", grade: "1º Ano", media: 7.4, students: 32, exams: 14 },
  { id: "stf-cls-1b", name: "1º Ano B", grade: "1º Ano", media: 6.2, students: 30, exams: 12 },
  { id: "stf-cls-1c", name: "1º Ano C", grade: "1º Ano", media: 5.4, students: 29, exams: 11 },
  { id: "stf-cls-1d", name: "1º Ano D", grade: "1º Ano", media: 6.8, students: 31, exams: 13 },
  { id: "stf-cls-2a", name: "2º Ano A", grade: "2º Ano", media: 7.9, students: 33, exams: 16 },
  { id: "stf-cls-2b", name: "2º Ano B", grade: "2º Ano", media: 6.6, students: 28, exams: 13 },
  { id: "stf-cls-2c", name: "2º Ano C", grade: "2º Ano", media: 5.8, students: 30, exams: 12 },
  { id: "stf-cls-2d", name: "2º Ano D", grade: "2º Ano", media: 7.1, students: 31, exams: 15 },
  { id: "stf-cls-3a", name: "3º Ano A", grade: "3º Ano", media: 8.3, students: 27, exams: 18 },
  { id: "stf-cls-3b", name: "3º Ano B", grade: "3º Ano", media: 6.9, students: 29, exams: 15 },
  { id: "stf-cls-3c", name: "3º Ano C", grade: "3º Ano", media: 5.2, students: 26, exams: 12 },
  { id: "stf-cls-3d", name: "3º Ano D", grade: "3º Ano", media: 7.6, students: 30, exams: 17 },
];
const classById = new Map(CLASSES.map((c) => [c.id, c]));
const statusOf = (media: number): "alerta" | "ok" => (media < MIN ? "alerta" : "ok");
const belowMinPct = (media: number) => Math.max(3, Math.min(90, Math.round((7.5 - media) * 22)));

// ── Professores → turmas (para a aba Professores) ─────────────────────────────
interface ProfBase {
  id: string;
  name: string;
  subject: string;
  classIds: string[];
  examsApplied: number;
  pending: number;
}
const PROFESSORS: ProfBase[] = [
  { id: "stf-t-mat", name: "Ana Souza", subject: "Matemática", classIds: ["stf-cls-3a", "stf-cls-2a", "stf-cls-1a", "stf-cls-3c"], examsApplied: 14, pending: 2 },
  { id: "stf-t-fis", name: "Duarte Nunes", subject: "Física", classIds: ["stf-cls-1b", "stf-cls-2b", "stf-cls-3b", "stf-cls-2d"], examsApplied: 12, pending: 1 },
  { id: "stf-t-his", name: "Renato Alves", subject: "História", classIds: ["stf-cls-1c", "stf-cls-2c", "stf-cls-3c"], examsApplied: 8, pending: 6 },
  { id: "stf-t-bio", name: "Helena Prado", subject: "Biologia", classIds: ["stf-cls-1d", "stf-cls-2d", "stf-cls-3d", "stf-cls-1a"], examsApplied: 13, pending: 0 },
  { id: "stf-t-qui", name: "Ícaro Mendes", subject: "Química", classIds: ["stf-cls-2c", "stf-cls-3c", "stf-cls-1c", "stf-cls-2a"], examsApplied: 9, pending: 5 },
  { id: "stf-t-lp", name: "Cláudia Rocha", subject: "Língua Portuguesa", classIds: ["stf-cls-1b", "stf-cls-2b", "stf-cls-3a", "stf-cls-3b"], examsApplied: 13, pending: 2 },
];

function buildTeachers(): StaffTeacherPerf[] {
  return PROFESSORS.map((p) => {
    const classes = p.classIds.map((cid) => {
      const c = classById.get(cid)!;
      return { id: c.id, name: c.name, avg: c.media, status: statusOf(c.media) };
    });
    const avg = round1(classes.reduce((a, c) => a + (c.avg ?? 0), 0) / classes.length);
    const classesInAlert = classes.filter((c) => c.status === "alerta").length;
    return {
      id: p.id,
      name: p.name,
      subject: p.subject,
      classesCount: classes.length,
      avg,
      classesInAlert,
      examsApplied: p.examsApplied,
      pending: p.pending,
      classes,
    };
  });
}

// ── Alunos em risco (< 6,0) e destaque (≥ 8,5) ────────────────────────────────
const AT_RISK: [string, string, number][] = [
  ["Kaique Nogueira", "3º Ano C", 3.8],
  ["Sabrina Teles", "3º Ano C", 4.1],
  ["Wallace Pires", "1º Ano C", 4.3],
  ["Emanuelly Dias", "2º Ano C", 4.4],
  ["Igor Fontes", "3º Ano C", 4.6],
  ["Natália Braga", "1º Ano C", 4.7],
  ["Otávio Lins", "2º Ano C", 4.8],
  ["Bianca Moraes", "1º Ano B", 4.9],
  ["Rodrigo Sales", "3º Ano C", 5.0],
  ["Letícia Cunha", "2º Ano C", 5.1],
  ["Vitor Hugo Reis", "1º Ano C", 5.2],
  ["Priscila Amaral", "2º Ano B", 5.3],
  ["Danilo Farias", "3º Ano B", 5.4],
  ["Camila Freitas", "1º Ano C", 5.5],
  ["Murilo Aquino", "2º Ano C", 5.6],
  ["Tatiane Rios", "3º Ano C", 5.6],
  ["Gustavo Prado", "1º Ano B", 5.7],
  ["Aline Barros", "2º Ano D", 5.8],
  ["Renan Vasconcelos", "1º Ano D", 5.8],
  ["Débora Campos", "3º Ano B", 5.9],
  ["Fábio Queiroz", "2º Ano B", 5.9],
  ["Marcela Pinho", "1º Ano A", 5.9],
];
const TOP_STUDENTS: [string, string, number][] = [
  ["Beatriz Camargo", "3º Ano A", 9.6],
  ["Henrique Vasquez", "2º Ano A", 9.4],
  ["Lorena Salgado", "3º Ano A", 9.2],
  ["Matheus Bittencourt", "2º Ano A", 9.0],
  ["Sophia Rezende", "3º Ano D", 8.8],
  ["Bruno Antunes", "1º Ano A", 8.6],
];

// ── Tendência da média da escola (5 pontos) ───────────────────────────────────
const TREND: StaffTrendPoint[] = [
  { label: "Mar", media: 6.2 },
  { label: "Abr", media: 6.4 },
  { label: "Mai", media: 6.3 },
  { label: "Jun", media: 6.6 },
  { label: "Jul", media: 6.8 },
];

// ── Cobertura curricular (lacunas concentradas em Química) ─────────────────────
const GAP_PAIRS: [string, string][] = [
  ["stf-cls-1c", "stf-subj-qui"],
  ["stf-cls-2c", "stf-subj-qui"],
  ["stf-cls-3c", "stf-subj-qui"],
  ["stf-cls-3b", "stf-subj-qui"],
  ["stf-cls-1d", "stf-subj-his"],
  ["stf-cls-3d", "stf-subj-his"],
  ["stf-cls-2d", "stf-subj-fis"],
];

function buildCoverage(): StaffCoverage {
  const gapSet = new Set(GAP_PAIRS.map(([c, s]) => `${c}::${s}`));
  const covered: string[] = [];
  for (const c of CLASSES) {
    for (const s of SUBJECTS) {
      const key = `${c.id}::${s.id}`;
      if (!gapSet.has(key)) covered.push(key);
    }
  }
  const subjById = new Map(SUBJECTS.map((s) => [s.id, s]));
  const gaps = GAP_PAIRS.map(([cId, sId]) => ({
    classId: cId,
    className: classById.get(cId)!.name,
    subjectId: sId,
    subjectName: subjById.get(sId)!.name,
  }));
  return {
    subjects: SUBJECTS.map((s) => ({ id: s.id, name: s.name, short: s.short })),
    classes: CLASSES.map((c) => ({ id: c.id, name: c.name })),
    covered,
    gaps,
  };
}

// ── Desempenho por disciplina (acertividade + dificuldades) ───────────────────
const SUBJECT_PERF = [
  {
    subjectId: "stf-subj-qui", subjectName: "Química", avgPct: 58, totalAnswers: 358,
    topDifficulties: [
      { skill: "Estequiometria", avgPct: 39, count: 41 },
      { skill: "Ligações químicas", avgPct: 48, count: 34 },
      { skill: "Soluções e concentração", avgPct: 53, count: 26 },
    ],
  },
  {
    subjectId: "stf-subj-lp", subjectName: "Língua Portuguesa", avgPct: 66, totalAnswers: 466,
    topDifficulties: [
      { skill: "Análise sintática", avgPct: 54, count: 30 },
      { skill: "Interpretação de texto", avgPct: 59, count: 35 },
    ],
  },
  {
    subjectId: "stf-subj-fis", subjectName: "Física", avgPct: 68, totalAnswers: 428,
    topDifficulties: [
      { skill: "Cinemática vetorial", avgPct: 49, count: 31 },
      { skill: "Energia mecânica", avgPct: 58, count: 27 },
    ],
  },
  {
    subjectId: "stf-subj-bio", subjectName: "Biologia", avgPct: 70, totalAnswers: 441,
    topDifficulties: [
      { skill: "Genética mendeliana", avgPct: 52, count: 28 },
      { skill: "Ciclos biogeoquímicos", avgPct: 57, count: 21 },
    ],
  },
  {
    subjectId: "stf-subj-mat", subjectName: "Matemática", avgPct: 71, totalAnswers: 512,
    topDifficulties: [
      { skill: "Regra da cadeia", avgPct: 44, count: 38 },
      { skill: "Otimização", avgPct: 47, count: 29 },
      { skill: "Trigonometria", avgPct: 55, count: 33 },
    ],
  },
  {
    subjectId: "stf-subj-his", subjectName: "História", avgPct: 74, totalAnswers: 396,
    topDifficulties: [
      { skill: "Cronologia", avgPct: 61, count: 22 },
      { skill: "Análise de fontes", avgPct: 64, count: 19 },
    ],
  },
];

// ── Montagem do computed ──────────────────────────────────────────────────────
function buildComputed(): StaffComputed {
  const totalStudents = CLASSES.reduce((a, c) => a + c.students, 0);
  const totalExams = CLASSES.reduce((a, c) => a + c.exams, 0);
  const avgNum = CLASSES.reduce((a, c) => a + c.media, 0) / CLASSES.length;
  const classesInAlert = CLASSES.filter((c) => c.media < MIN).length;
  const pendingCount = PROFESSORS.reduce((a, p) => a + p.pending, 0);

  const classPerformance = CLASSES.map((c) => ({
    id: c.id,
    name: c.name,
    year: 2026,
    grade_level: c.grade,
    avg: c.media,
    totalExams: c.exams,
    belowMinPct: belowMinPct(c.media),
    status: statusOf(c.media),
  })).sort((a, b) => (a.avg ?? 999) - (b.avg ?? 999));

  const atRiskStudents = AT_RISK.map(([name, className, avg], i) => ({
    id: `stf-st-risk-${i + 1}`,
    name,
    className,
    avg: fmtNota(avg),
  }));

  const topStudents = TOP_STUDENTS.map(([name, className, avg], i) => ({
    id: `stf-st-top-${i + 1}`,
    name,
    className,
    avg: fmtNota(avg),
  }));

  const withScore = classPerformance.filter((c) => c.avg !== null);
  const topPerformingClasses = [...withScore].reverse().slice(0, 3).map((c) => ({
    id: c.id, name: c.name, avg: c.avg, totalExams: c.totalExams,
  }));
  const worstPerformingClasses = withScore.slice(0, 3).map((c) => ({
    id: c.id, name: c.name, avg: c.avg, totalExams: c.totalExams,
  }));

  const alerts = [
    ...worstPerformingClasses.map((c) => ({
      id: `alert-class-${c.id}`,
      type: "class" as const,
      severity: "high" as const,
      message: `${c.name}: média ${fmtNota(c.avg)} abaixo do mínimo (${MIN.toFixed(1)})`,
      cta: "Ver turma",
    })),
    {
      id: "alert-coverage-qui",
      type: "process" as const,
      severity: "medium" as const,
      message: "Química: 4 turmas sem avaliação no período",
      cta: "Ver cobertura",
    },
    {
      id: "alert-pending",
      type: "process" as const,
      severity: "medium" as const,
      message: `${pendingCount} correções pendentes de aprovação`,
      cta: "Ver pendências",
    },
  ];

  const distribution = [
    { range: "0–2", count: 6 },
    { range: "2–4", count: 22 },
    { range: "4–6", count: 78 },
    { range: "6–8", count: 170 },
    { range: "8–10", count: 80 },
  ];

  return {
    avgScore: fmtNota(avgNum),
    avgDelta: round1(TREND[TREND.length - 1].media - TREND[TREND.length - 2].media),
    classesInAlert,
    studentsAtRisk: atRiskStudents.length,
    pendingCount,
    totalStudents,
    totalExams,
    totalClasses: CLASSES.length,
    classPerformance,
    alerts,
    subjectPerformance: SUBJECT_PERF,
    distribution,
    atRiskStudents,
    topPerformingClasses,
    worstPerformingClasses,
    topStudents,
    criticalStudents: atRiskStudents.slice(0, 3),
    trend: TREND,
    teachersPerformance: buildTeachers(),
    coverage: buildCoverage(),
  };
}

let _bundle: StaffPreviewBundle | null = null;

/** Pacote completo do modo demo (memoizado — determinístico). */
export function previewStaffDashboard(): StaffPreviewBundle {
  if (_bundle) return _bundle;
  _bundle = {
    scope: {
      type: "school",
      schoolId: STAFF_SCHOOL_ID,
      schoolName: STAFF_SCHOOL_NAME,
      classIds: [],
      studentIds: [],
    },
    subjects: SUBJECTS.map((s) => ({ id: s.id, name: s.name })),
    classes: CLASSES.map((c) => ({ id: c.id, name: c.name })),
    teachers: PROFESSORS.map((p) => ({ id: p.id, name: p.name })),
    computed: buildComputed(),
  };
  return _bundle;
}
