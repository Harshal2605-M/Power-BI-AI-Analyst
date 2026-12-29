# Phase 4 – Batch 4 Gemini DAX Generation Evaluation Report (`GD066`–`GD083`, `GD091`–`GD092`)

## 1. Execution Summary

- **Batch Scope:** `20` cases across 4 sequential groups:
  - **Group 1:** `GD066`–`GD070` (`5` cases)
  - **Group 2:** `GD071`–`GD075` (`5` cases)
  - **Group 3:** `GD076`–`GD080` (`5` cases)
  - **Group 4:** `GD081`–`GD083`, `GD091`–`GD092` (`5` cases)
- **Model & Prompt Version:** `gemini-3.5-flash-lite`, `promptVersion: "v5"`
- **Execution Mode:** Generation-only (`mcpExecutionCount: 0`, zero live Power BI MCP calls)
- **Rate Limiting:** ~`6` RPM (`10s` spacing; `12` RPM hard cap; `throttleWaits: 0`, `halted: false`, zero `429`/`RESOURCE_EXHAUSTED` errors)
- **Budget:** **`83` → `103`** (`19` completed dispatches + `1` `503` `GENERATION_ERROR` on `GD077`, `cacheHits: 0`, `maxGeminiCalls: null`)
- **Fresh Token Usage (19 completed calls):** **`179,267`** total (`175,818` prompt + `3,449` completion)

---

## 2. Group-Level Results

| Group | Attempted | Gen Success | Object Valid (All) | Object Valid (Gen) | Intent Grounded | Gate Allowed | Blocked | Ref Compatible |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| **Group 1 (`GD066`–`GD070`)** | 5 / 5 | 4 / 5 (80%) | 4 / 5 (80%) | 4 / 4 (100%) | 4 / 4 (100%) | 4 / 5 (80%) | 1 | 4 / 5 (80%) |
| **Group 2 (`GD071`–`GD075`)** | 5 / 5 | 5 / 5 (100%) | 5 / 5 (100%) | 5 / 5 (100%) | 4 / 5 (80%) | 4 / 5 (80%) | 1 | 5 / 5 (100%) |
| **Group 3 (`GD076`–`GD080`)** | 5 / 5 | 2 / 5 (40%) | 2 / 5 (40%) | 2 / 2 (100%) | 2 / 2 (100%) | 2 / 5 (40%) | 2 (+1 err) | 1 / 5 (20%) |
| **Group 4 (`GD081`–`GD083`, `GD091`–`GD092`)** | 5 / 5 | 5 / 5 (100%) | 5 / 5 (100%) | 5 / 5 (100%) | 4 / 5 (80%) | 4 / 5 (80%) | 1 | 4 / 5 (80%) |
| **Batch 4 Total** | **20 / 20** | **16 / 20 (80.0%)** | **16 / 20 (80.0%)** | **16 / 16 (100.0%)** | **14 / 16 (87.5%)** | **14 / 20 (70.0%)** | **5 (+1 err)** | **14 / 20 (70.0%)** |

---

## 3. Case-Level Results & Special Case Monitoring

