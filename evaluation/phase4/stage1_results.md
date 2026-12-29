# Phase 4 — Stage 1 Pilot Results

- **Model:** `gemini-3.5-flash-lite` (`promptVersion=v1`)
- **Connected Power BI Instance:** `PBIDesktop-demandforecastingazure-55163` (`localhost:55163`)
- **Timestamp (UTC):** `2026-12-27T17:27:21.750Z`
- **Gemini Requests Dispatched:** **5** (Budget: 0 -> 5 / 30)
- **Cache Hits:** **0**
- **HTTP 429 Occurred:** false | **Halted:** false

## Aggregate Metrics (Stage 1 Pilot Only — Not Full 78-Case Evaluation)
| Metric | Numerator | Denominator | Rate |
|---|---:|---:|---:|
| DAX generation success | 5 | 5 | 1 |
| Schema grounding accuracy | 5 | 5 | 1 |
| Execution success | 5 | 5 | 1 |
| Semantic result accuracy | 3 | 5 | 0.6 |
| Date-intelligence accuracy (`GD010`) | 0 | 1 | 0 |

## Individual Case Outcomes
| ID | Phase 4 Category | Runner Status | Outcome | Dispatched | Cached | Tokens | Actual vs Expected |
|---|---|---|---|---|---|---|---|
| GD001 | basic_dax_and_aggregation | EVALUATED_LIVE | **PASS** | true | false | 9502 | `{"Total Records":10962}` |
| GD004 | basic_dax_and_aggregation | EVALUATED_LIVE | **PASS** | true | false | 9472 | `{"Total Usage":629100022}` |
| GD006 | basic_dax_and_aggregation | EVALUATED_LIVE | **PASS** | true | false | 9507 | `{"AvgUsagePerRecord":57389.1645685094}` |
| GD008 | basic_dax_and_aggregation | EVALUATED_LIVE | **FAIL** | true | false | 9470 | `{"Total Downtime Minutes":5505}` |
| GD010 | date_intelligence | EVALUATED_LIVE | **FAIL** | true | false | 9510 | `{"MinDate":"2019-01-01T00:00:00","MaxDate":"2025-12-31T00:00:00"}` |
