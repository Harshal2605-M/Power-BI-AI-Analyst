# Offline Investigation Report — Phase 4 Batch 4 Issues (`GD067`, `GD076`, `GD077`, `GD079`, `GD080`, `GD092`)

---

## A. Investigation Scope

- **Cases Examined:** `GD067`, `GD076`, `GD077`, `GD079`, `GD080`, `GD092`
- **Files Inspected:**
  - [golden_dataset_v2.jsonl](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/evaluation/golden_dataset/golden_dataset_v2.jsonl)
  - [batch4_generation_execution_results.json](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/evaluation/phase4/batch4_generation_execution_results.json)
  - [phase4_budget.json](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/evaluation/phase4/phase4_budget.json) & [phase4_cache.json](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/evaluation/phase4/phase4_cache.json)
  - [phase3_model_discovery_report.json](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/evaluation/reports/phase3_model_discovery_report.json) & [phase3_discovery_supplement.json](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/evaluation/reports/phase3_discovery_supplement.json)
  - [schemaGrounding.cjs](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/schemaGrounding.cjs) & [schemaPrompt.cjs](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/schemaPrompt.cjs)
- **Strict Offline Confirmation:** Zero external Gemini/LLM calls and zero live Power BI MCP calls were made.

---

## B. Case-Level Findings

### 1. `GD067` — Total Usage Ambiguity (`CORRECT CLARIFICATION`)
- **Original Question:** `"Show the top 3 regions ordered by total usage descending."`
- **Reference DAX:** `EVALUATE TOPN(3, SUMMARIZECOLUMNS('Gold_final'[region], "TotalUsage", SUM('Gold_final'[usage_units])), [TotalUsage], DESC) ORDER BY [TotalUsage] DESC`
- **Gemini `v5` Response:** Returned `dax: ""` (`status: "unsupported"`): *"The schema contains distinct usage metrics such as Compute usage ('Gold_final'[usage_units]) and storage capacity ('Gold_final'[storage_tb]), but no generic 'total usage' measure that combines them across all services without specifying service or table."*
- **Validation Results:** `daxGenerationSuccess: false`, `objectValidity: false`, `preExecutionGate: allowed=false (unsupported)`.
- **Root Cause:** No unfiltered `Total Usage` measure exists; `'Gold_final'` has both `usage_units` and `storage_tb`, and `usage_units` appears in 3 tables (`Gold_final`, `Storage_Gold`, `Storage_Actual_2024`).
- **Behavior Assessment:** **Correct.** Resolving `"total usage"` to `Gold_final[usage_units]` without user clarification would require model-specific or largest-table heuristics.
- **Recommended Action:** No code or prompt change required.

### 2. `GD076` — Missing 2024 Filter (`FAIL`)
- **Original Question:** `"Show total usage for each MonthYear in 2024 ordered chronologically."`
- **Reference DAX:** `EVALUATE FILTER(SUMMARIZECOLUMNS('Gold_final'[MonthYear], 'Gold_final'[MonthYearSort], "TotalUsage", SUM('Gold_final'[usage_units])), 'Gold_final'[MonthYearSort] >= 202401 && 'Gold_final'[MonthYearSort] <= 202412) ORDER BY 'Gold_final'[MonthYearSort] ASC`
- **Generated DAX:**
  ```dax
  EVALUATE
  SUMMARIZECOLUMNS(
      'Gold_final'[MonthYear],
      'Gold_final'[MonthYearSort],
      "TotalUsage", SUM('Gold_final'[usage_units])
  )
  ORDER BY 'Gold_final'[MonthYearSort] ASC
  ```
- **Validation Results:** `objectValidity: true`, `intentToSchemaGrounding: "valid"`, `preExecutionGate: allowed=true`, `referenceDaxComparison: structural_column_aligned`.
- **Root Cause:**
  1. Gemini dropped the `"in 2024"` filter during generation (not a missing-schema issue; `MonthYearSort` and `DateTable` were in the prompt).
  2. `validateIntentToSchemaGrounding()` section 4 (`missing_requested_date_context`) only triggers when `usesRelativeTimeIntel` is `true` (`PREVIOUSMONTH`, `SAMEPERIODLASTYEAR`, `TOTALYTD`, etc.), so plain `SUMMARIZECOLUMNS` queries omitting an explicit year (`"in 2024"`) are not flagged.
  3. `compareDaxStructurally()` only checks `table[column]` overlap, not missing year predicates.