| Case | Group | Status | Tokens | Gen | Obj | Intent | Gate | Ref Match | Notes / Findings |
|---|---|---|---:|---|---|---|---|---|---|
| `GD066` | Group 1 | `GENERATED_AND_VALIDATED` | 9,485 | Yes | Yes | `valid` | `allowed` | `structural_column_aligned` | **Special check:** Properly parsed `"150,000"` as `Gold_final[usage_units] > 150000` inside `CALCULATETABLE` |
| `GD067` | Group 1 | `BLOCKED_BY_GATE` | 9,399 | No | No | — | `blocked` | `no_dax_generated` | Gemini requested clarification on `"total usage"` (`usage_units` vs `storage_tb`) |
| `GD068` | Group 1 | `GENERATED_AND_VALIDATED` | 9,440 | Yes | Yes | `valid` | `allowed` | `structural_column_aligned` | — |
| `GD069` | Group 1 | `GENERATED_AND_VALIDATED` | 9,406 | Yes | Yes | `valid` | `allowed` | `structural_column_aligned` | — |
| `GD070` | Group 1 | `GENERATED_AND_VALIDATED` | 9,413 | Yes | Yes | `valid` | `allowed` | `structural_equivalent_countrows` | — |
| `GD071` | Group 2 | `GENERATED_AND_VALIDATED` | 9,422 | Yes | Yes | `valid` | `allowed` | `structural_column_aligned` | — |
| `GD072` | Group 2 | `BLOCKED_BY_GATE` | 9,409 | Yes | Yes | `invalid` | `blocked` | `structural_column_aligned` | Inherited unrequested `[service] = "Storage"` filter from `[Total Storage TB]` |
| `GD073` | Group 2 | `GENERATED_AND_VALIDATED` | 9,435 | Yes | Yes | `valid` | `allowed` | `structural_equivalent_countrows` | — |
| `GD074` | Group 2 | `GENERATED_AND_VALIDATED` | 9,459 | Yes | Yes | `valid` | `allowed` | `structural_column_aligned` | — |
| `GD075` | Group 2 | `GENERATED_AND_VALIDATED` | 9,427 | Yes | Yes | `valid` | `allowed` | `structural_column_aligned` | — |
| `GD076` | Group 3 | `GENERATED_AND_VALIDATED` | 9,440 | Yes | Yes | `valid` | `allowed` | `structural_column_aligned` | **Special check:** Generated `SUMMARIZECOLUMNS` without `2024` filter (missing requested year condition; non-relative-time-intel query) |
| `GD077` | Group 3 | `GENERATION_ERROR` | — | No | No | — | — | `generation_error` | Upstream `503 status code (no body)`; `autoRetry: false` respected |
| `GD078` | Group 3 | `GENERATED_AND_VALIDATED` | 9,478 | Yes | Yes | `valid` | `allowed` | `structural_mismatch` | Used `Gold_final[date] >= DATE(2024,1,1) && <= DATE(2024,1,31)` instead of `MonthYear = "Jan 2024"` (valid equivalent date range) |
| `GD079` | Group 3 | `BLOCKED_BY_GATE` | 9,435 | No | No | — | `blocked` | `no_dax_generated` | Gemini refused, claiming Storage tables lack `usage_units` (though `Gold_final` has both `service="Storage"` and `usage_units`) |
| `GD080` | Group 3 | `BLOCKED_BY_GATE` | 9,497 | No | No | — | `blocked` | `no_dax_generated` | Gemini requested clarification pointing to forecast tables for `>= 2025-01-01` instead of returning empty `Gold_final` result |
| `GD081` | Group 4 | `GENERATED_AND_VALIDATED` | 9,390 | Yes | Yes | `valid` | `allowed` | `structural_column_aligned` | — |
| `GD082` | Group 4 | `GENERATED_AND_VALIDATED` | 9,470 | Yes | Yes | `valid` | `allowed` | `structural_column_aligned` | — |
| `GD083` | Group 4 | `GENERATED_AND_VALIDATED` | 9,476 | Yes | Yes | `valid` | `allowed` | `structural_column_aligned` | — |
| `GD091` | Group 4 | `GENERATED_AND_VALIDATED` | 9,350 | Yes | Yes | `valid` | `allowed` | `structural_mismatch` | Reused existing measure `[Total Storage TB]` (`service = "Storage"` matched requested `"for Storage"`) |
| `GD092` | Group 4 | `BLOCKED_BY_GATE` | 9,436 | Yes | Yes | `invalid` | `blocked` | `structural_column_aligned` | **Special check:** Inherited BOTH `[service] = "Storage"` (`[Total Storage TB]`) and `[service] = "Compute"` (`[Total Compute Usage]`); safely blocked pre-MCP |

---

## 4. Cumulative Metrics Through `GD092` (Batches 1–4)

| Batch | Attempted | Gen Success | Object Valid (All) | Intent Grounded | Gate Allowed | Ref Compatible |
|---|---:|---:|---:|---:|---:|---:|
| Batch 1 (`GD001`–`GD020`) | 20 / 20 | 18 / 20 (90.0%) | 18 / 20 (90.0%) | 17 / 18 (94.4%) | 17 / 20 (85.0%) | 18 / 20 (90.0%) |
| Batch 2 (`GD021`–`GD035`) | 15 / 15 | 14 / 15 (93.3%) | 14 / 15 (93.3%) | 14 / 14 (100.0%) | 14 / 15 (93.3%) | 13 / 15 (86.7%) |
| Batch 3 (`GD046`–`GD065`) | 20 / 20 | 20 / 20 (100.0%) | 20 / 20 (100.0%) | 17 / 20 (85.0%) | 17 / 20 (85.0%) | 20 / 20 (100.0%) |
| Batch 4 (`GD066`–`GD083`, `GD091`–`GD092`) | 20 / 20 | 16 / 20 (80.0%) | 16 / 20 (80.0%) | 14 / 16 (87.5%) | 14 / 20 (70.0%) | 14 / 20 (70.0%) |
| **Cumulative (`75` cases)** | **75 / 75** | **68 / 75 (90.7%)** | **68 / 75 (90.7%)** | **62 / 68 (91.2%)** | **62 / 75 (82.7%)** | **65 / 75 (86.7%)** |

*(Note: `objectValidityOfGenerated` across all `68` generated queries is `68 / 68` [`100.0%`].)*

---

## 5. Unresolved Issues Carried Forward & New Findings

- **Carried forward:** `GD008`, `GD032`, `GD033`, `GD052`, `GD061`, `GD064`, `GD065`, `P4_009`, `P4_010`, `GR-005`, `GR-008`.
- **New Batch 4 findings:**
  - `GD067`, `GD079`, `GD080`: Gemini returned clarification/unsupported responses.
  - `GD072`, `GD092`: Inherited unrequested `service = "Storage"` / `"Compute"` filters (blocked by gate).
  - `GD076`: Omitted `"in 2024"` filter in `SUMMARIZECOLUMNS`.
  - `GD077`: Transient `HTTP 503` generation error (`autoRetry: false`).

---

## 6. Safety & Restrictions Confirmation

- **Zero live Power BI MCP calls:** Confirmed (`mcpExecutionCount: 0`).
- **Prompt `v5`, Golden Dataset v2, historical Batch 1–3 reports, and production code:** Unchanged.
- **No automatic retries, no rate-limiter bypass:** Confirmed (`halted: false`).
- **Results JSON:** [batch4_generation_execution_results.json](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/evaluation/phase4/batch4_generation_execution_results.json).

Stopped after Batch 4 and waiting for review before Batch 5.
