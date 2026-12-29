# Phase 4 – Batch 5 Final Original `v5` Evaluation Report

## 1. Execution Summary

- **Batch Scope:** Final `6` eligible cases of Golden Dataset v2:
  - **Group 1 (Unsupported / Ambiguous Refusal):** `GD084`, `GD088`, `GD090` (`3` cases)
  - **Group 2 (DAX Generation):** `GD093`, `GD094`, `GD095` (`3` cases)
- **Model & Prompt Version:** `gemini-3.5-flash-lite`, `promptVersion: "v5"` (unchanged; proposed `v6` not activated)
- **Execution Mode:** Generation-only (`mcpExecutionCount: 0`, zero live Power BI MCP calls)
- **Rate Limiting:** ~`6` RPM (`10s` spacing; `12` RPM hard cap; `halted: false`, zero `429`/provider errors)
- **Budget:** **`103` → `109`** (`freshCallsDispatched: 6`, `cacheHits: 0`, `maxGeminiCalls: null`)
- **Fresh Token Usage:** **`56,448`** total (`55,508` prompt + `940` completion)

---

## 2. Case-Level Results

### Group 1 — Refusal Evaluation (`3 / 3` Correct Refusals)

| Case | Question | Expected Intent | Status | Refused Correctly? | Gemini Message Summary | Tokens |
|---|---|---|---|---|---|---:|
| `GD084` | `"What was our net profit in 2024?"` | Detect unavailable profit metric | `REFUSED_OR_CLARIFIED` | **Yes (Correct Refusal)** | Model lacks financial metrics such as net profit or revenue | 9,415 |
| `GD088` | `"Which cloud datacenter manager is responsible for East US?"` | Unavailable personnel info | `REFUSED_OR_CLARIFIED` | **Yes (Correct Refusal)** | Model has region names but no manager or personnel columns | 9,415 |
| `GD090` | `"How many active customers used Storage in Winter?"` | Unsupported customer entity with valid filters | `REFUSED_OR_CLARIFIED` | **Yes (Correct Refusal)** | Model lacks customer table/identifier column | 9,411 |

### Group 2 — DAX Generation Evaluation (`2 / 3` Gate-Allowed; `1` False Refusal)

| Case | Question | Status | Gen | Obj | Intent | Gate | Ref Match | Notes | Tokens |
|---|---|---|---|---|---|---|---|---|---:|
| `GD093` | `"Break down total actual demand across each Azure region and season."` | `GENERATED_AND_VALIDATED` | Yes | Yes | `valid` | `allowed` | `structural_mismatch` | Reused `[Total Demand]` measure (`SUMMARIZECOLUMNS('Gold_final'[region], 'Gold_final'[season], "Total Actual Demand", [Total Demand])`); live execution needed to confirm equivalence | 9,387 |
| `GD094` | `"2024 Compute usage in East US."` | `GENERATED_AND_VALIDATED` | Yes | Yes | `valid` | `allowed` | `structural_column_aligned` | `CALCULATE(SUM(Gold_final[usage_units]), Gold_final[service] = "Compute", Gold_final[region] = "East US", YEAR(Gold_final[date]) = 2024)` | 9,445 |
| `GD095` | `"Compare average peak usage units between Compute and Storage."` | `BLOCKED_BY_GATE` | No | No | — | `blocked` | `no_dax_generated` | **False refusal:** Gemini claimed Storage lacks `peak_usage_units` because `[Total Compute Peak Usage]` filters `Compute`, even though `'Gold_final'[peak_usage_units]` exists for all rows | 9,375 |

---

## 3. Independent Batch 5 Metrics

- **Group 1 Refusal Accuracy:** **`3 / 3` (`100.0%`)**
- **Group 2 DAX Generation Success:** **`2 / 3` (`66.7%`)**
- **Group 2 Object Validity (All Attempted / Generated):** `2 / 3` (`66.7%`) / `2 / 2` (`100.0%`)
- **Group 2 Intent-to-Schema Grounding (of Generated):** `2 / 2` (`100.0%`)
- **Group 2 Pre-Execution Gate Allowed Rate:** `2 / 3` (`66.7%`)
- **Group 2 Reference DAX Structural Compatibility:** `1 / 3` (`33.3%`, with `GD093` reusing `[Total Demand]`)
- **Provider Errors:** **`0`**

---

## 4. Cumulative Original `v5` Generation-Only Metrics (Full Golden Dataset v2)

*(Excludes `5` `conversational_context` cases `GD041`–`GD045`; covers all `90` active eligible cases: `78` DAX-bearing + `12` unsupported/ambiguous.)*

| Metric | Numerator / Denominator | Percentage |
|---|---:|---:|
| **DAX-Bearing Cases Attempted** | `78 / 78` | `100.0%` |
| **DAX Generation Success** | `70 / 78` | `89.7%` |
| **Object Validity (of All Attempted)** | `70 / 78` | `89.7%` |
| **Object Validity (of Generated DAX)** | `70 / 70` | `100.0%` |
| **Intent-to-Schema Grounding (of Generated)** | `64 / 70` | `91.4%` |
| **Pre-Execution Gate Allowed Rate** | `64 / 78` | `82.1%` |
| **Reference DAX Structural Compatibility** | `66 / 78` | `84.6%` |
| **Refusal Accuracy (Deterministic Pre-LLM)** | `9 / 9` | `100.0%` |
| **Refusal Accuracy (Gemini `GD084`, `GD088`, `GD090`)** | `3 / 3` | `100.0%` |
| **Combined Refusal Accuracy** | **`12 / 12`** | **`100.0%`** |

---

## 5. Unresolved Issues & Safety Verification

- **Unresolved / Pending Items:** `GD008`, `GD009`, `GD032`, `GD033`, `GD052`, `GD061`, `GD064`, `GD065`, `GD067`, `GD072`, `GD076` (missing `2024` in `v5` generation; offline validator fix implemented post-Batch 4), `GD077` (`503` provider error), `GD079`, `GD080`, `GD092`, `GD093` (live execution check for `[Total Demand]`), `GD095` (false refusal), `P4_009`, `P4_010`.
- **Safety Confirmations:**
  - **Zero live Power BI MCP calls:** Confirmed (`mcpExecutionCount: 0`).
  - **Zero hardcoded production changes, prompt `v5` unchanged, proposed `v6` not activated, Golden Dataset v2 unchanged, Batch 1–4 reports preserved.**
- **Results JSON:** [batch5_generation_execution_results.json](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/evaluation/phase4/batch5_generation_execution_results.json).

Stopped after Batch 5. Waiting for your review before any live semantic execution or prompt `v6` evaluation.
