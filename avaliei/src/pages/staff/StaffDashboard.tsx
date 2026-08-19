import { useAuth } from "@/contexts/AuthContext";
import { fmtNota } from "@/lib/utils";
import { useQuery } from "@tanstack/react-query";
import {
  getStaffScope,
  getScopedClasses,
  getScopedSubjects,
  getScopedExamData,
  getScopedStudents,
  getScopedTeacherAssignments,
} from "@/services/staffQueries";
import StateWrapper from "@/components/StateWrapper";
import AlertsList, { type AlertItem } from "@/components/staff/AlertsList";
import SectionHeader from "@/components/staff/SectionHeader";
import DuoSectionHeader from "@/components/staff/DuoSectionHeader";
import { IconTile, toneColor, type DuoTone, type DuoGlyphName } from "@/components/staff/DuoIcon";
import HealthGauge from "@/components/staff/HealthGauge";
import ClassPerformanceTable, { type ClassPerformanceRow } from "@/components/staff/ClassPerformanceTable";
import DistributionChart from "@/components/staff/DistributionChart";
import SubjectPerformanceCard from "@/components/staff/SubjectPerformanceCard";
import TrendChart from "@/components/staff/TrendChart";
import TeachersBySubject from "@/components/staff/TeachersBySubject";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Layers, Users, GraduationCap } from "lucide-react";
import { useMemo } from "react";
import { isPreviewMock } from "@/data/previewMock";
import { previewStaffDashboard } from "@/data/previewStaffMock";
import type { StaffComputed, StaffCoverage, StaffTeacherClass, StaffTeacherPerf, StaffTrendPoint } from "@/types/staff";

const MINIMUM_SCORE = 6.0;
// Filtros removidos do cabeçalho — objeto estável (sem filtragem no modo real).
const EMPTY_FILTERS = { subjectId: "", classId: "", teacherId: "" };

const round1 = (x: number) => Math.round(x * 10) / 10;
const MESES = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
function monthLabel(ym: string): string {
  const m = parseInt(ym.slice(5, 7), 10);
  return MESES[m - 1] ?? ym;
}

