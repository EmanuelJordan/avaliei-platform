-- =============================================
-- SETUP COMPLETO - AVALIEI
-- Execute este SQL no SQL Editor do seu novo projeto Supabase
-- =============================================

-- =============================================
-- PASSO 1: ENUMS
-- =============================================
CREATE TYPE public.app_role AS ENUM ('admin_school', 'teacher', 'student', 'staff');
CREATE TYPE public.staff_type AS ENUM ('coordinator', 'pedagogue', 'psychologist', 'secretary', 'other');
CREATE TYPE public.enrollment_status AS ENUM ('active', 'transferred', 'inactive');
CREATE TYPE public.assignment_role AS ENUM ('main', 'assistant');
CREATE TYPE public.permission_scope AS ENUM ('school', 'class', 'student');
CREATE TYPE public.exam_template_status AS ENUM ('draft', 'published');
CREATE TYPE public.exam_application_status AS ENUM ('draft', 'open', 'closed');
CREATE TYPE public.exam_instance_status AS ENUM ('open', 'submitted', 'corrected', 'approved');
CREATE TYPE public.user_status AS ENUM ('active', 'inactive');

-- =============================================
-- PASSO 2: TABELAS
-- =============================================

-- 1) SCHOOLS
CREATE TABLE public.schools (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  cnpj TEXT,
  address TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ
);

-- 2) USERS
CREATE TABLE public.users (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  role public.app_role NOT NULL,
  status public.user_status NOT NULL DEFAULT 'active',
  avatar_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  UNIQUE(school_id, email)
);

CREATE INDEX idx_users_school_id ON public.users(school_id);
CREATE INDEX idx_users_role ON public.users(role);
CREATE INDEX idx_users_email ON public.users(email);

-- 3) TEACHER_PROFILES
CREATE TABLE public.teacher_profiles (
  user_id UUID PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  academic_info TEXT,
  bio TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 4) STUDENT_PROFILES
CREATE TABLE public.student_profiles (
  user_id UUID PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  enrollment_code TEXT NOT NULL,
  grade_level TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(school_id, enrollment_code)
);

CREATE INDEX idx_student_profiles_school ON public.student_profiles(school_id);

-- 5) STAFF_PROFILES
CREATE TABLE public.staff_profiles (
  user_id UUID PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  staff_type public.staff_type NOT NULL,
  bio TEXT,
  phone TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 6) SUBJECTS
CREATE SEQUENCE IF NOT EXISTS public.subjects_external_id_seq START WITH 1001;

CREATE TABLE public.subjects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  code TEXT,
  external_id INTEGER NOT NULL DEFAULT nextval('public.subjects_external_id_seq') UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  UNIQUE(school_id, name)
);

ALTER SEQUENCE public.subjects_external_id_seq OWNED BY public.subjects.external_id;

CREATE INDEX idx_subjects_school ON public.subjects(school_id);

-- 7) CLASSES
CREATE TABLE public.classes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  year INTEGER NOT NULL,
  grade_level TEXT,
  shift TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  UNIQUE(school_id, year, name)
);

CREATE INDEX idx_classes_school ON public.classes(school_id);
CREATE INDEX idx_classes_year ON public.classes(year);

-- 8) CLASS_STUDENTS
CREATE TABLE public.class_students (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  class_id UUID NOT NULL REFERENCES public.classes(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  enrolled_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  status public.enrollment_status NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(class_id, student_id)
);

CREATE INDEX idx_class_students_class ON public.class_students(class_id);
CREATE INDEX idx_class_students_student ON public.class_students(student_id);

-- 9) TEACHER_ASSIGNMENTS
CREATE TABLE public.teacher_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  class_id UUID NOT NULL REFERENCES public.classes(id) ON DELETE CASCADE,
  subject_id UUID NOT NULL REFERENCES public.subjects(id) ON DELETE CASCADE,
  role public.assignment_role NOT NULL DEFAULT 'main',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(teacher_id, class_id, subject_id)
);

CREATE INDEX idx_teacher_assignments_teacher ON public.teacher_assignments(teacher_id);
CREATE INDEX idx_teacher_assignments_class ON public.teacher_assignments(class_id);
CREATE INDEX idx_teacher_assignments_subject ON public.teacher_assignments(subject_id);

-- 10) STAFF_PERMISSIONS
CREATE TABLE public.staff_permissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  staff_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  scope public.permission_scope NOT NULL,
  class_id UUID REFERENCES public.classes(id) ON DELETE CASCADE,
  student_id UUID REFERENCES public.users(id) ON DELETE CASCADE,
  can_view_dashboards BOOLEAN NOT NULL DEFAULT false,
  can_view_notes BOOLEAN NOT NULL DEFAULT false,
  can_message BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_staff_permissions_staff ON public.staff_permissions(staff_id);

-- 11) EXAM_TEMPLATES
CREATE TABLE public.exam_templates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  class_id UUID NOT NULL REFERENCES public.classes(id) ON DELETE CASCADE,
  subject_id UUID NOT NULL REFERENCES public.subjects(id) ON DELETE CASCADE,
  created_by_teacher_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT,
  status public.exam_template_status NOT NULL DEFAULT 'draft',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ
);

