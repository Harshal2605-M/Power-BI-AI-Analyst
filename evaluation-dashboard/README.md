# Power BI MCP AI Analyst — Evaluation Dashboard

An independent, read-only React + TypeScript + Vite benchmarking dashboard for the **Power BI MCP AI Analyst**.

## Purpose & Architecture

- **Independent Application:** Runs separately from the main AI Analyst app on its own dev server (`port 5174`), build config, router, and UI.
- **Read-Only Artifact Access:** Serves approved `.json`, `.jsonl`, `.md`, and `.csv` artifacts from `../evaluation/` via `readOnlyEvaluationArtifactsPlugin()` in `vite.config.ts` and copies them into `dist/evaluation/` during production builds without ever modifying source files.
- **Zero Gemini / Zero Live Power BI Calls:** Displays strictly recorded Phase 3, Phase 4 (`v5` frozen), and Phase 5 live execution artifacts.

## Tech Stack

- React 19 + TypeScript 5.8 + Vite 6
- Tailwind CSS v4
- Recharts, TanStack Table (`@tanstack/react-table`), React Router v7, Lucide Icons
- Vitest for unit & integration tests

## Installation & Commands

```powershell
cd evaluation-dashboard
npm install
npm run dev       # Starts dashboard on http://localhost:5174
npm test          # Runs Vitest suite
npm run typecheck # Runs tsc -b --noEmit
npm run build     # Produces dist/ + dist/evaluation/
npm run preview   # Previews production build on http://localhost:4174
```

## Pages Implemented

1. **Overview (`/`)** — Golden Dataset coverage, Phase 4 vs. Phase 5 separated metrics, charts, and limitations.
2. **Golden Dataset (`/golden-dataset` & `/golden-dataset/:id`)** — Searchable/filterable 95-case TanStack Table + 6-section Test Case Detail view.
3. **Phase 3 – Discovery (`/phase-3`)** — Model, measure, relationship, date intelligence, multi-table, and generalization audit.
4. **Phase 4 – Generation (`/phase-4`)** — Frozen `v5` Gemini DAX generation metrics, Batch 1–5 comparison, and DAX inspector.
5. **Phase 5 – Execution (`/phase-5`)** — Pilot 1, Batch 2, and Batch 3 live Power BI execution results (`51/62 = 82.3%` pass rate).
6. **Failure Analysis (`/failure-analysis`)** — Categorized generation, grounding, structural, provider, runtime, and semantic failures.
7. **Ambiguity Analysis (`/ambiguity-analysis`)** — Dedicated audit of the `9` `NEEDS_REVIEW` multi-column alias ambiguity cases.
8. **Methodology (`/methodology`)** — 8-stage evaluation pipeline, comparator rules, and safety gates.
9. **Reports (`/reports`)** — Read-only artifact catalog with downloads and explicit `Unavailable` states for non-existent consolidated files.

## Known Limitations

- Pilot 1 timing instrumentation recorded `0ms` and is marked `Unavailable` (unrecoverable).
- `9` `NEEDS_REVIEW` cases remain unmapped due to intentional non-positional column matching.
- Pre-built consolidated Phase 4 and Phase 5 Markdown files do not exist and are marked `Unavailable`.

## Deployment

Run `npm run build` inside `evaluation-dashboard/` and deploy the generated `evaluation-dashboard/dist/` directory to any static host (e.g., Vercel, Netlify, or GitHub Pages). All approved `/evaluation/*` artifacts are bundled into `dist/evaluation/`.
