-- =============================================================
-- Migração: Quadro de resposta ajustável (answer_space_lines)
-- Data: 2026-06-13
-- Rodar no SQL Editor do Supabase. É idempotente e retrocompatível:
-- questões existentes ficam com answer_space_lines = NULL, e o backend de
-- impressão aplica o padrão (4 linhas) quando o valor é NULL.
-- =============================================================

-- Nova coluna em exam_questions:
--   answer_space_lines : nº de linhas pautadas do QUADRO DE RESPOSTA impresso
--                        nas questões DISCURSIVAS (essay). O professor ajusta o
--                        tamanho do espaço por questão/item no editor de provas.
--                        NULL em questões de múltipla escolha (não têm quadro).
-- Itens de questões compostas são linhas próprias (group_id + item_label), então
-- cada item discursivo carrega o seu próprio answer_space_lines — sem tabela nova.
ALTER TABLE public.exam_questions
  ADD COLUMN IF NOT EXISTS answer_space_lines INTEGER;

-- RLS: nenhuma policy nova — a coluna pertence a exam_questions, que já tem as
-- suas políticas.