CREATE INDEX idx_exam_templates_class ON public.exam_templates(class_id);
CREATE INDEX idx_exam_templates_subject ON public.exam_templates(subject_id);
CREATE INDEX idx_exam_templates_teacher ON public.exam_templates(created_by_teacher_id);

-- 12) EXAM_QUESTIONS
CREATE TABLE public.exam_questions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  exam_template_id UUID NOT NULL REFERENCES public.exam_templates(id) ON DELETE CASCADE,
  number INTEGER NOT NULL,
  statement TEXT NOT NULL,
  answer_key TEXT,
  points NUMERIC(5,2) NOT NULL DEFAULT 1.0,
  skill_tags JSONB DEFAULT '[]'::jsonb,
  image_url TEXT,
  -- Discursivas: tamanho (em unidades de altura) do quadro de resposta com borda
  -- impresso na prova; NULL = padrão. Ver migrations/2026-06-13_answer_space_lines.sql.
  answer_space_lines INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(exam_template_id, number)
);

CREATE INDEX idx_exam_questions_template ON public.exam_questions(exam_template_id);

-- 13) EXAM_APPLICATIONS
CREATE TABLE public.exam_applications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  exam_template_id UUID NOT NULL REFERENCES public.exam_templates(id) ON DELETE CASCADE,
  applied_by_teacher_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  status public.exam_application_status NOT NULL DEFAULT 'draft',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_exam_applications_template ON public.exam_applications(exam_template_id);
CREATE INDEX idx_exam_applications_teacher ON public.exam_applications(applied_by_teacher_id);

-- 14) EXAM_INSTANCES
CREATE TABLE public.exam_instances (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  exam_application_id UUID NOT NULL REFERENCES public.exam_applications(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  status public.exam_instance_status NOT NULL DEFAULT 'open',
  opened_at TIMESTAMPTZ DEFAULT now(),
  submitted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(exam_application_id, student_id)
);

CREATE INDEX idx_exam_instances_application ON public.exam_instances(exam_application_id);
CREATE INDEX idx_exam_instances_student ON public.exam_instances(student_id);
CREATE INDEX idx_exam_instances_status ON public.exam_instances(status);

-- 15) ANSWER_SHEETS
CREATE TABLE public.answer_sheets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  exam_instance_id UUID NOT NULL REFERENCES public.exam_instances(id) ON DELETE CASCADE UNIQUE,
  answers_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  attachments JSONB,
  submitted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_answer_sheets_instance ON public.answer_sheets(exam_instance_id);

-- 16) CORRECTION_DRAFTS
CREATE TABLE public.correction_drafts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  exam_instance_id UUID NOT NULL REFERENCES public.exam_instances(id) ON DELETE CASCADE UNIQUE,
  total_score NUMERIC(5,2),
  per_question_json JSONB DEFAULT '[]'::jsonb,
  strengths_json JSONB DEFAULT '[]'::jsonb,
  weaknesses_json JSONB DEFAULT '[]'::jsonb,
  student_note TEXT,
  teacher_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_correction_drafts_instance ON public.correction_drafts(exam_instance_id);

-- 17) CORRECTION_FINALS
CREATE TABLE public.correction_finals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  exam_instance_id UUID NOT NULL REFERENCES public.exam_instances(id) ON DELETE CASCADE UNIQUE,
  total_score NUMERIC(5,2) NOT NULL,
  per_question_json JSONB DEFAULT '[]'::jsonb,
  final_note_to_student TEXT,
  final_note_to_teacher TEXT,
  approved_by_teacher_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  approved_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_correction_finals_instance ON public.correction_finals(exam_instance_id);
CREATE INDEX idx_correction_finals_teacher ON public.correction_finals(approved_by_teacher_id);

-- =============================================
-- PASSO 3: TRIGGER updated_at
-- =============================================
CREATE OR REPLACE FUNCTION public.handle_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOR tbl IN
    SELECT unnest(ARRAY[
      'schools','users','teacher_profiles','student_profiles','staff_profiles',
      'subjects','classes','class_students','teacher_assignments','staff_permissions',
      'exam_templates','exam_questions','exam_applications','exam_instances',
      'answer_sheets','correction_drafts','correction_finals'
    ])
  LOOP
    EXECUTE format('CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at()', tbl);
  END LOOP;
END;
$$;

-- =============================================
-- PASSO 4: HELPER FUNCTIONS (SECURITY DEFINER)
-- =============================================
CREATE OR REPLACE FUNCTION public.get_user_role(_user_id UUID)
RETURNS public.app_role
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$ SELECT role FROM public.users WHERE id = _user_id AND deleted_at IS NULL LIMIT 1; $$;

CREATE OR REPLACE FUNCTION public.get_user_school_id(_user_id UUID)
RETURNS UUID
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$ SELECT school_id FROM public.users WHERE id = _user_id AND deleted_at IS NULL LIMIT 1; $$;

