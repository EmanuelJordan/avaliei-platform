-- =============================================================
-- Migração: Questões com sub-itens (a, b, c) — Tipo A / abordagem A1
-- Data: 2026-06-03
-- Rodar no SQL Editor do Supabase. É idempotente e retrocompatível:
-- questões simples (item_label NULL) continuam funcionando igual.
-- =============================================================

-- 1) Novas colunas em exam_questions
--    group_id      : itens da MESMA questão composta compartilham este id (NULL = questão simples)
--    item_label    : 'a','b','c'... do item dentro do grupo (NULL = questão simples)
--    group_context : enunciado/contexto COMPARTILHADO da questão composta
--                    (gravado em todos os itens do grupo; NULL em questões simples)
ALTER TABLE public.exam_questions
  ADD COLUMN IF NOT EXISTS group_id UUID,
  ADD COLUMN IF NOT EXISTS item_label TEXT,
  ADD COLUMN IF NOT EXISTS group_context TEXT;

-- 2) Permitir vários itens com o MESMO `number` (ex.: Questão 3 → itens a, b, c).
--    Hoje existe UNIQUE(exam_template_id, number), que impede isso.
--    Trocamos por um índice único que inclui o item_label (COALESCE p/ tratar NULL).
ALTER TABLE public.exam_questions
  DROP CONSTRAINT IF EXISTS exam_questions_exam_template_id_number_key;

CREATE UNIQUE INDEX IF NOT EXISTS exam_questions_template_number_item_uniq
  ON public.exam_questions (exam_template_id, number, COALESCE(item_label, ''));

-- 3) Índice para buscar todos os itens de uma questão composta
CREATE INDEX IF NOT EXISTS idx_exam_questions_group
  ON public.exam_questions (group_id);

-- RLS: nenhuma policy nova é necessária — as colunas pertencem a exam_questions,
-- que já tem suas políticas. Não há tabela nova.
