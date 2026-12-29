# Phase 3 — Step 1: Power BI Model Discovery & Capability Assessment

## A. Connection Information
- **Connected Instance:** `PBIDesktop-demandforecastingazure-51365`
- **Data Source:** `localhost:51365`
- **Readiness Status:** `ready`
- **Execution Mode:** `live`
- **Timestamp (UTC):** `2026-12-22T17:34:29.438Z`
- **MCP Tools Used by Backend:** `connection_operations`, `table_operations`, `column_operations`, `measure_operations`, `relationship_operations`, `dax_query_operations`

## B. Table and Column Inventory
- **Total Tables:** 23 (14 user tables + 9 internal auto-date tables)

| Table Name | Columns | Hidden | Date Table | Type |
|---|---:|---|---|---|
| `Gold_final` | 22 | false | false | User Table |
| `storage_model_comparison` | 4 | false | false | User Table |
| `storage_12m_forecast` | 5 | false | false | User Table |
| `compute_forecast_single` | 7 | false | false | User Table |
| `model_comparison_all_models` | 7 | false | false | User Table |
| `model_comparison_rf_xgb` | 10 | false | false | User Table |
| `ModelList` | 1 | false | false | User Table |
| `DateTable` | 1 | false | false | User Table |
| `Storage_Gold` | 22 | false | false | User Table |
| `YearMonth` | 1 | false | false | User Table |
| `RegionTable` | 1 | false | false | User Table |
| `Storage_Actual_2024` | 22 | false | false | User Table |
| `Storage_Combined` | 4 | false | false | User Table |
| `Storage_Forecast_Raw` | 3 | false | false | User Table |

## C. Measure Inventory
- **Actual Explicit Measures in Model (`INFO.MEASURES()`):** 73
- **Measures Returned by App `/api/schema`:** 0

| Measure | Table | Format | Hidden | Expression (Preview) |
|---|---|---|---|---|
| `[Total Compute Usage]` | `Gold_final` | 0 | false | `CALCULATE( SUM(Gold_final[usage_units]), Gold_final[service] = "Compute" )` |
| `[Total Compute Peak Usage]` | `Gold_final` | 0 | false | `CALCULATE( SUM(Gold_final[peak_usage_units]), Gold_final[service] = "Compute" )` |
| `[Total Compute VM]` | `Gold_final` | 0 | false | `CALCULATE( SUM(Gold_final[vm_count]), Gold_final[service] = "Compute" )` |
| `[Compute Demand Actual]` | `Gold_final` | 0 | false | `CALCULATE( SUM(Gold_final[demand_actual]), Gold_final[service] = "Compute" )` |
| `[Total Storage TB]` | `Gold_final` | 0 | false | `CALCULATE( SUM(Gold_final[storage_tb]), Gold_final[service] = "Storage" )` |
| `[Total Storage Downtime]` | `Gold_final` | 0 | false | `CALCULATE( SUM(Gold_final[downtime_min]), Gold_final[service] = "Storage" )` |
| `[Avg Cloud Demand Index]` | `Gold_final` | - | false | `AVERAGE(Gold_final[cloud_demand_index])` |
| `[Region Demand Growth %]` | `Gold_final` | - | false | `AVERAGE(Gold_final[week_over_week_growth])` |
| `[Latest Demand]` | `Gold_final` | 0 | false | `CALCULATE( SUM(Gold_final[demand_actual]), Gold_final[date] = MAX(Gold_final[dat` |
| `[Growth Label]` | `Gold_final` | - | false | `VAR Growth = [Region Demand Growth %] -- your existing measure RETURN IF ( Growt` |
| `[Economic Impact Score]` | `Gold_final` | - | false | `VAR Econ = AVERAGE(Gold_final[econ_index]) VAR GDP = AVERAGE(Gold_final[gdp_grow` |
| `[Economic Impact Target]` | `Gold_final` | 0 | false | `100` |
| `[Top Compute Region]` | `Gold_final` | - | false | `VAR SummaryTable = ADDCOLUMNS( SUMMARIZE(Gold_final, Gold_final[region]), "Total` |
| `[Regional Peak Usage]` | `Gold_final` | 0 | false | `CALCULATE( SUM(Gold_final[peak_usage_units]), Gold_final[service] = "Compute" )` |
| `[Top Storage Region]` | `Gold_final` | - | false | `VAR SummaryTable = ADDCOLUMNS( SUMMARIZE(Gold_final, Gold_final[region]), "Total` |
| `[Top Demand Region]` | `Gold_final` | - | false | `VAR SummaryTable = ADDCOLUMNS( SUMMARIZE(Gold_final, Gold_final[region]), "Total` |
| `[Top Peak Usage Region]` | `Gold_final` | - | false | `VAR SummaryTable = ADDCOLUMNS( SUMMARIZE(Gold_final, Gold_final[region]), "Total` |
| `[Top Cloud Demand Region]` | `Gold_final` | - | false | `VAR SummaryTable = ADDCOLUMNS( SUMMARIZE(Gold_final, Gold_final[region]), "AvgCl` |
| `[Top Cloud Demand Value]` | `Gold_final` | - | false | `VAR SummaryTable = ADDCOLUMNS( SUMMARIZE(Gold_final, Gold_final[region]), "AvgCl` |
| `[Usage Storage Combined Value]` | `Gold_final` | 0 | false | `IF ( SELECTEDVALUE(Gold_final[service]) = "Compute", SUM(Gold_final[usage_units]` |
| `[Compute Usage]` | `Gold_final` | 0 | false | `CALCULATE( SUM(Gold_final[usage_units]), Gold_final[service] = "Compute" )` |
| `[Storage Capacity (TB)]` | `Gold_final` | 0 | false | `CALCULATE( SUM(Gold_final[storage_tb]), Gold_final[service] = "Storage" )` |
| `[Compute Usage 2]` | `Gold_final` | 0 | false | `CALCULATE( SUM(Gold_final[usage_units]), Gold_final[service] = "Compute" )` |
| `[Storage TB]` | `Gold_final` | 0 | false | `CALCULATE( SUM(Gold_final[storage_tb]), Gold_final[service] = "Storage" )` |
| `[Total Compute Storage]` | `Gold_final` | 0 | false | `[Compute Usage 2] + [Storage TB]` |
| `[Storage %]` | `Gold_final` | - | false | `DIVIDE([Storage TB], [Total Compute Storage])` |
| `[Compute Scaled]` | `Gold_final` | - | false | `VAR MaxCompute = CALCULATE(MAX(Gold_final[usage_units]), ALL(Gold_final)) RETURN` |
| `[Storage Scaled]` | `Gold_final` | - | false | `VAR MaxStorage = CALCULATE(MAX(Gold_final[storage_tb]), ALL(Gold_final)) RETURN ` |
| `[Combined Normalized Total]` | `Gold_final` | - | false | `[Compute Scaled] + [Storage Scaled]` |
| `[Compute1 %]` | `Gold_final` | - | false | `DIVIDE([Compute Scaled], [Combined Normalized Total])` |
| ... | *(43 more measures in JSON)* | | | |

