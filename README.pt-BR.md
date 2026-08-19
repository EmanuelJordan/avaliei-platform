# Avaliei

**Uma plataforma de correção de provas e redações para professores — onde a IA lê, e o professor
corrige.** As provas são impressas em papel com QR por aluno; o professor escaneia todas as folhas
num único PDF; o backend separa por QR e a IA só **transcreve** (Vision, conferida pelo professor).
O **professor** então corrige questão por questão, escrevendo um parecer obrigatório por questão — e
uma segunda IA lê **apenas os pareceres do professor** para gerar insights por avaliação e por
turma: erros recorrentes, alunos em atenção, recomendações priorizadas.

> 🇬🇧 [Read in English](./README.md)

> **A decisão de produto que vale notar:** uma versão anterior deixava a IA *corrigir* as provas. A
> versão atual (v0.18) **tira a IA da nota** de propósito. A nota e o parecer são do professor; a IA
> lê e agrega, mas nunca decide a nota de um aluno. Numa decisão de alto risco, esse é o lugar
> responsável de traçar a linha — e transforma a força real da IA (enxergar padrões na turma toda)
> no valor do produto.

> **Sobre dados e hospedagem.** Este é um repositório de portfólio. As identidades de seed e demo
> são fictícias (professores/alunos inventados, `@escola.exemplo.br`), todo segredo vive apenas no
> `.env` (nunca versionado — veja os arquivos `.env.example`), e runbooks internos de deploy foram
> removidos. O backend de nuvem (Supabase) foi **desativado**, então não há demo ao vivo — o código
> e este documento se sustentam sozinhos. Nenhum dado pessoal real ou credencial está presente neste
> repositório ou no seu histórico.

---

## O monorepo

Dois subprojetos mais o schema do banco:

| Caminho | O que é |
|---|---|
| [`avaliei/`](avaliei/) | **Front-end** — Vite + React + TypeScript + shadcn/ui, falando com o Supabase (Auth + Postgres) e o backend de correção. Telas do professor: autoria da prova, conferência da transcrição, o workspace de correção manual e os dashboards de insights. |
| [`Avaliei_AI/`](Avaliei_AI/) | **Back-end** — FastAPI (Python). O pipeline de correção: separar o PDF escaneado por QR, transcrição Vision, a materialização da correção manual e a geração de insights de turma (que lê só os *pareceres* do professor). |
| `setup_novo_supabase.sql`, `migrations/` | O schema completo do Supabase — enums, tabelas, políticas RLS, triggers. |

Veja **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)** para o fluxo de correção e a máquina de estados,
e [`CHANGELOG.md`](CHANGELOG.md) para o histórico do pivô (digital → físico com QR → professor corrige).

## Stack

**Front:** Vite · React · TypeScript · shadcn/ui · Tailwind · `@supabase/supabase-js` · Vitest.
**Back:** Python 3.11 · FastAPI · OpenAI (Vision para transcrição, texto para insights) · Supabase
(Postgres + RLS + Auth) · decodificação de QR + split de PDF.

## Como rodar

**Front-end** (de dentro de `avaliei/`):

```bash
npm install
cp .env.example .env          # VITE_API_BASE_URL, VITE_SUPABASE_* (seu próprio projeto Supabase)
npm run dev                   # http://localhost:8080
```

**Back-end** (de dentro de `Avaliei_AI/`):

```bash
python -m venv .venv && . .venv/Scripts/activate   # ou bin/activate
pip install -r requirements.txt
cp .env.example .env          # OPENAI_API_KEY, DATABASE_URL, SUPABASE_* (veja abaixo)
python -m uvicorn main:app --reload --port 8000    # docs em http://localhost:8000/docs
```

O front lê a config de `avaliei/.env` (`VITE_*`), o back de `Avaliei_AI/.env` (`OPENAI_API_KEY`,
`DATABASE_URL`, `API_SECRET_KEY`, `SUPABASE_*`). Os dois `.env.example` documentam todas as variáveis;
um projeto Supabase (schema em `setup_novo_supabase.sql`) é necessário pra rodar o stack completo.

## Testes

```bash
cd avaliei && npm run test    # Vitest (front-end)
# checagens do backend rodam como scripts: python Avaliei_AI/tests/test_*.py
```

O CI ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) instala e **builda o front-end** a cada push.

## Licença

[MIT](./LICENSE) © Emanuel Jordan
