# Architecture

Avaliei is a monorepo: a Vite/React front-end (`avaliei/`), a FastAPI backend (`Avaliei_AI/`), and a
Supabase Postgres schema (`setup_novo_supabase.sql` + `migrations/`). This document describes the
correction flow and the decisions behind it; the version history is in [CHANGELOG.md](../CHANGELOG.md).

## The central decision: the AI reads, the teacher grades

The product went through two pivots:

1. **Digital → physical (2026-05).** Exams are printed on paper with a **per-student QR code** on
   each sheet, so a whole class can be scanned into one PDF and split back apart deterministically.
2. **AI-grading → teacher-grading (2026-07, v0.18).** The AI stopped grading. It now only
   **transcribes** the handwriting (Vision), and the transcription is checked by the teacher. The
   **grade and the written assessment (*parecer*) are the teacher's**, question by question, for every
   student. A separate **insights AI reads only the teacher's pareceres** — never the student's work —
   and produces per-exam and per-class analysis.

The reason is a correctness/trust argument: a model should not decide a student's mark, but it is
very good at reading a hundred assessments and surfacing the class's recurring errors. Drawing the
line there keeps the human accountable for the grade and points the AI at what it does well.

## The correction flow

```
author exam  →  print (QR per student)  →  teacher scans all sheets → one PDF
     →  backend splits by QR  →  AI transcribes each answer (Vision)
     →  teacher CHECKS the transcription
     →  teacher grades + writes a parecer per question, per student
     →  finalize (validated: grade + parecer on every question)
     →  insights AI aggregates the pareceres → per-exam + per-class dashboards
```

Objective questions keep a deterministic auto-grade (partial credit, no AI), pre-filled and
adjustable. Essays (*redações*) still use the older in-app AI-assisted flow.

## Correction state machine

A student's exam instance moves through:

```
interpretando_ia  →  interpretada  →  em_revisao_professor  →  finalizada
```

- **"Seguir para correção"** no longer triggers an AI grader — it materializes the manual correction
  inline (`preparar_correcao_manual`) and moves students to `em_revisao_professor`.
- **Finalizing a student** validates completeness (a grade *and* a parecer on every question; a `400`
  otherwise) and syncs to Supabase: `question_reviews` (parecer per question × student),
  `correction_finals` (total grade + per-question JSON, which lights up the dashboard KPIs) and
  `exam_instances.status = 'approved'`.

## Class insights

`pipeline/insights.py` analyzes **only** the teacher's pareceres and produces, per exam and
consolidated per class: an executive summary, recurring errors (frequency, severity, the questions
and literal excerpts involved), students needing attention, prioritized recommendations, topics and
trend. The quantitative side (average, distribution, % correct per question) is computed in Python.
Generation is automatic on finalization (debounced ~90s per application; immediate when the whole
class is done), with manual regeneration endpoints. Results land in `class_insights` (Supabase).

## Front / back split

- **Front (`avaliei/`)** — Vite + React + TypeScript + shadcn/ui. Supabase Auth + Postgres via
  `@supabase/supabase-js` (`src/integrations/supabase/client.ts` reads the URL and publishable key
  from `import.meta.env` — no keys are baked into the bundle). The correction backend is reached over
  `VITE_API_BASE_URL` with an `X-API-Key` header. Current scope is the **teacher** pages; student and
  staff insight views come later.
- **Back (`Avaliei_AI/`)** — FastAPI. Routes, auth (a shared `API_SECRET_KEY` plus Supabase JWT on
  the essay routes), the QR-split + Vision transcription pipeline, and the insights generation.

## Known technical debt (called out honestly)

- `Avaliei_AI/main.py` is a single large module (routes + middleware + Supabase calls) that would
  benefit from being split into routers/services.
- The front sends `VITE_API_SECRET_KEY` as an `X-API-Key` header — a **shared secret shipped in a
  browser bundle**. It should move behind a server-side proxy or rely solely on the Supabase JWT path
  that already exists; it is listed here rather than hidden.
