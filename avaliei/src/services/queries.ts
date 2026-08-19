/**
 * Base queries for connecting pages to the database.
 * These replace the mock data layer progressively.
 */
import { supabase } from "@/integrations/supabase/client";
import {
  isPreviewMock,
  previewTeacherClasses,
  previewClassStudents,
  previewClassDashboard,
  previewClassInsights,
  previewApplicationTitles,
  previewClassIdsWithInsights,
  previewStudentProfile,
  type PreviewStudentProfile,
  previewStudentHome,
  type PreviewStudentHome,
  type PreviewSubjectSummary,
  previewStudentEssays,
  previewStudentInsights,
} from "@/data/previewMock";

// ============================================
// TEACHER QUERIES
// ============================================

/** Get classes where the teacher is assigned */
export async function getTeacherClasses(teacherId: string) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  if (isPreviewMock()) return previewTeacherClasses as any;
  const { data, error } = await supabase
    .from("teacher_assignments")
    .select(`
      id,
      role,
      subject:subjects(id, name, code),
      class:classes(id, name, year, grade_level, shift, school_id, class_students(count))
    `)
    .eq("teacher_id", teacherId);

  if (error) throw error;
  return data;
}

/** Get students enrolled in a class */
export async function getClassStudents(classId: string) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  if (isPreviewMock()) return previewClassStudents as any;
  const { data, error } = await supabase
    .from("class_students")
    .select(`
      id,
      enrolled_at,
      status,
      student:users!class_students_student_id_fkey(id, name, email, avatar_url)
    `)
    .eq("class_id", classId)
    .eq("status", "active");

  if (error) throw error;
  return data;
}

/** Get class dashboard: averages, pending corrections, needs */
export async function getClassDashboard(classId: string) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  if (isPreviewMock()) return previewClassDashboard as any;
  // Get all exam applications for this class
  const { data: applications, error: appError } = await supabase
    .from("exam_applications")
    .select(`
      id,
      status,
      applied_at,
      exam_template:exam_templates!inner(id, title, class_id, subject_id)
    `)
    .eq("exam_template.class_id", classId);

  if (appError) throw appError;

  // Get instances with corrections
  const appIds = (applications ?? []).map((a) => a.id);
  if (appIds.length === 0) return { applications: [], instances: [], corrections: [] };

  const { data: instances, error: instError } = await supabase
    .from("exam_instances")
    .select(`
      id,
      student_id,
      status,
      exam_application_id,
      correction_finals(total_score, per_question_json)
    `)
    .in("exam_application_id", appIds);

  if (instError) throw instError;

  return { applications: applications ?? [], instances: instances ?? [] };
}

/** Get all exam templates created by this teacher (drafts + published) */
export async function getTeacherExamTemplates(teacherId: string) {
  const { data, error } = await supabase
    .from("exam_templates")
    .select(`
      id, title, description, status, created_at,
      subject:subjects(id, name),
      class:classes(id, name, year),
      exam_questions(count)
    `)
    .eq("created_by_teacher_id", teacherId)
    .is("deleted_at", null)
    .order("created_at", { ascending: false });

  if (error) throw error;
  return data ?? [];
}

/** Publish a draft exam template */
export async function publishExamTemplate(templateId: string) {
  const { error } = await supabase
    .from("exam_templates")
    .update({ status: "published" })
    .eq("id", templateId);
  if (error) throw error;
}

/** Soft-delete an exam template (sets deleted_at) */
export async function deleteExamTemplate(templateId: string) {
  const { error } = await supabase
    .from("exam_templates")
    .update({ deleted_at: new Date().toISOString() })
    .eq("id", templateId);
  if (error) throw error;
}

// ============================================
// STUDENT QUERIES
// ============================================

/** Get student's own profile + enrollment info */
export async function getStudentProfile(studentId: string) {
  const { data, error } = await supabase
    .from("users")
    .select(`
      id, name, email, avatar_url, status,
      student_profiles(enrollment_code, grade_level)
    `)
    .eq("id", studentId)
    .single();

  if (error) throw error;
  return data;
}