CREATE OR REPLACE FUNCTION public.is_admin_of_school(_user_id UUID, _school_id UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$ SELECT EXISTS (SELECT 1 FROM public.users WHERE id = _user_id AND school_id = _school_id AND role = 'admin_school' AND deleted_at IS NULL); $$;

CREATE OR REPLACE FUNCTION public.belongs_to_school(_user_id UUID, _school_id UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$ SELECT EXISTS (SELECT 1 FROM public.users WHERE id = _user_id AND school_id = _school_id AND deleted_at IS NULL); $$;

CREATE OR REPLACE FUNCTION public.is_teacher_of_class(_teacher_id UUID, _class_id UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$ SELECT EXISTS (SELECT 1 FROM public.teacher_assignments WHERE teacher_id = _teacher_id AND class_id = _class_id); $$;

CREATE OR REPLACE FUNCTION public.is_student_in_class(_student_id UUID, _class_id UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$ SELECT EXISTS (SELECT 1 FROM public.class_students WHERE student_id = _student_id AND class_id = _class_id AND status = 'active'); $$;

CREATE OR REPLACE FUNCTION public.get_class_school_id(_class_id UUID)
RETURNS UUID
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$ SELECT school_id FROM public.classes WHERE id = _class_id LIMIT 1; $$;

-- =============================================
-- PASSO 5: ENABLE RLS
-- =============================================
ALTER TABLE public.schools ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teacher_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subjects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.classes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.class_students ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teacher_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exam_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exam_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exam_applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exam_instances ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.answer_sheets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.correction_drafts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.correction_finals ENABLE ROW LEVEL SECURITY;

-- =============================================
-- PASSO 6: RLS POLICIES
-- =============================================

-- SCHOOLS
CREATE POLICY "Users can view own school" ON public.schools
  FOR SELECT TO authenticated
  USING (public.belongs_to_school(auth.uid(), id));

CREATE POLICY "Admin can manage school" ON public.schools
  FOR ALL TO authenticated
  USING (public.is_admin_of_school(auth.uid(), id))
  WITH CHECK (public.is_admin_of_school(auth.uid(), id));

-- USERS
CREATE POLICY "Users can view same school users" ON public.users
  FOR SELECT TO authenticated
  USING (public.belongs_to_school(auth.uid(), school_id));

CREATE POLICY "Users can update self" ON public.users
  FOR UPDATE TO authenticated
  USING (id = auth.uid())
  WITH CHECK (id = auth.uid());

CREATE POLICY "Admin can manage users" ON public.users
  FOR ALL TO authenticated
  USING (public.is_admin_of_school(auth.uid(), school_id))
  WITH CHECK (public.is_admin_of_school(auth.uid(), school_id));

-- TEACHER_PROFILES
CREATE POLICY "Teacher can view/update own profile" ON public.teacher_profiles
  FOR ALL TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

CREATE POLICY "Same school can view teacher profiles" ON public.teacher_profiles
  FOR SELECT TO authenticated
  USING (public.belongs_to_school(auth.uid(), (SELECT school_id FROM public.users WHERE id = user_id)));

-- STUDENT_PROFILES
CREATE POLICY "Student can view/update own profile" ON public.student_profiles
  FOR ALL TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

CREATE POLICY "Same school can view student profiles" ON public.student_profiles
  FOR SELECT TO authenticated
  USING (public.belongs_to_school(auth.uid(), school_id));

CREATE POLICY "Admin can manage student profiles" ON public.student_profiles
  FOR ALL TO authenticated
  USING (public.is_admin_of_school(auth.uid(), school_id))
  WITH CHECK (public.is_admin_of_school(auth.uid(), school_id));

-- STAFF_PROFILES
CREATE POLICY "Staff can view/update own profile" ON public.staff_profiles
  FOR ALL TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

CREATE POLICY "Admin can manage staff profiles" ON public.staff_profiles
  FOR ALL TO authenticated
  USING (public.is_admin_of_school(auth.uid(), (SELECT school_id FROM public.users WHERE id = user_id)))
  WITH CHECK (public.is_admin_of_school(auth.uid(), (SELECT school_id FROM public.users WHERE id = user_id)));

-- SUBJECTS
CREATE POLICY "Same school can view subjects" ON public.subjects
  FOR SELECT TO authenticated
  USING (public.belongs_to_school(auth.uid(), school_id));

CREATE POLICY "Admin can manage subjects" ON public.subjects
  FOR ALL TO authenticated
  USING (public.is_admin_of_school(auth.uid(), school_id))
  WITH CHECK (public.is_admin_of_school(auth.uid(), school_id));

-- CLASSES
CREATE POLICY "Same school can view classes" ON public.classes
  FOR SELECT TO authenticated
  USING (public.belongs_to_school(auth.uid(), school_id));

CREATE POLICY "Admin can manage classes" ON public.classes
  FOR ALL TO authenticated
  USING (public.is_admin_of_school(auth.uid(), school_id))
  WITH CHECK (public.is_admin_of_school(auth.uid(), school_id));

-- CLASS_STUDENTS
CREATE POLICY "View class students" ON public.class_students
  FOR SELECT TO authenticated
  USING (
    student_id = auth.uid()
    OR public.is_teacher_of_class(auth.uid(), class_id)
    OR public.is_admin_of_school(auth.uid(), public.get_class_school_id(class_id))
    OR public.belongs_to_school(auth.uid(), public.get_class_school_id(class_id))
  );

CREATE POLICY "Admin can manage class students" ON public.class_students
  FOR ALL TO authenticated
  USING (public.is_admin_of_school(auth.uid(), public.get_class_school_id(class_id)))
  WITH CHECK (public.is_admin_of_school(auth.uid(), public.get_class_school_id(class_id)));

-- TEACHER_ASSIGNMENTS
CREATE POLICY "View teacher assignments" ON public.teacher_assignments
  FOR SELECT TO authenticated
  USING (
    teacher_id = auth.uid()
    OR public.belongs_to_school(auth.uid(), public.get_class_school_id(class_id))
  );

CREATE POLICY "Admin can manage assignments" ON public.teacher_assignments
  FOR ALL TO authenticated
  USING (public.is_admin_of_school(auth.uid(), public.get_class_school_id(class_id)))
  WITH CHECK (public.is_admin_of_school(auth.uid(), public.get_class_school_id(class_id)));

-- STAFF_PERMISSIONS
CREATE POLICY "Staff can view own permissions" ON public.staff_permissions
  FOR SELECT TO authenticated
  USING (staff_id = auth.uid());

CREATE POLICY "Admin can manage staff permissions" ON public.staff_permissions
  FOR ALL TO authenticated
  USING (public.is_admin_of_school(auth.uid(), (SELECT school_id FROM public.users WHERE id = staff_id)))
  WITH CHECK (public.is_admin_of_school(auth.uid(), (SELECT school_id FROM public.users WHERE id = staff_id)));

-- EXAM_TEMPLATES
CREATE POLICY "View exam templates" ON public.exam_templates
  FOR SELECT TO authenticated
  USING (
    created_by_teacher_id = auth.uid()
    OR public.is_teacher_of_class(auth.uid(), class_id)
    OR public.belongs_to_school(auth.uid(), public.get_class_school_id(class_id))
  );

CREATE POLICY "Teacher can manage own templates" ON public.exam_templates
  FOR INSERT TO authenticated
  WITH CHECK (
    created_by_teacher_id = auth.uid()
    AND public.is_teacher_of_class(auth.uid(), class_id)
  );

CREATE POLICY "Teacher can update own templates" ON public.exam_templates
  FOR UPDATE TO authenticated
  USING (created_by_teacher_id = auth.uid())
  WITH CHECK (created_by_teacher_id = auth.uid());

CREATE POLICY "Admin can manage exam templates" ON public.exam_templates
  FOR ALL TO authenticated
  USING (public.is_admin_of_school(auth.uid(), public.get_class_school_id(class_id)))
  WITH CHECK (public.is_admin_of_school(auth.uid(), public.get_class_school_id(class_id)));

-- EXAM_QUESTIONS
CREATE POLICY "View exam questions" ON public.exam_questions
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.exam_templates et
      WHERE et.id = exam_template_id
      AND (
        et.created_by_teacher_id = auth.uid()
        OR public.is_teacher_of_class(auth.uid(), et.class_id)
        OR public.belongs_to_school(auth.uid(), public.get_class_school_id(et.class_id))
      )
    )
  );

CREATE POLICY "Student can view questions for their exams" ON public.exam_questions
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM exam_instances ei
      JOIN exam_applications ea ON ea.id = ei.exam_application_id
      WHERE ea.exam_template_id = exam_questions.exam_template_id
        AND ei.student_id = auth.uid()
    )
  );