## D. Relationship Inventory (User Relationships)
- **Total Relationships:** 12 (4 user + 8 internal auto-date)

| From | To | Cardinality | Active | Cross-Filter |
|---|---|---|---|---|
| `Storage_Gold[Date]` | `DateTable[Date]` | Many-to-One | true | Single |
| `Storage_Gold[region]` | `RegionTable[region]` | Many-to-One | true | Single |
| `storage_12m_forecast[region]` | `RegionTable[region]` | Many-to-One | true | Single |
| `Gold_final[region]` | `compute_forecast_single[region]` | Many-to-Many | true | Both |

## E. Date Intelligence Readiness
- **Dedicated `DateTable` Present:** Yes
- **Marked as Date Table (`DataCategory=Time`):** No

| Column | MinDate | MaxDate | DistinctDates | CalendarSpan | Gaps | Rows |
|---|---|---|---:|---:|---:|---:|
| `Gold_final.date` | 2020-01-01 | 2024-12-31 | 1827 | 1827 | 0 | 10962 |
| `DateTable.Date` | 2019-01-01 | 2025-12-31 | 2557 | 2557 | 0 | 2557 |
| `Storage_Gold.date` | 2020-01-01 | 2024-12-31 | 1827 | 1827 | 0 | 5481 |
| `Storage_Actual_2024.date` | 2024-01-01 | 2024-12-31 | 366 | 366 | 0 | 1098 |

## F. Filter Propagation Analysis
- **Disconnected User Tables (8):** `storage_model_comparison`, `model_comparison_all_models`, `model_comparison_rf_xgb`, `ModelList`, `YearMonth`, `Storage_Actual_2024`, `Storage_Combined`, `Storage_Forecast_Raw`

## G. Application Capability Assessment
- **Retrieves Explicit Measures via MCP:** false (server.cjs fetchFullSchema() calls measure_operations with tableName="All Measures" then without tableName, returning 0 measures even though INFO.MEASURES() exposes 73 explicit measures.)
- **Retrieves Relationships:** true
- **Includes Relationships in Gemini Prompt:** true
- **Related Tables Understanding:** Partial (fromTable/fromColumn/toTable/toColumn/isActive included in prompt, but cardinality and cross-filter direction are omitted).
- **Time-Intelligence Readiness:** Partial (no date-table marking metadata retrieved; 0 measures currently reach schemaGrounding/Gemini due to measure_operations gap).

## H. Phase 3 Testability Matrix

| Capability | Status | Evidence |
|---|---|---|
| Explicit Measures (DAX execution via reference DAX) | **READY** | 73 explicit measures verified via INFO.MEASURES() across model tables. |
| Explicit Measures (via /api/schema & /api/ask) | **NOT EXPOSED** | server.cjs fetchFullSchema() currently returns 0 measures from measure_operations; must be fixed before testing /api/ask with explicit measures. |
| Relationships & Cross-Table Filtering | **LIMITED** | 4 user relationships exist (e.g. Storage_Gold -> DateTable, Storage_Gold -> RegionTable, Storage_Gold -> YearMonth), while 8 user tables (including Gold_final) are disconnected. |
| Date Intelligence & Time-Intelligence Functions | **LIMITED** | DateTable exists and connects to Storage_Gold[date], but DateTable is not marked as a Date Table (DataCategory=null) and Gold_final is not connected to DateTable. |

## I. Recommended Next Steps
1. Fix `fetchFullSchema()` in `server.cjs` to retrieve all 73 explicit measures (e.g., via per-table `measure_operations` or `INFO.MEASURES()` fallback).
2. Include relationship cardinality and cross-filter direction in `generateDaxWithGPT()` prompt.
3. Design Phase 3 Golden Dataset cases around the actual connected tables (`Storage_Gold` <-> `DateTable`, `RegionTable`, `YearMonth`) and the 73 verified explicit measures.
