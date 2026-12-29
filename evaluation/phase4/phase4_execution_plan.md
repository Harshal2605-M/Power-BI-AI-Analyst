# Phase 4 — Staged Execution Plan (Controlled Pilot vs. Full Evaluation)

**Total Project-Level Gemini Budget:** **30** requests (`PHASE4_MAX_GEMINI_CALLS=30`)  
**Planned Controlled Pilot Maximum:** **28** Gemini requests (2-call safety reserve)  
**Default Runner State:** `PHASE4_EVALUATION_ENABLED=false`, `PHASE4_AUTO_RETRY=false`, `PHASE4_MAX_OUTPUT_TOKENS=1024`

---

## Evaluation Scope Distinction

This plan explicitly distinguishes four separate evaluation pools:
1. **28-Call Controlled Pilot (Stages 1–5):** A quota-bounded pilot sample (**28** Gemini-dispatched cases + **2** offline deterministic refusal cases in Stage 5). **The 28-call pilot is NOT a complete evaluation of all 78 existing DAX-bearing cases.**
2. **Complete 78-Case Existing DAX Evaluation:** All 78 DAX-bearing cases in `golden_dataset_v2.jsonl` (`GD001`–`GD035`, `GD046`–`GD083`, `GD091`–`GD095`), which require separate quota/batching beyond the 30-call project pilot limit.
3. **10 Proposed Additional Cases (`P4_001`–`P4_010`):** Phase 3 capability cases; `P4_003` and `P4_005` remain **`REQUIRES_LIVE_VALIDATION`** (excluded from semantic-accuracy denominators until independently validated via MCP DAX queries).
4. **Cases Not Yet Evaluated (`GD041`–`GD045`):** 5 multi-turn conversational cases marked **`NOT_EVALUATED`** and excluded from all Phase 4 denominators.

**Category Preservation Rule:** Every case retains its original Phase 4 category when reporting results regardless of which pilot stage executes it (e.g., `GD010` remains classified as **Date intelligence (direct fact-date)** even though it is executed during Stage 1).

**Global Stop Conditions:**
- Immediately abort on HTTP `429` or `RESOURCE_EXHAUSTED` (`PHASE4_AUTO_RETRY=false`, zero automatic retries).
- Abort if Power BI Desktop disconnects (`readinessStatus !== 'ready'`) or `expectedDataSource` mismatches.
- Cache every `(question, schemaHash, model, promptVersion, generationSettings)` response on disk; cache hits never consume dispatch budget.

---

## Stage 1 — Pilot Basic Set (Max 5 Gemini Calls)
- **Case IDs:** `GD001`, `GD004`, `GD006`, `GD008`, `GD010` *(Note: `GD001`/`GD004`/`GD006`/`GD008` are Basic DAX & aggregation; `GD010` retains its Date intelligence classification)*
- **Objective:** Baseline verification that Gemini generates accurate scalar aggregations (`COUNTROWS`, `SUM`, `AVERAGE`, `MIN`/`MAX`) on `Gold_final`.
- **Acceptance Criteria:** 5/5 grounded, 5/5 executed, >= 4/5 semantic match; 0 hallucinated columns.
- **Expected Evidence:** Saved JSON responses, generated DAX, token usage (`'unknown'` if omitted), MCP execution times, exact row comparisons.
- **Stop Conditions:** HTTP `429` / `RESOURCE_EXHAUSTED`, or >= 3/5 execution failures.

## Stage 2 — Pilot Filtering and Grouping (Max 5 Gemini Calls)
- **Case IDs:** `GD011`, `GD016`, `GD053`, `GD062`, `GD064`
- **Objective:** Verify `SUMMARIZECOLUMNS` (1D & 2D), 3-condition `CALCULATE` filtering (`GD062`), and empty-filter `COALESCE`/zero handling (`GD064`).
- **Acceptance Criteria:** 5/5 grounded, 5/5 executed, semantic match on all non-empty and zero-result cases.
- **Expected Evidence:** Generated DAX, dimension/value comparisons, token usage.
- **Stop Conditions:** HTTP `429` / `RESOURCE_EXHAUSTED`, or Power BI connection loss.

## Stage 3 — Existing Measure Reuse & Relationship-Aware DAX (Max 7 Gemini Calls)
- **Case IDs:** `P4_001`, `P4_002`, `P4_003` (measure reuse); `P4_004`, `P4_005`, `P4_006`, `P4_007` (relationships)
- **Pre-requisite:** `P4_003` and `P4_005` remain `REQUIRES_LIVE_VALIDATION` and are excluded from semantic-accuracy denominators until independently validated via MCP `dax_query_operations` (**0** Gemini calls).
- **Objective:** Verify Gemini reuses explicit `[MeasureName]` definitions and propagates filters only along active relationships while respecting disconnected `Storage_Actual_2024`.
- **Acceptance Criteria:** Explicit measure reuse on `P4_001`–`P4_003`; valid relationship paths on `P4_004`–`P4_006`; no false filter assumption on `P4_007`.
- **Expected Evidence:** Generated DAX showing `[MeasureName]` references and relationship table columns, live execution rows.
- **Stop Conditions:** HTTP `429` / `RESOURCE_EXHAUSTED`, or `/api/schema` missing measures/relationships.

## Stage 4 — Pilot Date Intelligence (Max 4 Gemini Calls)
- **Case IDs:** `P4_008` (`TOTALYTD`), `P4_009` (`SAMEPERIODLASTYEAR`), `P4_010` (`PREVIOUSMONTH`), `GD075` (direct `YEAR(date)` on disconnected `Gold_final`)
- **Objective:** Verify Gemini uses `'DateTable'[Date]` time-intelligence functions on connected `Storage_Gold` and direct date grouping on disconnected `Gold_final`.
- **Acceptance Criteria:** Correct calendar column usage, valid DAX execution, semantic match against `DI_01`–`DI_03` and `GD075` expected values.
- **Expected Evidence:** Generated DAX, date-readiness assessment log, live row comparisons.
- **Stop Conditions:** HTTP `429` / `RESOURCE_EXHAUSTED`, or `dateIntelligence.status !== 'complete'`.

## Stage 5 — Ranking, Complex DAX, and Unsupported Questions (Max 7 Gemini Calls + Offline Suite)
- **Offline Deterministic Pre-LLM Suite (0 Gemini Calls):** All 9 deterministic pre-LLM refusal cases (`GD036`–`GD040`, `GD084`, `GD087`, `GD089`, `GD090`) run offline without an API key via `executeGroundedAsk()` and are scored separately under `deterministic_precheck`.
- **Gemini-Dispatched Ranking & Complex (4 Calls):** `GD021` (`TOPN(1)`), `GD024` (`TOPN(2)` unordered), `GD068` (`TOPN(5)` ordered dates), `GD070` (multi-key tie-break `ORDER BY`).
- **Gemini-Dispatched Refusal (3 Calls):** `GD085` (`customer_lifetime_value`), `GD086` (`QuantumDB`), `GD088` (`datacenter manager`) — scored separately under `gemini_or_post_check`.
- **Acceptance Criteria:** Ranking/complex cases execute and match expected top-N/tie-break order; all unsupported cases return `status: 'unsupported'` / `clarificationNeeded: true` with `dax: ''` and **0** MCP DAX executions.
- **Stop Conditions:** HTTP `429` / `RESOURCE_EXHAUSTED`, or any unsupported case executing DAX against MCP.
