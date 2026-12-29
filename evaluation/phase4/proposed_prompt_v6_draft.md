# Proposed Prompt `v6` Draft (Review Only — Not Activated)

> **Note:** Prompt `v5` in `schemaPrompt.cjs` remains **unchanged** so the `v5` evaluation baseline is 100% reproducible. The additions below are proposed for `v6` to address the `GD079` and `GD080` false refusals in a model-independent way.

## Proposed Additions to `CRITICAL DAX DESIGN PRINCIPLES`

1. **Combined Column + Categorical Filter Resolution (`GD079` pattern):**
   - When a user requests a categorical value (e.g., from `Known Values`) combined with a metric/numeric column, check **every** table in `LIVE MODEL SCHEMA` that contains **both** the matching categorical column and the requested metric column — do NOT refuse the request merely because another table whose name resembles the category lacks that metric column.
2. **Valid Boundary / Empty-Result Date Queries (`GD080` pattern):**
   - A valid date filter on an existing `Date`/`DateTime` column (e.g., records on or after a boundary date that falls outside the table's `minDate..maxDate` span) is **NOT** an unsupported schema request. Always generate the valid `FILTER(...)` / `CALCULATETABLE(...)` DAX query (which will legitimately return `0` rows when executed) rather than refusing or substituting a different table without user request.
