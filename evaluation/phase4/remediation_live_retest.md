# Phase 4 — Remediation Live Retest Results (`GD008`, `P4_009`, `P4_010`)

- **Model:** `gemini-3.5-flash-lite` (`promptVersion=v5`)
- **Connected Model:** `PBIDesktop-demandforecastingazure-55163` (`localhost:55163`)
- **Timestamp (UTC):** `2026-12-27T19:52:01.150Z`
- **Gemini Requests Dispatched:** **3** (Budget: 24 -> 27 / 30)
- **Cache Hits:** **0** | **MCP Executions:** **1** | **HTTP 429:** false | **Halted:** false

## Aggregate Metrics (3-Case Retest)
| Metric | Numerator | Denominator | Rate |
|---|---:|---:|---:|
| DAX generation success | 3 | 3 | 1 |
| Object validity | 3 | 3 | 1 |
| Intent-to-schema grounding | 1 | 3 | 0.3333 |
| Execution success | 1 | 3 | 0.3333 |
| Semantic result accuracy | 0 | 1 | 0 |
| Date-intelligence accuracy (`P4_009`, `P4_010`) | 0 | 2 | 0 |

## Individual Case Outcomes
| ID | Category | Object Valid | Intent Grounded | Gate | Execution | Outcome | Tokens |
|---|---|---|---|---|---|---|---|
| GD008 | basic_dax_and_aggregation | true | invalid | blocked_intent_grounding | BLOCKED_BY_GATE | **FAIL** | 10574 |
| P4_009 | date_intelligence | true | invalid | blocked_intent_grounding | BLOCKED_BY_GATE | **FAIL** | 10716 |
| P4_010 | date_intelligence | true | valid | allowed | SUCCESS | **FAIL** | 10677 |
