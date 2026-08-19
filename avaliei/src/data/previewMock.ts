/**
 * Dados mockados de PREVIEW — "Modo demonstração" das páginas do professor.
 *
 * Objetivo: preencher as telas (insights/dashboards, lista de correções e o
 * workspace de correção manual) com um cenário realista para visualizar o
 * layout completo, SEM tocar no Supabase nem no backend. Ligado/desligado por
 * um flag em localStorage (toggle no TeacherLayout).
 *
 * Cenário: turma "3º Ano A", Matemática. Três avaliações já finalizadas (com
 * insights e evolução) e uma quarta prova — "Prova 4 · Derivadas e Aplicações"
 * — aguardando o professor corrigir (não publicada).
 *
 * As interceptações ficam no topo das funções de `services/queries.ts` (lado
 * Supabase) e antes dos `fetch` de CorrectionReview/CorrectionWorkspace/
 * InsightsPanel (lado FastAPI). Nada aqui importa desses módulos — sem ciclos.
 */
import type {
  ClassInsightRow,
  InsightJson,
  InsightMetricas,
  StudentInsightRow,
} from "@/types/insights";

// ── Flag ─────────────────────────────────────────────────────────────────────
export const PREVIEW_MOCK_KEY = "avaliei_preview_mock";

/** true quando o "Modo demonstração" está ligado. Seguro em SSR/erros. */
export function isPreviewMock(): boolean {
  try {
    return typeof localStorage !== "undefined" && localStorage.getItem(PREVIEW_MOCK_KEY) === "1";
  } catch {
    return false;
  }
}

/** Liga/desliga o modo demonstração (persistido em localStorage). */
export function setPreviewMock(on: boolean): void {
  try {
    if (on) localStorage.setItem(PREVIEW_MOCK_KEY, "1");
    else localStorage.removeItem(PREVIEW_MOCK_KEY);
  } catch {
    /* ignore */
  }
}

// ── IDs fixos do cenário ──────────────────────────────────────────────────────
const SCHOOL = "mock-school";
const CLASS = "mock-class-3a";
const SUBJECT = "mock-subj-mat";
const TEACHER = "mock-teacher";
const APP_FUNC = "mock-app-funcoes"; // Prova 1 · Funções (finalizada)
const APP_LIM = "mock-app-limites"; // Prova 2 · Limites (finalizada)
const APP_DER1 = "mock-app-derivadas1"; // Prova 3 · Derivadas I (finalizada)
const APP_DER2 = "mock-app-derivadas2"; // Prova 4 · Derivadas e Aplicações (em correção)

const NOMES = [
  "Ana Beatriz Lima", "Bruno Carvalho", "Carla Mendes", "Diego Fernandes",
  "Eduarda Rocha", "Felipe Andrade", "Gabriela Souza", "Henrique Dias",
  "Isabela Martins", "João Pedro Alves", "Karina Ribeiro", "Lucas Oliveira",
  "Mariana Costa", "Nicolas Barbosa", "Olívia Nunes", "Pedro Henrique Gomes",
  "Quezia Farias", "Rafael Moreira", "Sofia Cardoso", "Thiago Ramos",
  "Úrsula Pinto", "Vinícius Teixeira", "Yasmin Araújo", "Wesley Santos",
];
const sid = (i: number) => `mock-st-${i + 1}`;

// Notas finais (0–10) da avaliação mais recente (Derivadas I), por aluno.
const NOTAS_DER1 = [
  8.5, 6.0, 7.5, 4.5, 9.0, 5.5, 8.0, 6.5, 7.0, 3.5, 7.5, 8.5,
  6.0, 5.0, 9.5, 7.0, 4.0, 6.5, 8.0, 7.5, 5.5, 9.0, 6.5, 7.0,
];

// ── getClassStudents ──────────────────────────────────────────────────────────
export const previewClassStudents = NOMES.map((nome, i) => ({
  id: `mock-enroll-${i + 1}`,
  enrolled_at: "2026-02-03T12:00:00Z",
  status: "active",
  student: {
    id: sid(i),
    name: nome,
    email: `${nome.split(" ")[0].toLowerCase()}@aluno.exemplo`,
    avatar_url: null as string | null,
  },
}));

// ── getTeacherClasses ─────────────────────────────────────────────────────────
export const previewTeacherClasses = [
  {
    id: "mock-assignment-1",
    role: "titular",
    subject: { id: SUBJECT, name: "Matemática", code: "MAT" },
    class: {
      id: CLASS,
      name: "3º Ano A",
      year: 2026,
      grade_level: "3º Ano",
      shift: "manhã",
      school_id: SCHOOL,
      class_students: [{ count: NOMES.length }],
    },
  },
];

// ── getClassDashboard ─────────────────────────────────────────────────────────
// 3 aplicações finalizadas (com correction_finals) + 1 em correção.
const finalApps = [
  { id: APP_FUNC, title: "Prova 1 · Funções", applied_at: "2026-03-12T13:00:00Z" },
  { id: APP_LIM, title: "Prova 2 · Limites", applied_at: "2026-04-16T13:00:00Z" },
  { id: APP_DER1, title: "Prova 3 · Derivadas I", applied_at: "2026-05-21T13:00:00Z" },
];

export const previewClassDashboard = {
  applications: [
    ...finalApps.map((a) => ({
      id: a.id,
      status: "finished",
      applied_at: a.applied_at,
      exam_template: { id: `tpl-${a.id}`, title: a.title, class_id: CLASS, subject_id: SUBJECT },
    })),
    {
      id: APP_DER2,
      status: "correcting",
      applied_at: "2026-06-18T13:00:00Z",
      exam_template: {
        id: `tpl-${APP_DER2}`,
        title: "Prova 4 · Derivadas e Aplicações",
        class_id: CLASS,
        subject_id: SUBJECT,
      },
    },
  ],
  instances: [
    // Instâncias finalizadas da avaliação mais recente (acendem os KPIs reais).
    ...NOTAS_DER1.map((nota, i) => ({
      id: `inst-der1-${i + 1}`,
      student_id: sid(i),
      status: "corrected",
      exam_application_id: APP_DER1,
      correction_finals: [{ total_score: nota, per_question_json: null }],
    })),
    // Prova 4 em correção: instâncias sem nota final ainda (pendências).
    ...NOMES.slice(0, 7).map((_, i) => ({
      id: `inst-der2-${i + 1}`,
      student_id: sid(i),
      status: "submitted",
      exam_application_id: APP_DER2,
      correction_finals: [] as { total_score: number | null; per_question_json: unknown }[],
    })),
  ],
};

// ── Insights (class_insights) ─────────────────────────────────────────────────
/** Constrói `desempenho_por_questao` a partir de uma lista compacta. */
function dpq(
  prefix: string,
  specs: [numero: number, tipo: "multipla_escolha" | "discursiva", valor: number, pct: number][],
): InsightMetricas["desempenho_por_questao"] {
  return specs.map(([numero, tipo, valor, pct]) => ({
    questao: `Q${numero}`,
    exam_question_id: `${prefix}-q${numero}`,
    numero,
    item_label: null,
    tipo_questao: tipo,
    valor_maximo: valor,
    nota_media: Math.round(valor * pct) / 100,
    pct_medio: pct,
  }));
}

