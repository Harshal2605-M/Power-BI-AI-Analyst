# Phase 5 — Post-Pilot Findings Audit

**Mode:** Offline Investigation Only (`0` Gemini calls, `0` live MCP calls, `0` Power BI Desktop queries)  
**Historical Artifacts:** `golden_dataset_v2.jsonl`, `schemaPrompt.cjs` (`v5`), `phase4_budget.json`, `phase4_cache.json`, `phase5_live_pilot_report.md`, and `phase5_live_pilot_results.json` remain unmodified.

---

## Task 1 — GD022 Ranking Validation

- **Question:** `"Rank all regions from highest to lowest total usage."`
- **Frozen `v5` DAX:** Uses `ADDCOLUMNS(VALUES('Gold_final'[region]), "TotalUsage", ..., "Rank", RANKX(ALL('Gold_final'[region]), ..., , DESC, Dense)) ORDER BY [TotalUsage] DESC`.
- **Actual Live Pilot Output:** `East US` (`209847261`, `Rank: 1`), `West Europe` (`209783526`, `Rank: 2`), `Central India` (`209469235`, `Rank: 3`).
- **Expected Result (`golden_dataset_v2.jsonl`):** `region` and `TotalUsage` only (ordered descending); no `Rank` key is present.
- **Comparator Behavior:** `semantic_comparator.cjs` matched all 3 ordered rows on `region` and `TotalUsage` (`PASS`) and emitted `Extra actual column(s) ignored for value comparison: [Rank]`.
- **Provenance Assessment:** Because the three `Gold_final.csv` region totals (`209847261 > 209783526 > 209469235`, independently verified in Phase 2) are strictly distinct, `Rank = 1, 2, 3` is **mathematically derivable from trusted `Gold_final.csv` provenance**, though it was **not automatically asserted** by the comparator because `expected_result` omits `Rank`. The original `GD022` `PASS` and `golden_dataset_v2.jsonl` are preserved unchanged.

---

## Task 2 — Execution Duration Investigation (`executionDurationMs = 0`)

### Root Cause
1. **`server.cjs` (`executeDax()`, line 642):** Sets `executionTimeMs: payload.executionMetrics?.durationMs ?? 0` without measuring wall-clock time around `bridge.callTool('dax_query_operations', ...)`. When Power BI Modeling MCP omits `executionMetrics.durationMs`, `server.cjs` returns `0`.
2. **`evaluation/phase5/run_phase5_live_pilot.cjs` (line 230):** Measured `const t0 = Date.now()` / `durationMs = Date.now() - t0`, but then set `durationMs: body.executionTimeMs ?? durationMs`. Because `0` is non-nullish, `0 ?? durationMs` **overwrote** the measured wall-clock duration with `0`.
3. **`evaluation/phase5/phase5_runner.cjs` (`runBatch()`):** Previously did not record `executionDurationMs` around `this.executeQueryFn(...)`.

### Remediation & Limitation
- Added `Date.now()` wall-clock timing directly inside `Phase5Runner.runBatch()` ([phase5_runner.cjs](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/evaluation/phase5/phase5_runner.cjs)), using `queryOutcome.executionTimeMs` only when `> 0` and otherwise recording the positive wall-clock `wallElapsedMs`.
- Added deterministic offline Test 31 in [phase5_harness.test.cjs](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/evaluation/phase5/phase5_harness.test.cjs) simulating a `30ms` mock execution with `executionTimeMs: 0` from the mock backend and verifying `executionDurationMs >= 20`.
- **Limitation:** Actual historical latency for the 10 completed pilot queries cannot be recovered without re-execution and is not fabricated.

---

## Task 3 — Regression & Baseline Integrity Verification

- `node evaluation/phase5/phase5_harness.test.cjs`: **31 passed, 0 failed**
- `node evaluation/phase3/phase3_integrated_discovery.test.cjs`: **8 passed, 0 failed**
- `node evaluation/phase4/phase4_runner.test.cjs`: **48 passed, 0 failed**
- `npm run build`: **Passed**
- `npm run lint`: **44 pre-existing problems (41 errors, 3 warnings)** in frontend TypeScript files; **0 new lint issues**
- **Baseline Integrity:** `golden_dataset_v2.jsonl` SHA-256 `f0ae829f47ca7e8d2a42fa569e263ed3e633f880c8f0de49024ef1489d095d08`, `phase4_budget.json` (`callsDispatched: 109`, `halted: false`), frozen `v5`, draft `v6`, and `phase5_live_pilot_*` files all verified unchanged.