- **Behavior Assessment:** **Incorrect pass through gate.**
- **Recommended Action:** Offline code fix recommended — extend `missing_requested_date_context` in `schemaGrounding.cjs` to check explicit year/period filters on non-time-intelligence aggregation queries when a specific year/month is requested, without weakening `YYYYMM` `FILTER()` boundary protection.

### 3. `GD077` — HTTP 503 Provider Error (`PROVIDER ERROR`)
- **Original Question:** `"Compare total usage in 2020 versus 2024."`
- **Reference DAX:** `EVALUATE ROW("Usage2020", CALCULATE(SUM('Gold_final'[usage_units]), FILTER(ALL('Gold_final'[date]), YEAR('Gold_final'[date]) = 2020)), "Usage2024", CALCULATE(SUM('Gold_final'[usage_units]), FILTER(ALL('Gold_final'[date]), YEAR('Gold_final'[date]) = 2024)))`
- **Gemini Error Record:** Upstream `503 status code (no body)` (`GENERATION_ERROR`), recorded in `phase4_budget.json` as `GD077-95-1798480264744` (`status: "error"`, `tokenUsage: "unknown"`). `GD077` is not in `phase4_cache.json`.
- **Root Cause:** Transient upstream Gemini API `503` service unavailability. `autoRetry: false` was respected, `halted` remained `false`, and Groups 3–4 continued safely.
- **Behavior Assessment:** **Correct runner handling.**
- **Recommended Action:** Provider issue requiring no code change; re-evaluate `GD077` when authorized.

### 4. `GD079` — Storage `usage_units > 0` Refusal (`FALSE REFUSAL`)
- **Original Question:** `"List Storage records where usage_units is greater than zero."`
- **Reference DAX:** `EVALUATE FILTER('Gold_final', 'Gold_final'[service] = "Storage" && 'Gold_final'[usage_units] > 0)` (expected `[]`)
- **Gemini `v5` Response:** Returned `dax: ""` (`status: "unsupported"`): *"The requested filter 'usage_units' is not present in the Storage tables ('Storage_Gold', 'Storage_Actual_2024', ...). Storage tables contain 'storage_tb', while compute-related tables use 'usage_units'."*
- **Root Cause:** Gemini fixated on `Storage_*` table names and overlooked that `'Gold_final'` contains both `[service]` (`Known Values: ["Compute", "Storage"]`) and `[usage_units]` (and `'Storage_Gold'` also has `[usage_units]`).
- **Behavior Assessment:** **False refusal.** The question is answerable from discovered schema metadata (and `validator_remediation` already fixed `"zero"` -> `0` in `schemaGrounding.cjs`).
- **Recommended Action:** Record as `FALSE REFUSAL` (no validator change needed; prompt/model limitation).

### 5. `GD080` — `>= 2025-01-01` Date Boundary Refusal (`FALSE REFUSAL`)
- **Original Question:** `"List records on or after 2025-01-01."`
- **Reference DAX:** `EVALUATE FILTER('Gold_final', 'Gold_final'[date] >= DATE(2025, 1, 1))` (expected `[]`)
- **Gemini `v5` Response:** Returned `dax: ""` (`status: "unsupported"`): *"The available fact tables (Gold_final and Storage_Gold) contain date records ranging up to 2024-12-31. To query records on or after 2025-01-01, please refer to the forecast tables..."*
- **Root Cause:** Gemini treated an out-of-fact-span boundary date (`2025-01-01`) as `unsupported` instead of generating the `FILTER(...)` query (which legitimately returns 0 rows on `Gold_final`).
- **Behavior Assessment:** **False refusal.** Valid date columns exist in the schema (`Gold_final[date]`, `DateTable[Date]` through `2025-12-31`).
- **Recommended Action:** Record as `FALSE REFUSAL`; future prompt guidance could clarify that valid date filters returning empty results should still generate DAX.