const metricasConsolidado: InsightMetricas = {
  total_alunos: 24,
  media: 6.8,
  mediana: 7.0,
  max_total: 10,
  media_pct: 68,
  distribuicao: [
    { faixa: "0–2", alunos: 0 },
    { faixa: "2–4", alunos: 2 },
    { faixa: "4–6", alunos: 6 },
    { faixa: "6–8", alunos: 11 },
    { faixa: "8–10", alunos: 5 },
  ],
  desempenho_por_questao: dpq(APP_DER1, [
    [1, "multipla_escolha", 1, 88],
    [2, "multipla_escolha", 1, 63],
    [3, "discursiva", 2, 54],
    [4, "discursiva", 2, 41],
    [5, "multipla_escolha", 1, 79],
    [6, "discursiva", 3, 47],
  ]),
};

const insightConsolidado: InsightJson = {
  escopo: "turma",
  resumo_executivo:
    "A turma evoluiu de forma consistente ao longo das três avaliações (média de 5,9 → 6,4 → 7,1), com bom domínio de conceitos diretos (definição de derivada, regras básicas). O gargalo persistente está na aplicação da regra da cadeia e em problemas contextualizados de otimização, onde a maioria erra o sinal ou monta a modelagem incorretamente. Recomenda-se uma retomada dirigida da regra da cadeia antes de avançar para integrais.",
  metricas: metricasConsolidado,
  erros_recorrentes: [
    {
      titulo: "Erro de sinal ao aplicar a regra da cadeia",
      descricao:
        "Ao derivar funções compostas, boa parte da turma acerta a estrutura mas troca o sinal do fator interno, especialmente com funções trigonométricas.",
      frequencia: 13,
      alunos_afetados: [
        { student_id: sid(3), nome: NOMES[3] },
        { student_id: sid(9), nome: NOMES[9] },
        { student_id: sid(13), nome: NOMES[13] },
        { student_id: sid(16), nome: NOMES[16] },
      ],
      questoes: ["Q3", "Q6"],
      exemplos_pareceres: [
        "Montou a cadeia corretamente, mas escreveu -2x·cos(x²) em vez de +2x·cos(x²).",
        "Aplicou a regra, porém esqueceu de derivar o argumento interno.",
      ],
      severidade: "alta",
    },
    {
      titulo: "Confunde domínio com imagem da função",
      descricao:
        "Em questões que pedem o domínio, vários alunos respondem com o conjunto imagem, indicando confusão conceitual e não apenas erro de cálculo.",
      frequencia: 8,
      alunos_afetados: [
        { student_id: sid(1), nome: NOMES[1] },
        { student_id: sid(12), nome: NOMES[12] },
        { student_id: sid(20), nome: NOMES[20] },
      ],
      questoes: ["Q2"],
      exemplos_pareceres: [
        "Trocou domínio por imagem: respondeu y ≥ 0 quando a pergunta era sobre x.",
      ],
      severidade: "media",
    },
    {
      titulo: "Modelagem incorreta em problemas de otimização",
      descricao:
        "Nos problemas contextualizados (caixa de volume máximo), a maioria não consegue traduzir o enunciado em uma função de uma variável antes de derivar.",
      frequencia: 11,
      alunos_afetados: [
        { student_id: sid(3), nome: NOMES[3] },
        { student_id: sid(9), nome: NOMES[9] },
        { student_id: sid(16), nome: NOMES[16] },
        { student_id: sid(13), nome: NOMES[13] },
      ],
      questoes: ["Q4"],
      exemplos_pareceres: [
        "Derivou direto sem escrever a função volume; parou na montagem.",
        "Não usou a restrição do enunciado para eliminar uma variável.",
      ],
      severidade: "alta",
    },
    {
      titulo: "Não classifica os pontos críticos",
      descricao:
        "Encontram os pontos onde a derivada zera, mas não aplicam o teste da segunda derivada para distinguir máximo de mínimo.",
      frequencia: 7,
      alunos_afetados: [
        { student_id: sid(5), nome: NOMES[5] },
        { student_id: sid(17), nome: NOMES[17] },
      ],
      questoes: ["Q6"],
      exemplos_pareceres: [
        "Achou x = ±1 corretamente, mas não disse qual é máximo e qual é mínimo.",
      ],
      severidade: "media",
    },
  ],
  alunos_atencao: [
    {
      student_id: sid(9),
      nome: NOMES[9],
      motivo: "Nota baixa nas três avaliações e erros conceituais recorrentes na regra da cadeia.",
      questoes_criticas: ["Q3", "Q4", "Q6"],
      nota_total: 3.5,
    },
    {
      student_id: sid(16),
      nome: NOMES[16],
      motivo: "Dificuldade persistente em otimização; modelagem incompleta em todos os problemas.",
      questoes_criticas: ["Q4", "Q6"],
      nota_total: 4.0,
    },
    {
      student_id: sid(3),
      nome: NOMES[3],
      motivo: "Bom raciocínio, mas erros de sinal derrubam a nota de forma sistemática.",
      questoes_criticas: ["Q3", "Q6"],
      nota_total: 4.5,
    },
    {
      student_id: sid(13),
      nome: NOMES[13],
      motivo: "Queda de desempenho na última avaliação; precisa retomar a regra da cadeia.",
      questoes_criticas: ["Q3", "Q4"],
      nota_total: 5.0,
    },
  ],
  destaques_positivos: [
    {
      titulo: "Domínio sólido das regras básicas de derivação",
      descricao: "88% da turma acerta a derivada de potências e a definição de taxa de variação.",
    },
    {
      titulo: "Evolução consistente da turma",
      descricao: "A média subiu 1,2 ponto entre a primeira e a terceira avaliação.",
    },
  ],
  recomendacoes: [
    {
      titulo: "Retomada dirigida da regra da cadeia",
      descricao:
        "Uma aula focada em funções compostas com ênfase no sinal e na derivação do argumento interno, antes de avançar para integrais.",
      prioridade: 1,
      erros_relacionados: ["Erro de sinal ao aplicar a regra da cadeia"],
      porque:
        "O erro de sinal na regra da cadeia aparece em 13 pareceres (o mais frequente da turma) e concentra-se nas questões discursivas de derivadas, puxando a média do tema Derivadas para baixo.",
    },
    {
      titulo: "Oficina de modelagem de problemas de otimização",
      descricao:
        "Exercícios guiados de tradução enunciado → função de uma variável, separando a etapa de modelagem da de cálculo.",
      prioridade: 2,
      erros_relacionados: ["Modelagem incorreta em problemas de otimização"],
      porque:
        "Aplicações é o tema de menor domínio da turma (~44%) e a modelagem incorreta foi apontada em 11 pareceres — a maioria trava antes de derivar, na tradução do enunciado.",
    },
    {
      titulo: "Reforço com os quatro alunos em atenção",
      descricao: "Acompanhamento individual dos alunos com nota abaixo de 5,0 nas três avaliações.",
      prioridade: 3,
      erros_relacionados: [],
      porque:
        "Quatro alunos estão abaixo de 5,0 nas três avaliações seguidas, com erros conceituais recorrentes — o acompanhamento individual tende a render mais que reforço coletivo para eles.",
    },
  ],
  topicos: [
    { topico: "Funções", desempenho: 0.82, evidencia: "Alta taxa de acerto em domínio/imagem após a Prova 1." },
    { topico: "Limites", desempenho: 0.71, evidencia: "Boa compreensão de limites laterais." },
    { topico: "Continuidade", desempenho: 0.68, evidencia: "Erros pontuais em funções definidas por partes." },
    { topico: "Derivadas", desempenho: 0.58, evidencia: "Regra da cadeia é o principal gargalo." },
    { topico: "Aplicações", desempenho: 0.44, evidencia: "Otimização e taxas relacionadas ainda frágeis." },
  ],
  evolucao: [
    { exam_application_id: APP_FUNC, exam_title: "Prova 1 · Funções", gerado_em: "2026-03-20T18:00:00Z", media: 5.9 },
    { exam_application_id: APP_LIM, exam_title: "Prova 2 · Limites", gerado_em: "2026-04-24T18:00:00Z", media: 6.4 },
    { exam_application_id: APP_DER1, exam_title: "Prova 3 · Derivadas I", gerado_em: "2026-05-29T18:00:00Z", media: 7.1 },
  ],
  erros_persistentes: [
    {
      titulo: "Erro de sinal na regra da cadeia",
      avaliacoes: ["Prova 2 · Limites", "Prova 3 · Derivadas I"],
      tendencia: "estavel",
    },
    {
      titulo: "Modelagem de problemas contextualizados",
      avaliacoes: ["Prova 1 · Funções", "Prova 3 · Derivadas I"],
      tendencia: "melhorando",
    },
  ],
};

