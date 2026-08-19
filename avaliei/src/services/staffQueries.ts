/**
 * Queries for the Staff/Coordination area.
 * All queries respect staff_permissions scope.
 */
import { supabase } from "@/integrations/supabase/client";
import { isPreviewMock } from "@/data/previewMock";
import { previewStaffDashboard } from "@/data/previewStaffMock";

// ============================================
// SCOPE HELPERS
// ============================================

export interface StaffScope {
  type: "school" | "class" | "student";
  classIds: string[];
  studentIds: string[];
  schoolId: string;
  schoolName: string;
}

/** Fetch staff permissions and compute scope */
export async function getStaffScope(userId: string): Promise<StaffScope> {
  if (isPreviewMock()) return previewStaffDashboard().scope;

  const { data: user, error: userError } = await supabase
    .from("users")
    .select("school_id, schools(name)")
    .eq("id", userId)
    .single();

  if (userError) throw userError;

  const { data: permissions, error: permError } = await supabase
    .from("staff_permissions")
    .select("scope, class_id, student_id")
    .eq("staff_id", userId);

  if (permError) throw permError;

  const schoolId = user.school_id;
  const schoolName = (user as any).schools?.name ?? "";
  const hasSchoolScope = permissions?.some((p) => p.scope === "school");

  if (hasSchoolScope) {
    return { type: "school", classIds: [], studentIds: [], schoolId, schoolName };
  }

  const classIds = permissions
    ?.filter((p) => p.scope === "class" && p.class_id)
    .map((p) => p.class_id!) ?? [];

  const studentIds = permissions
    ?.filter((p) => p.scope === "student" && p.student_id)
    .map((p) => p.student_id!) ?? [];

  if (classIds.length > 0) {
    return { type: "class", classIds, studentIds, schoolId, schoolName };
  }

  return { type: "student", classIds: [], studentIds, schoolId, schoolName };
}

// ============================================
// PROFILE
// ============================================

export async function getStaffProfile(userId: string) {
  const { data, error } = await supabase
    .from("users")
    .select(`
      id, name, email, avatar_url, status, school_id,
      staff_profiles(staff_type, bio, phone)
    `)
    .eq("id", userId)
    .single();

  if (error) throw error;
  return data;
}

export async function getStaffSchool(schoolId: string) {
  const { data, error } = await supabase
    .from("schools")
    .select("id, name")
    .eq("id", schoolId)
    .single();

  if (error) throw error;
  return data;
}

export async function getStaffPermissions(userId: string) {
  const { data, error } = await supabase
    .from("staff_permissions")
    .select(`
      id, scope, class_id, student_id,
      can_view_dashboards, can_view_notes, can_message
    `)
    .eq("staff_id", userId);

  if (error) throw error;
  return data ?? [];
}

export async function getPermissionClassNames(classIds: string[]) {
  if (classIds.length === 0) return [];
  const { data, error } = await supabase
    .from("classes")
    .select("id, name, year")
    .in("id", classIds);
  if (error) throw error;
  return data ?? [];
}

export async function getPermissionStudentNames(studentIds: string[]) {
  if (studentIds.length === 0) return [];
  const { data, error } = await supabase
    .from("users")
    .select("id, name")
    .in("id", studentIds);
  if (error) throw error;
  return data ?? [];
}

export async function updateStaffProfile(userId: string, updates: { bio?: string; phone?: string }) {
  const { error } = await supabase
    .from("staff_profiles")
    .update(updates)
    .eq("user_id", userId);
  if (error) throw error;
}

export async function updateUserAvatar(userId: string, avatarUrl: string | null) {
  const { error } = await supabase
    .from("users")
    .update({ avatar_url: avatarUrl })
    .eq("id", userId);
  if (error) throw error;
}

// ============================================
// DASHBOARD — Scoped queries
// ============================================

/** Get classes within scope */
export async function getScopedClasses(scope: StaffScope) {
  if (isPreviewMock()) return previewStaffDashboard().classes;

  let query = supabase
    .from("classes")
    .select("id, name, year, grade_level, shift, school_id")
    .eq("school_id", scope.schoolId)
    .is("deleted_at", null);

  if (scope.type === "class") {
    query = query.in("id", scope.classIds);
  }

  const { data, error } = await query;
  if (error) throw error;
  return data ?? [];
}

/** Get subjects for the school */
export async function getScopedSubjects(schoolId: string) {
  if (isPreviewMock()) return previewStaffDashboard().subjects;

  const { data, error } = await supabase
    .from("subjects")
    .select("id, name, code")
    .eq("school_id", schoolId)
    .is("deleted_at", null);
  if (error) throw error;
  return data ?? [];
}

