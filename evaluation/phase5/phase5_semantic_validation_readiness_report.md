# Phase 5 — Semantic Validation Readiness Report (Offline Audit)

**Date:** 2026-12-28  
**Mode:** Offline Readiness Audit Only (0 Gemini calls, 0 Power BI MCP calls, 0 production code edits)  
**Baseline:** Frozen Phase 4 Prompt `v5` (`evaluation/golden_dataset/golden_dataset_v2.jsonl`, `phase4_budget.json`: `callsDispatched = 109`, `halted = false`)

---

## 1. Executive Summary & Readiness Verdict

**Verdict: READY WITH TARGETED HARNESS ADDITIONS (DO NOT RUN WITH PHASE 1 STRICT ALIAS COMPARATOR AS-IS)**

The Power BI MCP AI Analyst has a complete, frozen Phase 4 `v5` generation-only baseline across all 95 Golden Dataset v2 cases, verified live Power BI MCP expected results for all 78 DAX-bearing cases (`evaluation/reports/phase2_validation_report.json`), and strong live-model safety primitives in `server.cjs` (`verifyModelIdentity`, `expectedDataSource` enforcement, `executeDax`).

However, running Phase 5 directly against `evaluation/phase1/validator.cjs`'s `compareResults()` without a Phase 5 semantic-comparison layer would produce **47/64 (73.4%) false-negative failures** purely from benign output column alias differences (e.g., `"DistinctRegionsCount"` vs `"RegionCount"`), plus **1** post-remediation gate regression (`GD076`). A dedicated offline-tested Phase 5 execution & comparison harness should be added before live pilot execution.

---

## 2. What Is Already Implemented vs. What Is Missing

### Already Implemented
1. **Frozen Phase 4 `v5` Artifacts:** All 78 DAX-bearing and 12 refusal cases have frozen `v5` results across `batch1`–`batch5` + `gd057_canary_results.json`.
   - DAX generation success: **70/78 (89.7%)**
   - Object validity among generated: **70/70 (100%)**
   - Intent-to-schema grounding: **64/70 (91.4%)**
   - Pre-execution gate allowed (frozen `v5`): **64/78 (82.1%)**
   - Structural compatibility: **66/78 (84.6%)**
   - Refusal accuracy: **12/12 (100%)** (`9` deterministic pre-LLM + `3` Gemini-refused `GD084`, `GD088`, `GD090`)
   - Conversational context: **5** excluded (`GD041`–`GD045`)
2. **Expected-Result Provenance:** Every one of the 78 DAX-bearing cases passed live Power BI MCP execution in Phase 2 (`p2_status = PASS` in `evaluation/reports/phase2_validation_report.json`) and was cross-validated against `Gold_final.csv` (`10,962` rows, `21` columns) in `evaluation/golden_dataset/source_validation.json`.
3. **Result Comparison Utilities (`evaluation/phase1/validator.cjs`):** `compareResults()`, `valuesMatch()`, `normalizeDateString()`, and `isOrderSensitiveQuery()` already handle numeric tolerance, ISO date normalization, empty arrays (`[]`), and `ORDER BY`-aware ordered vs. unordered multiset row comparison.
4. **Live Safety & Identity Infrastructure (`server.cjs`):** `verifyModelIdentity()`, `expectedDataSource` mismatch checks (`HTTP 409`), `fetchFullSchema()`, and `executeDax()` (`dax_query_operations`, `operation: 'Execute'`) are implemented.

### Missing for Phase 5
1. **Phase 5 Semantic Execution Runner (`evaluation/phase5/phase5_runner.cjs`):** No dedicated runner yet exists to execute frozen `v5` `generatedDax` via `/api/query` (with `0` Gemini calls) while re-running current `schemaGrounding.cjs` pre-execution gates and recording per-case semantic pass/fail.
2. **Alias-Tolerant Semantic Result Comparator:** `compareResults()` in `evaluation/phase1/validator.cjs` rejects any column-name mismatch (`missingCols` / `extraCols`). In Phase 5, Gemini chooses natural aliases (e.g., `"TotalUsageUnits"` vs `"TotalUsage"`), which must be mapped/aligned before comparing values, while still logging alias differences separately from value mismatches.
3. **Read-Only DAX & Gate Wrapper on `/api/query` Execution Path:** `/api/query` in `server.cjs` executes any `query` string via `executeDax()` without re-running `evaluatePreExecutionGate()` or enforcing an `EVALUATE` / `DEFINE ... EVALUATE` read-only check. The Phase 5 runner must enforce both client-side before dispatching `/api/query`.

---

## 3. Eligibility Breakdown (All 95 Cases)

| Status | Count | Case IDs / Breakdown |
|---|---:|---|
| **Eligible (Frozen `v5` Gate-Allowed)** | **64** | 64 of 78 DAX-bearing cases |
| **Eligible (Current Post-Remediation Gate-Allowed)** | **63** | Same 64 minus `GD076` (now blocked by `missing_requested_date_context` for omitting `2024`) |
| **Ineligible — Blocked by Frozen `v5` Gate** | **6** | `GD008`, `GD052`, `GD061`, `GD065`, `GD072`, `GD092` |
| **Ineligible — No DAX Generated / Error** | **8** | `GD001`, `GD009`, `GD033`, `GD067`, `GD079`, `GD080`, `GD095` (clarification), `GD077` (HTTP 503) |
| **Ineligible — Unsupported / Ambiguous Refusals** | **12** | `GD036–GD040`, `GD084–GD090` |
| **Ineligible — Conversational Context (Excluded)** | **5** | `GD041–GD045` |
| **Total** | **95** | **100% accounted for** |

---

## 4. Measurement Design & Key Semantic Risks

1. **Column Alias Divergence (47/64 cases):** `47` of the `64` frozen `v5` gate-allowed cases use different output column names than `expected_result` (including `GD073` using `"RowWidth"` and `GD078` adding an extra `"MonthYear"` column via `ADDCOLUMNS`). Phase 5 must report **Value Equivalence** separately from **Exact Column-Name Match**.
2. **Post-Remediation Gate Drift (`GD076`):** `GD076` passed Batch 4's pre-remediation gate despite omitting the `2024` filter, but current `schemaGrounding.cjs` blocks it (`DAX omitted the requested year "2024" from the filter context.`). Running current `evaluatePreExecutionGate()` before execution prevents executing stale invalid DAX.
3. **BLANK vs. Numeric Zero (`GD064`):** `GD064` omits `COALESCE(..., 0)` around `CALCULATE(COUNTROWS(Gold_final), Gold_final[downtime_min] >= 5)`. Power BI returns `BLANK` (`null`) instead of `0`, which will surface as a genuine semantic defect.
4. **Alternate Table Selection (`GD032`):** `GD032` queries `DISTINCTCOUNT('RegionTable'[region])` instead of `'Gold_final'[region]`. Live execution will verify whether `RegionTable` yields `3` as expected.
5. **Ordering (`GD022`, `GD070`, `GD075`, `GD076`):** `isOrderSensitiveQuery()` must remain enabled for `ORDER BY` queries and unordered multiset comparison for non-`ORDER BY` queries.