/** Insight de uma avaliação — reusa boa parte do consolidado, muda métricas/QP. */
function insightAvaliacao(
  media: number,
  desempenho: InsightMetricas["desempenho_por_questao"],
): InsightJson {
  return {
    escopo: "avaliacao",
    resumo_executivo: insightConsolidado.resumo_executivo,
    metricas: {
      total_alunos: 24,
      media,
      mediana: Math.round(media * 10) / 10,
      max_total: 10,
      media_pct: Math.round(media * 10),
      distribuicao: metricasConsolidado.distribuicao,
      desempenho_por_questao: desempenho,
    },
    erros_recorrentes: insightConsolidado.erros_recorrentes.slice(0, 3),
    alunos_atencao: insightConsolidado.alunos_atencao,
    destaques_positivos: insightConsolidado.destaques_positivos,
    recomendacoes: insightConsolidado.recomendacoes.slice(0, 2),
    topicos: insightConsolidado.topicos,
  };
}

function insightRow(
  partial: Pick<ClassInsightRow, "scope" | "exam_application_id"> & {
    insight: InsightJson;
    gerado_em: string;
    reviews: number;
    students: number;
  },
): ClassInsightRow {
  return {
    id: `ci-${partial.exam_application_id ?? "turma"}`,
    school_id: SCHOOL,
    class_id: CLASS,
    subject_id: SUBJECT,
    teacher_id: TEACHER,
    exam_application_id: partial.exam_application_id,
    scope: partial.scope,
    status: "pronto",
    insight_json: partial.insight,
    parcial: false,
    source_reviews_count: partial.reviews,
    source_students_count: partial.students,
    modelo_ia: "gpt-5.2",
    error_message: null,
    gerado_em: partial.gerado_em,
    created_at: partial.gerado_em,
    updated_at: partial.gerado_em,
  };
}

export const previewClassInsights: ClassInsightRow[] = [
  insightRow({
    scope: "turma",
    exam_application_id: null,
    insight: insightConsolidado,
    gerado_em: "2026-05-29T18:05:00Z",
    reviews: 432,
    students: 24,
  }),
  insightRow({
    scope: "avaliacao",
    exam_application_id: APP_DER1,
    insight: insightAvaliacao(7.1, metricasConsolidado.desempenho_por_questao),
    gerado_em: "2026-05-29T18:00:00Z",
    reviews: 144,
    students: 24,
  }),
  insightRow({
    scope: "avaliacao",
    exam_application_id: APP_LIM,
    insight: insightAvaliacao(
      6.4,
      dpq(APP_LIM, [
        [1, "multipla_escolha", 1, 82],
        [2, "discursiva", 2, 58],
        [3, "discursiva", 2, 49],
        [4, "multipla_escolha", 1, 74],
        [5, "discursiva", 3, 51],
      ]),
    ),
    gerado_em: "2026-04-24T18:00:00Z",
    reviews: 120,
    students: 24,
  }),
  insightRow({
    scope: "avaliacao",
    exam_application_id: APP_FUNC,
    insight: insightAvaliacao(
      5.9,
      dpq(APP_FUNC, [
        [1, "multipla_escolha", 1, 76],
        [2, "multipla_escolha", 1, 61],
        [3, "discursiva", 2, 44],
        [4, "discursiva", 3, 39],
      ]),
    ),
    gerado_em: "2026-03-20T18:00:00Z",
    reviews: 96,
    students: 24,
  }),
];

// ── getApplicationTitles ──────────────────────────────────────────────────────
export const previewApplicationTitles: Record<string, string> = {
  [APP_FUNC]: "Prova 1 · Funções",
  [APP_LIM]: "Prova 2 · Limites",
  [APP_DER1]: "Prova 3 · Derivadas I",
  [APP_DER2]: "Prova 4 · Derivadas e Aplicações",
};

// ── getClassIdsWithInsights (badge) ──────────────────────────────────────────
export const previewClassIdsWithInsights = new Set<string>([CLASS]);

// ── Workspace de correção (Prova 4 · aguardando professor) ────────────────────
interface WsQuestion {
  exam_question_id: string;
  numero: number;
  item_label: string | null;
  group_context: string | null;
  enunciado: string;
  enunciado_imagens: string[];
  gabarito: string | null;
  gabarito_imagem: string | null;
  valor_maximo: number;
  tipo_questao: "multipla_escolha" | "discursiva";
}
interface WsParecerIa {
  parecer: string;
  erros_identificados: string[];
  pontos_fortes: string[];
  confianca: number | null;
}
interface WsResposta {
  transcricao: string | null;
  letras_detectadas: string[] | null;
  precisao_leitura: number | null;
  nota_final: number | null;
  parecer: string | null;
  ajustada: boolean;
  needs_human_review: boolean;
  /** Análise da IA sobre a resolução — sugestão read-only na esteira. */
  parecer_ia?: WsParecerIa | null;
}
interface WsStudent {
  submission_id: string;
  student_id: string;
  student_name: string;
  status: string;
  error_message: string | null;
  scan_url: string | null;
  finalizada: boolean;
  progresso: { corrigidas: number; total: number };
  respostas: Record<string, WsResposta>;
  parecer_ia_status?: { status: "gerando" | "pronto" | "erro"; atualizado_em: string | null; erro: string | null } | null;
}
interface WsData {
  application_id: string;
  exam_title: string;
  class_id: string | null;
  questions: WsQuestion[];
  students: WsStudent[];
}