/** Get student's classes with subjects */
export async function getStudentClasses(studentId: string) {
  const { data, error } = await supabase
    .from("class_students")
    .select(`
      id,
      status,
      class:classes(
        id, name, year, grade_level,
        teacher_assignments(
          teacher:users!teacher_assignments_teacher_id_fkey(name),
          subject:subjects(id, name)
        )
      )
    `)
    .eq("student_id", studentId)
    .eq("status", "active");

  if (error) throw error;
  return data;
}

/** Get student's exam instances with corrections */
export async function getStudentExams(studentId: string) {
  const { data, error } = await supabase
    .from("exam_instances")
    .select(`
      id,
      status,
      opened_at,
      submitted_at,
      exam_application:exam_applications(
        id,
        status,
        applied_at,
        exam_template:exam_templates(
          id, title, description,
          subject:subjects(name),
          class:classes(name, year),
          exam_questions(points)
        )
      ),
      correction_drafts(total_score, student_note, strengths_json, weaknesses_json, per_question_json),
      correction_finals(total_score, final_note_to_student, per_question_json, approved_at)
    `)
    .eq("student_id", studentId)
    .order("created_at", { ascending: false });

  if (error) throw error;
  return data;
}

/** Get student's aggregated skill performance from correction finals */
export async function getStudentSkillPerformance(studentId: string) {
  const { data, error } = await supabase
    .from("correction_finals")
    .select(`
      per_question_json,
      exam_instance:exam_instances!inner(student_id)
    `)
    .eq("exam_instance.student_id", studentId);

  if (error) throw error;

  // Aggregate skill tags from per_question_json
  const skillMap = new Map<string, { total: number; count: number }>();

  for (const correction of data ?? []) {
    const questions = (correction.per_question_json as any[]) ?? [];
    for (const q of questions) {
      const tags = q.skill_tags ?? [];
      const score = q.score ?? 0;
      const max = q.max_score ?? 1;
      const pct = max > 0 ? (score / max) * 100 : 0;
      for (const tag of tags) {
        const existing = skillMap.get(tag) ?? { total: 0, count: 0 };
        existing.total += pct;
        existing.count += 1;
        skillMap.set(tag, existing);
      }
    }
  }

  return Array.from(skillMap.entries()).map(([skill, { total, count }]) => ({
    skill,
    value: Math.round(total / count),
  }));
}

/**
 * Painel completo do aluno (página do professor). Em modo demo devolve o perfil
 * de exemplo derivado da matriz aluno×questão; em modo real monta um perfil
 * enxuto a partir das queries existentes (sem o breakdown por questão, que ainda
 * não tem fonte real ligada) — best-effort, nunca lança.
 */
