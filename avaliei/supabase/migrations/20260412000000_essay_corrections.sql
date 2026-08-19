-- ============================================
-- Essay Corrections: AI grading pipeline support
-- ============================================

-- 1. Add correction_criteria column to users table
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS correction_criteria TEXT;

-- 2. Extend essay_submission_status enum with new values
ALTER TYPE public.essay_submission_status ADD VALUE IF NOT EXISTS 'reviewing';
ALTER TYPE public.essay_submission_status ADD VALUE IF NOT EXISTS 'finalized';
-- Note: 'reviewed' (legacy value) still exists but won't be used for new submissions

-- 3. Create essay_correction_status enum
CREATE TYPE public.essay_correction_status AS ENUM
  ('pending', 'correcting', 'corrected', 'reviewing', 'finalized', 'failed');

-- 4. Create essay_corrections table
CREATE TABLE public.essay_corrections (
  id                    UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  essay_submission_id   UUID NOT NULL REFERENCES public.essay_submissions(id) ON DELETE CASCADE,
  status                public.essay_correction_status NOT NULL DEFAULT 'pending',
  ai_score              NUMERIC(7,2),
  ai_score_normalized   NUMERIC(7,2),
  ai_feedback_json      JSONB,
  illegible_parts       TEXT[],
  reading_confidence    NUMERIC(4,3) CHECK (reading_confidence BETWEEN 0 AND 1),
  needs_human_review    BOOLEAN NOT NULL DEFAULT false,
  final_score           NUMERIC(7,2),
  teacher_feedback      TEXT,
  error_message         TEXT,
  corrected_at          TIMESTAMPTZ,
  finalized_at          TIMESTAMPTZ,
  created_at            TIMESTAMPTZ DEFAULT now(),
  updated_at            TIMESTAMPTZ DEFAULT now(),
  UNIQUE(essay_submission_id)
);

-- 5. Auto-update updated_at trigger
CREATE OR REPLACE FUNCTION update_essay_corrections_updated_at()
RETURNS TRIGGER AS $$
BEGIN NEW.updated_at = now(); RETURN NEW; END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_essay_corrections_updated_at
  BEFORE UPDATE ON public.essay_corrections
  FOR EACH ROW EXECUTE FUNCTION update_essay_corrections_updated_at();

-- 6. Indexes
CREATE INDEX idx_essay_corrections_submission ON public.essay_corrections(essay_submission_id);
CREATE INDEX idx_essay_corrections_status ON public.essay_corrections(status);

-- 7. RLS
ALTER TABLE public.essay_corrections ENABLE ROW LEVEL SECURITY;

-- Teachers: read and write corrections for their own essay templates
CREATE POLICY "Teachers manage corrections for own essays"
  ON public.essay_corrections FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.essay_submissions es
      JOIN public.essay_templates et ON et.id = es.essay_template_id
      WHERE es.id = essay_submission_id AND et.teacher_id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.essay_submissions es
      JOIN public.essay_templates et ON et.id = es.essay_template_id
      WHERE es.id = essay_submission_id AND et.teacher_id = auth.uid()
    )
  );

-- Students: read only finalized corrections for their own submissions
CREATE POLICY "Students read finalized corrections for own submissions"
  ON public.essay_corrections FOR SELECT TO authenticated
  USING (
    status = 'finalized'
    AND EXISTS (
      SELECT 1 FROM public.essay_submissions es
      WHERE es.id = essay_submission_id AND es.student_id = auth.uid()
    )
  );

-- 8. Allow teachers to update essay_submissions status
CREATE POLICY "Teachers update status of submissions for own essays"
  ON public.essay_submissions FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.essay_templates et
      WHERE et.id = essay_template_id AND et.teacher_id = auth.uid()
    )
  );
