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

    const schoolId = "a0000000-0000-0000-0000-000000000001";
    const classId = "d0000000-0000-0000-0000-000000000001";

    const students = [
      { id: "b0000000-0000-0000-0000-000000000010", email: "lucas@aluno.com", name: "Lucas Oliveira" },
      { id: "b0000000-0000-0000-0000-000000000011", email: "maria@aluno.com", name: "Maria Santos" },
      { id: "b0000000-0000-0000-0000-000000000012", email: "pedro@aluno.com", name: "Pedro Almeida" },
    ];

    const results = [];

    for (const s of students) {
      // Create auth user with specific ID
      const { data, error } = await supabaseAdmin.auth.admin.createUser({
        id: s.id,
        email: s.email,
        password: "teste123",
        email_confirm: true,
      });

      if (error) {
        results.push({ email: s.email, error: error.message });
        continue;
      }

      // Upsert public.users
      await supabaseAdmin.from("users").upsert({
        id: s.id,
        email: s.email,
        name: s.name,
        role: "student",
        school_id: schoolId,
      });

      // Upsert class_students
      await supabaseAdmin.from("class_students").upsert(
        { class_id: classId, student_id: s.id, status: "active" },
        { onConflict: "class_id,student_id" }
      );

      // Upsert student_profiles
      await supabaseAdmin.from("student_profiles").upsert(
        { user_id: s.id, school_id: schoolId, enrollment_code: `ALU-${s.id.slice(-4)}` },
        { onConflict: "user_id" }
      );

      results.push({ email: s.email, password: "teste123", status: "created" });
    }

    return new Response(JSON.stringify({ success: true, results }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: err.message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