export async function getStudentDashboard(studentId: string): Promise<PreviewStudentProfile> {
  if (isPreviewMock()) return previewStudentProfile(studentId);

  const profile = await getStudentProfile(studentId).catch(() => null);

  let exams: PreviewStudentProfile["exams"] = [];
  let evolucao: PreviewStudentProfile["evolucao"] = [];
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const raw = (await getStudentExams(studentId)) as any[];
    const mapped = (raw ?? []).map((r) => {
      const final = (r.correction_finals ?? [])[0];
      const nota = typeof final?.total_score === "number" ? final.total_score : null;
      const applied = r.exam_application?.applied_at ?? r.opened_at ?? null;
      return {
        id: r.id as string,
        title: (r.exam_application?.exam_template?.title as string) ?? "Avaliação",
        status: r.status as string,
        nota,
        max: 10,
        applied,
      };
    });
    mapped.sort((a, b) => String(a.applied ?? "").localeCompare(String(b.applied ?? "")));
    exams = mapped.map(({ applied, ...e }) => { void applied; return e; });
    evolucao = mapped
      .filter((e) => e.nota != null)
      .map((e) => ({ exam_title: e.title, aluno: e.nota, turma: null }));
  } catch {
    /* mantém vazio */
  }

  // A saúde acadêmica gerada pela IA é a melhor fonte de skills/diagnóstico;
  // o cruzamento por skill_tags fica como fallback para provas antigas.
  let skills: PreviewStudentProfile["skills"] = [];
  let pontosFortesIa: string[] = [];
  let necessidadesIa: string[] = [];
  let className = "";
  let subjectName = "";
  try {
    const insights = await getStudentInsights(studentId);
    // Mais rico primeiro: o insight com mais tópicos caracteriza melhor o aluno.
    const principal = [...insights].sort(
      (a, b) => (b.insight_json?.topicos?.length ?? 0) - (a.insight_json?.topicos?.length ?? 0),
    )[0];
    const ins = principal?.insight_json;
    if (ins?.topicos?.length) {
      skills = ins.topicos.map((t) => ({
        topic: t.topico,
        aluno: Math.round(t.desempenho * 100) / 10,
        turma: 0, // sem comparativo de turma nesta fase
      }));
      pontosFortesIa = ins.pontos_fortes ?? [];
      necessidadesIa = ins.necessidades ?? [];
      className = principal?.class?.name ?? "";
      subjectName = principal?.subject?.name ?? "";
    }
  } catch {
    /* sem insights: cai no fallback abaixo */
  }
  if (skills.length === 0) {
    try {
      const sk = await getStudentSkillPerformance(studentId);
      skills = sk.map((s) => ({ topic: s.skill, aluno: Math.round(s.value) / 10, turma: 7 }));
    } catch {
      /* mantém vazio */
    }
  }

  const notas = evolucao.map((e) => e.aluno).filter((n): n is number => typeof n === "number");
  const media = notas.length ? Math.round((notas.reduce((a, b) => a + b, 0) / notas.length) * 10) / 10 : 0;
  const delta = notas.length >= 2 ? Math.round((notas[notas.length - 1] - notas[notas.length - 2]) * 10) / 10 : null;

  const fortes = skills.filter((s) => s.aluno >= 7).sort((a, b) => b.aluno - a.aluno);
  const fracas = skills.filter((s) => s.aluno < 6).sort((a, b) => a.aluno - b.aluno);

  return {
    id: studentId,
    name: profile?.name ?? "Aluno",
    email: profile?.email ?? "",
    className,
    subjectName,
    media,
    mediaTurma: 0,
    delta,
    rankingPos: 0,
    rankingTotal: 0,
    entregues: exams.filter((e) => e.nota != null).length,
    pendentes: exams.filter((e) => e.nota == null).length,
    skills,
    evolucao,
    exams,
    questoes: [],
    // Texto da IA quando existe; senão a derivação mecânica "tópico: nota".
    pontosFortes: pontosFortesIa.length
      ? pontosFortesIa.slice(0, 3)
      : fortes.slice(0, 3).map((s) => `${s.topic}: ${s.aluno.toString().replace(".", ",")}`),
    necessidades: necessidadesIa.length
      ? necessidadesIa.slice(0, 3)
      : fracas.slice(0, 3).map((s) => `${s.topic}: ${s.aluno.toString().replace(".", ",")}`),
  };
}

/**
 * Home do aluno (portal do estudante) — painel de DESEMPENHO por disciplina.
 * Em modo demo devolve um cenário multi-disciplina de exemplo; em modo real
 * monta a partir das queries existentes (disciplinas via matrículas, médias via
 * correction_finals agrupadas por disciplina) — best-effort, nunca lança.
 */
