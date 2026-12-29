# Phase 4 – Batch 4 Preparation Report

## A. Dataset Eligibility Analysis

- **Source:** [golden_dataset_v2.jsonl](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/evaluation/golden_dataset/golden_dataset_v2.jsonl) (`95` total records)
- **Completed in Batches 1–3 (`v5` generation-only):** **`55`** (`GD001`–`GD035`, `GD046`–`GD065`)
- **Excluded (`conversational_context`):** **`5`** (`GD041`–`GD045` — remain excluded until multi-turn support exists)
- **Unsupported / Ambiguous (`unsupported_or_ambiguous`):** **`12`** (`GD036`–`GD040`, `GD084`–`GD090` — `9` deterministically blocked offline; `3` [`GD084`, `GD088`, `GD090`] require Gemini refusal check; kept separate from DAX-bearing Batch 4)
- **Remaining Eligible DAX-Bearing Cases:** **`23`**

---

## B. Previously Completed Case IDs (`55`)

- **Batch 1 (`20`):** `GD001`–`GD020`
- **Batch 2 (`15`):** `GD021`–`GD035`
- **Batch 3 (`20`):** `GD046`–`GD065` (`GD046`–`GD056`, `GD057` canary, `GD058`–`GD065`)

---

## C. Remaining Eligible DAX-Bearing Case IDs (`23`)

- `GD066` (`complex_filtering`)
- `GD067`–`GD072` (`sorting_ranking_topn`, 6 cases)
- `GD073`–`GD078` (`date_analytics`, 6 cases)
- `GD079`–`GD083` (`boundary_empty_result`, 5 cases)
- `GD091`–`GD095` (`language_robustness`, 5 cases)

*(All 23 verified present in `golden_dataset_v2.jsonl`.)*

---

## D. Proposed Batch 4 Case Range

- **Recommended 20-Case Batch 4:** **`GD066`–`GD083` + `GD091`–`GD092` (`20` cases)** — keeps standard 20-case batch sizing and leaves `GD093`–`GD095` (`3` DAX cases) + `GD084`, `GD088`, `GD090` (`3` Gemini refusal checks) for a clean `6`-case final Batch 5.
- *(Alternative contiguous option: `GD066`–`GD083` [`18` cases], leaving `GD091`–`GD095` for Batch 5.)*

---

## E. Special Cases, Known Risks & Carried-Forward Unresolved Issues

### Special Cases in Batch 4
- **`GD066`** (`"usage_units above 150,000"`): Comma-formatted number may trigger `uncertain_inline_filter` if Gemini emits `FILTER(..., > 150000)` (same pattern as `GD065`).
- **`GD076`** (`"MonthYear in 2024"`): If Gemini emits `FILTER(..., MonthYearSort >= 202401 && <= 202412)`, validator intentionally holds it as `uncertain_inline_filter`.
- **`GD079`–`GD081`** (`boundary_empty_result`): `GD079` (`"zero"`) and `GD080` (`"2025-01-01"`) were fixed in `validator_remediation`; `GD081` (`> 1000`) matches directly.
- **`GD092`** (`"cumulative downtime in minutes"`): High-risk for `[Total Storage Downtime]` filter inheritance (`GD008`/`GD052` pattern).

### Carried-Forward Unresolved Issues (Unmodified)
- `GD008` & `GD052`: Inherited unrequested `service = "Storage"` filter (blocked by gate).
- `GD032`: `DISTINCTCOUNT('RegionTable'[region])` — `NEEDS FURTHER VALIDATION` live.
- `GD061`: `"Autumn"` -> `"Fall"` blocked by strict literal grounding.
- `GD064`: Valid DAX generated, but omits `COALESCE(..., 0)`.
- `GD065`: Comma-formatted `"200,000"` blocked as `uncertain_inline_filter`.
- `P4_009` & `P4_010`: Previously unresolved Phase 4 proposals.
- `GR-005`: Business concept grounding remains `PARTIAL`.
- `GR-008`: Fabric XMLA live auth remains `NOT_VERIFIED`.

---

## F. Current Budget & Runner Configuration

- **Verified `phase4_budget.json`:** `callsDispatched: 83`, `maxGeminiCalls: null`, `halted: false`, `haltedReason: null`.
- **Verified `phase4_cache.json`:** `82` entries.
- **Runner Configuration (`phase4_runner.cjs`):**
  - `model`: `gemini-3.5-flash-lite`
  - `promptVersion`: `v5`
  - `evaluationMode`: generation-only (`executeDaxFn: null`, live Power BI MCP prohibited)
  - `preferredRate`: ~`6` RPM (`10s` spacing; `maxRequestsPerMinute: 12` hard cap)
  - `autoRetry`: `false`

---

## G. Recommended Execution Groups (~6 RPM, max 12 / 60s)

- **Group 4A (`5` cases):** `GD066`–`GD070`
- **Group 4B (`5` cases):** `GD071`–`GD075`
- **Group 4C (`5` cases):** `GD076`–`GD080`
- **Group 4D (`5` cases):** `GD081`–`GD083`, `GD091`–`GD092`

*(Each group runs at ~6 RPM with quota-status verification between groups and immediate halt on `HTTP 429`.)*

---

## H. Offline Restrictions Confirmation

- **Zero Gemini API calls**, **zero DAX executions**, **zero Power BI MCP connections**, and **zero changes** to Golden Datasets, historical reports, prompt `v5`, production code, `phase4_budget.json`, or `phase4_cache.json`.

**Recommended Batch 4 Range:** `GD066`–`GD083` + `GD091`–`GD092` (`20` cases). Waiting for your approval before starting Batch 4.
