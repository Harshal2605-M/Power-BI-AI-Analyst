# Phase 4 Remediation Report — Measure-Filter Inheritance & Date-Intelligence Context

**Scope:** Shared offline remediation for `GD008`, `P4_009`, and `P4_010`.  
**Restrictions Observed:** Zero Gemini API calls (`0`); zero live Power BI MCP calls; `phase4_budget.json` untouched (`24/30`); Golden Datasets and historical Stage 1–4 reports unchanged; Stage 5 not executed.

---

## 1. Root-Cause Analysis (Phase A)

1. **Prompt Representation of Measure Formulas (`schemaPrompt.cjs`):**
   - `AVAILABLE MODEL MEASURES` rendered raw `Formula: CALCULATE( SUM(...), Gold_final[service] = "Storage" )` for all 73 measures without per-measure scope warnings.
   - `gemini-3.5-flash-lite` associated `service = "Storage"` with `downtime_min` (`GD008`) and `storage_tb` (`P4_009`, `P4_010`) and copied `Table[service] = "Storage"` inline into `CALCULATE(...)` even when no `Storage` service filter was requested.
2. **Missing Explicit Relative Time-Intelligence Period Context (`P4_010` & `P4_009`):**
   - `schemaPrompt.cjs` listed `PREVIOUSMONTH` and `SAMEPERIODLASTYEAR` without stating that relative time-intelligence functions shift whatever date filter context is active and therefore **require** an explicit outer year/month filter on the calendar column when the user asks for a specific period (e.g. `"for February 2024"`).
   - As a result, `P4_010` omitted the February 2024 filter context on `DateTable[Date]`.
3. **Validator Gap (`schemaGrounding.cjs`):**
   - `validateIntentToSchemaGrounding()` already caught `inherited_unrequested_measure_filter` (`[service] = "Storage"`), blocking `GD008`, `P4_009`, and `P4_010` at the pre-execution gate, **but** did not check whether relative time-intelligence queries preserved user-requested year/month periods.

---

## 2. Files Modified & Reasons
- [schemaPrompt.cjs](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/schemaPrompt.cjs):
  - Annotated filtered measures with `Scope Note: Contains internal filter(s) — reuse ONLY if the user requested that exact filter; NEVER copy its internal filter into a broader query.`
  - Updated section header to `AVAILABLE MODEL MEASURES (reference only — NEVER copy internal measure filters unless requested):`.
  - Added explicit relative time-intelligence period-context rule under `DATE INTELLIGENCE, FACT-DATE RANGE & SNAPSHOTS`.
- [schemaGrounding.cjs](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/schemaGrounding.cjs):
  - Extended `validateIntentToSchemaGrounding()` with **Rule 4 (Relative time-intelligence period-context check)**: detects `missing_requested_date_context` when `PREVIOUSMONTH`, `SAMEPERIODLASTYEAR`, `TOTALYTD`, `DATEADD`, etc. omits an explicitly requested year (`19xx`/`20xx`) or month (`January`–`December`) from the DAX filter context.
- [phase4_runner.test.cjs](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/evaluation/phase4/phase4_runner.test.cjs):
  - Added offline regression tests `T41`–`T44`.

---

## 3. Prompt Changes Summary
- Per-measure `Scope Note` directly adjacent to filtered measure formulas.
- Explicit header warning against copying internal measure filters.
- Explicit rule requiring an outer calendar filter (`YEAR(...)`, `DATE(YYYY, M, ...)`, etc.) whenever a relative time-intelligence function is used for a user-specified year/month, and forbidding unrequested `service`/category filters.

---

## 4. Validator Changes Summary
- `validateIntentToSchemaGrounding()` now enforces:
  1. `measure_filter_scope_mismatch`
  2. `inherited_unrequested_measure_filter` / `unrequested_inline_filter`
  3. `uncertain_inline_filter`
  4. `calendar_table_used_for_fact_date_range`
  5. **`missing_requested_date_context`** (new): blocks relative time-intelligence DAX that omits a year or month explicitly requested in `question`.

---

## 5. Tests Added (`evaluation/phase4/phase4_runner.test.cjs`)
- `T41`: `GD008` `Scope Note` in prompt + pre-execution gate blocks inherited `Storage` filter (`mcpCalls = 0`) and executes valid `SUM('Gold_final'[downtime_min])` (`10975`).
- `T42`: `P4_009` `SAMEPERIODLASTYEAR` blocks unrequested `Storage` filter (`mcpCalls = 0`) and executes valid 2023/2024 comparison (`818598`, `812245`).
- `T43`: `P4_010` `PREVIOUSMONTH` blocks missing February 2024 context (`missing_requested_date_context`, `mcpCalls = 0`) and executes valid February 2024 -> January 2024 query (`68459`).
- `T44`: Verifies persistent `phase4_budget.json` remains intact at `24/30`.

---

