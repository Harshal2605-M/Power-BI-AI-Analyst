# GD008 Inline-Filter Inheritance — Failure Analysis

**Scope:** Analysis of why `GD008` still failed in `stage1_remediation_live_results.json` after avoiding `[Total Storage Downtime]` reuse.  
**Restrictions Observed:** Zero Gemini API calls; zero `/api/ask` calls; `stage1_results.*` and `stage1_remediation_live_results.*` preserved untouched; `phase4_budget.json` untouched (`7/30`).

---

## 1. Observed Live Behavior (`promptVersion=v2`)

- **Question:** `"What is the total downtime in minutes?"`
- **Generated DAX:**
  ```dax
  EVALUATE
  ROW(
      "Total Downtime Minutes", CALCULATE(
          SUM(Gold_final[downtime_min]),
          Gold_final[service] = "Storage"
      )
  )
  ```
- **Actual Result:** `5505` | **Expected Result:** `10975`

---

## 2. Root Cause

1. **Prompt Interpretation of Measure Formula:** `buildSystemPrompt()` lists `[Total Storage Downtime]` with `Formula: CALCULATE( SUM(Gold_final[downtime_min]), Gold_final[service] = "Storage" )`. While `v2` instructed Gemini not to reuse `[Total Storage Downtime]` for an unfiltered question, Gemini treated the measure's `Formula:` as domain guidance and copied `Gold_final[service] = "Storage"` inline into `CALCULATE(SUM(...), ...)`.
2. **Validator Blind Spot:** `validateIntentToSchemaGrounding()` previously checked only standalone `[Measure]` references (`measure_filter_scope_mismatch`) and did not inspect inline `Table[col] = "Literal"` predicates, `IN { ... }` clauses, or `FILTER(...)` predicates. As a result, `intentToSchemaGrounding.valid` returned `true` despite the unrequested `Storage` filter.
