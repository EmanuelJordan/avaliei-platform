-- =============================================================
-- Migração: Imagem no gabarito (answer_key_image_url)
-- Data: 2026-06-11
-- Rodar no SQL Editor do Supabase. É idempotente e retrocompatível:
-- questões já existentes ficam com answer_key_image_url = NULL.
-- =============================================================

-- Nova coluna em exam_questions:
--   answer_key_image_url : URL pública (bucket question-images) de uma imagem
--                          anexada ao GABARITO da questão/item (diagrama,
--                          resolução modelo). NÃO é impressa na prova do aluno;
--                          serve à correção pela IA e à revisão do professor.
-- Itens de questões compostas são linhas próprias (group_id + item_label), então
-- cada item carrega o seu próprio answer_key_image_url — não há tabela nova.
ALTER TABLE public.exam_questions
  ADD COLUMN IF NOT EXISTS answer_key_image_url TEXT;

-- RLS: nenhuma policy nova — a coluna pertence a exam_questions, que já tem as
-- suas políticas. O bucket question-images (público) também já existe.