const WS_QUESTIONS: WsQuestion[] = [
  {
    exam_question_id: `${APP_DER2}-q1`, numero: 1, item_label: null, group_context: null,
    enunciado: "A derivada de $f(x) = x^3$ é:",
    enunciado_imagens: [], gabarito: "$3x^2$", gabarito_imagem: null,
    valor_maximo: 1, tipo_questao: "multipla_escolha",
  },
  {
    exam_question_id: `${APP_DER2}-q2`, numero: 2, item_label: null, group_context: null,
    enunciado: "Pela regra da cadeia, a derivada de $(2x+1)^5$ é:",
    enunciado_imagens: [], gabarito: "$10(2x+1)^4$", gabarito_imagem: null,
    valor_maximo: 1, tipo_questao: "multipla_escolha",
  },
  {
    exam_question_id: `${APP_DER2}-q3`, numero: 3, item_label: null, group_context: null,
    enunciado: "Calcule a derivada de $f(x) = \\operatorname{sen}(x^2)$ e explique qual regra você usou.",
    enunciado_imagens: [], gabarito: "$f'(x) = 2x\\cos(x^2)$ — regra da cadeia.", gabarito_imagem: null,
    valor_maximo: 2, tipo_questao: "discursiva",
  },
  {
    exam_question_id: `${APP_DER2}-q4`, numero: 4, item_label: null,
    group_context: "Uma folha de cartão de 30 cm × 30 cm terá quadrados de lado x recortados dos cantos para formar uma caixa sem tampa.",
    enunciado: "Determine o valor de x que maximiza o volume da caixa.",
    enunciado_imagens: [], gabarito: "$V(x)=x(30-2x)^2$; $x=5$ cm.", gabarito_imagem: null,
    valor_maximo: 2, tipo_questao: "discursiva",
  },
  {
    exam_question_id: `${APP_DER2}-q5`, numero: 5, item_label: null, group_context: null,
    enunciado: "A taxa de variação instantânea de uma função em um ponto corresponde a:",
    enunciado_imagens: [], gabarito: "à derivada da função no ponto.", gabarito_imagem: null,
    valor_maximo: 1, tipo_questao: "multipla_escolha",
  },
  {
    exam_question_id: `${APP_DER2}-q6`, numero: 6, item_label: null, group_context: null,
    enunciado: "Encontre os pontos críticos de $f(x) = x^3 - 3x$ e classifique-os em máximo ou mínimo local.",
    enunciado_imagens: [], gabarito: "$x=-1$ (máx local), $x=1$ (mín local).", gabarito_imagem: null,
    valor_maximo: 3, tipo_questao: "discursiva",
  },
];

// Frações da nota automática das objetivas (0 = errou, 1 = acertou), por índice.
const MC_ACERTOS: Record<number, boolean[]> = {
  // [Q1, Q2, Q5] por aluno (7 alunos)
  0: [true, true, true],
  1: [true, false, true],
  2: [true, true, false],
  3: [false, false, true],
  4: [true, true, true],
  5: [true, false, false],
  6: [false, true, true],
};
const TRANSCR_Q3 = [
  "f'(x) = 2x·cos(x²)",
  "f'(x) = cos(x²)  (esqueci de derivar o de dentro)",
  "f'(x) = -2x·cos(x²)",
  "usei a regra da cadeia: 2x cos(x²)",
  "f'(x) = 2x cos(x²), regra da cadeia",
  "cos(2x)",
  "f'(x) = 2x·cos(x²)",
];
const TRANSCR_Q4 = [
  "V(x) = x(30-2x)². V'(x)=0 → x=5",
  "montei V(x)=x(30-2x)² mas não terminei",
  "não consegui montar a função",
  "V=x(30-2x)^2, derivando dá x=5 cm",
  "achei x=5",
  "tentei mas travei na derivada",
  "V(x)=x(30-2x)²; x=5",
];
const TRANSCR_Q6 = [
  "f'(x)=3x²-3=0 → x=±1. Máx em -1, mín em 1.",
  "x=±1 mas não classifiquei",
  "3x²-3=0, x=±1",
  "x=-1 e x=1; -1 é máximo e 1 é mínimo",
  "f'=3x²-3, x=±1, máx/mín corretos",
  "não fiz",
  "x=±1",
];

const WS_STUDENT_IDX = [0, 1, 3, 6, 9, 13, 16]; // subconjunto (inclui alunos em atenção)

// Análise da IA sobre a resolução (sugestão read-only na esteira).
const PARECER_IA_Q3 = [
  {
    parecer: "Aplicou a regra da cadeia identificando corretamente a função externa (seno) e a interna (x²), e multiplicou pela derivada do argumento. A resolução está completa e bem encadeada.",
    erros_identificados: [],
    pontos_fortes: ["regra da cadeia", "identifica função interna"],
    confianca: 0.92,
  },
  {
    parecer: "Derivou a função externa mas parou antes de multiplicar pela derivada do argumento interno — o passo que caracteriza a regra da cadeia ficou faltando.",
    erros_identificados: ["não multiplicou pela derivada interna"],
    pontos_fortes: ["derivada do seno"],
    confianca: 0.88,
  },
];

function buildRespostas(pos: number): Record<string, WsResposta> {
  const [a1, a2, a5] = MC_ACERTOS[pos];
  const mc = (acertou: boolean, letra: string): WsResposta => ({
    transcricao: null,
    letras_detectadas: [letra],
    precisao_leitura: 0.98,
    nota_final: acertou ? 1 : 0, // auto-nota determinística das objetivas
    parecer: null,
    ajustada: false,
    needs_human_review: false,
    parecer_ia: acertou
      ? null
      : {
          parecer: "Marcou uma alternativa que corresponde a derivar apenas o termo de maior grau, ignorando a constante multiplicativa.",
          erros_identificados: ["ignora constante multiplicativa"],
          pontos_fortes: [],
          confianca: 0.85,
        },
  });
  const disc = (texto: string, baixaConfianca = false): WsResposta => ({
    transcricao: texto,
    letras_detectadas: null,
    precisao_leitura: baixaConfianca ? 0.72 : 0.9,
    nota_final: null, // discursiva: aguardando o professor
    parecer: null,
    ajustada: false,
    needs_human_review: baixaConfianca,
    parecer_ia: PARECER_IA_Q3[pos % PARECER_IA_Q3.length],
  });
  return {
    [`${APP_DER2}-q1`]: mc(a1, a1 ? "b" : "a"),
    [`${APP_DER2}-q2`]: mc(a2, a2 ? "c" : "d"),
    [`${APP_DER2}-q3`]: disc(TRANSCR_Q3[pos]),
    [`${APP_DER2}-q4`]: disc(TRANSCR_Q4[pos], pos === 5),
    [`${APP_DER2}-q5`]: mc(a5, a5 ? "a" : "c"),
    [`${APP_DER2}-q6`]: disc(TRANSCR_Q6[pos]),
  };
}