## 6. Test & Regression Results (`task-3359` & `task-3361`)
- **Syntax checks (`node -c schemaPrompt.cjs`, `node -c schemaGrounding.cjs`):** PASS
- **Phase 4 Runner & Remediation Suite (`phase4_runner.test.cjs`):** **41 / 41 assertions (`T01`–`T44`) PASSED**
- **Phase 1 (`phase1_validation.test.cjs`):** **12 / 12 PASSED**
- **Phase 1.1 (`phase1_1_grounding.test.cjs`):** **11 / 11 PASSED**
- **Phase 2 (`phase2_validation.test.cjs`):** **6 / 6 PASSED**
- **Phase 3 Step 2 (`phase3_measure_discovery.test.cjs`):** **13 / 13 PASSED**
- **Phase 3 Step 3 (`phase3_relationship_discovery.test.cjs`):** **14 / 14 PASSED**
- **Phase 3 Step 4 (`phase3_date_discovery.test.cjs`):** **15 / 15 PASSED**
- **Phase 3 Step 5 (`phase3_integrated_discovery.test.cjs`):** **8 / 8 PASSED**
- **Schema Cache Refresh (`phase3_schema_cache_refresh.test.cjs`):** **6 / 6 PASSED**
- **Production Build (`npm run build`):** **PASSED** (`2.47s`)
- **ESLint (`npm run lint`):** Exited `1` with **44 pre-existing frontend TypeScript issues** (41 errors, 3 warnings in `src/App.tsx`, `src/components/PbixStudio.tsx`, `src/db/daxEngine.ts`, `src/db/mockData.ts`, `src/services/pbixParser.ts`); **0** lint issues introduced by our `.cjs` changes.

---

## 7. Known Limitations
- Prompt-level improvements for `GD008`, `P4_009`, and `P4_010` have been verified offline; live Gemini re-generation requires explicit authorization.
- `missing_requested_date_context` checks explicit 4-digit years and full month names (`January`–`December`); relative phrases like `"last month"` without a named month are not flagged as missing a literal month.

---

## 8. Safety & Integrity Confirmations
- **Gemini API Calls:** **0**
- **Persistent Budget (`phase4_budget.json`):** Remains **24 / 30**
- **Historical Reports & Golden Datasets:** Unchanged; Stage 5 not executed.

---

## 9. Final Independent Verification Evidence (Tasks 1–4)

### Task 1 — `missing_requested_date_context` Verification (`schemaGrounding.cjs`)
- **Defect Found & Fixed:** The initial `missing_requested_date_context` check scanned raw `srcDax`, allowing an output column alias (e.g., `ROW("Feb 2024 Result", ...)`) or comment (`-- 2024`) to falsely satisfy the requested period check.
- **Fix Applied:** Updated `validateIntentToSchemaGrounding()` in `schemaGrounding.cjs` to strip comments and string literals via `stripDaxCommentsAndStrings(srcDax).stripped` for numeric year/date checks (`YEAR`, `DATE(yr, m, ...)`, `MONTH(...) = m`, `YYYYMM`) and only inspect `= "..."` filter string literals for month/year strings.
- **Verified Coverage:** `T45` (alias/comment false-pass rejected), `T46` (valid `TOTALYTD` & `DATEADD` pass), `T42` (`SAMEPERIODLASTYEAR`), `T43` (`PREVIOUSMONTH`).

### Task 2 — Measure `Scope Note` Verification (`schemaPrompt.cjs`)
- Extended `Scope Note` detection to cover string, numeric, `IN`, and `FILTER()` predicates inside measure expressions (`[col] = 1`, `[col] > 0`, `[col] = "Storage"`, `FILTER(...)`), while leaving unfiltered measures (`AVERAGE(...)`, `100`, `DIVIDE(...)`) unannotated (`T47`).

### Task 3 — Lint Baseline Comparison (`594b7d3` vs. Current Workspace)
- **Git Baseline Commit:** `594b7d3` (`fix(scroll): enable natural full page scrolling...`)
- **Baseline Lint Counts on `594b7d3` (`src/` files checked via `git show 594b7d3:<file> | eslint --stdin`):**
  - `src/App.tsx`: 31 problems (28 errors, 3 warnings)
  - `src/components/PbixStudio.tsx`: 2 problems (2 errors, 0 warnings)
  - `src/config.ts`: 0 problems
  - `src/db/daxEngine.ts`: 2 problems (2 errors, 0 warnings)
  - `src/db/mockData.ts`: 5 problems (5 errors, 0 warnings)
  - `src/services/pbixParser.ts`: 4 problems (4 errors, 0 warnings)
  - `src/services/llmService.ts`: 7 problems (7 errors, 0 warnings)
  - **Baseline Total (`594b7d3`):** **51 problems (48 errors, 3 warnings)**
- **Current Workspace (`npm run lint`, `task-3391`):** **44 problems (41 errors, 3 warnings)** — 7 fewer errors than `594b7d3` (`llmService.ts` reduced from 7 to 0 during Stage 1/Phase B frontend work).
- **Timestamp Proof:** All `src/` files have `LastWriteTime` on or before `2026-12-20` (8 days prior to Phase 4 remediation on `2026-12-27`/`28`). **0** lint errors/warnings were introduced by Phase 4 remediation.

### Task 4 — Final Regression & Build (`task-3390`, exit code `0`)
- **Phase 4 (`phase4_runner.test.cjs`):** **44 / 44 assertions (`T01`–`T47`) PASSED**
- **Phase 1–3 Offline Suites:** Phase 1 (**12/12**), Phase 1.1 (**11/11**), Phase 2 (**6/6**), Phase 3 Step 2 (**13/13**), Phase 3 Step 3 (**14/14**), Phase 3 Step 4 (**15/15**), Phase 3 Step 5 (**8/8**), Schema Cache Refresh (**6/6**) — **ALL PASSED**
- **Production Build (`npm run build`):** **PASSED** (`2.57s`)
