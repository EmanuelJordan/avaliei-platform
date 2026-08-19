# Avaliei

**An exam- and essay-correction platform for teachers — where the AI reads, and the teacher
grades.** Paper exams are printed with per-student QR codes; the teacher scans every sheet into one
PDF; the backend splits it by QR and the AI only **transcribes** (Vision, teacher-checked). The
**teacher** then grades question by question, writing a mandatory assessment (*parecer*) per
question — and a second AI reads **only the teacher's assessments** to produce per-exam and
per-class insights: recurring errors, students needing attention, prioritized recommendations.

> 🇧🇷 [Leia em português](./README.pt-BR.md)

> **The product decision worth noticing:** an earlier version had the AI *grade* the exams. The
> current version (v0.18) deliberately **pulls the AI out of the grade**. The grade and the written
> assessment are the teacher's; the AI reads and aggregates, but never decides a student's mark. On
> a high-stakes decision, that is the responsible place to draw the line — and it turns the AI's
> real strength (spotting patterns across a whole class) into the product's value.

> **Note on data & hosting.** This is a portfolio copy. Seed and demo identities are fictional
> (fabricated teachers/students, `@escola.exemplo.br`), every secret lives only in `.env` (never
> committed — see the `.env.example` files), and internal deployment runbooks were removed. The
> hosted cloud backend (Supabase) has been **decommissioned**, so there is no live demo — the code
> and this document stand on their own. No real personal data or credentials are present in this
> repository or its history.

---

## The monorepo

Two subprojects plus the database schema:

| Path | What it is |
|---|---|
| [`avaliei/`](avaliei/) | **Front-end** — Vite + React + TypeScript + shadcn/ui, talking to Supabase (Auth + Postgres) and the correction backend. Teacher pages: exam authoring, the scan-review/transcription check, the manual grading workspace, and the insight dashboards. |
| [`Avaliei_AI/`](Avaliei_AI/) | **Back-end** — FastAPI (Python). The correction pipeline: split a scanned PDF by QR, Vision transcription, the manual-correction materialization, and the class-insights generation (which reads only the teacher's *pareceres*). |
| `setup_novo_supabase.sql`, `migrations/` | The full Supabase schema — enums, tables, RLS policies, triggers. |

See **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)** for the correction flow and the state machine,
and [`CHANGELOG.md`](CHANGELOG.md) for the pivot history (digital → physical-with-QR → teacher-grades).

## Tech stack

**Front:** Vite · React · TypeScript · shadcn/ui · Tailwind · `@supabase/supabase-js` · Vitest.
**Back:** Python 3.11 · FastAPI · OpenAI (Vision for transcription, text for insights) · Supabase
(Postgres + RLS + Auth) · QR decoding + PDF splitting.

## Getting started

**Front-end** (from `avaliei/`):

```bash
npm install
cp .env.example .env          # VITE_API_BASE_URL, VITE_SUPABASE_* (your own Supabase project)
npm run dev                   # http://localhost:8080
```

**Back-end** (from `Avaliei_AI/`):

```bash
python -m venv .venv && . .venv/Scripts/activate   # or bin/activate
pip install -r requirements.txt
cp .env.example .env          # OPENAI_API_KEY, DATABASE_URL, SUPABASE_* (see below)
python -m uvicorn main:app --reload --port 8000    # docs at http://localhost:8000/docs
```

The front reads its config from `avaliei/.env` (`VITE_*`), the back from `Avaliei_AI/.env`
(`OPENAI_API_KEY`, `DATABASE_URL`, `API_SECRET_KEY`, `SUPABASE_*`). Both `.env.example` files
document every variable; a Supabase project (schema in `setup_novo_supabase.sql`) is required to run
the full stack.

## Testing

```bash
cd avaliei && npm run test    # Vitest (front-end)
# backend checks run as standalone scripts: python Avaliei_AI/tests/test_*.py
```

CI ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) installs and **builds the front-end** on
every push.

## License

[MIT](./LICENSE) © Emanuel Jordan
