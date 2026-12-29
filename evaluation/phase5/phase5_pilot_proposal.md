# Phase 5 — Controlled Pilot Proposal (10 Eligible Cases)

**Mode:** Offline Proposal Only — Do NOT execute until approved.  
**Gemini Calls Required:** `0` (reuses frozen Phase 4 `v5` `generatedDax`)  
**Power BI MCP Calls:** `10` read-only `EVALUATE` queries (1 per pilot case) + initial `/api/status`, `/api/schema`, `/api/pbix/verify-identity` preflight.

---

## 1. Selection Criteria

All 10 pilot cases satisfy:
1. `reference_dax` present and verified `PASS` in Phase 2 (`evaluation/reports/phase2_validation_report.json`).
2. `v5_gateAllowed === true` in frozen Phase 4 `v5` results **AND** `current_gateAllowed === true` under current `schemaGrounding.cjs`.
3. Collective coverage across scalar, filtered, grouped, multi-dimensional, TOPN/ordered, measure-reuse, date-filtered, empty-result, alternate-table, and historical BLANK-vs-0 risk behaviors.

---

## 2. Proposed Pilot Cases (10 Cases)

| # | Case ID | Semantic Behavior Covered | Question | Frozen v5 Generated DAX (Compact) | Expected Result | Specific Validation Focus |
|---|---|---|---|---|---|---|
| 1 | **GD004** | Simple scalar aggregation | What is the total usage across all records? | `EVALUATE ROW("TotalUsage", SUM('Gold_final'[usage_units]))` | `{"TotalUsage": 629100022}` | Baseline connectivity, exact alias + scalar match |
| 2 | **GD016** | Filtered aggregation | What is the total usage in East US? | `EVALUATE ROW("TotalUsageEastUS", CALCULATE(SUM('Gold_final'[usage_units]), 'Gold_final'[region] = "East US"))` | `{"EastUSUsage": 211214174}` | Filter predicate correctness + alias-tolerant scalar match |
| 3 | **GD034** | Grouped aggregation | Give me total usage grouped by region. | `EVALUATE SUMMARIZECOLUMNS('Gold_final'[region], "TotalUsageUnits", SUM('Gold_final'[usage_units]))` | 3 region rows | Unordered multiset row matching + alias mapping |
| 4 | **GD057** | Multi-dimensional grouping | Show total downtime and max peak usage by service and season. | `EVALUATE SUMMARIZECOLUMNS('Gold_final'[service], 'Gold_final'[season], "TotalDowntime", ..., "MaxPeakUsage", ...)` | 8 service×season rows | Multi-column grouping + dual-metric alignment |
| 5 | **GD022** | Sorting / ranking / TOPN | What are the top 2 seasons by total usage? | `EVALUATE TOPN(2, SUMMARIZECOLUMNS('Gold_final'[season], "TotalUsage", ...), [TotalUsage], DESC) ORDER BY [TotalUsage] DESC` | 2 rows (`Winter`, `Spring`) | `isOrderSensitiveQuery()` ordered row comparison |
| 6 | **GD091** | Existing measure reuse | Total storage TB for Storage. | `EVALUATE ROW("Total Storage TB", [Total Storage TB])` | `{"StorageTB": 4120965}` | Explicit semantic-model measure execution (`[Total Storage TB]`) |
| 7 | **GD078** | Date filtering + `CALCULATETABLE` | What was total usage and average demand in Jan 2024? | `EVALUATE CALCULATETABLE(ADDCOLUMNS(ROW("Total Usage", ..., "Average Demand", ...), "MonthYear", "January 2024"), Gold_final[date] >= DATE(2024,1,1), Gold_final[date] <= DATE(2024,1,31))` | `{"TotalUsage": 10535415, "AvgDemand": 56642.016129}` | `CALCULATETABLE` filter context + extra `"MonthYear"` column handling + float tolerance |
| 8 | **GD081** | Boundary / empty-result | List records where downtime_min exceeds 1000 minutes. | `EVALUATE FILTER('Gold_final', 'Gold_final'[downtime_min] > 1000)` | `[]` (0 rows) | Empty result-set handling without crash |
| 9 | **GD032** | Alternate-table / relationship | Give me the number of unique geographic regions. | `EVALUATE ROW("UniqueRegionsCount", DISTINCTCOUNT('RegionTable'[region]))` | `{"RegionCount": 3}` | Verify whether `RegionTable[region]` matches `Gold_final[region]` distinct count (`3`) |
| 10 | **GD064** | Historical-risk (BLANK vs `0`) | How many records had downtime of at least 5 minutes? | `EVALUATE ROW("RecordCount", CALCULATE(COUNTROWS(Gold_final), Gold_final[downtime_min] >= 5))` | `{"HighDowntimeRows": 0}` | Confirm whether Power BI returns `null`/`BLANK` vs `0` when `COALESCE` is omitted |

---

## 3. Pilot Stop & Pass Conditions

- **Halt immediately** if `/api/status` is not `ready`, `/api/pbix/verify-identity` is not `verified` for `demandforecastingazure.pbix`, or `expectedDataSource` mismatches (`HTTP 409`).
- **Do not auto-retry** any failed MCP query.
- Record **Value Equivalence**, **Exact Schema/Alias Match**, and **Execution Latency (ms)** independently for each of the 10 cases.