export default function StaffDashboard() {
  const { user } = useAuth();
  const demo = isPreviewMock();
  const preview = demo ? previewStaffDashboard() : null;
  const filters = EMPTY_FILTERS;

  // 1. Scope
  const { data: scope, isLoading: scopeLoading, error: scopeError } = useQuery({
    queryKey: ["staff-scope", user?.id],
    queryFn: () => getStaffScope(user!.id),
    enabled: !!user,
  });

  // 2. Dimensional data
  const { data: classes } = useQuery({
    queryKey: ["staff-classes", scope],
    queryFn: () => getScopedClasses(scope!),
    enabled: !!scope,
  });

  const { data: subjects } = useQuery({
    queryKey: ["staff-subjects", scope?.schoolId],
    queryFn: () => getScopedSubjects(scope!.schoolId),
    enabled: !!scope,
  });

  const classIds = useMemo(() => (classes ?? []).map((c) => c.id), [classes]);

  const { data: assignments } = useQuery({
    queryKey: ["staff-assignments", classIds],
    queryFn: () => getScopedTeacherAssignments(classIds),
    enabled: classIds.length > 0,
  });

  // 3. Exam data
  const { data: examData, isLoading: examLoading } = useQuery({
    queryKey: ["staff-exam-data", classIds],
    queryFn: () => getScopedExamData(classIds),
    enabled: classIds.length > 0,
  });

  // 4. Students
  const { data: students } = useQuery({
    queryKey: ["staff-students", classIds],
    queryFn: () => getScopedStudents(classIds),
    enabled: classIds.length > 0,
  });

  // ============================================
  // COMPUTED DATA (modo real — sobre os dados do Supabase)
  // ============================================
  const realComputed = useMemo<StaffComputed | null>(() => {
    if (!examData || !classes) return null;

    const { instances = [], finals = [], applications = [], templates = [] } = examData as any;
    const studentRows = (students ?? []) as any[];
    const classRows = classes as any[];

    // Lookup maps (O(n))
    const templateById = new Map<string, any>();
    for (const t of templates) templateById.set(t.id, t);

    const appById = new Map<string, any>();
    for (const a of applications) appById.set(a.id, a);

    const studentsByClassId = new Map<string, any[]>();
    const studentDataByStudentId = new Map<string, any>();
    for (const s of studentRows) {
      if (s.class_id) {
        const arr = studentsByClassId.get(s.class_id) ?? [];
        arr.push(s);
        studentsByClassId.set(s.class_id, arr);
      }
      if (s.student_id) studentDataByStudentId.set(s.student_id, s);
    }

    const classNameById = new Map<string, string>();
    for (const c of classRows) classNameById.set(c.id, c.name);

    // Filtro → templates alvo
    const templatesByClassId = new Map<string, any[]>();
    const templatesBySubjectId = new Map<string, any[]>();
    for (const t of templates) {
      if (t.class_id) {
        const arr = templatesByClassId.get(t.class_id) ?? [];
        arr.push(t);
        templatesByClassId.set(t.class_id, arr);
      }
      if (t.subject_id) {
        const arr = templatesBySubjectId.get(t.subject_id) ?? [];
        arr.push(t);
        templatesBySubjectId.set(t.subject_id, arr);
      }
    }

    let targetTemplateIds: Set<string> | null = null;
    if (filters.classId) {
      targetTemplateIds = new Set((templatesByClassId.get(filters.classId) ?? []).map((t: any) => t.id));
    }
    if (filters.subjectId) {
      const subjectIds = new Set((templatesBySubjectId.get(filters.subjectId) ?? []).map((t: any) => t.id));
      targetTemplateIds = targetTemplateIds
        ? new Set([...targetTemplateIds].filter((id) => subjectIds.has(id)))
        : subjectIds;
    }

    let filteredInstances: any[] = instances;
    let filteredFinals: any[] = finals;
    if (targetTemplateIds) {
      const targetAppIds = new Set<string>();
      for (const a of applications) {
        if (targetTemplateIds.has(a.exam_template_id)) targetAppIds.add(a.id);
      }
      filteredInstances = instances.filter((i: any) => targetAppIds.has(i.exam_application_id));
      const targetInstanceIds = new Set(filteredInstances.map((i: any) => i.id));
      filteredFinals = finals.filter((f: any) => targetInstanceIds.has(f.exam_instance_id));
    }

    const instanceById = new Map<string, any>();
    for (const i of filteredInstances) instanceById.set(i.id, i);

    // Média geral
    const scores = filteredFinals.map((f: any) => Number(f.total_score)).filter((s: number) => !isNaN(s));
    const avgScore = scores.length > 0 ? scores.reduce((a: number, b: number) => a + b, 0) / scores.length : 0;

    // Bucketiza por turma e por aluno em uma passada
    const classScores = new Map<string, number[]>();
    const studentScores = new Map<string, number[]>();
    for (const final of filteredFinals) {
      const inst = instanceById.get(final.exam_instance_id);
      if (!inst) continue;
      const score = Number(final.total_score);
      const sArr = studentScores.get(inst.student_id) ?? [];
      sArr.push(score);
      studentScores.set(inst.student_id, sArr);

      const app = appById.get(inst.exam_application_id);
      if (!app) continue;
      const tmpl = templateById.get(app.exam_template_id);
      if (!tmpl?.class_id) continue;
      const cArr = classScores.get(tmpl.class_id) ?? [];
      cArr.push(score);
      classScores.set(tmpl.class_id, cArr);
    }

    let classesInAlert = 0;
    const classAvgMap = new Map<string, number>();
    classScores.forEach((sc, cId) => {
      const avg = sc.reduce((a, b) => a + b, 0) / sc.length;
      classAvgMap.set(cId, avg);
      if (avg < MINIMUM_SCORE) classesInAlert++;
    });

    let studentsAtRisk = 0;
    const studentAvgMap = new Map<string, number>();
    studentScores.forEach((sc, sId) => {
      const avg = sc.reduce((a, b) => a + b, 0) / sc.length;
      studentAvgMap.set(sId, avg);
      if (avg < MINIMUM_SCORE) studentsAtRisk++;
    });

    // Pendências
    const approvedInstanceIds = new Set(filteredFinals.map((f: any) => f.exam_instance_id));
    const pendingInstances = filteredInstances.filter(
      (i: any) => (i.status === "submitted" || i.status === "corrected") && !approvedInstanceIds.has(i.id),
    );

    // Contagem de avaliações por turma
    const instCountByClass = new Map<string, number>();
    const pendingByClass = new Map<string, number>();
    for (const i of filteredInstances) {
      const app = appById.get(i.exam_application_id);
      if (!app) continue;
      const tmpl = templateById.get(app.exam_template_id);
      if (!tmpl?.class_id) continue;
      instCountByClass.set(tmpl.class_id, (instCountByClass.get(tmpl.class_id) ?? 0) + 1);
    }
    for (const i of pendingInstances) {
      const app = appById.get(i.exam_application_id);
      if (!app) continue;
      const tmpl = templateById.get(app.exam_template_id);
      if (!tmpl?.class_id) continue;
      pendingByClass.set(tmpl.class_id, (pendingByClass.get(tmpl.class_id) ?? 0) + 1);
    }

    // Desempenho por turma
    const classPerformance: ClassPerformanceRow[] = classRows
      .map((cls: any) => {
        const avg = classAvgMap.get(cls.id) ?? null;
        const studentsInClass = studentsByClassId.get(cls.id) ?? [];
        const totalStudentsInClass = studentsInClass.length;
        let belowMin = 0;
        for (const s of studentsInClass) {
          const sAvg = studentAvgMap.get(s.student_id);
          if (sAvg !== undefined && sAvg < MINIMUM_SCORE) belowMin++;
        }
        const status = (avg === null ? "sem dados" : avg < MINIMUM_SCORE ? "alerta" : "ok") as ClassPerformanceRow["status"];
        return {
          id: cls.id,
          name: cls.name,
          year: cls.year,
          grade_level: cls.grade_level,
          avg,
          totalExams: instCountByClass.get(cls.id) ?? 0,
          belowMinPct: totalStudentsInClass > 0 ? Math.round((belowMin / totalStudentsInClass) * 100) : 0,
          status,
        };
      })
      .sort((a, b) => (a.avg ?? 999) - (b.avg ?? 999));

    // Alertas
    const alerts: AlertItem[] = [];
    classPerformance.forEach((cp) => {
      if (cp.status === "alerta") {
        alerts.push({
          id: `class-${cp.id}`,
          type: "class",
          severity: "high",
          message: `${cp.name}: média ${fmtNota(cp.avg)} abaixo do mínimo (${MINIMUM_SCORE.toFixed(1)})`,
          cta: "Ver turma",
        });
      }
    });
    if (pendingInstances.length > 5) {
      alerts.push({
        id: "pending-corrections",
        type: "process",
        severity: "medium",
        message: `${pendingInstances.length} correções pendentes de aprovação`,
        cta: "Ver pendências",
      });
    }

    // Desempenho por disciplina (acertividade + dificuldades)
    const subjectNameById = new Map<string, string>();
    for (const s of subjects ?? []) subjectNameById.set(s.id, (s as any).name);

    type SubjectBucket = {
      subjectName: string;
      totalScore: number;
      totalMax: number;
      totalQuestions: number;
      skills: Map<string, { total: number; count: number }>;
    };
    const subjectMap = new Map<string, SubjectBucket>();
    for (const final of filteredFinals) {
      const inst = instanceById.get(final.exam_instance_id);
      if (!inst) continue;
      const app = appById.get(inst.exam_application_id);
      if (!app) continue;
      const tmpl = templateById.get(app.exam_template_id);
      if (!tmpl?.subject_id) continue;
      const subjectId = tmpl.subject_id;
      let bucket = subjectMap.get(subjectId);
      if (!bucket) {
        bucket = { subjectName: subjectNameById.get(subjectId) ?? "Disciplina", totalScore: 0, totalMax: 0, totalQuestions: 0, skills: new Map() };
        subjectMap.set(subjectId, bucket);
      }
      const raw = final.per_question_json;
      const questions: any[] = Array.isArray(raw) ? raw : raw && typeof raw === "object" ? Object.values(raw) : [];
      for (const q of questions) {
        const score = Number(q?.score ?? 0);
        const max = Number(q?.max_score ?? q?.max ?? 1);
        if (!isNaN(score) && !isNaN(max) && max > 0) {
          bucket.totalScore += score;
          bucket.totalMax += max;
          bucket.totalQuestions += 1;
        }
        const tags = Array.isArray(q?.skill_tags) ? q.skill_tags : [];
        const pct = max > 0 ? (score / max) * 100 : 0;
        for (const tag of tags) {
          const sb = bucket.skills.get(tag) ?? { total: 0, count: 0 };
          sb.total += pct;
          sb.count += 1;
          bucket.skills.set(tag, sb);
        }
      }
    }
    const subjectPerformance = Array.from(subjectMap.entries())
      .map(([subjectId, bucket]) => ({
        subjectId,
        subjectName: bucket.subjectName,
        avgPct: bucket.totalMax > 0 ? Math.round((bucket.totalScore / bucket.totalMax) * 100) : 0,
        totalAnswers: bucket.totalQuestions,
        topDifficulties: Array.from(bucket.skills.entries())
          .map(([skill, { total, count }]) => ({ skill, avgPct: Math.round(total / count), count }))
          .sort((a, b) => a.avgPct - b.avgPct)
          .slice(0, 5),
      }))
      .sort((a, b) => a.avgPct - b.avgPct);

    // Distribuição
    const distribution = [
      { range: "0–2", count: 0 },
      { range: "2–4", count: 0 },
      { range: "4–6", count: 0 },
      { range: "6–8", count: 0 },
      { range: "8–10", count: 0 },
    ];
    for (const score of scores) {
      if (score < 2) distribution[0].count++;
      else if (score < 4) distribution[1].count++;
      else if (score < 6) distribution[2].count++;
      else if (score < 8) distribution[3].count++;
      else distribution[4].count++;
    }

    // Alunos em risco
    const atRiskStudents = Array.from(studentAvgMap.entries())
      .filter(([, avg]) => avg < MINIMUM_SCORE)
      .map(([sId, avg]) => {
        const studentData = studentDataByStudentId.get(sId);
        const className = studentData?.class_id ? classNameById.get(studentData.class_id) ?? "—" : "—";
        return { id: sId, name: (studentData?.student as any)?.name ?? "Aluno", className, avg: fmtNota(avg), classId: studentData?.class_id };
      })
      .sort((a, b) => Number(a.avg) - Number(b.avg));

    // Diagnóstico (derivado)
    const classesWithScores = classPerformance.filter((c) => c.avg !== null);
    const toSummary = (c: ClassPerformanceRow) => ({ id: c.id, name: c.name, avg: c.avg, totalExams: c.totalExams });
    const topPerformingClasses = [...classesWithScores].reverse().slice(0, 3).map(toSummary);
    const worstPerformingClasses = classesWithScores.slice(0, 3).map(toSummary);

    const topStudents = Array.from(studentAvgMap.entries())
      .filter(([, avg]) => avg >= 8.5)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([sId, avg]) => {
        const sd = studentDataByStudentId.get(sId);
        return { id: sId, name: (sd?.student as any)?.name ?? "Aluno", className: sd?.class_id ? classNameById.get(sd.class_id) ?? "—" : "—", avg: fmtNota(avg) };
      });
    const criticalStudents = atRiskStudents.slice(0, 3).map((s) => ({ id: s.id, name: s.name, className: s.className, avg: s.avg }));

    // Tendência da média no tempo (por mês de aplicação)
    const trendAgg = new Map<string, { sum: number; count: number }>();
    for (const final of filteredFinals) {
      const inst = instanceById.get(final.exam_instance_id);
      if (!inst) continue;
      const app = appById.get(inst.exam_application_id);
      if (!app?.applied_at) continue;
      const score = Number(final.total_score);
      if (isNaN(score)) continue;
      const ym = String(app.applied_at).slice(0, 7);
      const e = trendAgg.get(ym) ?? { sum: 0, count: 0 };
      e.sum += score;
      e.count += 1;
      trendAgg.set(ym, e);
    }
    const trend: StaffTrendPoint[] = Array.from(trendAgg.entries())
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([ym, e]) => ({ label: monthLabel(ym), media: round1(e.sum / e.count) }))
      .slice(-6);
    const avgDelta = trend.length >= 2 ? round1(trend[trend.length - 1].media - trend[trend.length - 2].media) : null;

    // Desempenho por professor (via assignments)
    const assignmentRows = (assignments ?? []) as any[];
    const teacherMap = new Map<string, { name: string; subjects: Set<string>; classIds: Set<string> }>();
    for (const a of assignmentRows) {
      let e = teacherMap.get(a.teacher_id);
      if (!e) {
        e = { name: a.teacher_name, subjects: new Set(), classIds: new Set() };
        teacherMap.set(a.teacher_id, e);
      }
      if (a.subject_name) e.subjects.add(a.subject_name);
      if (a.class_id) e.classIds.add(a.class_id);
    }
    const appsByTeacher = new Map<string, number>();
    for (const a of applications) {
      const tid = a.applied_by_teacher_id;
      if (!tid) continue;
      appsByTeacher.set(tid, (appsByTeacher.get(tid) ?? 0) + 1);
    }
    const teachersPerformance: StaffTeacherPerf[] = Array.from(teacherMap.entries())
      .map(([tid, e]) => {
        const tClasses = Array.from(e.classIds)
          .map((cid) => {
            const avg = classAvgMap.get(cid) ?? null;
            const status = (avg === null ? "sem dados" : avg < MINIMUM_SCORE ? "alerta" : "ok") as StaffTeacherClass["status"];
            return { id: cid, name: classNameById.get(cid) ?? "Turma", avg, status };
          })
          .sort((a, b) => (a.avg ?? 999) - (b.avg ?? 999));
        const withData = tClasses.filter((c) => c.avg !== null);
        const avg = withData.length ? round1(withData.reduce((s, c) => s + (c.avg as number), 0) / withData.length) : null;
        return {
          id: tid,
          name: e.name,
          subject: Array.from(e.subjects).join(", ") || "—",
          classesCount: e.classIds.size,
          avg,
          classesInAlert: tClasses.filter((c) => c.status === "alerta").length,
          examsApplied: appsByTeacher.get(tid) ?? 0,
          pending: Array.from(e.classIds).reduce((s, cid) => s + (pendingByClass.get(cid) ?? 0), 0),
          classes: tClasses,
        };
      })
      .sort((a, b) => b.classesInAlert - a.classesInAlert || (a.avg ?? 999) - (b.avg ?? 999));

    // Cobertura curricular (turma × disciplina com template no período)
    const coveredSet = new Set<string>();
    for (const t of templates) if (t.class_id && t.subject_id) coveredSet.add(`${t.class_id}::${t.subject_id}`);
    const covSubjects = (subjects ?? []).map((s: any) => ({ id: s.id, name: s.name, short: String(s.code || s.name || "").slice(0, 3) }));
    const covClasses = classRows.map((c: any) => ({ id: c.id, name: c.name }));
    const gaps: StaffCoverage["gaps"] = [];
    for (const c of covClasses) {
      for (const s of covSubjects) {
        if (!coveredSet.has(`${c.id}::${s.id}`)) gaps.push({ classId: c.id, className: c.name, subjectId: s.id, subjectName: s.name });
      }
    }
    const coverage: StaffCoverage = { subjects: covSubjects, classes: covClasses, covered: Array.from(coveredSet), gaps };

    return {
      avgScore: fmtNota(avgScore),
      avgDelta,
      classesInAlert,
      studentsAtRisk,
      pendingCount: pendingInstances.length,
      totalStudents: studentRows.length,
      totalExams: filteredInstances.length,
      totalClasses: classRows.length,
      classPerformance,
      alerts,
      subjectPerformance,
      distribution,
      atRiskStudents,
      topPerformingClasses,
      worstPerformingClasses,
      topStudents,
      criticalStudents,
      trend,
      teachersPerformance,
      coverage,
    };
  }, [examData, classes, students, subjects, assignments, filters]);

  // ============================================
  // Demo sobrescreve o computed; real vem do Supabase.
  // ============================================
  const computedData: StaffComputed | null = demo ? preview!.computed : realComputed;
  const schoolName = demo ? preview!.scope.schoolName : scope?.schoolName;

  const loading = demo ? false : scopeLoading || examLoading;
  const ready = !loading && !!computedData;

  return (
    <div className="mx-auto max-w-[1280px] space-y-10">
      <StateWrapper loading={demo ? false : scopeLoading} error={scopeError ? "Erro ao verificar permissões." : null}>
        {/* Loading */}
        {!ready && (
          <div className="animate-fade-in space-y-6">
            <Skeleton className="h-64 w-full rounded-3xl" />
            <Skeleton className="h-12 w-80 mx-auto rounded-full" />
            <Skeleton className="h-64 w-full rounded-3xl" />
          </div>
        )}

        {ready && computedData && (
          <>
            {/* CABEÇALHO — hero cockpit + (distribuição · tendência) */}
            <section className="staff-reveal space-y-4" style={{ animationDelay: "0ms" }}>
              <HealthGauge
                score={computedData.avgScore}
                totalClasses={computedData.totalClasses}
                totalStudents={computedData.totalStudents}
                classesInAlert={computedData.classesInAlert}
                studentsAtRisk={computedData.studentsAtRisk}
                pendingCount={computedData.pendingCount}
                schoolName={schoolName}
              />
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="elevated-card p-5 md:p-6">
                  <header className="flex items-center gap-3 mb-4">
                    <IconTile glyph="bars" tone="primary" size={40} />
                    <h3 className="font-display text-lg font-extrabold text-foreground leading-none">
                      Distribuição de desempenho
                    </h3>
                  </header>
                  <DistributionChart data={computedData.distribution} />
                </div>
                <div className="elevated-card p-5 md:p-6">
                  <header className="flex items-center gap-3 mb-4">
                    <IconTile glyph="trend" tone="success" size={40} />
                    <h3 className="font-display text-lg font-extrabold text-foreground leading-none">
                      Tendência da média
                    </h3>
                  </header>
                  <TrendChart data={computedData.trend} compact />
                </div>
              </div>
            </section>

            {/* ABAS — Turmas · Alunos · Professores (logo após o índice) */}
            <Tabs defaultValue="turmas" className="staff-reveal space-y-8" style={{ animationDelay: "120ms" }}>
              <div className="flex justify-center">
                <TabsList className="gap-1">
                  <TabsTrigger value="turmas" className="gap-1.5 px-6">
                    <Layers className="h-4 w-4" /> Turmas
                  </TabsTrigger>
                  <TabsTrigger value="alunos" className="gap-1.5 px-6">
                    <Users className="h-4 w-4" /> Alunos
                  </TabsTrigger>
                  <TabsTrigger value="professores" className="gap-1.5 px-6">
                    <GraduationCap className="h-4 w-4" /> Professores
                  </TabsTrigger>
                </TabsList>
              </div>

              {/* ── TURMAS ── */}
              <TabsContent value="turmas" className="space-y-8 mt-0 focus-visible:outline-none">
                <DuoSectionHeader
                  glyph="books"
                  tone="primary"
                  title="Desempenho turma a turma"
                  kicker="Quem está no azul e quem precisa de atenção neste período."
                />

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  <RankMiniList
                    title="Turmas em destaque"
                    tone="success"
                    items={computedData.topPerformingClasses.map((c) => ({ id: c.id, primary: c.name, secondary: `${c.totalExams} avaliações`, value: fmtNota(c.avg) }))}
                    empty="Sem turmas acima do mínimo ainda."
                  />
                  <RankMiniList
                    title="Turmas em alerta"
                    tone="destructive"
                    items={computedData.worstPerformingClasses.filter((c) => (c.avg ?? 99) < MINIMUM_SCORE).map((c) => ({ id: c.id, primary: c.name, secondary: `${c.totalExams} avaliações`, value: fmtNota(c.avg) }))}
                    empty="Nenhuma turma abaixo do mínimo neste período."
                  />
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                  <div className="lg:col-span-8 elevated-card p-5 md:p-6">
                    <header className="flex items-center gap-3 mb-4">
                      <IconTile glyph="book" tone="primary" size={40} />
                      <h3 className="font-display text-lg font-extrabold text-foreground leading-none">
                        Todas as turmas
                      </h3>
                    </header>
                    <ClassPerformanceTable rows={computedData.classPerformance} />
                  </div>
                  <div className="lg:col-span-4 elevated-card p-5 md:p-6">
                    <AlertsList alerts={computedData.alerts} />
                  </div>
                </div>

                <div className="elevated-card p-5 md:p-6">
                  <header className="flex items-center gap-3 mb-5">
                    <IconTile glyph="bars" tone="accent" size={40} />
                    <h3 className="font-display text-lg font-extrabold text-foreground leading-none">
                      Desempenho por disciplina
                    </h3>
                  </header>
                  <SubjectPerformanceCard items={computedData.subjectPerformance} maxVisible={4} />
                </div>
              </TabsContent>

              {/* ── ALUNOS ── */}
              <TabsContent value="alunos" className="space-y-8 mt-0 focus-visible:outline-none">
                <SectionHeader number="02" eyebrow="ALUNOS" title="Quem precisa de atenção" />

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  <RankMiniList
                    title="Alunos destaque"
                    tone="success"
                    items={computedData.topStudents.map((s) => ({ id: s.id, primary: s.name, secondary: s.className, value: s.avg }))}
                    empty="Sem alunos com média ≥ 8,5 no período."
                  />
                  <RankMiniList
                    title="Alunos prioritários"
                    tone="destructive"
                    items={computedData.criticalStudents.map((s) => ({ id: s.id, primary: s.name, secondary: s.className, value: s.avg }))}
                    empty="Nenhum aluno em situação de risco."
                  />
                </div>
              </TabsContent>

              {/* ── PROFESSORES ── */}
              <TabsContent value="professores" className="space-y-8 mt-0 focus-visible:outline-none">
                <SectionHeader
                  number="03"
                  eyebrow="PROFESSORES"
                  title="Professores por disciplina"
                  kicker="Cada disciplina reúne os professores responsáveis, com a média das suas turmas."
                />
                <TeachersBySubject rows={computedData.teachersPerformance} />
              </TabsContent>
            </Tabs>
          </>
        )}
      </StateWrapper>
    </div>
  );
}