export async function getStudentHome(studentId: string): Promise<PreviewStudentHome> {
  if (isPreviewMock()) return previewStudentHome();

  const r1 = (x: number) => Math.round(x * 10) / 10;
  const profile = await getStudentProfile(studentId).catch(() => null);

  // Disciplinas matriculadas (nome + professor), keyed por nome.
  const bySubject = new Map<string, { name: string; teacher: string; notas: { nota: number; when: string }[] }>();
  let className = "";
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const classes = (await getStudentClasses(studentId)) as any[];
    for (const cs of classes ?? []) {
      const cls = cs.class;
      if (cls?.name && !className) className = cls.name;
      for (const ta of cls?.teacher_assignments ?? []) {
        const name = ta.subject?.name;
        if (!name) continue;
        if (!bySubject.has(name)) bySubject.set(name, { name, teacher: ta.teacher?.name ?? "", notas: [] });
      }
    }
  } catch {
    /* mantém vazio */
  }

  // Notas por disciplina, a partir das provas corrigidas (correction_finals).
  const evolFlat: { nota: number; when: string }[] = [];
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const raw = (await getStudentExams(studentId)) as any[];
    for (const r of raw ?? []) {
      const name = r.exam_application?.exam_template?.subject?.name;
      const final = (r.correction_finals ?? [])[0];
      const nota = typeof final?.total_score === "number" ? final.total_score : null;
      if (!name || nota == null) continue;
      const when = final?.approved_at ?? r.submitted_at ?? r.opened_at ?? "";
      const entry = bySubject.get(name) ?? { name, teacher: "", notas: [] };
      entry.notas.push({ nota, when });
      bySubject.set(name, entry);
      evolFlat.push({ nota, when });
    }
  } catch {
    /* mantém vazio */
  }

  // Tópicos por disciplina vêm da saúde acadêmica gerada pela IA a partir dos
  // pareceres (student_insights) — é o que alimenta o radar de domínio.
  const topicsBySubject = new Map<string, { topic: string; value: number }[]>();
  try {
    for (const ins of await getStudentInsights(studentId)) {
      const subjectName = ins.subject?.name;
      const topicos = ins.insight_json?.topicos ?? [];
      if (!subjectName || topicos.length === 0) continue;
      topicsBySubject.set(
        subjectName,
        topicos.map((t) => ({ topic: t.topico, value: r1(t.desempenho * 10) })),
      );
    }
  } catch {
    /* sem insights ainda: o radar simplesmente não aparece */
  }

  const subjects: PreviewSubjectSummary[] = [...bySubject.values()]
    .map((e, idx) => {
      const notas = [...e.notas].sort((a, b) => String(a.when).localeCompare(String(b.when)));
      const vals = notas.map((n) => n.nota);
      const media = vals.length ? r1(vals.reduce((a, b) => a + b, 0) / vals.length) : 0;
      return {
        id: `subj-${idx}`,
        name: e.name,
        teacher: e.teacher,
        media,
        delta: vals.length >= 2 ? r1(vals[vals.length - 1] - vals[vals.length - 2]) : null,
        avaliacoes: vals.length,
        ultimaNota: vals.length ? vals[vals.length - 1] : 0,
        topics: topicsBySubject.get(e.name) ?? [],
      };
    })
    .filter((s) => s.avaliacoes > 0)
    .sort((a, b) => b.media - a.media);

  const media = subjects.length ? r1(subjects.reduce((a, s) => a + s.media, 0) / subjects.length) : 0;
  const avaliacoesFeitas = subjects.reduce((a, s) => a + s.avaliacoes, 0);

  const evol = evolFlat.sort((a, b) => String(a.when).localeCompare(String(b.when)));
  const delta = evol.length >= 2 ? r1(evol[evol.length - 1].nota - evol[evol.length - 2].nota) : null;

  return {
    id: studentId,
    name: profile?.name ?? "Aluno",
    className,
    schoolName: "",
    media,
    delta,
    avaliacoesFeitas,
    totalDisciplinas: subjects.length,
    subjects,
    radar: subjects.map((s) => ({ subject: s.name, value: s.media })),
    evolucao: evol.map((e, i) => ({ exam_title: `Avaliação ${i + 1}`, aluno: e.nota, turma: null })),
    melhorDisciplina: subjects[0]?.name ?? "",
    piorDisciplina: subjects[subjects.length - 1]?.name ?? "",
  };
}

// ============================================
// ESSAY QUERIES (Teacher)
// ============================================

/** Get essay templates created by this teacher */
export async function getTeacherEssays(teacherId: string) {
  const { data, error } = await supabase
    .from("essay_templates")
    .select(`
      *,
      class:classes(id, name, year, grade_level),
      subject:subjects(id, name)
    `)
    .eq("teacher_id", teacherId)
    .order("created_at", { ascending: false });

  if (error) throw error;
  return data ?? [];
}