CREATE POLICY "Teacher can manage questions" ON public.exam_questions
  FOR ALL TO authenticated
  USING (
    EXISTS (SELECT 1 FROM public.exam_templates et WHERE et.id = exam_template_id AND et.created_by_teacher_id = auth.uid())
  )
  WITH CHECK (
    EXISTS (SELECT 1 FROM public.exam_templates et WHERE et.id = exam_template_id AND et.created_by_teacher_id = auth.uid())
  );

-- EXAM_APPLICATIONS
CREATE POLICY "View exam applications" ON public.exam_applications
  FOR SELECT TO authenticated
  USING (
    applied_by_teacher_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.exam_templates et
      WHERE et.id = exam_template_id
      AND (
        public.is_teacher_of_class(auth.uid(), et.class_id)
        OR public.belongs_to_school(auth.uid(), public.get_class_school_id(et.class_id))
      )
    )
  );

CREATE POLICY "Teacher can create applications" ON public.exam_applications
  FOR INSERT TO authenticated
  WITH CHECK (
    applied_by_teacher_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.exam_templates et
      WHERE et.id = exam_template_id
      AND public.is_teacher_of_class(auth.uid(), et.class_id)
    )
  );

CREATE POLICY "Teacher can update own applications" ON public.exam_applications
  FOR UPDATE TO authenticated
  USING (applied_by_teacher_id = auth.uid())
  WITH CHECK (applied_by_teacher_id = auth.uid());

-- EXAM_INSTANCES
CREATE POLICY "Student can view own instances" ON public.exam_instances
  FOR SELECT TO authenticated
  USING (student_id = auth.uid());