// ── Mini-lista de ranking (forças × fraquezas de uma dimensão) ────────────────
// Medalhas do pódio de destaque, tiradas da própria paleta (ouro/prata/bronze).
const PODIUM_TONES: DuoTone[] = ["warning", "neutral", "duo-orange"];

function RankMiniList({
  title,
  tone,
  items,
  empty,
}: {
  title: string;
  tone: "success" | "destructive";
  items: { id: string; primary: string; secondary: string; value: string }[];
  empty: string;
}) {
  const glyph: DuoGlyphName = tone === "success" ? "trophy" : "alert";
  const valueColor = toneColor(tone);
  return (
    <div className="elevated-card p-5 md:p-6">
      <header className="flex items-center gap-3 mb-4">
        <IconTile glyph={glyph} tone={tone} size={40} />
        <h3 className="font-display text-lg font-extrabold text-foreground leading-none">{title}</h3>
      </header>
      {items.length === 0 ? (
        <p className="text-sm text-muted-foreground font-medium py-2">{empty}</p>
      ) : (
        <ul className="space-y-2">
          {items.map((item, idx) => {
            const medalTone: DuoTone = tone === "success" ? PODIUM_TONES[idx] ?? "warning" : "destructive";
            return (
              <li key={item.id} className="flex items-center gap-3 py-1.5">
                <span className="duo-medal" style={{ backgroundColor: toneColor(medalTone) }}>
                  {idx + 1}
                </span>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-bold text-foreground truncate">{item.primary}</p>
                  <p className="text-[11px] font-semibold text-muted-foreground truncate">{item.secondary}</p>
                </div>
                <span
                  className="font-display text-xl font-extrabold tabular-nums leading-none shrink-0"
                  style={{ color: valueColor }}
                >
                  {item.value}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
