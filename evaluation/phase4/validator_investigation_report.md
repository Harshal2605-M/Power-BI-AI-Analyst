# Offline Validator Investigation Report — `GD075`, `GD076`, `GD079`, `GD080`

**Scope:** Read-only root-cause investigation of the four reference-DAX cases flagged during Golden Dataset Preflight. Zero code/test/dataset modifications, zero Gemini calls, zero live MCP calls, and `phase4_budget.json` untouched at **27 / 30**.

---

## Summary Matrix

| Case | Rule Triggered | Validator Function | Classification | Root Cause |
|---|---|---|---|---|
| `GD075` | `Unknown measure(s)/column(s): [Year]` | `validateDaxAgainstSchema()` | **False positive** | `[Year]` is an `ADDCOLUMNS` output alias grouped by outer `SUMMARIZE(...)` before `ORDER BY` |
| `GD076` | `uncertain_inline_filter` | `validateIntentToSchemaGrounding()` | **Conservative but justified block** | `FILTER(...)` uses `202401..202412` on `MonthYearSort`, which does not literally match `"2024"` |
| `GD079` | `uncertain_inline_filter` | `validateIntentToSchemaGrounding()` | **False positive** | Question says `"zero"` (word), while `isLiteralRequestedInQuestion("0")` only matches digit `"0"` |
| `GD080` | `uncertain_inline_filter` | `validateIntentToSchemaGrounding()` | **False positive** | `hasFilterFn` regex extracts bare numbers/strings only, missing `DATE(2025, 1, 1)` for `"2025-01-01"` |

---

## Case-by-Case Analysis

### 1. `GD075` — Standalone `[Year]` Alias Flagged Outside `ORDER BY` / `TOPN`
- **Question:** `"Group total usage by calendar year sorted ascending."`
- **Reference DAX:**
  ```dax
  EVALUATE SUMMARIZE(ADDCOLUMNS('Gold_final', "Year", YEAR('Gold_final'[date])), [Year], "TotalUsage", SUM('Gold_final'[usage_units])) ORDER BY [Year] ASC
  ```
- **Trace ([schemaGrounding.cjs](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/schemaGrounding.cjs#L340-L430)):**
  - `ADDCOLUMNS('Gold_final', "Year", YEAR('Gold_final'[date]))` creates the computed column alias `"Year"`.
  - Outer `SUMMARIZE(..., [Year], ...)` references `[Year]` as a grouping column **before** `ORDER BY`.
  - `validateDaxAgainstSchema()` collects `"year"` in `queryOutputAliases`, but only permits `queryOutputAliases` when `inOrderBy` (`pos >= orderByStart`) or `inTopnSortExpr`. Thus `[Year]` inside `SUMMARIZE` is falsely rejected as an unknown measure.
- **Conclusion:** **False positive.**
- **Minimal Correction:** Add `extractSummarizeGroupAliasScopes()` (mirroring `extractTopnSortAliasScopes()`) to allow aliases declared in `SUMMARIZE`'s first table-expression argument when referenced in `SUMMARIZE`'s grouping arguments, preserving `ROW("Fake", [Fake])`, `TOPN`, and `ORDER BY` protections.

### 2. `GD076` — `FILTER(...)` with `MonthYearSort` Range `202401..202412`
- **Question:** `"Show total usage for each MonthYear in 2024 ordered chronologically."`
- **Reference DAX:**
  ```dax
  EVALUATE FILTER(SUMMARIZECOLUMNS('Gold_final'[MonthYear], 'Gold_final'[MonthYearSort], "TotalUsage", SUM('Gold_final'[usage_units])), 'Gold_final'[MonthYearSort] >= 202401 && 'Gold_final'[MonthYearSort] <= 202412) ORDER BY 'Gold_final'[MonthYearSort] ASC
  ```
- **Trace ([schemaGrounding.cjs](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/schemaGrounding.cjs#L699-L713)):** Top-level `FILTER(...)` (not `CALCULATE`, no inherited measure filter). Extracts `202401` and `202412`, neither of which appears literally in `"in 2024"`.
- **Conclusion:** **Conservative but justified block** (holding unverified numeric `YYYYMM` bounds for review rather than broadly whitelisting `FILTER()`).
- **Minimal Correction:** Optional — recognize `YYYY01..YYYY12` bounds when `YYYY` is in the question, or keep conservative `uncertain` status.

### 3. `GD079` — `FILTER(...)` with `"Storage"` and `usage_units > 0`
- **Question:** `"List Storage records where usage_units is greater than zero."`
- **Reference DAX:**
  ```dax
  EVALUATE FILTER('Gold_final', 'Gold_final'[service] = "Storage" && 'Gold_final'[usage_units] > 0)
  ```
- **Trace ([schemaGrounding.cjs](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/schemaGrounding.cjs#L586-L599)):** Top-level `FILTER(...)` with no inherited measure filters (`"Storage"` is explicitly requested). `filterNumsOrStrings` extracts `["Storage", "0"]`. `"Storage"` matches `qLower`, but `"0"` fails `\b0\b` because the question says `"zero"`.
- **Conclusion:** **False positive.**
- **Minimal Correction:** Map basic English number words (`"zero"` -> `"0"`, etc.) in `isLiteralRequestedInQuestion()` for numeric filter literals.

### 4. `GD080` — `FILTER(...)` with `DATE(2025, 1, 1)`
- **Question:** `"List records on or after 2025-01-01."`
- **Reference DAX:**
  ```dax
  EVALUATE FILTER('Gold_final', 'Gold_final'[date] >= DATE(2025, 1, 1))
  ```
- **Trace ([schemaGrounding.cjs](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/schemaGrounding.cjs#L699-L713)):** Top-level `FILTER(...)` with no inherited measure filters. The regex `/(?:[><=]+\s*(\d+(?:\.\d+)?)|=\s*"([^"]+)")/g` ignores `DATE(2025, 1, 1)`, leaving `filterNumsOrStrings = []` and failing `filterNumsOrStrings.length > 0`, even though `"2025-01-01"` is explicitly in the question.
- **Conclusion:** **False positive.**
- **Minimal Correction:** Extract `DATE(YYYY, M, D)` literals in `hasFilterFn` and match normalized `YYYY-MM-DD` against `qLower`.

---

Stopped after reporting. Waiting for review before making any changes.
