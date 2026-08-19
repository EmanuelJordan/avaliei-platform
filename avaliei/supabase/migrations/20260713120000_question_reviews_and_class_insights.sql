-- ============================================================
-- Pivot v2: correção manual com parecer + insights por turma
--
-- question_reviews  = parecer do professor por questão × aluno
--                     (fonte de agregação dos insights)
-- class_insights    = insights gerados pela IA a partir dos
--                     pareceres (uma linha por escopo)
--
-- Escrita: SOMENTE via service role (backend FastAPI).
-- Leitura: professor da turma + staff/admin da escola.
-- Aluno não lê nada nesta fase (área do aluno vem depois).
-- ============================================================

-- 1. question_reviews -----------------------------------------
CREATE TABLE public.question_reviews (
  id                  UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  school_id           UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  class_id            UUID NOT NULL REFERENCES public.classes(id) ON DELETE CASCADE,
  subject_id          UUID REFERENCES public.subjects(id) ON DELETE SET NULL,
  exam_application_id UUID NOT NULL REFERENCES public.exam_applications(id) ON DELETE CASCADE,
  exam_instance_id    UUID NOT NULL REFERENCES public.exam_instances(id) ON DELETE CASCADE,
  exam_question_id    UUID NOT NULL REFERENCES public.exam_questions(id) ON DELETE CASCADE,
  student_id          UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  teacher_id          UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  submission_id       TEXT,            -- id da submissão no SQLite do backend (reconciliação)
  question_number     INT,
  item_label          TEXT,            -- 'a', 'b', ... em questões compostas
  tipo_questao        TEXT NOT NULL CHECK (tipo_questao IN ('multipla_escolha', 'discursiva')),
  nota                NUMERIC(6,2),
  valor_maximo        NUMERIC(6,2) NOT NULL DEFAULT 0,
  parecer             TEXT,
  finalizado          BOOLEAN NOT NULL DEFAULT false,
  revisado_em         TIMESTAMPTZ,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (exam_instance_id, exam_question_id)   -- alvo do upsert do backend
);

CREATE INDEX idx_qr_class_subject ON public.question_reviews(class_id, subject_id);
CREATE INDEX idx_qr_application   ON public.question_reviews(exam_application_id);
CREATE INDEX idx_qr_student       ON public.question_reviews(student_id);

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.question_reviews
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

ALTER TABLE public.question_reviews ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Teacher can view class question reviews"
  ON public.question_reviews FOR SELECT TO authenticated
  USING (
    teacher_id = auth.uid()
    OR public.is_teacher_of_class(auth.uid(), class_id)
  );

-- Staff/direção: SEM leitura nesta fase. Pareceres nominais por questão são
-- mais sensíveis que os agregados; quando a área da direção for construída,
-- adicionar policy seguindo o padrão de staff_permissions/can_view_dashboards
-- (ver 20260409120000_staff_dashboard_rls.sql).
-- Sem policies de INSERT/UPDATE/DELETE: escrita apenas via service role.

-- 2. class_insights -------------------------------------------
CREATE TABLE public.class_insights (
  id                    UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  school_id             UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  class_id              UUID NOT NULL REFERENCES public.classes(id) ON DELETE CASCADE,
  subject_id            UUID NOT NULL REFERENCES public.subjects(id) ON DELETE CASCADE,
  teacher_id            UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  exam_application_id   UUID REFERENCES public.exam_applications(id) ON DELETE CASCADE,  -- NULL = consolidado da turma
  scope                 TEXT NOT NULL CHECK (scope IN ('avaliacao', 'turma')),
  status                TEXT NOT NULL DEFAULT 'gerando' CHECK (status IN ('gerando', 'pronto', 'erro')),
  insight_json          JSONB,
  parcial               BOOLEAN NOT NULL DEFAULT false,   -- gerado antes de todas as submissões finalizarem
  source_reviews_count  INT NOT NULL DEFAULT 0,
  source_students_count INT NOT NULL DEFAULT 0,
  modelo_ia             TEXT,
  versao_prompt         TEXT,
  error_message         TEXT,
  gerado_em             TIMESTAMPTZ,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- Uma linha por escopo; NULLS NOT DISTINCT garante 1 consolidado
  -- (exam_application_id NULL) por turma+disciplina. Requer Postgres 15+.
  CONSTRAINT uq_class_insights_scope
    UNIQUE NULLS NOT DISTINCT (class_id, subject_id, exam_application_id)
);

CREATE INDEX idx_ci_class_subject ON public.class_insights(class_id, subject_id);
CREATE INDEX idx_ci_teacher       ON public.class_insights(teacher_id);

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.class_insights
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

ALTER TABLE public.class_insights ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Teacher can view class insights"
  ON public.class_insights FOR SELECT TO authenticated
  USING (
    teacher_id = auth.uid()
    OR public.is_teacher_of_class(auth.uid(), class_id)
  );

-- Staff/direção: SEM leitura nesta fase (mesma razão de question_reviews);
-- a fase da direção adicionará policy escopada por staff_permissions.
-- Sem policies de INSERT/UPDATE/DELETE: escrita apenas via service role.
