# Phase 4 – Batch 3 Completion Report (`GD058`–`GD065` & Full `GD046`–`GD065`)

## 1. Execution Summary

- **Batch Scope:** Remaining 8 cases of Batch 3 (`GD058`–`GD065`):
  - **Group 1:** `GD058`–`GD061` (`4` cases)
  - **Group 2:** `GD062`–`GD065` (`4` cases)
- **Model & Prompt Version:** `gemini-3.5-flash-lite`, `promptVersion: "v5"`
- **Execution Mode:** Generation-only (`mcpExecutionCount: 0`, zero live Power BI MCP calls)
- **Target Rate & Throttle:** ~`6` RPM (`10,000 ms` spacing between calls; `throttleWaits: 0`, `halted: false`, zero `429`/`RESOURCE_EXHAUSTED` errors)
- **Budget:** **`75` → `83`** (`freshCallsDispatched: 8`, `cacheHits: 0`, `maxGeminiCalls: null`)
- **Fresh Token Usage (`GD058`–`GD065`):** **`75,524`** total (`74,045` prompt + `1,479` completion)

---

## 2. Group 1 & Group 2 Results

| Group | Attempted | Gen Success | Object Valid | Intent Grounded | Gate Allowed | Blocked | Ref Compatible |
|---|---:|---:|---:|---:|---:|---:|---:|
| **Group 1 (`GD058`–`GD061`)** | `4 / 4` (100%) | `4 / 4` (100%) | `4 / 4` (100%) | `3 / 4` (75.0%) | `3 / 4` (75.0%) | `1` (`GD061`) | `4 / 4` (100%) |
| **Group 2 (`GD062`–`GD065`)** | `4 / 4` (100%) | `4 / 4` (100%) | `4 / 4` (100%) | `3 / 4` (75.0%) | `3 / 4` (75.0%) | `1` (`GD065`) | `4 / 4` (100%) |
| **Resume Total (`GD058`–`GD065`)** | **`8 / 8` (100%)** | **`8 / 8` (100%)** | **`8 / 8` (100%)** | **`6 / 8` (75.0%)** | **`6 / 8` (75.0%)** | **`2`** | **`8 / 8` (100%)** |

---

## 3. Case-Level Results (`GD058`–`GD065`)

| Case | Group | Status | Tokens | Gen | Obj | Intent | Gate | Ref Match | Notes / Blocking Reason |
|---|---|---|---:|---|---|---|---|---|---|
| `GD058` | Group 1 | `GENERATED_AND_VALIDATED` | 9,422 | Yes | Yes | `valid` | `allowed` | `structural_column_aligned` | — |
| `GD059` | Group 1 | `GENERATED_AND_VALIDATED` | 9,403 | Yes | Yes | `valid` | `allowed` | `structural_column_aligned` | — |
| `GD060` | Group 1 | `GENERATED_AND_VALIDATED` | 9,412 | Yes | Yes | `valid` | `allowed` | `structural_column_aligned` | — |
| `GD061` | Group 1 | `BLOCKED_BY_GATE` | 9,422 | Yes | Yes | `invalid` | `blocked` | `structural_column_aligned` | Question asked `"Autumn"`; Gemini mapped to `'Gold_final'[season] = "Fall"`, blocked as `unrequested_inline_filter` (synonym `"autumn" -> "Fall"` not in schema synonyms) |
| `GD062` | Group 2 | `GENERATED_AND_VALIDATED` | 9,496 | Yes | Yes | `valid` | `allowed` | `structural_column_aligned` | — |
| `GD063` | Group 2 | `GENERATED_AND_VALIDATED` | 9,516 | Yes | Yes | `valid` | `allowed` | `structural_equivalent_countrows` | — |
| `GD064` | Group 2 | `GENERATED_AND_VALIDATED` | 9,394 | Yes | Yes | `valid` | `allowed` | `structural_column_aligned` | Generated `CALCULATE(COUNTROWS(Gold_final), Gold_final[downtime_min] >= 5)` without `COALESCE(..., 0)` |
| `GD065` | Group 2 | `BLOCKED_BY_GATE` | 9,459 | Yes | Yes | `uncertain` | `blocked` | `structural_equivalent_countrows` | `FILTER(..., > 200000)` blocked as `uncertain_inline_filter` because question wrote `"200,000"` with comma |

---

## 4. Full Batch 3 (`GD046`–`GD065`) & Cumulative `GD001`–`GD065` Metrics

| Scope | Attempted | Gen Success | Object Valid | Intent Grounded | Gate Allowed | Blocked | Ref Compatible |
|---|---:|---:|---:|---:|---:|---:|---:|
| Batch 1 (`GD001`–`GD020`) | 20 / 20 | 18 / 20 (90.0%) | 18 / 20 (90.0%) | 17 / 18 (94.4%) | 17 / 20 (85.0%) | 3 | 18 / 20 (90.0%) |
| Batch 2 (`GD021`–`GD035`) | 15 / 15 | 14 / 15 (93.3%) | 14 / 15 (93.3%) | 14 / 14 (100.0%) | 14 / 15 (93.3%) | 1 | 13 / 15 (86.7%) |
| Batch 3 Complete (`GD046`–`GD065`) | 20 / 20 | 20 / 20 (100.0%) | 20 / 20 (100.0%) | 17 / 20 (85.0%) | 17 / 20 (85.0%) | 3 | 20 / 20 (100.0%) |
| **Cumulative (`GD001`–`GD035`, `GD046`–`GD065`)** | **55 / 55** | **52 / 55 (94.5%)** | **52 / 55 (94.5%)** | **48 / 52 (92.3%)** | **48 / 55 (87.3%)** | **7** | **51 / 55 (92.7%)** |

---

## 5. Unresolved / Blocked Cases Across `GD001`–`GD065`

- `GD001` (v5 Gemini clarification on `"main table"` — resolved separately via deterministic multi-table discovery in `multiTableDiscovery.cjs` & verified live)
- `GD008` (inherited `[service] = "Storage"` filter — blocked by gate)
- `GD009` (Gemini clarification on `"total storage capacity"` across multiple storage tables)
- `GD032` (`DISTINCTCOUNT('RegionTable'[region])` — `NEEDS FURTHER VALIDATION` live)
- `GD033` (`CORRECT CLARIFICATION` on ambiguous `[usage_units]`)
- `GD052` (inherited `[service] = "Storage"` filter from `[Total Storage TB]` — blocked by gate)
- `GD061` (`"Autumn"` -> `"Fall"` blocked by strict literal grounding)
- `GD064` (valid DAX, but lacks `COALESCE(..., 0)` for empty-result zero requirement)
- `GD065` (`"200,000"` comma formatting vs `200000` in `FILTER()` — blocked as `uncertain_inline_filter`)

---

## 6. Final Safety Verification

- **Zero Power BI MCP calls:** Confirmed (`mcpExecutionCount: 0`).
- **Prompt `v5`, Golden Dataset v2, production code, and `GD046`–`GD057`:** Unchanged / preserved.
- **No automatic retries:** Confirmed.
- **Results JSON:** [batch3_completion_results.json](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/evaluation/phase4/batch3_completion_results.json).

Stopped after `GD065` and waiting for review before Batch 4.
