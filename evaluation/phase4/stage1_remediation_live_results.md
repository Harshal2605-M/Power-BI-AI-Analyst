# Phase 4 — Stage 1 Remediation Live Regression Results (`GD008` & `GD010`)

- **Model:** `gemini-3.5-flash-lite` (`promptVersion=v2`)
- **Connected Model:** `PBIDesktop-demandforecastingazure-55163` (`localhost:55163`)
- **Timestamp (UTC):** `2026-12-27T17:55:15.449Z`
- **Gemini Requests Dispatched:** **2** (Budget: 5 -> 7 / 30)
- **Cache Hits:** **0** | **HTTP 429:** false | **Halted:** false

## Case Outcomes
| ID | Category | Object Valid | Intent Grounded | Executed | Outcome | Actual Result | Expected Result |
|---|---|---|---|---|---|---|---|
| GD008 | basic_dax_and_aggregation | true | true | SUCCESS | **FAIL** | `{"Total Downtime Minutes":5505}` | `{"TotalDowntime":10975}` |
| GD010 | date_intelligence | true | true | SUCCESS | **PASS** | `{"Start Date":"2020-01-01T00:00:00","End Date":"2024-12-31T00:00:00"}` | `{"FirstDate":"2020-01-01","LastDate":"2024-12-31"}` |