CREATE POLICY "Teacher can view class instances" ON public.exam_instances
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.exam_applications ea
      JOIN public.exam_templates et ON et.id = ea.exam_template_id
      WHERE ea.id = exam_application_id
      AND public.is_teacher_of_class(auth.uid(), et.class_id)
    )
  );

CREATE POLICY "Teacher can manage instances" ON public.exam_instances
  FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.exam_applications ea
      JOIN public.exam_templates et ON et.id = ea.exam_template_id
      WHERE ea.id = exam_application_id
      AND (ea.applied_by_teacher_id = auth.uid() OR public.is_admin_of_school(auth.uid(), public.get_class_school_id(et.class_id)))
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.exam_applications ea
      JOIN public.exam_templates et ON et.id = ea.exam_template_id
      WHERE ea.id = exam_application_id
      AND (ea.applied_by_teacher_id = auth.uid() OR public.is_admin_of_school(auth.uid(), public.get_class_school_id(et.class_id)))
    )
  );

CREATE POLICY "Student can update own instance" ON public.exam_instances
  FOR UPDATE TO authenticated
  USING (student_id = auth.uid() AND status = 'open')
  WITH CHECK (student_id = auth.uid());

-- ANSWER_SHEETS
CREATE POLICY "Student can view own answers" ON public.answer_sheets
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.exam_instances ei WHERE ei.id = exam_instance_id AND ei.student_id = auth.uid()));

CREATE POLICY "Teacher can view answers" ON public.answer_sheets
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.exam_instances ei
      JOIN public.exam_applications ea ON ea.id = ei.exam_application_id
      JOIN public.exam_templates et ON et.id = ea.exam_template_id
      WHERE ei.id = exam_instance_id
      AND public.is_teacher_of_class(auth.uid(), et.class_id)
    )
  );

CREATE POLICY "Student can submit answers" ON public.answer_sheets
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (SELECT 1 FROM public.exam_instances ei WHERE ei.id = exam_instance_id AND ei.student_id = auth.uid() AND ei.status = 'open')
  );

CREATE POLICY "Student can update own answers" ON public.answer_sheets
  FOR UPDATE TO authenticated
  USING (
    EXISTS (SELECT 1 FROM public.exam_instances ei WHERE ei.id = exam_instance_id AND ei.student_id = auth.uid() AND ei.status = 'open')
  );

-- CORRECTION_DRAFTS
CREATE POLICY "Teacher can manage correction drafts" ON public.correction_drafts
  FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.exam_instances ei
      JOIN public.exam_applications ea ON ea.id = ei.exam_application_id
      JOIN public.exam_templates et ON et.id = ea.exam_template_id
      WHERE ei.id = exam_instance_id
      AND public.is_teacher_of_class(auth.uid(), et.class_id)
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.exam_instances ei
      JOIN public.exam_applications ea ON ea.id = ei.exam_application_id
      JOIN public.exam_templates et ON et.id = ea.exam_template_id
      WHERE ei.id = exam_instance_id
      AND public.is_teacher_of_class(auth.uid(), et.class_id)
    )
  );

CREATE POLICY "Student can view own correction drafts" ON public.correction_drafts
  FOR SELECT TO authenticated
  USING (
    EXISTS (SELECT 1 FROM public.exam_instances ei WHERE ei.id = exam_instance_id AND ei.student_id = auth.uid() AND ei.status IN ('corrected', 'approved'))
  );

-- CORRECTION_FINALS
CREATE POLICY "Teacher can manage correction finals" ON public.correction_finals
  FOR ALL TO authenticated
  USING (
    approved_by_teacher_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.exam_instances ei
      JOIN public.exam_applications ea ON ea.id = ei.exam_application_id
      JOIN public.exam_templates et ON et.id = ea.exam_template_id
      WHERE ei.id = exam_instance_id
      AND public.is_teacher_of_class(auth.uid(), et.class_id)
    )
  )
  WITH CHECK (
    approved_by_teacher_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.exam_instances ei
      JOIN public.exam_applications ea ON ea.id = ei.exam_application_id
      JOIN public.exam_templates et ON et.id = ea.exam_template_id
      WHERE ei.id = exam_instance_id
      AND public.is_teacher_of_class(auth.uid(), et.class_id)
    )
  );

CREATE POLICY "Student can view approved corrections" ON public.correction_finals
  FOR SELECT TO authenticated
  USING (
    EXISTS (SELECT 1 FROM public.exam_instances ei WHERE ei.id = exam_instance_id AND ei.student_id = auth.uid() AND ei.status = 'approved')
  );

-- =============================================
-- PASSO 7: VALIDATION TRIGGER
-- =============================================
CREATE OR REPLACE FUNCTION public.validate_staff_permission_scope()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF NEW.scope = 'school' AND (NEW.class_id IS NOT NULL OR NEW.student_id IS NOT NULL) THEN
    RAISE EXCEPTION 'scope=school requires class_id and student_id to be null';
  END IF;
  IF NEW.scope = 'class' AND NEW.class_id IS NULL THEN
    RAISE EXCEPTION 'scope=class requires class_id';
  END IF;
  IF NEW.scope = 'student' AND NEW.student_id IS NULL THEN
    RAISE EXCEPTION 'scope=student requires student_id';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER validate_staff_permission_scope_trigger
  BEFORE INSERT OR UPDATE ON public.staff_permissions
  FOR EACH ROW EXECUTE FUNCTION public.validate_staff_permission_scope();

