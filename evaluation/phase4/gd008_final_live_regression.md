# Phase 4 — GD008 Final Live Regression (`promptVersion=v3`)

- **Model:** `gemini-3.5-flash-lite` (`promptVersion=v3`)
- **Connected Model:** `PBIDesktop-demandforecastingazure-55163` (`localhost:55163`)
- **Timestamp (UTC):** `2026-12-27T18:04:44.613Z`
- **Gemini Requests Dispatched:** **1** (Budget: 7 -> 8 / 30)
- **Cache Hits:** 0 | **Halted:** false
- **Token Usage:** {"promptTokens":9592,"completionTokens":139,"totalTokens":9731}

## Validation Outcome
- **Outcome:** **FAIL**
- **Object Validity:** `true`
- **Intent-to-Schema Grounding:** `invalid` (`valid=false`, `uncertain=false`)
- **Execution Status:** `SUCCESS`
- **Actual Result:** `[{"Total Downtime Minutes":5505}]`
- **Expected Result:** `{"TotalDowntime":10975}`

## Generated DAX
```dax
EVALUATE
ROW(
    "Total Downtime Minutes", CALCULATE(
        SUM(Gold_final[downtime_min]),
        Gold_final[service] = "Storage"
    )
)
```
