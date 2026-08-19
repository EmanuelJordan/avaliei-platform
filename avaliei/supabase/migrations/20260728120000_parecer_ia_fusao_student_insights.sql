-- ============================================================
-- Parecer da IA + fusão + saúde acadêmica por aluno
--
-- A IA volta a analisar a RESOLUÇÃO do aluno (transcrição já
-- conferida pelo professor) e escreve um parecer próprio por
-- questão. Após o professor finalizar, os dois pareceres são
-- FUNDIDOS num texto único que intensifica o que ambos viram —
-- é a fusão que alimenta os insights.
--
--   question_reviews.parecer        = original do professor (auditoria, intocado)
--   question_reviews.parecer_ia     = análise da IA sobre a resolução
--   question_reviews.parecer_fusao  = texto fundido (insumo dos insights)
--
--   student_insights = saúde acadêmica individual (aluno × turma ×
--                      disciplina), agregando os pareceres fundidos
--                      de todas as avaliações do ano.
--
-- Escrita: SOMENTE via service role (backend FastAPI).
-- Leitura: professor da turma; e o ALUNO lê o PRÓPRIO insight
--          quando pronto — é a primeira tabela desta esteira que
--          o aluno enxerga. Ele vê apenas o agregado (gráficos);
--          os pareceres por questão seguem restritos ao professor
--          (RLS de question_reviews inalterada).
--
-- Idempotente e retrocompatível: pode rodar mais de uma vez.
-- Rodar no SQL Editor do Supabase.
-- ============================================================

-- 1. question_reviews: parecer da IA e parecer fundido ---------
ALTER TABLE public.question_reviews
  ADD COLUMN IF NOT EXISTS parecer_ia    TEXT;
ALTER TABLE public.question_reviews
  ADD COLUMN IF NOT EXISTS parecer_fusao TEXT;

COMMENT ON COLUMN public.question_reviews.parecer       IS 'Parecer original do professor — nunca sobrescrito pela fusão.';
COMMENT ON COLUMN public.question_reviews.parecer_ia    IS 'Análise da IA sobre a resolução transcrita do aluno.';
COMMENT ON COLUMN public.question_reviews.parecer_fusao IS 'Fusão professor+IA; insumo canônico dos insights (cai no parecer do professor quando ausente).';

-- 2. student_insights ------------------------------------------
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
  -- Uma linha por aluno em cada turma+disciplina (alvo do upsert do backend).
  CONSTRAINT uq_student_insights_scope UNIQUE (student_id, class_id, subject_id)
);

CREATE INDEX IF NOT EXISTS idx_si_class_subject ON public.student_insights(class_id, subject_id);
CREATE INDEX IF NOT EXISTS idx_si_student       ON public.student_insights(student_id);

-- O loop de triggers do setup_novo_supabase.sql cobre só as tabelas base;
-- tabelas novas criam o próprio trigger.
DROP TRIGGER IF EXISTS set_updated_at ON public.student_insights;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.student_insights
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

ALTER TABLE public.student_insights ENABLE ROW LEVEL SECURITY;

-- Aluno: só o próprio insight, e só quando pronto (mesmo padrão de
-- correction_finals, que o aluno lê apenas com a prova aprovada).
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

-- Staff/direção: SEM leitura nesta fase (mesma razão de question_reviews e
-- class_insights); a fase da direção adicionará policy escopada por
-- staff_permissions (ver 20260409120000_staff_dashboard_rls.sql).
-- Sem policies de INSERT/UPDATE/DELETE: escrita apenas via service role.