/** Create a new essay template */
export async function createEssayTemplate(payload: {
  teacher_id: string;
  class_id: string;
  subject_id: string;
  title: string;
  theme: string;
  instructions?: string;
  max_grade: number;
  deadline?: string;
  status: "draft" | "published";
}) {
  const { data, error } = await supabase
    .from("essay_templates")
    .insert(payload)
    .select()
    .single();

  if (error) throw error;
  return data;
}

// ============================================
// ESSAY QUERIES (Student)
// ============================================

/** Get published essays for a student's enrolled classes */
export async function getStudentEssays(studentId: string) {
  if (isPreviewMock()) return previewStudentEssays as unknown as unknown[];
  const { data, error } = await supabase
    .from("essay_templates")
    .select(`
      *,
      class:classes(id, name, year),
      subject:subjects(id, name),
      essay_submissions(id, student_id, file_url, status, submitted_at, essay_corrections(id, status, ai_score_normalized, final_score, reading_confidence))
    `)
    .eq("status", "published")
    .order("created_at", { ascending: false });

  if (error) {
    console.error("[getStudentEssays] error:", error);
    throw error;
  }
  console.log("[getStudentEssays] data:", data);
  return data ?? [];
}

/** Submit an essay file */
export async function createEssaySubmission(payload: {
  essay_template_id: string;
  student_id: string;
  file_url: string;
  file_type: string;
  file_name: string;
}) {
  const { data, error } = await supabase
    .from("essay_submissions")
    .insert(payload)
    .select()
    .single();

  if (error) throw error;
  return data;
}

// ============================================
// ESSAY CORRECTION QUERIES
// ============================================

const DEFAULT_CORRECTION_CRITERIA = `Avalie a redação considerando os seguintes critérios:

⚠️ CRITÉRIO ELIMINATÓRIO — TEMA:
Antes de qualquer avaliação, verifique se a redação aborda o tema proposto.
Se a redação FUGIR DO TEMA (tangenciar, ignorar ou tratar de assunto diferente),
a nota deve ser ZERO em TODAS as dimensões, independentemente da qualidade do texto.
Justifique claramente a fuga do tema no comentário geral.

Caso a redação esteja dentro do tema, avalie normalmente:
- Introdução (200 pts): apresentação clara do tema, contextualização e tese.
- Desenvolvimento (400 pts): argumentação consistente, uso de exemplos, coesão entre parágrafos.
- Conclusão (200 pts): retomada da tese, proposta de intervenção ou síntese.
- Gramática e ortografia (100 pts): correção gramatical, pontuação, concordância.
- Coesão e coerência (100 pts): uso de conectivos, progressão temática, clareza.
Total: 1000 pontos.`;

/** Get teacher's correction criteria, returns default text if not set */
export async function getTeacherCorrectionCriteria(teacherId: string): Promise<string> {
  const { data, error } = await supabase
    .from("users")
    .select("correction_criteria")
    .eq("id", teacherId)
    .single();

  if (error) throw error;
  return data?.correction_criteria ?? DEFAULT_CORRECTION_CRITERIA;
}

/** Save teacher's correction criteria */
export async function updateTeacherCorrectionCriteria(
  teacherId: string,
  criteria: string
): Promise<void> {
  const { error } = await supabase
    .from("users")
    .update({ correction_criteria: criteria })
    .eq("id", teacherId);

  if (error) throw error;
}

/** Get essay correction result for a submission (student or teacher) */
export async function getEssayCorrection(submissionId: string) {
  const { data, error } = await supabase
    .from("essay_corrections")
    .select("*")
    .eq("essay_submission_id", submissionId)
    .single();

  if (error && error.code !== "PGRST116") throw error; // PGRST116 = not found
  return data ?? null;
}

// ============================================
// EXAM APPROVAL QUEUE (Teacher)
// ============================================