const previewWorkspaceStudents: WsStudent[] = WS_STUDENT_IDX.map((idx, pos) => {
  const respostas = buildRespostas(pos);
  // O primeiro aluno já teve 2 questões corrigidas (nota + parecer) — mostra
  // progresso parcial nos segmentos e na lista de correções.
  if (pos === 0) {
    respostas[`${APP_DER2}-q1`] = { ...respostas[`${APP_DER2}-q1`], parecer: "Acertou a derivada de potência. Conceito de expoente bem consolidado.", ajustada: true };
    respostas[`${APP_DER2}-q3`] = { ...respostas[`${APP_DER2}-q3`], nota_final: 2, parecer: "Aplicou a regra da cadeia corretamente, incluindo a derivada do argumento interno. Resolução completa.", ajustada: true };
  }
  const corrigidas = Object.values(respostas).filter(
    (r) => r.nota_final != null && (r.parecer ?? "").trim() !== "",
  ).length;
  return {
    submission_id: `sub-der2-${idx + 1}`,
    student_id: sid(idx),
    student_name: NOMES[idx],
    status: "em_revisao_professor",
    error_message: null,
    scan_url: null, // sem PDF real no modo demo — a UI mostra placeholder
    finalizada: false,
    progresso: { corrigidas, total: WS_QUESTIONS.length },
    respostas,
    // Um aluno com a análise ainda rodando, para exibir o estado "gerando".
    parecer_ia_status: { status: pos === 2 ? "gerando" : "pronto", atualizado_em: null, erro: null },
  };
});

export const previewWorkspace: WsData = {
  application_id: APP_DER2,
  exam_title: "Prova 4 · Derivadas e Aplicações",
  class_id: CLASS,
  questions: WS_QUESTIONS,
  students: previewWorkspaceStudents,
};

// ── Lista de correções (CorrectionReview) ─────────────────────────────────────
interface SubmissionItem {
  submission_id: string;
  status: string;
  id_prova: string;
  exam_application_id?: string | null;
  exam_title?: string | null;
  id_aluno: string;
  nome_aluno: string;
  turma: string;
  result?: {
    questoes: Array<{
      id_questao: string;
      final?: { nota_final: number | null; parecer?: string | null; feedback_professor?: string | null } | null;
    }>;
  } | null;
  error_message?: string | null;
  created_at: string;
  updated_at: string;
}

// Prova 4 (em andamento) — derivada do mesmo estado do workspace.
const submissionsDer2: SubmissionItem[] = previewWorkspaceStudents.map((s) => ({
  submission_id: s.submission_id,
  status: s.status,
  id_prova: APP_DER2,
  exam_application_id: APP_DER2,
  exam_title: "Prova 4 · Derivadas e Aplicações",
  id_aluno: s.student_id,
  nome_aluno: s.student_name,
  turma: "3º Ano A",
  result: {
    questoes: WS_QUESTIONS.map((q) => {
      const r = s.respostas[q.exam_question_id];
      return {
        id_questao: q.exam_question_id,
        final: { nota_final: r.nota_final, parecer: r.parecer },
      };
    }),
  },
  created_at: "2026-06-18T13:00:00Z",
  updated_at: "2026-06-19T10:30:00Z",
}));

// Prova 3 (finalizada) — dá conteúdo à aba "Finalizadas".
const submissionsDer1: SubmissionItem[] = NOMES.slice(0, 6).map((nome, i) => ({
  submission_id: `sub-der1-${i + 1}`,
  status: "finalizada",
  id_prova: APP_DER1,
  exam_application_id: APP_DER1,
  exam_title: "Prova 3 · Derivadas I",
  id_aluno: sid(i),
  nome_aluno: nome,
  turma: "3º Ano A",
  result: {
    questoes: WS_QUESTIONS.map((q) => ({
      id_questao: q.exam_question_id,
      final: { nota_final: q.valor_maximo, parecer: "Correção concluída." },
    })),
  },
  created_at: "2026-05-21T13:00:00Z",
  updated_at: "2026-05-28T16:00:00Z",
}));

export const previewCorrectionSubmissions: SubmissionItem[] = [...submissionsDer2, ...submissionsDer1];

// ── Matriz aluno × questão (Prova 3 · Derivadas I, finalizada) ────────────────
// Fonte ÚNICA dos novos gráficos do dashboard: mapa de calor, item analysis e o
// breakdown por questão da página do aluno. Cada linha (aluno) é normalizada
// para somar EXATAMENTE a nota total do aluno (`NOTAS_DER1`), então o heatmap é
// consistente com a média 6,8 dos KPIs. As questões reusam os mesmos
// `exam_question_id` do insight consolidado (`${APP_DER1}-qN`).

export interface PreviewQMeta {
  exam_question_id: string;
  numero: number;
  item_label: string;
  tipo_questao: "multipla_escolha" | "discursiva";
  enunciado_resumo: string;
  valor_maximo: number;
  topico: string;
  /** dificuldade-alvo (0–100) — vira o viés-base da geração */
  target_pct: number;
  /** peso de discriminação: alto = separa fortes de fracos; negativo = item "ruim" */
  slope: number;
}

export interface PreviewCell {
  student_id: string;
  exam_question_id: string;
  nota: number;
  valor_maximo: number;
  pct: number; // nota / valor_maximo (0–1)
}

export interface PreviewClassMatrix {
  questions: PreviewQMeta[];
  students: { student_id: string; nome: string; total: number }[];
  cells: PreviewCell[];
}

export const QUESTOES_DER1: PreviewQMeta[] = [
  { exam_question_id: `${APP_DER1}-q1`, numero: 1, item_label: "Q1", tipo_questao: "multipla_escolha", enunciado_resumo: "Domínio e imagem de f(x)=√(x−2)", valor_maximo: 1, topico: "Funções", target_pct: 88, slope: 0.5 },
  { exam_question_id: `${APP_DER1}-q2`, numero: 2, item_label: "Q2", tipo_questao: "multipla_escolha", enunciado_resumo: "Limite lateral de função definida por partes", valor_maximo: 1, topico: "Limites", target_pct: 63, slope: 0.55 },
  { exam_question_id: `${APP_DER1}-q3`, numero: 3, item_label: "Q3", tipo_questao: "discursiva", enunciado_resumo: "Derivada de sen(x²) — regra da cadeia", valor_maximo: 2, topico: "Derivadas", target_pct: 54, slope: 0.9 },
  { exam_question_id: `${APP_DER1}-q4`, numero: 4, item_label: "Q4", tipo_questao: "discursiva", enunciado_resumo: "Otimização: caixa de volume máximo", valor_maximo: 2, topico: "Aplicações", target_pct: 41, slope: 1.0 },
  { exam_question_id: `${APP_DER1}-q5`, numero: 5, item_label: "Q5", tipo_questao: "multipla_escolha", enunciado_resumo: "Taxa de variação instantânea", valor_maximo: 1, topico: "Continuidade", target_pct: 79, slope: -0.18 },
  { exam_question_id: `${APP_DER1}-q6`, numero: 6, item_label: "Q6", tipo_questao: "discursiva", enunciado_resumo: "Pontos críticos de x³−3x e classificação", valor_maximo: 3, topico: "Aplicações", target_pct: 47, slope: 0.7 },
];

const ABILITY_MEAN = NOTAS_DER1.reduce((a, b) => a + b, 0) / NOTAS_DER1.length / 10;
const clampFrac = (x: number) => Math.max(0.02, Math.min(1, x));
const round1 = (x: number) => Math.round(x * 10) / 10;
const sumArr = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

/** Ruído determinístico por (aluno, questão) — quebra padrões idênticos. */
function prand(i: number, q: number): number {
  const x = Math.sin((i + 1) * 12.9898 + (q + 3) * 78.233) * 43758.5453;
  return x - Math.floor(x);
}

