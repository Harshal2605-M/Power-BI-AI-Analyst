# Phase 4 — Stage 3 Pilot Results (Measure Reuse & Relationship-Aware DAX)

- **Model:** `gemini-3.5-flash-lite` (`promptVersion=v4`)
- **Connected Model:** `PBIDesktop-demandforecastingazure-55163` (`localhost:55163`)
- **Timestamp (UTC):** `2026-12-27T19:12:33.702Z`
- **Gemini Requests Dispatched:** **7** (Budget: 14 -> 21 / 30)
- **Cache Hits:** **0** | **MCP Executions:** **6** | **HTTP 429:** false | **Halted:** false

## Aggregate Metrics (Stage 3 Only)
| Metric | Numerator | Denominator | Rate |
|---|---:|---:|---:|
| DAX generation success | 6 | 7 | 0.8571 |
| Schema grounding accuracy (Object Validity) | 6 | 6 | 1 |
| Intent-to-schema grounding accuracy | 6 | 6 | 1 |
| Execution success | 6 | 6 | 1 |
| Semantic result accuracy | 6 | 6 | 1 |
| Measure reuse accuracy | 3 | 3 | 1 |
| Relationship accuracy | 4 | 4 | 1 |

## Individual Case Outcomes
| ID | Category | Measures Reused | Object Valid | Intent Grounded | Execution | Outcome | Tokens |
|---|---|---|---|---|---|---|---|
| P4_001 | existing_measure_reuse | Total Compute Usage | true | valid | SUCCESS | **PASS** | 9710 |
| P4_002 | existing_measure_reuse | Total Compute Usage, Total Storage TB | true | valid | SUCCESS | **PASS** | 9728 |
| P4_003 | existing_measure_reuse | Storage %, Economic Impact Score | true | valid | SUCCESS | **PASS** | 9714 |
| P4_004 | relationship_aware_dax | — | true | valid | SUCCESS | **PASS** | 9730 |
| P4_005 | relationship_aware_dax | — | true | valid | SUCCESS | **PASS** | 9757 |
| P4_006 | relationship_aware_dax | — | true | valid | SUCCESS | **PASS** | 9759 |
| P4_007 | relationship_aware_dax | — | false | undefined | BLOCKED_BY_GATE | **FAIL** | 9774 |
