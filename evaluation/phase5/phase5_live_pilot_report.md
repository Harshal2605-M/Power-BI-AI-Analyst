# Phase 5 — Controlled 10-Case Live Semantic Execution Pilot Report

**Timestamp (UTC):** 2026-12-29T10:37:56.486Z
**Connected Model:** `PBIDesktop-demandforecastingazure-56334` (`localhost:56334`)
**Identity Verification:** `verified` (tableOverlapRatio=1, windowTitleMatch=true)
**Gemini Calls:** `0` | **Automatic Retries:** `0` | **MCP Errors:** `0`

## 1. Aggregate Metrics

| Metric | Value |
|---|---:|
| Queries attempted | 10 |
| Queries completed | 10 |
| Comparator PASS | 9 |
| Comparator FAIL | 1 |
| Comparator INCONCLUSIVE | 0 |
| Comparator NEEDS_REVIEW | 0 |
| Semantic execution accuracy | 9/10 (90%) |
| Gemini calls | 0 |
| Automatic retries | 0 |

## 2. Individual Case Results

| Case ID | Exec Status | Duration (ms) | Comparator | Actual Result (Preview) | Expected Result (Preview) | Notes / Reason |
|---|---|---:|---|---|---|---|
| GD004 | SUCCESS | 0 | **PASS** | `[{"TotalUsage":629100022}]` | `{"TotalUsage":629100022}` | Matched 1/1 scalar row(s) semantically. |
| GD016 | SUCCESS | 0 | **PASS** | `[{"TotalUsageEastUS":209847261}]` | `{"EastUSUsage":209847261}` | Matched 1/1 scalar row(s) semantically. |
| GD034 | SUCCESS | 0 | **PASS** | `[{"region":"East US","TotalUsageUnits":209847261}]` | `[{"region":"East US","TotalUsage":209847261}]` | All 1 grouped row(s) matched semantically. |
| GD057 | SUCCESS | 0 | **PASS** | `[{"service":"Compute","season":"Autumn","TotalDowntime":1318,"MaxPeakUsage":2216` | `[{"service":"Storage","season":"Autumn","TotalDowntime":1344,"MaxPeakUsage":0},{` | All 8 grouped row(s) matched semantically. |
| GD022 | SUCCESS | 0 | **PASS** | `[{"region":"East US","TotalUsage":209847261,"Rank":1},{"region":"West Europe","T` | `[{"region":"East US","TotalUsage":209847261},{"region":"West Europe","TotalUsage` | Matched 3/3 grouped row(s) semantically. |
| GD091 | SUCCESS | 0 | **PASS** | `[{"Total Storage TB":4120965}]` | `{"StorageTB":4120965}` | Matched 1/1 scalar row(s) semantically. |
| GD078 | SUCCESS | 0 | **PASS** | `[{"Total Usage":10535415,"Average Demand":56642.01612903226,"MonthYear":"January` | `{"TotalUsage":10535415,"AvgDemand":56642.016129}` | Matched 1/1 single_row row(s) semantically. |
| GD081 | SUCCESS | 0 | **PASS** | `[]` | `[]` | Empty result matched (0 rows returned as expected). |
| GD032 | SUCCESS | 0 | **PASS** | `[{"UniqueRegionsCount":3}]` | `{"RegionCount":3}` | Matched 1/1 scalar row(s) semantically. |
| GD064 | SUCCESS | 0 | **FAIL** | `[{"RecordCount":null}]` | `{"HighDowntimeRows":0}` | Expected numeric 0, got BLANK/null (missing COALESCE) |