### 6. `GD092` — Contradictory Inherited Filters (`BLOCKED`)
- **Original Question:** `"Across all records in the dataset, what is the cumulative downtime in minutes and total virtual machine count?"`
- **Reference DAX:** `EVALUATE ROW("TotalDowntime", SUM('Gold_final'[downtime_min]), "TotalVMCount", SUM('Gold_final'[vm_count]))`
- **Generated DAX:**
  ```dax
  EVALUATE
  ROW(
      "Cumulative Downtime Min", CALCULATE(SUM(Gold_final[downtime_min]), Gold_final[service] = "Storage"),
      "Total Virtual Machine Count", CALCULATE(SUM(Gold_final[vm_count]), Gold_final[service] = "Compute")
  )
  ```
- **Validation Results:** `objectValidity: true`, `intentToSchemaGrounding: "invalid"`, `preExecutionGate: allowed=false (intent_grounding_failure)`.
- **Root Cause:** Gemini copied `service = "Storage"` (from `[Total Storage TB]` / `[Total Storage Downtime]`) onto `downtime_min` and `service = "Compute"` (from `[Total Compute Usage]`) onto `vm_count`, despite `"Across all records in the dataset"`. The gate caught and blocked both unrequested inherited filters.
- **Behavior Assessment:** **Gate behavior is completely correct.**
- **Recommended Action:** No change to the pre-execution gate; if prompt `v6` is ever created, further reinforce not copying `CALCULATE` filters from unrelated measures.

---

## C. Generalization Risks

- Automatically resolving `GD067` (`"total usage"`) to `Gold_final[usage_units]` would introduce a model-specific or largest-table heuristic that breaks on multi-fact schemas.
- Weakening `GD076`'s `YYYYMM` `FILTER()` check or `GD092`'s inherited-filter gate would allow invalid or semantically wrong DAX to execute silently against live models.

---

## D. Recommended Remediation Summary

- **No change required:** `GD067` (correct clarification), `GD092` (gate worked as designed).
- **Offline code fix recommended:** `GD076` (extend `missing_requested_date_context` in `schemaGrounding.cjs` to non-relative-time-intel queries with explicit year/month requests).
- **Prompt/generation improvement (future, if authorized):** `GD079`, `GD080` (do not refuse valid schema combinations or empty-result date boundaries), `GD092` (measure-filter non-inheritance).
- **Provider issue requiring no code change:** `GD077` (`HTTP 503`).

---

## E. Final Classifications

| Case | Classification | Supporting Evidence |
|---|---|---|
| `GD067` | **`CORRECT CLARIFICATION`** | `"total usage"` is genuinely ambiguous across `usage_units`, `storage_tb`, and 3 tables with no unfiltered measure. |
| `GD076` | **`FAIL`** | Generated DAX omitted requested `"2024"` filter; validator missed it because query did not use relative time-intelligence functions. |
| `GD077` | **`PROVIDER ERROR`** | Upstream `HTTP 503` recorded in `phase4_budget.json` (`GD077-95`), `0` retries, not cached, runner remained safe. |
| `GD079` | **`FALSE REFUSAL`** | `'Gold_final'` has both `[service] = "Storage"` and `[usage_units]`; question is answerable from discovered metadata. |
| `GD080` | **`FALSE REFUSAL`** | `'Gold_final'[date] >= DATE(2025, 1, 1)` is a valid boundary query returning `[]`; schema has valid date columns. |
| `GD092` | **`BLOCKED`** | Gemini injected unrequested `service = "Storage"` and `service = "Compute"`; pre-execution gate accurately blocked execution. |

---

## F. Safety Verification

- **Gemini calls:** `0`
- **Power BI MCP calls:** `0`
- **Golden Dataset, prompt `v5`, and production-code changes:** `0`
- **Budget (`phase4_budget.json`) before and after:** `103` (`halted: false`)
- **Cache (`phase4_cache.json`) before and after:** `101` entries (unchanged)

Stopped after producing this investigation report. Waiting for review and approval before implementing any fix or starting Batch 5.
