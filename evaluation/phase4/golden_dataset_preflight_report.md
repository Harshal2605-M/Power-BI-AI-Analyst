# Golden Dataset Evaluation — Preflight Report

## 1. Dataset Integrity (`Task 1`)

- **Files Verified (Unmodified):**
  - [golden_dataset_v2.jsonl](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/evaluation/golden_dataset/golden_dataset_v2.jsonl) — **95** records (`SHA-256: f0ae829f47ca7e8d2a42fa569e263ed3e633f880c8f0de49024ef1489d095d08`)
  - [golden_dataset_v2.csv](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/evaluation/golden_dataset/golden_dataset_v2.csv) — **95** data rows (`SHA-256: 3ff88541b262aeb59112e423c73e6945153a3aa5d310fb937ab08d69d8a6cb80`)
  - [phase4_evaluation_design.json](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/evaluation/phase4/phase4_evaluation_design.json) — **10** proposed cases (`P4_001`–`P4_010`)
- **Total Scoped Cases:** **105** (**100** active eligible; **5** `conversational_context` cases `GD041`–`GD045` excluded until multi-turn support exists)
  - `78` reference-DAX cases (`GD001`–`GD035`, `GD046`–`GD083`, `GD091`–`GD095`)
  - `12` unsupported/ambiguous cases (`GD036`–`GD040`, `GD084`–`GD090`)
  - `5` conversational-context cases (`GD041`–`GD045`, excluded)
  - `10` Phase 4 proposals (`P4_001`–`P4_010`)
- **Integrity Checks:** `0` duplicate IDs, `0` missing required fields (`id`, `question`, `reference_dax`, `expected_result`).

---

## 2. Offline Evaluation Results (`Task 2`)

Executed strictly offline against the Phase 3 discovered Azure Demand Forecasting schema ([phase3_model_discovery_report.json](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/evaluation/reports/phase3_model_discovery_report.json) + [phase3_discovery_supplement.json](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/evaluation/reports/phase3_discovery_supplement.json)), with **0 Gemini calls** and **0 live MCP calls**:

- **Unsupported / Ambiguous Refusal Cases (`12` total):**
  - **Deterministic pre-LLM blocked:** **`9 / 12`** (`GD036`–`GD040`, `GD085`–`GD087`, `GD089`) — blocked without calling Gemini or MCP.
  - **Requires Gemini refusal check:** **`3 / 12`** (`GD084`, `GD088`, `GD090`).
- **Reference-DAX Grounding & Gate Check (`78` v2 DAX cases):**
  - **Object validity (`validateDaxAgainstSchema`):** **`77 / 78`** passed (`GD075` flagged for standalone `[Year]` output alias outside `ORDER BY`/`TOPN`).
  - **Pre-execution gate (`evaluatePreExecutionGate`):** **`74 / 78`** allowed; `3` boundary/date cases (`GD076`, `GD079`, `GD080`) conservatively flagged `uncertain_inline_filter` due to `FILTER(...)` predicates.
- **Offline Regression Suites (Previously Verified Post-Part 4):**
  - All `13` offline suites (`generalization_part1..4`, `phase1_validation`, `phase1_1_grounding`, `phase2_validation`, `phase3_*`, `phase4_runner`) passed, `node -c` passed, and `npm run build` passed.

---

## 3. Live Evaluation Classification (`Task 3`)

| Classification | Count | Scope |
|---|---:|---|
| `NEITHER` | **9** | Deterministic pre-LLM refusal cases (`GD036`–`GD040`, `GD085`–`GD087`, `GD089`) already verified offline |
| `GEMINI_ONLY` | **3** | Refusal cases (`GD084`, `GD088`, `GD090`) passing pre-check and needing Gemini refusal verification |
| `BOTH` | **88** | `78` Golden Dataset v2 DAX cases + `10` `P4_001`–`P4_010` proposals requiring Gemini generation + live MCP execution under current code (`v5`+) |
| `MCP_ONLY` | **0** | Reference DAX already verified in Phases 1–3; fresh `v5`+ evaluation requires Gemini generation (`BOTH`) |

> Note: `21` cases have historical live results from Stages 1–4 and the `v5` retest, and `27` cache entries exist in `phase4_cache.json`. Historical results are **not** treated as fresh `v5` execution results.

---

## 4. Unresolved Cases (`Task 4`)

| Case / ID | Current Status | Root Cause Summary |
|---|---|---|
| `GD008` | **FAIL (Unresolved)** | `v5` Gemini still copied `'Gold_final'[service] = "Storage"` inline; safely blocked pre-MCP by `evaluatePreExecutionGate()`. |
| `GD064` | **FAIL (Unresolved)** | Historical Stage 2 failure: `COUNTROWS` returned `null` (`BLANK`) instead of `0` (`COALESCE` needed in generation). |
| `P4_009` | **FAIL (Unresolved)** | `v5` Gemini still injected unrequested `'Storage_Gold'[service] = "Storage"` in `SAMEPERIODLASTYEAR`; safely blocked pre-MCP. |
| `P4_010` | **FAIL (Unresolved)** | `v5` Gemini passed the gate (no `Storage` filter, Feb 2024 included) but placed `PREVIOUSMONTH` and Feb 2024 as siblings in one `CALCULATE` -> `null` instead of `68459`. |
| `GR-005` (`GEN-005`) | **PARTIAL** | `DOMAIN_BUSINESS_CONCEPTS` (25 English items) still governs deterministic pre-LLM refusal; `classifyConceptGrounding()` is not yet wired into `executeGroundedAsk()`. |

---

## 5. Budget Status & Smallest Useful Live Gemini Recommendation (`Task 5`)

- **Persistent Budget (`phase4_budget.json`):** **`27 / 30`** dispatched (`halted: false`).
  - **Remaining Pilot Allowance (`<= 28`):** **`1`** slot.
  - **Remaining Project Allowance (`<= 30`):** **`3`** slots.
  - **Stage 5:** Not executed.

### Recommended Smallest Useful Live Evaluation
- **Within the remaining 28-call pilot allowance (`1` slot):** Run **1 single targeted live case** — **`P4_010`** (or **`GD008`**), specifically after any authorized prompt fix for nested `CALCULATE(..., PREVIOUSMONTH(...))` on `P4_010` or measure-filter-scope reinforcement on `GD008`.
- **If utilizing all `3` remaining project slots (`28–30`):** Run the **3-case unresolved regression bundle** (**`GD008`, `P4_009`, `P4_010`**) in one controlled pass, keeping `GD064` and Stage 5 deferred until quota/authorization is expanded.

---

## 6. Restrictions & Integrity Confirmation

- **Zero Gemini API calls** and **zero live MCP queries** executed.
- **Production code, Golden Datasets, historical reports, and `phase4_budget.json` (`27 / 30`):** Unmodified.
- **Evaluation metrics kept independent:** DAX generation success, object validity, intent-to-schema grounding, execution success, semantic accuracy, measure reuse, relationship accuracy, date-intelligence accuracy, and refusal accuracy.

Stopped and waiting for your review.