/** Ajusta as notas por 0,1 até a soma da linha bater com a nota total do aluno. */
function fixResidual(notas: number[], target: number, maxes: number[]): number[] {
  const out = [...notas];
  let resid = round1(target - sumArr(out));
  let guard = 0;
  while (Math.abs(resid) >= 0.1 && guard++ < 200) {
    const step = resid > 0 ? 0.1 : -0.1;
    let idx = -1;
    // prefere a questão de maior valor com folga (Q6 tem 3 pts)
    for (let qi = maxes.length - 1; qi >= 0; qi--) {
      const n = round1(out[qi] + step);
      if (n >= 0 && n <= maxes[qi]) { idx = qi; break; }
    }
    if (idx === -1) break;
    out[idx] = round1(out[idx] + step);
    resid = round1(target - sumArr(out));
  }
  return out;
}

function buildClassMatrix(): PreviewClassMatrix {
  const maxes = QUESTOES_DER1.map((q) => q.valor_maximo);
  const students = NOMES.map((nome, i) => ({ student_id: sid(i), nome, total: NOTAS_DER1[i] }));
  const cells: PreviewCell[] = [];

  students.forEach((s, i) => {
    const a = NOTAS_DER1[i] / 10;
    // fração crua por questão (viés de dificuldade + discriminação + ruído)
    const raw = QUESTOES_DER1.map((q, qi) =>
      clampFrac(q.target_pct / 100 + q.slope * (a - ABILITY_MEAN) + (prand(i, qi) - 0.5) * 0.22),
    );
    const rawPts = raw.map((f, qi) => f * maxes[qi]);
    const scale = NOTAS_DER1[i] / (sumArr(rawPts) || 1);
    let notas = rawPts.map((p, qi) => round1(Math.max(0, Math.min(maxes[qi], p * scale))));
    notas = fixResidual(notas, NOTAS_DER1[i], maxes);

    notas.forEach((nota, qi) => {
      cells.push({
        student_id: s.student_id,
        exam_question_id: QUESTOES_DER1[qi].exam_question_id,
        nota,
        valor_maximo: maxes[qi],
        pct: maxes[qi] > 0 ? nota / maxes[qi] : 0,
      });
    });
  });

  return { questions: QUESTOES_DER1, students, cells };
}

export const previewClassMatrix: PreviewClassMatrix = buildClassMatrix();

// ── Matriz aluno × TEMA (heatmap da turma + erros por categoria) ──────────────
// Deriva da matriz por questão agregando por tópico — mesma lógica das skills do
// perfil do aluno, então a linha de um aluno no heatmap = o radar dele. Temas
// persistem ao longo do ano (ao contrário das questões), então esta é a visão
// que "evolui" a cada nova prova.
export interface PreviewTema {
  key: string;
  label: string;
  /** média da turma no tema (0–10). */
  mediaTurma: number;
}
export interface PreviewTopicCell {
  student_id: string;
  tema: string;
  nota: number; // 0–10
  pct: number; // 0–1
}
export interface PreviewClassTopicMatrix {
  temas: PreviewTema[];
  students: { student_id: string; nome: string; total: number }[];
  cells: PreviewTopicCell[];
}

function buildClassTopicMatrix(): PreviewClassTopicMatrix {
  const temas = Array.from(new Set(QUESTOES_DER1.map((q) => q.topico)));
  const students = previewClassMatrix.students;
  const cellByKey = new Map<string, number>(); // student::qid -> pct
  for (const c of previewClassMatrix.cells) cellByKey.set(`${c.student_id}::${c.exam_question_id}`, c.pct);

  const cells: PreviewTopicCell[] = [];
  const soma: Record<string, number> = {};
  const cont: Record<string, number> = {};

  students.forEach((s) => {
    temas.forEach((tema) => {
      const qs = QUESTOES_DER1.filter((q) => q.topico === tema);
      const pct = qs.length
        ? sumArr(qs.map((q) => cellByKey.get(`${s.student_id}::${q.exam_question_id}`) ?? 0)) / qs.length
        : 0;
      cells.push({ student_id: s.student_id, tema, nota: round1(pct * 10), pct });
      soma[tema] = (soma[tema] ?? 0) + pct;
      cont[tema] = (cont[tema] ?? 0) + 1;
    });
  });

  const temasOut: PreviewTema[] = temas.map((t) => ({
    key: t,
    label: t,
    mediaTurma: round1((soma[t] / (cont[t] || 1)) * 10),
  }));
  return { temas: temasOut, students, cells };
}

export const previewClassTopicMatrix: PreviewClassTopicMatrix = buildClassTopicMatrix();

// ── Perfil individual do aluno (página do aluno) ──────────────────────────────
export interface PreviewStudentProfile {
  id: string;
  name: string;
  email: string;
  className: string;
  subjectName: string;
  media: number;
  mediaTurma: number;
  delta: number | null;
  rankingPos: number;
  rankingTotal: number;
  entregues: number;
  pendentes: number;
  skills: { topic: string; aluno: number; turma: number }[];
  evolucao: { exam_title: string; aluno: number | null; turma: number | null }[];
  exams: { id: string; title: string; status: string; nota: number | null; max: number }[];
  questoes: { exam_question_id: string; numero: number; item_label: string; tipo_questao: string; nota: number; valor_maximo: number; topico: string }[];
  pontosFortes: string[];
  necessidades: string[];
}

const TURMA_EVOLUCAO = [5.9, 6.4, 7.1]; // média da turma nas 3 provas (insight)
const TURMA_TOPICOS: Record<string, number> = {
  Funções: 8.2, Limites: 7.1, Continuidade: 6.8, Derivadas: 5.8, Aplicações: 4.4,
};
const RANKING_DER1 = NOMES.map((_, i) => i).sort((x, y) => NOTAS_DER1[y] - NOTAS_DER1[x]);

/** Índice do aluno a partir do id `mock-st-<n>` (fallback: 0). */
function studentIdx(studentId: string | undefined): number {
  const m = /mock-st-(\d+)/.exec(studentId ?? "");
  const n = m ? parseInt(m[1], 10) - 1 : 0;
  return n >= 0 && n < NOMES.length ? n : 0;
}

