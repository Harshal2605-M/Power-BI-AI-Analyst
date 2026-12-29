# Phase 4 — Stage 4 Pilot Results (Date Intelligence)

- **Model:** `gemini-3.5-flash-lite` (`promptVersion=v4`)
- **Connected Model:** `PBIDesktop-demandforecastingazure-55163` (`localhost:55163`)
- **Timestamp (UTC):** `2026-12-27T19:24:01.204Z`
- **Gemini Requests Dispatched:** **3** (Budget: 21 -> 24 / 30)
- **Cache Hits:** **0** | **MCP Executions:** **1** | **HTTP 429:** false | **Halted:** false

## Aggregate Metrics (Stage 4 Only)
| Metric | Numerator | Denominator | Rate |
|---|---:|---:|---:|
| DAX generation success | 3 | 3 | 1 |
| Schema grounding accuracy (Object Validity) | 3 | 3 | 1 |
| Intent-to-schema grounding accuracy | 1 | 3 | 0.3333 |
| Execution success | 1 | 3 | 0.3333 |
| Semantic result accuracy | 1 | 1 | 1 |
| Date-intelligence accuracy | 1 | 3 | 0.3333 |

## Individual Case Outcomes
| ID | DateTable Used | Expected Fn Used | Object Valid | Intent Grounded | Execution | Outcome | Tokens |
|---|---|---|---|---|---|---|---|
| P4_008 | true | true | true | valid | SUCCESS | **PASS** | 9809 |
| P4_009 | true | true | true | invalid | BLOCKED_BY_GATE | **FAIL** | 9871 |
| P4_010 | true | true | true | invalid | BLOCKED_BY_GATE | **FAIL** | 9801 |
