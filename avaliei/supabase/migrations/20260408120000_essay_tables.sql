-- ============================================
-- Essay feature: templates + submissions
-- ============================================

-- Status enum for essay templates
CREATE TYPE public.essay_status AS ENUM ('draft', 'published', 'closed');

-- Status enum for essay submissions
CREATE TYPE public.essay_submission_status AS ENUM ('submitted', 'correcting', 'corrected', 'reviewed');

-- Teacher creates an essay assignment
CREATE TABLE public.essay_templates (
  id          UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  teacher_id  UUID NOT NULL REFERENCES public.users(id),
  class_id    UUID NOT NULL REFERENCES public.classes(id),
  subject_id  UUID NOT NULL REFERENCES public.subjects(id),
  title       TEXT NOT NULL,
  theme       TEXT NOT NULL,
  instructions TEXT,
  max_grade   NUMERIC(7,2) NOT NULL DEFAULT 1000,
  deadline    TIMESTAMPTZ,
  status      public.essay_status NOT NULL DEFAULT 'draft',
  created_at  TIMESTAMPTZ DEFAULT now(),
  updated_at  TIMESTAMPTZ DEFAULT now()
);

-- Student submits their essay file
CREATE TABLE public.essay_submissions (
  id                 UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  essay_template_id  UUID NOT NULL REFERENCES public.essay_templates(id),
  student_id         UUID NOT NULL REFERENCES public.users(id),
  file_url           TEXT NOT NULL,
  file_type          TEXT NOT NULL,
  file_name          TEXT,
  status             public.essay_submission_status NOT NULL DEFAULT 'submitted',
  submitted_at       TIMESTAMPTZ DEFAULT now(),
  created_at         TIMESTAMPTZ DEFAULT now(),
  updated_at         TIMESTAMPTZ DEFAULT now(),
  UNIQUE(essay_template_id, student_id)
);

-- Indexes
CREATE INDEX idx_essay_templates_teacher ON public.essay_templates(teacher_id);
CREATE INDEX idx_essay_templates_class   ON public.essay_templates(class_id);
CREATE INDEX idx_essay_submissions_essay ON public.essay_submissions(essay_template_id);
CREATE INDEX idx_essay_submissions_student ON public.essay_submissions(student_id);

-- RLS
ALTER TABLE public.essay_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.essay_submissions ENABLE ROW LEVEL SECURITY;

-- Teachers can manage their own essay templates
CREATE POLICY "Teachers manage own essay templates"
  ON public.essay_templates FOR ALL TO authenticated
  USING (teacher_id = auth.uid())
  WITH CHECK (teacher_id = auth.uid());

-- Students can read published essay templates for their classes
CREATE POLICY "Students read published essays for their classes"
  ON public.essay_templates FOR SELECT TO authenticated
  USING (
    status = 'published'
    AND is_student_in_class(class_id, auth.uid())
  );

-- Students can insert their own submissions
CREATE POLICY "Students submit own essays"
  ON public.essay_submissions FOR INSERT TO authenticated
  WITH CHECK (student_id = auth.uid());

-- Students can read their own submissions
CREATE POLICY "Students read own submissions"
  ON public.essay_submissions FOR SELECT TO authenticated
  USING (student_id = auth.uid());

-- Teachers can read submissions for their essay templates
CREATE POLICY "Teachers read submissions for own essays"
  ON public.essay_submissions FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.essay_templates et
      WHERE et.id = essay_template_id AND et.teacher_id = auth.uid()
    )
  );

-- Storage bucket for essay files
INSERT INTO storage.buckets (id, name, public)
VALUES ('essay-files', 'essay-files', true)
ON CONFLICT (id) DO NOTHING;

CREATE POLICY "Students can upload essay files"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'essay-files');

CREATE POLICY "Public can read essay files"
  ON storage.objects FOR SELECT TO public
  USING (bucket_id = 'essay-files');
