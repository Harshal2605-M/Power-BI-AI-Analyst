# Phase 4 Stage 1 — Remediation Report

**Scope:** Targeted offline remediations for `GD008`, `GD010`, and Phase 4 scoring separation.  
**Restrictions Observed:** Zero Gemini API calls; zero `/api/ask` calls; Stage 1 result files and Golden Datasets preserved unchanged; `phase4_budget.json` untouched (`5/30` dispatched).

---

## 1. Remediations Implemented

### A. Measure Filter-Scope Grounding (`GD008`)
- **[schemaPrompt.cjs](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/schemaPrompt.cjs):** Updated `EXPLICIT MEASURES & FILTER SCOPE` guidance in `buildSystemPrompt()` to require checking a measure's `Formula:` for embedded filter predicates (e.g. `CALCULATE(..., 'Table'[col] = "SpecificValue")`) and prohibiting reuse of a filtered measure for an unfiltered/broader question.
- **[schemaGrounding.cjs](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/schemaGrounding.cjs):** Added `validateIntentToSchemaGrounding({ question, dax, schema })`, which detects standalone `[Measure]` references whose formula embeds literal equality filters (`= "Literal"`) not requested in the question (`measure_filter_scope_mismatch`), without disabling valid measure reuse globally.

### B. Fact-Date vs. Calendar-Date Distinction (`GD010`)
- **[dateIntelligence.cjs](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/dateIntelligence.cjs):** Added `isFactDateRangeQuestion(question)` and updated `buildDateIntelligencePromptSection(dateMetadata, assessment, { isFactDateRange })` to emit explicit `Fact-Date vs Calendar-Date Guidance:` (querying fact-table date columns for data-range questions rather than the calendar dimension span) while omitting misleading `unresolved_target_table` time-intelligence assessments on non-time-intelligence range questions.
- **[schemaPrompt.cjs](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/schemaPrompt.cjs):** Updated `DATE INTELLIGENCE, FACT-DATE RANGE & SNAPSHOTS` prompt rules to preserve `DateTable` for `TOTALYTD`, `SAMEPERIODLASTYEAR`, `PREVIOUSMONTH`, and `DATEADD` while directing data-range questions to fact-table date columns.
- **[schemaGrounding.cjs](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/schemaGrounding.cjs):** Added `calendar_table_used_for_fact_date_range` detection to `validateIntentToSchemaGrounding()`.

### C. Scoring Separation: Object Validity vs. Intent-to-Schema Grounding
- **[phase4_runner.cjs](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/evaluation/phase4/phase4_runner.cjs):** Preserved `schemaGroundingAccuracy` (Object Validity) and added `intentToSchemaGroundingAccuracy` to `computePhase4Scores()`, plus `intentGrounding` output on `Phase4Runner.evaluateCase()`.
- **[phase4_scoring_methodology.md](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/evaluation/phase4/phase4_scoring_methodology.md):** Documented Object Validity vs. Intent-to-Schema Grounding separately. Historical Stage 1 files (`stage1_results.md`, `stage1_results.json`) were preserved unmodified.

---

## 2. Backward Compatibility
All changes are **fully backward-compatible**:
- Existing `validateDaxAgainstSchema()`, `validateAskGrounding()`, and `executeGroundedAsk()` signatures and behavior are preserved.
- `buildDateIntelligencePromptSection(dateMetadata, assessment)` works identically when the 3rd `options` argument is omitted.
- `computePhase4Scores()` preserves all existing metric keys and adds `intentToSchemaGroundingAccuracy` cleanly.

---

## 3. Offline Regression & Build Verification (`task-3167`, exit code `0`)
- **Syntax checks (`node -c`):** Passed for `schemaPrompt.cjs`, `dateIntelligence.cjs`, `schemaGrounding.cjs`, `phase4_runner.cjs`.
- **Phase 4 Runner & Remediation Tests (`phase4_runner.test.cjs`):** **23 / 23 PASSED** (including new `T19`–`T23` covering `GD008` scope mismatch, compatible measure reuse, `GD010` fact-date vs `DateTable`, `DateTable` preservation for YTD/calendar queries, and separate Object Validity vs Intent Grounding scoring).
- **Existing Offline Suites:**
  - Phase 1 (`phase1_validation.test.cjs`): **12 / 12 PASSED**
  - Phase 1.1 (`phase1_1_grounding.test.cjs`): **11 / 11 PASSED**
  - Phase 2 (`phase2_validation.test.cjs`): **6 / 6 PASSED**
  - Phase 3 Step 2 (`phase3_measure_discovery.test.cjs`): **13 / 13 PASSED**
  - Phase 3 Step 3 (`phase3_relationship_discovery.test.cjs`): **14 / 14 PASSED**
  - Phase 3 Step 4 (`phase3_date_discovery.test.cjs`): **15 / 15 PASSED**
  - Phase 3 Step 5 (`phase3_integrated_discovery.test.cjs`): **8 / 8 PASSED**
  - Schema Cache Refresh (`phase3_schema_cache_refresh.test.cjs`): **6 / 6 PASSED**
- **Production Build (`npm run build`):** Passed (`tsc -b && vite build`, `2.56s`).

---

## 4. Remaining Limitations
- Prompt-level fixes for `GD008` and `GD010` are verified offline via prompt assertions, `validateIntentToSchemaGrounding()`, and mocked unit tests (`T19`–`T23`); live Gemini re-generation has intentionally not been executed under the strict offline restriction.
- `validateIntentToSchemaGrounding()` checks literal equality filters (`[col] = "Literal"`) in measure expressions and does not parse complex `IN { ... }` or numeric-range measure filters.
