# Phase 4 — Stage 2 Pilot Results (Filtering and Grouping)

- **Model:** `gemini-3.5-flash-lite` (`promptVersion=v4`)
- **Connected Model:** `PBIDesktop-demandforecastingazure-55163` (`localhost:55163`)
- **Timestamp (UTC):** `2026-12-27T19:06:37.365Z`
- **Gemini Requests Dispatched:** **5** (Budget: 9 -> 14 / 30)
- **Cache Hits:** **0** | **MCP Executions:** **5** | **HTTP 429:** false | **Halted:** false

## Aggregate Metrics (Stage 2 Only — Not Full 78-Case Evaluation)
| Metric | Numerator | Denominator | Rate |
|---|---:|---:|---:|
| DAX generation success | 5 | 5 | 1 |
| Schema grounding accuracy (Object Validity) | 5 | 5 | 1 |
| Intent-to-schema grounding accuracy | 5 | 5 | 1 |
| Execution success | 5 | 5 | 1 |
| Semantic result accuracy | 4 | 5 | 0.8 |

## Individual Case Outcomes
| ID | Original Category | Object Valid | Intent Grounded | Gate | Execution | Outcome | Tokens |
|---|---|---|---|---|---|---|---|
| GD011 | grouping_filtering | true | valid | allowed | SUCCESS | **PASS** | 9713 |
| GD016 | grouping_filtering | true | valid | allowed | SUCCESS | **PASS** | 9732 |
| GD053 | multi_dimensional_grouping | true | valid | allowed | SUCCESS | **PASS** | 9756 |
| GD062 | complex_filtering | true | valid | allowed | SUCCESS | **PASS** | 9842 |
| GD064 | complex_filtering | true | valid | allowed | SUCCESS | **FAIL** | 9739 |