-- =============================================
-- PASSO 8: STORAGE BUCKETS
-- =============================================

-- Bucket: question-images
INSERT INTO storage.buckets (id, name, public) VALUES ('question-images', 'question-images', true);

CREATE POLICY "Authenticated users can upload question images"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'question-images');

CREATE POLICY "Anyone can view question images"
ON storage.objects FOR SELECT
USING (bucket_id = 'question-images');

CREATE POLICY "Authenticated users can delete question images"
ON storage.objects FOR DELETE TO authenticated
USING (bucket_id = 'question-images');

CREATE POLICY "Authenticated users can update question images"
ON storage.objects FOR UPDATE TO authenticated
USING (bucket_id = 'question-images');

-- Bucket: staff-avatars
INSERT INTO storage.buckets (id, name, public) VALUES ('staff-avatars', 'staff-avatars', true)
ON CONFLICT (id) DO NOTHING;

CREATE POLICY "Staff can upload own avatar"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'staff-avatars' AND (storage.foldername(name))[1] = auth.uid()::text);

CREATE POLICY "Staff can update own avatar"
ON storage.objects FOR UPDATE TO authenticated
USING (bucket_id = 'staff-avatars' AND (storage.foldername(name))[1] = auth.uid()::text);

CREATE POLICY "Staff can delete own avatar"
ON storage.objects FOR DELETE TO authenticated
USING (bucket_id = 'staff-avatars' AND (storage.foldername(name))[1] = auth.uid()::text);

CREATE POLICY "Public can view staff avatars"
ON storage.objects FOR SELECT TO public
USING (bucket_id = 'staff-avatars');

-- Bucket: answer-pdfs
INSERT INTO storage.buckets (id, name, public) VALUES ('answer-pdfs', 'answer-pdfs', true)
ON CONFLICT (id) DO NOTHING;

CREATE POLICY "Students can upload answer PDFs"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'answer-pdfs');

CREATE POLICY "Public can read answer PDFs"
ON storage.objects FOR SELECT TO public
USING (bucket_id = 'answer-pdfs');

CREATE POLICY "Users can update own answer PDFs"
ON storage.objects FOR UPDATE TO authenticated
USING (bucket_id = 'answer-pdfs')
WITH CHECK (bucket_id = 'answer-pdfs');

-- =============================================
-- PASSO 9: SEED - Usuarios de teste (senha: password123)
-- =============================================

