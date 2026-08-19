/**
 * Tipos das tabelas do pivot v2 (question_reviews / class_insights) e do
 * contrato `insight_json` gerado pelo backend (pipeline/insights.py).
 * As tabelas ainda não estão em integrations/supabase/types.ts (gerado) —
 * regenerar os types quando possível e remover os casts em queries.ts.
 */

export interface InsightErroRecorrente {
  titulo: string;
  descricao: string;
  frequencia: number;
  alunos_afetados: { student_id: string; nome: string }[];
  questoes: string[];
  exemplos_pareceres: string[];
  severidade: "alta" | "media" | "baixa";
}

export interface InsightAlunoAtencao {
  student_id: string;
  nome: string;
  motivo: string;
  questoes_criticas: string[];
  nota_total: number | null;
}

export interface InsightRecomendacao {
  titulo: string;
  descricao: string;
  prioridade: number;
  erros_relacionados: string[];
  /** Justificativa da IA: por que esta recomendação foi sugerida (referencia os dados). */
  porque?: string;
}

export interface InsightTopico {
  topico: string;
  desempenho: number; // 0–1
  evidencia: string;
}

export interface InsightMetricas {
  total_alunos: number;
  media: number;
  mediana: number;
  max_total: number;
  media_pct: number;
  distribuicao: { faixa: string; alunos: number }[];
  desempenho_por_questao: {
    questao: string;
    exam_question_id: string;
    numero: number | null;
    item_label: string | null;
    tipo_questao: string;
    valor_maximo: number;
    nota_media: number;
    pct_medio: number;
  }[];
}

export interface InsightJson {
  resumo_executivo: string;
  metricas?: InsightMetricas;
  erros_recorrentes: InsightErroRecorrente[];
  alunos_atencao: InsightAlunoAtencao[];
  destaques_positivos: { titulo: string; descricao: string }[];
  recomendacoes: InsightRecomendacao[];
  topicos: InsightTopico[];
  // Somente no consolidado (scope = "turma"):
  evolucao?: { exam_application_id: string; exam_title: string; gerado_em: string; media: number | null }[];
  erros_persistentes?: { titulo: string; avaliacoes: string[]; tendencia: "piorando" | "estavel" | "melhorando" }[];
  escopo?: "avaliacao" | "turma";
  versao_prompt?: string;
}

export interface ClassInsightRow {
  id: string;
  school_id: string;
  class_id: string;
  subject_id: string;
  teacher_id: string;
  exam_application_id: string | null;
  scope: "avaliacao" | "turma";
  status: "gerando" | "pronto" | "erro";
  insight_json: InsightJson | null;
  parcial: boolean;
  source_reviews_count: number;
  source_students_count: number;
  modelo_ia: string | null;
  error_message: string | null;
  gerado_em: string | null;
  created_at: string;
  updated_at: string;
}

// ── Saúde acadêmica por ALUNO (student_insights) ────────────────────────────
// Gerado a partir dos pareceres FUNDIDOS (professor + análise da IA) de todas
// as avaliações do aluno naquela turma+disciplina. É o que alimenta os
// gráficos da área do aluno — ele nunca vê os pareceres por questão.

export interface StudentInsightEvolucao {
  exam_application_id: string;
  exam_title: string;
  aplicada_em: string | null;
  nota_total: number;
  max_total: number;
  pct: number;
  questoes: number;
}

export interface StudentInsightJson {
  resumo: string;
  topicos: InsightTopico[];
  pontos_fortes: string[];
  necessidades: string[];
  recomendacoes_estudo: { titulo: string; descricao: string }[];
  evolucao: StudentInsightEvolucao[];
  metricas?: {
    total_avaliacoes: number;
    questoes_avaliadas: number;
    media: number;
    media_pct: number;
  };
  escopo?: "aluno";
  versao_prompt?: string;
}

export interface StudentInsightRow {
  id: string;
  school_id: string;
  class_id: string;
  subject_id: string;
  student_id: string;
  teacher_id: string | null;
  status: "gerando" | "pronto" | "erro";
  insight_json: StudentInsightJson | null;
  source_reviews_count: number;
  source_applications_count: number;
  modelo_ia: string | null;
  error_message: string | null;
  gerado_em: string | null;
  created_at: string;
  updated_at: string;
  /** Joins opcionais usados para casar o insight com a disciplina na UI. */
  subject?: { name: string } | null;
  class?: { name: string } | null;
}
