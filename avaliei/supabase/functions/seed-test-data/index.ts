import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const supabaseAdmin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    const results: any[] = [];

    // 1) Create school
    const schoolId = "b0000000-0000-0000-0000-000000000001";
    const { error: schoolErr } = await supabaseAdmin.from("schools").upsert({
      id: schoolId,
      name: "Escola Modelo",
      address: "Rua Exemplo, 100 - Centro, Cidade Modelo - UF",
    }, { onConflict: "id" });
    results.push({ entity: "school", status: schoolErr ? schoolErr.message : "ok" });

    // 2) Create subject (Física)
    const subjectId = "d0000000-0000-0000-0000-000000000001";
    const { error: subjErr } = await supabaseAdmin.from("subjects").upsert({
      id: subjectId,
      name: "Física",
      code: "FIS",
      school_id: schoolId,
    }, { onConflict: "id" });
    results.push({ entity: "subject", status: subjErr ? subjErr.message : "ok" });

    // 3) Create class (1º Ano A - Ensino Médio)
    const classId = "e0000000-0000-0000-0000-000000000001";
    const { error: classErr } = await supabaseAdmin.from("classes").upsert({
      id: classId,
      name: "1º Ano A",
      school_id: schoolId,
      year: 2026,
      grade_level: "1º Ano - Ensino Médio",
      shift: "Manhã",
    }, { onConflict: "id" });
    results.push({ entity: "class", status: classErr ? classErr.message : "ok" });

    // Helper to create auth user + public.users row
    async function createUser(opts: {
      email: string; password: string; name: string;
      role: string; schoolId: string;
    }) {
      // Try create auth user
      const { data: authData, error: authError } = await supabaseAdmin.auth.admin.createUser({
        email: opts.email,
        password: opts.password,
        email_confirm: true,
      });

      let userId: string;

      if (authError) {
        if (authError.message?.includes("already been registered")) {
          // Fetch existing user id
          const { data: listData } = await supabaseAdmin.auth.admin.listUsers();
          const existing = listData?.users?.find((u: any) => u.email === opts.email);
          if (!existing) {
            return { email: opts.email, error: "exists but not found" };
          }
          userId = existing.id;
          // Update public.users in case it's missing
          await supabaseAdmin.from("users").upsert({
            id: userId,
            email: opts.email,
            name: opts.name,
            role: opts.role,
            school_id: opts.schoolId,
          }, { onConflict: "id" });
          return { email: opts.email, id: userId, status: "already exists, synced" };
        }
        return { email: opts.email, error: authError.message };
      }

      userId = authData.user.id;

      const { error: userError } = await supabaseAdmin.from("users").insert({
        id: userId,
        email: opts.email,
        name: opts.name,
        role: opts.role,
        school_id: opts.schoolId,
      });

      if (userError) {
        return { email: opts.email, id: userId, error: userError.message };
      }

      return { email: opts.email, id: userId, status: "created", password: opts.password };
    }

    // 4) Create teacher: Ana Souza
    const teacherResult = await createUser({
      email: "ana.souza@escola.exemplo.br",
      password: "demo-prof-2026",
      name: "Profª. Ana Souza",
      role: "teacher",
      schoolId: schoolId,
    });
    results.push({ entity: "teacher", ...teacherResult });

    if (teacherResult.id) {
      // Teacher profile
      await supabaseAdmin.from("teacher_profiles").upsert({
        user_id: teacherResult.id,
        bio: "Professora de Física do Ensino Médio no Escola Modelo.",
        academic_info: "Licenciatura em Física",
      }, { onConflict: "user_id" });

      // Teacher assignment
      await supabaseAdmin.from("teacher_assignments").upsert({
        id: "f0000000-0000-0000-0000-000000000001",
        teacher_id: teacherResult.id,
        class_id: classId,
        subject_id: subjectId,
        role: "main",
      }, { onConflict: "id" });
      results.push({ entity: "teacher_assignment", status: "ok" });
    }

    // 5) Create student: Bruno Lima
    const studentResult = await createUser({
      email: "bruno.lima@aluno.exemplo.br",
      password: "demo-aluno-2026",
      name: "Bruno Lima",
      role: "student",
      schoolId: schoolId,
    });
    results.push({ entity: "student", ...studentResult });

    if (studentResult.id) {
      // Student profile
      await supabaseAdmin.from("student_profiles").upsert({
        user_id: studentResult.id,
        school_id: schoolId,
        enrollment_code: "ESC-2026-001",
        grade_level: "1º Ano - Ensino Médio",
      }, { onConflict: "user_id" });

      // Enroll in class
      const { error: enrollErr } = await supabaseAdmin.from("class_students").upsert({
        id: "g0000000-0000-0000-0000-000000000001",
        class_id: classId,
        student_id: studentResult.id,
        status: "active",
      }, { onConflict: "id" });
      results.push({ entity: "enrollment", status: enrollErr ? enrollErr.message : "ok" });
    }

    return new Response(JSON.stringify({ success: true, results }, null, 2), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: err.message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