-- Auth users
INSERT INTO auth.users (id, instance_id, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, aud, role)
VALUES
  ('b0000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000000', 'admin@escola.exemplo.br', crypt('password123', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{"name":"Carlos Admin"}', now(), now(), 'authenticated', 'authenticated'),
  ('b0000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000000', 'prof.ana@escola.exemplo.br', crypt('password123', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{"name":"Ana Professora"}', now(), now(), 'authenticated', 'authenticated'),
  ('b0000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000000', 'prof.bruno@escola.exemplo.br', crypt('password123', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{"name":"Bruno Professor"}', now(), now(), 'authenticated', 'authenticated'),
  ('b0000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-000000000000', 'coord.maria@escola.exemplo.br', crypt('password123', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{"name":"Maria Coordenadora"}', now(), now(), 'authenticated', 'authenticated'),
  ('b0000000-0000-0000-0000-000000000005', '00000000-0000-0000-0000-000000000000', 'psico.joana@escola.exemplo.br', crypt('password123', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{"name":"Joana Psicóloga"}', now(), now(), 'authenticated', 'authenticated'),
  ('b0000000-0000-0000-0000-000000000010', '00000000-0000-0000-0000-000000000000', 'lucas@aluno.com', crypt('password123', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{"name":"Lucas Oliveira"}', now(), now(), 'authenticated', 'authenticated'),
  ('b0000000-0000-0000-0000-000000000011', '00000000-0000-0000-0000-000000000000', 'maria@aluno.com', crypt('password123', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{"name":"Maria Santos"}', now(), now(), 'authenticated', 'authenticated'),
  ('b0000000-0000-0000-0000-000000000012', '00000000-0000-0000-0000-000000000000', 'pedro@aluno.com', crypt('password123', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{"name":"Pedro Almeida"}', now(), now(), 'authenticated', 'authenticated'),
  ('b0000000-0000-0000-0000-000000000013', '00000000-0000-0000-0000-000000000000', 'julia@aluno.com', crypt('password123', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{"name":"Júlia Costa"}', now(), now(), 'authenticated', 'authenticated'),
  ('b0000000-0000-0000-0000-000000000014', '00000000-0000-0000-0000-000000000000', 'rafael@aluno.com', crypt('password123', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{"name":"Rafael Lima"}', now(), now(), 'authenticated', 'authenticated'),
  ('b0000000-0000-0000-0000-000000000015', '00000000-0000-0000-0000-000000000000', 'camila@aluno.com', crypt('password123', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{"name":"Camila Ferreira"}', now(), now(), 'authenticated', 'authenticated');

-- Auth identities
INSERT INTO auth.identities (id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at)
VALUES
  (gen_random_uuid(), 'b0000000-0000-0000-0000-000000000001', '{"sub":"b0000000-0000-0000-0000-000000000001","email":"admin@escola.exemplo.br"}', 'email', 'b0000000-0000-0000-0000-000000000001', now(), now(), now()),
  (gen_random_uuid(), 'b0000000-0000-0000-0000-000000000002', '{"sub":"b0000000-0000-0000-0000-000000000002","email":"prof.ana@escola.exemplo.br"}', 'email', 'b0000000-0000-0000-0000-000000000002', now(), now(), now()),
  (gen_random_uuid(), 'b0000000-0000-0000-0000-000000000003', '{"sub":"b0000000-0000-0000-0000-000000000003","email":"prof.bruno@escola.exemplo.br"}', 'email', 'b0000000-0000-0000-0000-000000000003', now(), now(), now()),
  (gen_random_uuid(), 'b0000000-0000-0000-0000-000000000004', '{"sub":"b0000000-0000-0000-0000-000000000004","email":"coord.maria@escola.exemplo.br"}', 'email', 'b0000000-0000-0000-0000-000000000004', now(), now(), now()),
  (gen_random_uuid(), 'b0000000-0000-0000-0000-000000000005', '{"sub":"b0000000-0000-0000-0000-000000000005","email":"psico.joana@escola.exemplo.br"}', 'email', 'b0000000-0000-0000-0000-000000000005', now(), now(), now()),
  (gen_random_uuid(), 'b0000000-0000-0000-0000-000000000010', '{"sub":"b0000000-0000-0000-0000-000000000010","email":"lucas@aluno.com"}', 'email', 'b0000000-0000-0000-0000-000000000010', now(), now(), now()),
  (gen_random_uuid(), 'b0000000-0000-0000-0000-000000000011', '{"sub":"b0000000-0000-0000-0000-000000000011","email":"maria@aluno.com"}', 'email', 'b0000000-0000-0000-0000-000000000011', now(), now(), now()),
  (gen_random_uuid(), 'b0000000-0000-0000-0000-000000000012', '{"sub":"b0000000-0000-0000-0000-000000000012","email":"pedro@aluno.com"}', 'email', 'b0000000-0000-0000-0000-000000000012', now(), now(), now()),
  (gen_random_uuid(), 'b0000000-0000-0000-0000-000000000013', '{"sub":"b0000000-0000-0000-0000-000000000013","email":"julia@aluno.com"}', 'email', 'b0000000-0000-0000-0000-000000000013', now(), now(), now()),
  (gen_random_uuid(), 'b0000000-0000-0000-0000-000000000014', '{"sub":"b0000000-0000-0000-0000-000000000014","email":"rafael@aluno.com"}', 'email', 'b0000000-0000-0000-0000-000000000014', now(), now(), now()),
  (gen_random_uuid(), 'b0000000-0000-0000-0000-000000000015', '{"sub":"b0000000-0000-0000-0000-000000000015","email":"camila@aluno.com"}', 'email', 'b0000000-0000-0000-0000-000000000015', now(), now(), now());

-- ============================================================
-- PIVOT v2 — correção manual com parecer, fusão IA e insights
--
-- Retroporte das migrações:
--   20260713120000_question_reviews_and_class_insights.sql
--   20260728120000_parecer_ia_fusao_student_insights.sql
-- (mantido aqui para que instalações novas nasçam iguais à produção)
--
-- Escrita: SOMENTE via service role (backend FastAPI).
-- ============================================================

-- question_reviews = nota + pareceres por questão × aluno -------
CREATE TABLE IF NOT EXISTS public.question_reviews (
  id                  UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  school_id           UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  class_id            UUID NOT NULL REFERENCES public.classes(id) ON DELETE CASCADE,
  subject_id          UUID REFERENCES public.subjects(id) ON DELETE SET NULL,
  exam_application_id UUID NOT NULL REFERENCES public.exam_applications(id) ON DELETE CASCADE,
  exam_instance_id    UUID NOT NULL REFERENCES public.exam_instances(id) ON DELETE CASCADE,
  exam_question_id    UUID NOT NULL REFERENCES public.exam_questions(id) ON DELETE CASCADE,
  student_id          UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  teacher_id          UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  submission_id       TEXT,
  question_number     INT,
  item_label          TEXT,
  tipo_questao        TEXT NOT NULL CHECK (tipo_questao IN ('multipla_escolha', 'discursiva')),
  nota                NUMERIC(6,2),
  valor_maximo        NUMERIC(6,2) NOT NULL DEFAULT 0,
  parecer             TEXT,
  parecer_ia          TEXT,
  parecer_fusao       TEXT,
  finalizado          BOOLEAN NOT NULL DEFAULT false,
  revisado_em         TIMESTAMPTZ,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (exam_instance_id, exam_question_id)
);

CREATE INDEX IF NOT EXISTS idx_qr_class_subject ON public.question_reviews(class_id, subject_id);
CREATE INDEX IF NOT EXISTS idx_qr_application   ON public.question_reviews(exam_application_id);
CREATE INDEX IF NOT EXISTS idx_qr_student       ON public.question_reviews(student_id);

DROP TRIGGER IF EXISTS set_updated_at ON public.question_reviews;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.question_reviews
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

ALTER TABLE public.question_reviews ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Teacher can view class question reviews" ON public.question_reviews;
CREATE POLICY "Teacher can view class question reviews"
  ON public.question_reviews FOR SELECT TO authenticated
  USING (
    teacher_id = auth.uid()
    OR public.is_teacher_of_class(auth.uid(), class_id)
  );

-- class_insights = insights por avaliação e consolidado da turma
CREATE TABLE IF NOT EXISTS public.class_insights (
  id                    UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  school_id             UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  class_id              UUID NOT NULL REFERENCES public.classes(id) ON DELETE CASCADE,
  subject_id            UUID NOT NULL REFERENCES public.subjects(id) ON DELETE CASCADE,
  teacher_id            UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  exam_application_id   UUID REFERENCES public.exam_applications(id) ON DELETE CASCADE,
  scope                 TEXT NOT NULL CHECK (scope IN ('avaliacao', 'turma')),
  status                TEXT NOT NULL DEFAULT 'gerando' CHECK (status IN ('gerando', 'pronto', 'erro')),
  insight_json          JSONB,
  parcial               BOOLEAN NOT NULL DEFAULT false,
  source_reviews_count  INT NOT NULL DEFAULT 0,
  source_students_count INT NOT NULL DEFAULT 0,
  modelo_ia             TEXT,
  versao_prompt         TEXT,
  error_message         TEXT,
  gerado_em             TIMESTAMPTZ,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_class_insights_scope
    UNIQUE NULLS NOT DISTINCT (class_id, subject_id, exam_application_id)
);

CREATE INDEX IF NOT EXISTS idx_ci_class_subject ON public.class_insights(class_id, subject_id);
CREATE INDEX IF NOT EXISTS idx_ci_teacher       ON public.class_insights(teacher_id);

DROP TRIGGER IF EXISTS set_updated_at ON public.class_insights;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.class_insights
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

ALTER TABLE public.class_insights ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Teacher can view class insights" ON public.class_insights;
CREATE POLICY "Teacher can view class insights"
  ON public.class_insights FOR SELECT TO authenticated
  USING (
    teacher_id = auth.uid()
    OR public.is_teacher_of_class(auth.uid(), class_id)
  );

-- student_insights = saúde acadêmica individual ----------------
CREATE TABLE IF NOT EXISTS public.student_insights (
  id                        UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  school_id                 UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  class_id                  UUID NOT NULL REFERENCES public.classes(id) ON DELETE CASCADE,
  subject_id                UUID NOT NULL REFERENCES public.subjects(id) ON DELETE CASCADE,
  student_id                UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  teacher_id                UUID REFERENCES public.users(id) ON DELETE SET NULL,
  status                    TEXT NOT NULL DEFAULT 'gerando' CHECK (status IN ('gerando', 'pronto', 'erro')),
  insight_json              JSONB,
  source_reviews_count      INT NOT NULL DEFAULT 0,
  source_applications_count INT NOT NULL DEFAULT 0,
  modelo_ia                 TEXT,
  versao_prompt             TEXT,
  error_message             TEXT,
  gerado_em                 TIMESTAMPTZ,
  created_at                TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at                TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_student_insights_scope UNIQUE (student_id, class_id, subject_id)
);

CREATE INDEX IF NOT EXISTS idx_si_class_subject ON public.student_insights(class_id, subject_id);
CREATE INDEX IF NOT EXISTS idx_si_student       ON public.student_insights(student_id);

DROP TRIGGER IF EXISTS set_updated_at ON public.student_insights;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.student_insights
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

ALTER TABLE public.student_insights ENABLE ROW LEVEL SECURITY;

-- Aluno lê o PRÓPRIO insight, e só quando pronto (mesmo padrão de
-- correction_finals). Os pareceres por questão seguem restritos ao professor.
DROP POLICY IF EXISTS "Student can view own ready insight" ON public.student_insights;
CREATE POLICY "Student can view own ready insight"
  ON public.student_insights FOR SELECT TO authenticated
  USING (
    student_id = auth.uid()
    AND status = 'pronto'
  );

DROP POLICY IF EXISTS "Teacher can view class student insights" ON public.student_insights;
CREATE POLICY "Teacher can view class student insights"
  ON public.student_insights FOR SELECT TO authenticated
  USING (
    teacher_id = auth.uid()
    OR public.is_teacher_of_class(auth.uid(), class_id)
  );

-- Staff/direção: SEM leitura nas três tabelas nesta fase; a fase da direção
-- adicionará policies escopadas por staff_permissions.
-- Sem policies de INSERT/UPDATE/DELETE: escrita apenas via service role.