export function previewStudentProfile(studentId: string | undefined): PreviewStudentProfile {
  const i = studentIdx(studentId);
  const media = NOTAS_DER1[i];
  const rel = media - ABILITY_MEAN * 10; // desvio do aluno vs. média da turma

  // linha do aluno na matriz (breakdown por questão da Prova 3)
  const row = previewClassMatrix.cells.filter((c) => c.student_id === sid(i));
  const questoes = QUESTOES_DER1.map((q) => {
    const cell = row.find((c) => c.exam_question_id === q.exam_question_id);
    return {
      exam_question_id: q.exam_question_id,
      numero: q.numero,
      item_label: q.item_label,
      tipo_questao: q.tipo_questao,
      nota: cell?.nota ?? 0,
      valor_maximo: q.valor_maximo,
      topico: q.topico,
    };
  });

  // skills por tópico: média (0–10) das questões daquele tópico vs. a turma
  const topicos = Array.from(new Set(QUESTOES_DER1.map((q) => q.topico)));
  const skills = topicos.map((topico) => {
    const qs = questoes.filter((q) => q.topico === topico);
    const alunoPct = qs.length
      ? sumArr(qs.map((q) => (q.valor_maximo ? q.nota / q.valor_maximo : 0))) / qs.length
      : 0;
    return { topic: topico, aluno: round1(alunoPct * 10), turma: TURMA_TOPICOS[topico] ?? 6 };
  });

  // evolução: nota do aluno nas 3 provas (última = real; anteriores sintetizadas
  // mantendo o desvio relativo do aluno) vs. a linha da turma.
  const alunoEvo = TURMA_EVOLUCAO.map((t, k) => {
    if (k === TURMA_EVOLUCAO.length - 1) return media; // Prova 3 = nota real
    return Math.max(0, Math.min(10, round1(t + rel * 0.7 + (prand(i, k) - 0.5) * 1.2)));
  });
  const evolTitles = ["Prova 1 · Funções", "Prova 2 · Limites", "Prova 3 · Derivadas I"];
  const evolucao = evolTitles.map((exam_title, k) => ({ exam_title, aluno: alunoEvo[k], turma: TURMA_EVOLUCAO[k] }));

  const pendente = WS_STUDENT_IDX.includes(i);
  const exams = [
    { id: APP_FUNC, title: evolTitles[0], status: "finalizada", nota: alunoEvo[0], max: 10 },
    { id: APP_LIM, title: evolTitles[1], status: "finalizada", nota: alunoEvo[1], max: 10 },
    { id: APP_DER1, title: evolTitles[2], status: "finalizada", nota: media, max: 10 },
    { id: APP_DER2, title: "Prova 4 · Derivadas e Aplicações", status: "em_correcao", nota: null, max: 10 },
  ];

  // pontos fortes / necessidades — DERIVADOS das skills, nunca hardcoded.
  // O texto sempre reflete a comparação real com a turma (sem afirmações falsas).
  const fortes = skills.filter((s) => s.aluno >= 7 && s.aluno >= s.turma - 0.3).sort((a, b) => b.aluno - a.aluno);
  const fracas = skills.filter((s) => s.aluno < 6 || s.aluno <= s.turma - 1.2).sort((a, b) => a.aluno - b.aluno);
  const pontosFortes = (fortes.length ? fortes : [...skills].sort((a, b) => b.aluno - a.aluno).slice(0, 1))
    .slice(0, 3)
    .map((s) => {
      const rel = s.aluno >= s.turma ? `acima da média da turma (${fmtLocal(s.turma)})` : "no nível esperado";
      return `${s.topic}: ${fmtLocal(s.aluno)} — ${rel}.`;
    });
  // Só entra o que é de fato frágil — pode ficar vazio para alunos fortes.
  const necessidades = fracas.slice(0, 3).map((s) => {
    const rel = s.aluno < s.turma ? `abaixo da turma (${fmtLocal(s.turma)})` : "ponto mais frágil do aluno";
    return `${s.topic}: ${fmtLocal(s.aluno)} — ${rel}; priorizar revisão.`;
  });

  return {
    id: sid(i),
    name: NOMES[i],
    email: `${NOMES[i].split(" ")[0].toLowerCase()}@aluno.exemplo`,
    className: "3º Ano A",
    subjectName: "Matemática",
    media,
    mediaTurma: 6.8,
    delta: round1(media - alunoEvo[1]),
    rankingPos: RANKING_DER1.indexOf(i) + 1,
    rankingTotal: NOMES.length,
    entregues: 3,
    pendentes: pendente ? 1 : 0,
    skills,
    evolucao,
    exams,
    questoes,
    pontosFortes,
    necessidades,
  };
}

function fmtLocal(n: number): string {
  return (Math.round(n * 10) / 10).toString().replace(".", ",");
}

// ── HOME DO ALUNO (portal do estudante) ───────────────────────────────────────
// Cenário MULTI-disciplina (a demo do professor é mono-disciplina). A home do
// aluno é um painel de DESEMPENHO — sem provas em aberto/pendências. Valores
// fixos/derivados, determinísticos.

export interface PreviewSubjectSummary {
  id: string;
  name: string;
  teacher: string;
  media: number; // 0–10
  delta: number | null; // vs. avaliação anterior
  avaliacoes: number; // nº de avaliações feitas
  ultimaNota: number; // 0–10
  topics: { topic: string; value: number }[]; // conteúdos da disciplina (0–10) — drill-down
}

export interface PreviewStudentHome {
  id: string;
  name: string;
  className: string;
  schoolName: string;
  media: number; // média geral 0–10
  delta: number | null; // tendência vs. avaliação anterior
  avaliacoesFeitas: number;
  totalDisciplinas: number;
  subjects: PreviewSubjectSummary[];
  radar: { subject: string; value: number }[]; // média por disciplina (só o aluno)
  evolucao: { exam_title: string; aluno: number | null; turma: number | null }[];
  melhorDisciplina: string;
  piorDisciplina: string;
}

// Nomes de disciplina batem com as chaves de subjectColors.ts (cor por matéria).
// `topics` = conteúdos da matéria (rótulos curtos p/ caber no radar de drill-down).
const HOME_SUBJECTS: PreviewSubjectSummary[] = [
  { id: "mock-subj-mat", name: "Matemática", teacher: "Profª. Ana Souza", media: 8.7, delta: 0.4, avaliacoes: 4, ultimaNota: 9.0,
    topics: [{ topic: "Álgebra", value: 9.2 }, { topic: "Funções", value: 8.9 }, { topic: "Geometria", value: 8.0 }, { topic: "Trigonom.", value: 8.5 }, { topic: "Estatística", value: 9.0 }] },
  { id: "mock-subj-fis", name: "Física", teacher: "Prof. Duarte Nunes", media: 8.2, delta: 0.6, avaliacoes: 3, ultimaNota: 8.5,
    topics: [{ topic: "Cinemática", value: 8.6 }, { topic: "Dinâmica", value: 8.0 }, { topic: "Energia", value: 8.4 }, { topic: "Ondas", value: 7.6 }, { topic: "Eletricid.", value: 8.2 }] },
  { id: "mock-subj-his", name: "História", teacher: "Prof. Renato Alves", media: 7.9, delta: 0.1, avaliacoes: 3, ultimaNota: 8.0,
    topics: [{ topic: "Antiguidade", value: 8.2 }, { topic: "Idade Média", value: 7.5 }, { topic: "Iluminismo", value: 8.0 }, { topic: "Rep. Velha", value: 7.6 }, { topic: "Guerra Fria", value: 8.1 }] },
  { id: "mock-subj-bio", name: "Biologia", teacher: "Profª. Helena Prado", media: 7.4, delta: 0.2, avaliacoes: 3, ultimaNota: 7.5,
    topics: [{ topic: "Citologia", value: 7.8 }, { topic: "Genética", value: 7.0 }, { topic: "Ecologia", value: 7.6 }, { topic: "Fisiologia", value: 7.2 }, { topic: "Evolução", value: 7.4 }] },
  { id: "mock-subj-qui", name: "Química", teacher: "Prof. Ícaro Mendes", media: 6.8, delta: -0.3, avaliacoes: 2, ultimaNota: 6.5,
    topics: [{ topic: "Atomística", value: 7.2 }, { topic: "Ligações", value: 6.5 }, { topic: "Estequio.", value: 6.0 }, { topic: "Orgânica", value: 7.0 }, { topic: "Soluções", value: 6.9 }] },
  { id: "mock-subj-lp", name: "Língua Portuguesa", teacher: "Profª. Cláudia Rocha", media: 5.9, delta: -0.4, avaliacoes: 3, ultimaNota: 5.5,
    topics: [{ topic: "Gramática", value: 6.2 }, { topic: "Interpret.", value: 5.5 }, { topic: "Sintaxe", value: 5.8 }, { topic: "Literatura", value: 6.4 }, { topic: "Redação", value: 5.4 }] },
];

