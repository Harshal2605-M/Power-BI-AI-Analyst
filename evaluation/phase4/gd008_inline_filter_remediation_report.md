# GD008 Inline-Filter Inheritance — Offline Remediation Report

**Restrictions Observed:** Zero Gemini API calls; zero `/api/ask` calls; Golden Datasets, `phase4_budget.json` (`7/30`), `stage1_results.*`, and `stage1_remediation_live_results.*` preserved untouched.

---

## 1. Files Changed
- [schemaPrompt.cjs](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/schemaPrompt.cjs) — Updated `EXPLICIT MEASURES & FILTER SCOPE` in `buildSystemPrompt()`.
- [schemaGrounding.cjs](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/schemaGrounding.cjs) — Extended `validateIntentToSchemaGrounding()`.
- [phase4_runner.cjs](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/evaluation/phase4/phase4_runner.cjs) — Updated `computePhase4Scores()` so `uncertain` intent grounding never counts as `PASS`.
- [phase4_scoring_methodology.md](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/evaluation/phase4/phase4_scoring_methodology.md) — Documented inline-filter validation and `uncertain` exclusion.
- [phase4_runner.test.cjs](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/evaluation/phase4/phase4_runner.test.cjs) — Added offline tests `T24`–`T30`.

---

## 2. Exact New Validation & Prompt Rules

### Prompt (`schemaPrompt.cjs`)
- Treat each measure's `Formula:` as semantic documentation only — **never** as an instruction to copy its internal `CALCULATE`/`FILTER` predicates inline.
- When a measure is narrower than the user's question, aggregate the underlying column directly with **no** unrequested filter.
- Only apply filters explicitly justified by the user's question.

### Grounding (`validateIntentToSchemaGrounding()` in `schemaGrounding.cjs`)
1. **Unrequested / Inherited Inline Equality Filters:** Extracts `Table[col] = "Literal"` predicates and checks whether `"Literal"` (or a documented synonym) is requested in `question`. If not, flags `inherited_unrequested_measure_filter` (when `[col]="Literal"` matches an existing measure's embedded filter) or `unrequested_inline_filter`, returning `status: 'invalid'`, `valid: false`.
2. **Complex / Unrecognized Inline Filters (`IN { ... }`, `FILTER(...)`):** When filter literals/conditions cannot be verified reliably against `question`, returns `status: 'uncertain'`, `uncertain: true`, `valid: false` (never silently `true`).
3. **Scoring (`computePhase4Scores()`):** Requires `intentGrounded === true && intentGroundingStatus !== 'uncertain' && intentGroundingStatus !== 'invalid'`.

---

## 3. Offline Test & Build Outcomes (`task-3208`, exit code `0`)
- **Phase 4 Suite (`phase4_runner.test.cjs` — 30/30 PASSED):**
  - `T01`–`T23`: Existing runner, concurrency, cache, quota, refusal, `GD010` DateTable/fact-date, and scoring tests **PASS**.
  - `T24`: `GD008`-style unrequested inline `Storage` filter -> `status: 'invalid'`, `inherited_unrequested_measure_filter` **PASS**.
  - `T25`: All-services `SUM('Gold_final'[downtime_min])` without filter -> `status: 'valid'` **PASS**.
  - `T26`: Explicitly requested `"for Storage"` filter -> `status: 'valid'` **PASS**.
  - `T27`: Legitimate explicit `"East US"` region filter -> `status: 'valid'` **PASS**.
  - `T28`: Generic inherited filter (`Orders[channel] = "Online"` on `"across all channels"`) -> `status: 'invalid'` **PASS**.
  - `T29`: Valid existing measure reuse (`[Total Compute Usage]`) -> `status: 'valid'` **PASS**.
  - `T30`: Unrecognized `IN {"Compute", "Batch"}` filter -> `status: 'uncertain'`, `uncertain: true`, `valid: false`, scored `0/1` in `computePhase4Scores()` **PASS**.
- **Existing Offline Regressions:** Phase 1 (**12/12**), Phase 1.1 (**11/11**), Phase 2 (**6/6**), Phase 3 Step 2 (**13/13**), Phase 3 Step 3 (**14/14**), Phase 3 Step 4 (**15/15**), Phase 3 Step 5 (**8/8**), Schema Cache Refresh (**6/6**), syntax checks (`node -c`), and `npm run build` (`2.39s`) — **ALL PASSED**.

---

## 4. Remaining Limitations
- Live Gemini re-evaluation of `GD008` has not been executed under the strict offline restriction.
- Inline filter inspection covers string equality (`[col] = "Literal"`), `IN { ... }`, and `FILTER(...)`; complex `VAR`-bound or `TREATAS` predicates remain marked `uncertain` if not matched in `question`.
