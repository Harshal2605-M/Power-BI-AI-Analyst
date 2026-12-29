# Phase 3 — Step 5: Integrated Discovery Regression Report

- **Connected Model:** `PBIDesktop-demandforecastingazure-55163` (`localhost:55163`)
- **Timestamp (UTC):** `2026-12-27T13:48:13.926Z`
- **Integrated Schema Counts:** 23 tables, 73 measures, 4 user relationships, 8 disconnected user tables, 9 candidate date columns

## Live `INT_05` Verification
- `/api/schema`: **PASS**
- `/api/query` (`[Total Compute Usage]`): **PASS** (`{"TotalComputeUsage":629100022}`)
- `/api/ask` (supported): **PASS** (`[{"Total Usage Units":629100022}]`)
- `/api/ask` (unsupported revenue): **PASS** (`status=unsupported`, `clarificationNeeded=true`)