export function previewStudentHome(): PreviewStudentHome {
  const subjects = HOME_SUBJECTS;
  const media = round1(subjects.reduce((a, s) => a + s.media, 0) / subjects.length);
  const avaliacoesFeitas = subjects.reduce((a, s) => a + s.avaliacoes, 0);
  const ordenadas = [...subjects].sort((a, b) => b.media - a.media);
  return {
    id: "mock-student-home",
    name: "Ana Beatriz Lima",
    className: "3º Ano A",
    schoolName: "Colégio Horizonte",
    media,
    delta: 0.3,
    avaliacoesFeitas,
    totalDisciplinas: subjects.length,
    subjects,
    radar: subjects.map((s) => ({ subject: s.name, value: s.media })),
    evolucao: [
      { exam_title: "1º Bimestre", aluno: 6.9, turma: 6.4 },
      { exam_title: "2º Bimestre", aluno: 7.1, turma: 6.6 },
      { exam_title: "3º Bimestre", aluno: 7.3, turma: 6.7 },
      { exam_title: "4º Bimestre", aluno: media, turma: 6.9 },
    ],
    melhorDisciplina: ordenadas[0].name,
    piorDisciplina: ordenadas[ordenadas.length - 1].name,
  };
}

// ── PÁGINA DE DISCIPLINAS do aluno (com avaliações + tópicos p/ drill-down) ────
export interface PreviewStudentSubjectExam {
  id: string;
  title: string;
  status: string;
  score: number | null;
  maxScore: number;
  date: string;
  applicationStatus: "open" | "closed";
  finalNote: string | null;
  perQuestion: { question_number: number; score: number; max_score: number; feedback: string }[];
}

export interface PreviewStudentSubject {
  id: string;
  name: string;
  teacher: string;
  topics: { topic: string; value: number }[];
  exams: PreviewStudentSubjectExam[];
}

export function previewStudentSubjects(): PreviewStudentSubject[] {
  const datas = ["10/03/2026", "18/04/2026", "22/05/2026", "12/06/2026"];
  return HOME_SUBJECTS.map((s) => {
    const n = s.avaliacoes;
    const exams: PreviewStudentSubjectExam[] = Array.from({ length: n }, (_, k) => {
      const isLast = k === n - 1;
      // provas anteriores giram em torno da média; a última é a ultimaNota
      const nota = isLast ? s.ultimaNota : round1(Math.max(0, Math.min(10, s.media + (k - (n - 1) / 2) * 0.4)));
      return {
        id: `${s.id}-av${k + 1}`,
        title: `Avaliação ${k + 1} · ${s.name}`,
        status: "approved",
        score: nota,
        maxScore: 10,
        date: datas[k] ?? "",
        applicationStatus: "closed" as const,
        finalNote: isLast
          ? `Bom trabalho em ${s.name}. Continue reforçando os conteúdos com nota mais baixa.`
          : null,
        perQuestion: [],
      };
    });
    return { id: s.id, name: s.name, teacher: s.teacher, topics: s.topics, exams };
  });
}

// ── REDAÇÕES do aluno (modo demo) — shape de essay_templates + submissions ─────
// "Aberta" = publicada, sem submissão do aluno e no prazo (prazos fixos no futuro).
export const previewStudentEssays = [
  {
    id: "mock-essay-1",
    title: "O papel das redes sociais na democracia",
    theme: "Dissertação argumentativa sobre desinformação e cidadania.",
    deadline: "2026-12-15T23:59:00Z",
    max_grade: 10,
    status: "published",
    class: { id: CLASS, name: "3º Ano A", year: 2026 },
    subject: { id: "mock-subj-lp", name: "Língua Portuguesa" },
    essay_submissions: [] as unknown[],
  },
  {
    id: "mock-essay-2",
    title: "Sustentabilidade nas grandes cidades",
    theme: "Proposta de intervenção sobre mobilidade e meio ambiente.",
    deadline: "2026-11-30T23:59:00Z",
    max_grade: 10,
    status: "published",
    class: { id: CLASS, name: "3º Ano A", year: 2026 },
    subject: { id: "mock-subj-geo", name: "Geografia" },
    essay_submissions: [] as unknown[],
  },
];

// ── Saúde acadêmica por aluno (student_insights) — modo demo ────────────────
// Derivado de HOME_SUBJECTS para o demo ficar coerente com o resto do portal:
// os mesmos tópicos que aparecem no radar viram o insight da IA.
export const previewStudentInsights: StudentInsightRow[] = HOME_SUBJECTS.map((s, i) => {
  const fracos = [...s.topics].sort((a, b) => a.value - b.value);
  const fortes = [...s.topics].sort((a, b) => b.value - a.value);
  return {
    id: `mock-si-${i}`,
    school_id: SCHOOL,
    class_id: CLASS,
    subject_id: s.id,
    student_id: "mock-student-home",
    teacher_id: null,
    status: "pronto" as const,
    insight_json: {
      resumo:
        `Você vem mantendo média ${s.media.toFixed(1).replace(".", ",")} em ${s.name}` +
        `${s.delta != null && s.delta > 0 ? ", com evolução nas últimas avaliações" : ""}. ` +
        `O ponto que mais rende agora é ${fracos[0]?.topic}.`,
      topicos: s.topics.map((t) => ({
        topico: t.topic,
        desempenho: Math.round((t.value / 10) * 100) / 100,
        evidencia: `pareceres das ${s.avaliacoes} avaliações de ${s.name}`,
      })),
      pontos_fortes: fortes.slice(0, 2).map((t) => `Domínio consistente em ${t.topic}`),
      necessidades: fracos.slice(0, 2).map((t) => `Retomar os fundamentos de ${t.topic}`),
      recomendacoes_estudo: [
        {
          titulo: `Revisar ${fracos[0]?.topic}`,
          descricao: "Refaça as questões erradas explicando cada passo em voz alta antes de conferir.",
        },
      ],
      evolucao: [],
      metricas: {
        total_avaliacoes: s.avaliacoes,
        questoes_avaliadas: s.avaliacoes * 6,
        media: s.media,
        media_pct: Math.round((s.media / 10) * 100) / 100,
      },
      escopo: "aluno" as const,
      versao_prompt: "insights_v2",
    },
    source_reviews_count: s.avaliacoes * 6,
    source_applications_count: s.avaliacoes,
    modelo_ia: "gpt-5.2",
    error_message: null,
    gerado_em: "2026-07-20T10:00:00+00:00",
    created_at: "2026-07-20T10:00:00+00:00",
    updated_at: "2026-07-20T10:00:00+00:00",
    subject: { name: s.name },
    class: { name: "3º Ano A" },
  };
});
