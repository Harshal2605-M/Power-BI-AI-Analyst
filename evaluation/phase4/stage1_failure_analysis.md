# Phase 4 Stage 1 — Failure Analysis (`GD008` & `GD010`)

**Scope:** Root-cause analysis of the two semantic failures observed in Stage 1 (`stage1_results.json`, preserved unmodified).  
**Restrictions Observed:** Zero Gemini API calls made; no `/api/ask` calls; `phase4_budget.json` untouched (`5/30` dispatched).

---

## 1. `GD008` — Existing Measure Semantic Mismatch

- **Original Question:** `"What is the total downtime in minutes?"`
- **Generated DAX:** `EVALUATE ROW("Total Downtime Minutes", [Total Storage Downtime])`
- **Actual Result:** `5505` | **Expected Result:** `10975`
- **Measure Definition (`Gold_final`):**
  ```dax
  CALCULATE( SUM(Gold_final[downtime_min]), Gold_final[service] = "Storage" )
  ```
- **Root Cause:**
  1. `schemaPrompt.cjs` previously instructed Gemini: *"reuse existing measures from AVAILABLE MODEL MEASURES when appropriate instead of rewriting them"* without warning Gemini to inspect the measure's `Formula:` for embedded filter predicates.
  2. Seeing `downtime` in the question and `[Total Storage Downtime]` in the measure list, Gemini reused the Storage-filtered measure (`5505`) for an unfiltered, all-service total downtime question (`10975`).
  3. `validateDaxAgainstSchema()` only checked object existence (passing `schemaGroundingAccuracy`), not whether the measure's embedded filter scope matched the question.

---

## 2. `GD010` — Wrong Date Table Selection

- **Original Question:** `"What date range does this dataset cover?"`
- **Generated DAX:** `EVALUATE ROW("MinDate", MIN(DateTable[Date]), "MaxDate", MAX(DateTable[Date]))`
- **Actual Result:** `2019-01-01` to `2025-12-31` | **Expected Result:** `2020-01-01` to `2024-12-31`
- **Root Cause:**
  1. `buildSystemPrompt()` unconditionally ran `assessDateIntelligenceReadiness()` even for non-time-intelligence date-range questions (`"What date range does this dataset cover?"`). Because no table was named, `resolveTargetTables()` returned an empty set, producing `Assessment: requires_clarification (unresolved_target_table)`.
  2. `DATE INTELLIGENCE METADATA:` listed `Calendar Table: 'DateTable'[Date] (... 2019-01-01 to 2025-12-31 ...)` first without distinguishing **calendar dimension coverage** (2019–2025) from **fact-table data coverage** (`Gold_final[date]`: 2020–2024).
  3. Gemini defaulted to `DateTable[Date]`, returning the calendar dimension's span rather than the actual data records' date range.

---

## 3. Scoring Methodology Gap Identified

- `validateDaxAgainstSchema()` checks **Object Validity** (whether referenced tables, columns, and measures exist in the model).
- Both `GD008` and `GD010` referenced valid model objects (`[Total Storage Downtime]`, `DateTable[Date]`), so `schemaGroundingAccuracy` scored `5/5` (`1.00`) despite selecting semantically wrong objects for the user's intent.
- Separating **Object Validity** (`schemaGroundingAccuracy`) from **Intent-to-Schema Grounding** (`intentToSchemaGroundingAccuracy`) prevents semantic object-selection errors from being masked as grounding passes.