/** Get teachers assigned to scoped classes */
export async function getScopedTeachers(classIds: string[]) {
  if (isPreviewMock()) return previewStaffDashboard().teachers;

  if (classIds.length === 0) return [];
  const { data, error } = await supabase
    .from("teacher_assignments")
    .select("teacher_id, class_id, subject_id, teacher:users!teacher_assignments_teacher_id_fkey(id, name)")
    .in("class_id", classIds);
  if (error) throw error;

  // Deduplicate teachers
  const map = new Map<string, { id: string; name: string }>();
  for (const row of data ?? []) {
    const t = row.teacher as any;
    if (t && !map.has(t.id)) map.set(t.id, { id: t.id, name: t.name });
  }
  return Array.from(map.values());
}

/** Get exam instances within scope for dashboard calculations.
 *  Uses Supabase nested select to fetch templates → applications → instances → finals
 *  in a single round-trip, then flattens into the shape the dashboard consumes. */
export async function getScopedExamData(classIds: string[]) {
  // Demo: o computedData é sobrescrito pelo mock — não precisa dos dados crus.
  if (isPreviewMock()) return { instances: [], finals: [], applications: [], templates: [] };
  if (classIds.length === 0) return { instances: [], finals: [], applications: [], templates: [] };

  const { data: nestedTemplates, error } = await supabase
    .from("exam_templates")
    .select(`
      id, title, class_id, subject_id,
      exam_applications (
        id, exam_template_id, applied_by_teacher_id, status, applied_at,
        exam_instances (
          id, student_id, status, exam_application_id, opened_at, submitted_at, created_at,
          correction_finals (
            id, exam_instance_id, total_score, per_question_json, approved_at, approved_by_teacher_id
          )
        )
      )
    `)
    .in("class_id", classIds)
    .is("deleted_at", null);

  if (error) throw error;

  // Flatten the nested structure into the flat shape the existing computedData expects.
  const templates: any[] = [];
  const applications: any[] = [];
  const instances: any[] = [];
  const finals: any[] = [];

  for (const t of nestedTemplates ?? []) {
    const { exam_applications, ...templateRow } = t as any;
    templates.push(templateRow);
    for (const a of exam_applications ?? []) {
      const { exam_instances, ...appRow } = a;
      applications.push(appRow);
      for (const i of exam_instances ?? []) {
        const { correction_finals, ...instRow } = i;
        instances.push(instRow);
        // PostgREST returns correction_finals as a single object (not array)
        // because exam_instance_id has a UNIQUE constraint → 1-to-1 relationship.
        // It can also be null (no final yet) or an array on older Supabase versions.
        if (Array.isArray(correction_finals)) {
          finals.push(...correction_finals);
        } else if (correction_finals) {
          finals.push(correction_finals);
        }
      }
    }
  }

  return { instances, finals, applications, templates };
}

/** Get class students for scoped classes */
export async function getScopedStudents(classIds: string[]) {
  if (isPreviewMock()) return [];
  if (classIds.length === 0) return [];
  const { data, error } = await supabase
    .from("class_students")
    .select("id, class_id, student_id, student:users!class_students_student_id_fkey(id, name, email)")
    .in("class_id", classIds)
    .eq("status", "active");
  if (error) throw error;
  return data ?? [];
}

/**
 * Assignments professor↔turma↔disciplina (crus, sem dedupe) — base do cálculo
 * de desempenho por professor no modo real. No demo, o computedData é
 * sobrescrito pelo mock, então retorna vazio.
 */
export async function getScopedTeacherAssignments(classIds: string[]) {
  if (isPreviewMock()) return [] as {
    teacher_id: string;
    teacher_name: string;
    class_id: string;
    subject_id: string;
    subject_name: string;
  }[];
  if (classIds.length === 0) return [];
  const { data, error } = await supabase
    .from("teacher_assignments")
    .select("teacher_id, class_id, subject_id, teacher:users!teacher_assignments_teacher_id_fkey(id, name), subject:subjects(id, name)")
    .in("class_id", classIds);
  if (error) throw error;
  return (data ?? []).map((r: any) => ({
    teacher_id: r.teacher_id,
    teacher_name: r.teacher?.name ?? "Professor",
    class_id: r.class_id,
    subject_id: r.subject_id,
    subject_name: r.subject?.name ?? "",
  }));
}
