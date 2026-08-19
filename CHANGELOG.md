# Changelog

Histórico de versões do Sistema Avaliei. A versão exibida pelo app é a string
`__VERSION__` definida em [`avaliei/vite.config.ts`](avaliei/vite.config.ts).

O formato segue, de forma aproximada, [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/)
e [Versionamento Semântico](https://semver.org/lang/pt-BR/).

## [0.18.0] — 2026-07-13 · Pivot: correção manual com parecer + insights por turma

> A versão anterior (correção por IA) está preservada na branch `master`,
> tag `v0.17.0-correcao-por-ia`. Este pivot vive na branch
> `feature/correcao-manual-insights`.

### Mudado
- **A IA não corrige mais provas.** A leitura (split por QR + transcrição
  Vision conferida pelo professor) permanece; a nota e o parecer agora são
  do PROFESSOR, questão por questão, para todos os alunos. Objetivas mantêm
  auto-nota determinística (crédito parcial, sem IA), pré-preenchida e
  ajustável. Parecer em texto livre é obrigatório em todas as questões para
  finalizar.
- **"Seguir para correção"** deixou de disparar a IA corretora: materializa a
  correção manual inline (`preparar_correcao_manual`) e move os alunos para
  `em_revisao_professor`. Novo ciclo: `interpretando_ia → interpretada →
  em_revisao_professor → finalizada`.
- **Finalizar um aluno** passou a validar completude (nota + parecer em todas
  as questões; 400 com pendências) e a sincronizar com o Supabase:
  `question_reviews` (parecer por questão × aluno), `correction_finals`
  (nota total + per_question_json — acende os KPIs reais dos dashboards) e
  `exam_instances.status='approved'`.

### Adicionado
- **IA de insights por turma** (`pipeline/insights.py`): analisa SOMENTE os
  pareceres do professor e gera, por avaliação e consolidado da turma:
  resumo executivo, erros recorrentes (frequência, severidade, questões,
  trechos literais), alunos em atenção, recomendações priorizadas, tópicos e
  evolução. Quantitativo (média, distribuição, % por questão) calculado em
  Python. Geração automática ao finalizar correções (debounce de 90s por
  aplicação; imediata quando a turma toda finaliza) + endpoints de
  regeneração manual. Resultados em `class_insights` (Supabase).
- **Workspace de correção manual** (`/teacher/corrections/:applicationId`):
  PDF do aluno à esquerda, parecer como campo central + nota à direita,
  trilho segmentado de progresso, Ctrl+Enter salva e avança, modos
  "Por aluno" e "Por questão", finalizar com pendências navegáveis.
- **Dashboard da turma com insights reais** (`InsightsPanel` +
  `DistributionChart`/`QuestionPerformanceChart`/`TopicRadarChart`/
  `EvolutionChart`), substituindo o diagnóstico mock. Badge "Insights" nos
  cards de turma. Novas tabelas com RLS: `question_reviews` e `class_insights`
  (migração `20260713120000_question_reviews_and_class_insights.sql`).
- Novos endpoints: `GET /exam-applications/{id}/correcao` (matriz alunos ×
  questões), `POST /exam-applications/{id}/insights/regenerate`,
  `POST /classes/{id}/insights/regenerate`.

### Removido
- Pipeline de nota por IA: protocolo por entregáveis (`GRADING_SYSTEM`),
  `_corrigir`, `_corrigir_com_votacao`, `corrigir_prova_fisica`,
  `corrigir_submission`, `prompts/` (rubricas por disciplina), harness de
  calibração e `tests/test_grading_protocol.py`. Fluxo digital legado
  (`POST /submissions`) descontinuado.
- Frontend: `CorrectionReviewPanel` (mock), `ClassDiagnosticSection`/
  `TopicRankingTable`/`mockTopicPerformance` (diagnóstico mock) e a UI de
  nota/justificativa da IA na revisão.

## [0.17.0] — 2026-06-25

### Adicionado
- **Interpretação separada da correção (provas escaneadas).** Ao subir o PDF
  escaneado, a IA agora **apenas interpreta** o que o aluno escreveu (transcreve as
  discursivas e marca as objetivas) — **sem dar nota**. O professor confere/edita a
  leitura e só então clica em **"Seguir para correção"** (um botão para a turma
  toda) para a IA atribuir as notas. Novo ciclo de status:
  `interpretando_ia → interpretada → corrigindo_ia → corrigida_pela_ia → em_revisao_professor → finalizada`.
  - Backend: novos status `INTERPRETANDO_IA`/`INTERPRETADA`; pipeline dividido em
    `interpretar_prova_fisica` + `corrigir_prova_fisica`; novo endpoint
    `POST /exam-applications/{id}/seguir-para-correcao`; `PATCH …/questions/{id}/interpretacao`
    salva a leitura sem gerar nota.
- **Janela de conferência lado a lado** (`ScanReviewDialog`): PDF do aluno à esquerda,
  leitura da IA à direita, "uma a uma", aberta automaticamente após o upload.

### Alterado
- **Nomenclatura dos tipos de questão** na criação da prova: "M. Escolha" →
  **Objetiva (única)**, "Múltiplas" → **Objetiva (múltipla)**, "V ou F" →
  **Verdadeiro ou Falso**, "Com itens" → **Questão composta**.
- **Prévia ao vivo da prova** corrigida para refletir fielmente o PDF impresso:
  quadro de resposta idêntico ao `AnswerBox` da impressão, marcadores de objetiva
  (círculo para resposta única, quadrado para múltipla) e textos de instrução.

### Corrigido
- Edição da leitura na janela de conferência agora **atualiza na hora** ao salvar
  (antes só refletia após atualizar a página).
- **Sem alunos duplicados** na conferência: reenviar o mesmo scan reaproveita a
  submissão existente e remove duplicatas.
- Ao clicar em "Seguir para correção", a janela **fecha e navega** para a página
  Correção IA automaticamente.
- **Notas com no máximo 2 casas decimais** em todo o sistema (helper `fmtNota` +
  arredondamento na origem), eliminando artefatos de ponto flutuante
  (ex.: `3.9999999999999996`).

## [0.16.33] — anterior

- Linha de base anterior à introdução deste changelog (fluxo de provas físicas com
  QR, correção por IA de provas e redações). Histórico detalhado não registrado.