/** Get exams pending teacher approval */
export async function getApprovalQueue(teacherId: string) {
  const { data, error } = await supabase
    .from("exam_instances")
    .select(`
      id,
      student_id,
      status,
      student:users!exam_instances_student_id_fkey(name, email),
      exam_application:exam_applications!inner(
        id,
        exam_template:exam_templates!inner(
          id, title, class_id,
          subject:subjects(name)
        )
      ),
      correction_drafts(id, total_score, student_note, teacher_note)
    `)
    .in("status", ["submitted", "corrected"])
    .order("submitted_at", { ascending: true });

  if (error) throw error;

  // Filter only instances where teacher is assigned to the class
  // (RLS already handles this, but we can double-check)
  return data ?? [];
}

/** Get applied exams for a teacher */
export async function getTeacherAppliedExams(teacherId: string) {
  const { data, error } = await supabase
    .from("exam_applications")
    .select(`
      id,
      status,
      applied_at,
      exam_template:exam_templates(id, title, description, status,
        subject:subjects(name),
        class:classes(name, year)
      ),
      exam_instances(id, student_id, status,
        student:users!exam_instances_student_id_fkey(name)
      )
    `)
    .eq("applied_by_teacher_id", teacherId)
    .order("applied_at", { ascending: false });

  if (error) throw error;
  return data ?? [];
}

/** ── Pivot v2: insights por turma (tabela class_insights) ──────────────────
 * A tabela ainda não está nos types gerados do Supabase — os casts abaixo
 * saem quando integrations/supabase/types.ts for regenerado. */
import type { ClassInsightRow, StudentInsightRow } from "@/types/insights";

/**
 * Saúde acadêmica do aluno (uma linha por turma+disciplina). A RLS já restringe
 * o acesso — o aluno lê apenas os PRÓPRIOS insights prontos; o professor, os da
 * turma dele. Os pareceres por questão continuam invisíveis ao aluno.
 */
export async function getStudentInsights(studentId: string): Promise<StudentInsightRow[]> {
  if (isPreviewMock()) return previewStudentInsights;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase as any)
    .from("student_insights")
    .select("*, subject:subjects(name), class:classes(name)")
    .eq("student_id", studentId)
    .eq("status", "pronto");
  if (error) throw error;
  return (data ?? []) as StudentInsightRow[];
}

export async function getClassInsights(classId: string, subjectId?: string): Promise<ClassInsightRow[]> {
  if (isPreviewMock()) return previewClassInsights;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let query = (supabase as any)
    .from("class_insights")
    .select("*")
    .eq("class_id", classId);
  // Uma turma tem várias disciplinas/professores — sem o filtro, o painel de
  // Física mostraria o consolidado de Matemática.
  if (subjectId) query = query.eq("subject_id", subjectId);
  const { data, error } = await query.order("gerado_em", { ascending: false, nullsFirst: false });
  if (error) throw error;
  return (data ?? []) as ClassInsightRow[];
}

/** Títulos das provas (para rotular insights por avaliação). */
export async function getApplicationTitles(applicationIds: string[]): Promise<Record<string, string>> {
  if (isPreviewMock()) return previewApplicationTitles;
  if (applicationIds.length === 0) return {};
  const { data, error } = await supabase
    .from("exam_applications")
    .select("id, exam_template:exam_templates!inner(title)")
    .in("id", applicationIds);
  if (error) throw error;
  const map: Record<string, string> = {};
  for (const row of (data ?? []) as unknown as { id: string; exam_template: { title: string | null } | null }[]) {
    map[row.id] = row.exam_template?.title ?? "Prova";
  }
  return map;
}

/** Turmas do professor que já têm insight pronto (badge no ClassCard). */
export async function getClassIdsWithInsights(classIds: string[], teacherId: string): Promise<Set<string>> {
  if (isPreviewMock()) return previewClassIdsWithInsights;
  if (classIds.length === 0) return new Set();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase as any)
    .from("class_insights")
    .select("class_id")
    .in("class_id", classIds)
    .eq("teacher_id", teacherId)
    .eq("status", "pronto");
  if (error) throw error;
  return new Set(((data ?? []) as { class_id: string }[]).map(r => r.class_id));
}
