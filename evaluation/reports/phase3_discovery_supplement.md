# Phase 3 — Step 1 Supplementary Evidence Audit

- **Connected Instance:** `PBIDesktop-demandforecastingazure-51365` (`localhost:51365`)
- **Audit Timestamp (UTC):** `2026-12-22T17:42:35.089Z`

## 1. Complete Measure Inventory (All 73 Explicit Measures)
- **Total Explicit Measures:** 73
- **Retrieval Method:** `EVALUATE INFO.MEASURES() + EVALUATE INFO.TABLES() via live MCP dax_query_operations`
- **Counts by Home Table:** `Gold_final`: 47, `storage_12m_forecast`: 7, `compute_forecast_single`: 10, `model_comparison_all_models`: 7, `model_comparison_rf_xgb`: 1, `DateTable`: 1

| # | Measure Name | Home Table | Format | Hidden | Description | DAX Expression |
|---:|---|---|---|---|---|---|
| 1 | `[Total Compute Usage]` | `Gold_final` | 0 | false | null | `CALCULATE( SUM(Gold_final[usage_units]), Gold_final[service] = "Compute" )` |
| 2 | `[Total Compute Peak Usage]` | `Gold_final` | 0 | false | null | `CALCULATE( SUM(Gold_final[peak_usage_units]), Gold_final[service] = "Compute" )` |
| 3 | `[Total Compute VM]` | `Gold_final` | 0 | false | null | `CALCULATE( SUM(Gold_final[vm_count]), Gold_final[service] = "Compute" )` |
| 4 | `[Compute Demand Actual]` | `Gold_final` | 0 | false | null | `CALCULATE( SUM(Gold_final[demand_actual]), Gold_final[service] = "Compute" )` |
| 5 | `[Total Storage TB]` | `Gold_final` | 0 | false | null | `CALCULATE( SUM(Gold_final[storage_tb]), Gold_final[service] = "Storage" )` |
| 6 | `[Total Storage Downtime]` | `Gold_final` | 0 | false | null | `CALCULATE( SUM(Gold_final[downtime_min]), Gold_final[service] = "Storage" )` |
| 7 | `[Avg Cloud Demand Index]` | `Gold_final` | null | false | null | `AVERAGE(Gold_final[cloud_demand_index])` |
| 8 | `[Region Demand Growth %]` | `Gold_final` | null | false | null | `AVERAGE(Gold_final[week_over_week_growth])` |
| 9 | `[Latest Demand]` | `Gold_final` | 0 | false | null | `CALCULATE( SUM(Gold_final[demand_actual]), Gold_final[date] = MAX(Gold_final[date]) )` |
| 10 | `[Growth Label]` | `Gold_final` | null | false | null | `VAR Growth = [Region Demand Growth %] -- your existing measure RETURN IF ( Growth >= 0, "▲ " & FORMAT(Growth, "0.0") & "%", "▼ " & FORMAT(ABS(Growth), "0.0") & "%" )` |
| 11 | `[Economic Impact Score]` | `Gold_final` | null | false | null | `VAR Econ = AVERAGE(Gold_final[econ_index]) VAR GDP = AVERAGE(Gold_final[gdp_growth]) * 10 VAR Inflation = (100 - AVERAGE(Gold_final[inflation])) * 2 VAR Competitor = AVERAGE(Gold_final[competitor_price_index]) RETURN ROUND( (Econ + GDP + Inflation + Competitor) / 4, 1)` |
| 12 | `[Economic Impact Target]` | `Gold_final` | 0 | false | null | `100` |
| 13 | `[Top Compute Region]` | `Gold_final` | null | false | null | `VAR SummaryTable = ADDCOLUMNS( SUMMARIZE(Gold_final, Gold_final[region]), "TotalUsage", CALCULATE(SUM(Gold_final[usage_units]), Gold_final[service] = "Compute") ) VAR TopRow = TOPN(1, SummaryTable, [TotalUsage], DESC) RETURN CONCATENATEX(TopRow, Gold_final[region], ", ")` |
| 14 | `[Regional Peak Usage]` | `Gold_final` | 0 | false | null | `CALCULATE( SUM(Gold_final[peak_usage_units]), Gold_final[service] = "Compute" )` |
| 15 | `[Top Storage Region]` | `Gold_final` | null | false | null | `VAR SummaryTable = ADDCOLUMNS( SUMMARIZE(Gold_final, Gold_final[region]), "TotalStorageTB", CALCULATE( SUM(Gold_final[storage_tb]), Gold_final[service] = "Storage" ) ) VAR TopRow = TOPN(1, SummaryTable, [TotalStorageTB], DESC) RETURN CONCATENATEX(TopRow, Gold_final[region], ", ")` |
| 16 | `[Top Demand Region]` | `Gold_final` | null | false | null | `VAR SummaryTable = ADDCOLUMNS( SUMMARIZE(Gold_final, Gold_final[region]), "TotalDemand", SUM(Gold_final[demand_actual]) ) VAR TopRow = TOPN(1, SummaryTable, [TotalDemand], DESC) RETURN CONCATENATEX(TopRow, Gold_final[region], ", ")` |
| 17 | `[Top Peak Usage Region]` | `Gold_final` | null | false | null | `VAR SummaryTable = ADDCOLUMNS( SUMMARIZE(Gold_final, Gold_final[region]), "TotalPeakUsage", CALCULATE( SUM(Gold_final[peak_usage_units]), Gold_final[service] = "Compute" ) ) VAR TopRow = TOPN(1, SummaryTable, [TotalPeakUsage], DESC) RETURN CONCATENATEX(TopRow, Gold_final[region], ", ")` |
| 18 | `[Top Cloud Demand Region]` | `Gold_final` | null | false | null | `VAR SummaryTable = ADDCOLUMNS( SUMMARIZE(Gold_final, Gold_final[region]), "AvgCloudDemand", AVERAGE(Gold_final[cloud_demand_index]) ) VAR TopRow = TOPN(1, SummaryTable, [AvgCloudDemand], DESC) RETURN CONCATENATEX(TopRow, Gold_final[region], ", ")` |
| 19 | `[Top Cloud Demand Value]` | `Gold_final` | null | false | null | `VAR SummaryTable = ADDCOLUMNS( SUMMARIZE(Gold_final, Gold_final[region]), "AvgCloudDemand", AVERAGE(Gold_final[cloud_demand_index]) ) VAR TopRow = TOPN(1, SummaryTable, [AvgCloudDemand], DESC) RETURN MAXX(TopRow, [AvgCloudDemand])` |
| 20 | `[Usage Storage Combined Value]` | `Gold_final` | 0 | false | null | `IF ( SELECTEDVALUE(Gold_final[service]) = "Compute", SUM(Gold_final[usage_units]), SUM(Gold_final[storage_tb]) )` |
| 21 | `[Compute Usage]` | `Gold_final` | 0 | false | null | `CALCULATE( SUM(Gold_final[usage_units]), Gold_final[service] = "Compute" )` |
| 22 | `[Storage Capacity (TB)]` | `Gold_final` | 0 | false | null | `CALCULATE( SUM(Gold_final[storage_tb]), Gold_final[service] = "Storage" )` |
| 23 | `[Compute Usage 2]` | `Gold_final` | 0 | false | null | `CALCULATE( SUM(Gold_final[usage_units]), Gold_final[service] = "Compute" )` |
| 24 | `[Storage TB]` | `Gold_final` | 0 | false | null | `CALCULATE( SUM(Gold_final[storage_tb]), Gold_final[service] = "Storage" )` |
| 25 | `[Total Compute Storage]` | `Gold_final` | 0 | false | null | `[Compute Usage 2] + [Storage TB]` |
| 26 | `[Storage %]` | `Gold_final` | null | false | null | `DIVIDE([Storage TB], [Total Compute Storage])` |
| 27 | `[Compute Scaled]` | `Gold_final` | null | false | null | `VAR MaxCompute = CALCULATE(MAX(Gold_final[usage_units]), ALL(Gold_final)) RETURN DIVIDE(SUM(Gold_final[usage_units]), MaxCompute)` |
| 28 | `[Storage Scaled]` | `Gold_final` | null | false | null | `VAR MaxStorage = CALCULATE(MAX(Gold_final[storage_tb]), ALL(Gold_final)) RETURN DIVIDE(SUM(Gold_final[storage_tb]), MaxStorage)` |
| 29 | `[Combined Normalized Total]` | `Gold_final` | null | false | null | `[Compute Scaled] + [Storage Scaled]` |
| 30 | `[Compute1 %]` | `Gold_final` | null | false | null | `DIVIDE([Compute Scaled], [Combined Normalized Total])` |
| 31 | `[Storage1 %]` | `Gold_final` | null | false | null | `DIVIDE([Storage Scaled], [Combined Normalized Total])` |
| 32 | `[Compute Usage by Region]` | `Gold_final` | 0 | false | null | `CALCULATE( SUM(Gold_final[usage_units]), Gold_final[service] = "Compute" )` |
| 33 | `[Storage TB by Region]` | `Gold_final` | 0 | false | null | `CALCULATE( SUM(Gold_final[storage_tb]), Gold_final[service] = "Storage" )` |
| 34 | `[Regional Growth %]` | `Gold_final` | null | false | null | `CALCULATE( AVERAGE(Gold_final[week_over_week_growth]) )` |
| 35 | `[Region Performance Score]` | `Gold_final` | null | false | null | `([Compute Usage by Region] * 0.5) + ([Storage TB by Region] * 0.3) + ([Regional Growth %] * 0.2)` |
| 36 | `[Region Performance Target]` | `Gold_final` | 0 | false | null | `100` |
| 37 | `[Compute Score]` | `Gold_final` | null | false | null | `DIVIDE([Compute Usage by Region], CALCULATE(MAX(Gold_final[usage_units]), ALL(Gold_final))) * 100` |
| 38 | `[Storage Score]` | `Gold_final` | null | false | null | `DIVIDE([Storage TB by Region], CALCULATE(MAX(Gold_final[storage_tb]), ALL(Gold_final))) * 100` |
| 39 | `[Growth Score]` | `Gold_final` | null | false | null | `AVERAGE(Gold_final[week_over_week_growth])` |
| 40 | `[Measure]` | `Gold_final` | null | false | null | `` |
| 41 | `[Region Performance Score2]` | `Gold_final` | null | false | null | `[Compute Score] * 0.5 + [Storage Score] * 0.3 + [Growth Score] * 0.2` |
| 42 | `[Total Demand]` | `Gold_final` | 0 | false | null | `SUM(Gold_final[demand_actual])` |
| 43 | `[Avg Cloud Index]` | `Gold_final` | null | false | null | `AVERAGE(Gold_final[cloud_demand_index])` |
| 44 | `[Demand Score]` | `Gold_final` | null | false | null | `DIVIDE( [Total Demand], CALCULATE( MAXX(ALL(Gold_final[region]), [Total Demand]) ) ) * 100` |
| 45 | `[Actual Last Month Usage]` | `Gold_final` | 0 | false | null | `CALCULATE( SUM(Gold_final[usage_units]), FILTER( Gold_final, Gold_final[service] = "Compute" && Gold_final[date] = [Last Actual Month (Per Region)] ) )` |
| 46 | `[Last Actual Month (Per Region)]` | `Gold_final` | General Date | false | null | `CALCULATE( MAX(Gold_final[date]), Gold_final[service] = "Compute", ALLEXCEPT(Gold_final, Gold_final[region]) )` |
| 47 | `[Actual_Compute_Month]` | `Gold_final` | 0 | false | null | `CALCULATE( SUM(Gold_final[usage_units]), Gold_final[service] = "Compute" )` |
| 48 | `[MoM_Change]` | `storage_12m_forecast` | null | false | null | `VAR PrevMonth = CALCULATE( SUM(storage_12m_forecast[forecast_storage_tb]), DATEADD(storage_12m_forecast[forecast_month], -1, MONTH) ) RETURN SUM(storage_12m_forecast[forecast_storage_tb]) - PrevMonth` |
| 49 | `[Total Forecast 2025]` | `storage_12m_forecast` | null | false | null | `CALCULATE( SUM(storage_12m_forecast[forecast_storage_tb])*12, YEAR(storage_12m_forecast[forecast_month]) = 2025 )` |
| 50 | `[AVG Forecast Jan 2025]` | `storage_12m_forecast` | null | false | null | `CALCULATE( SUM(storage_12m_forecast[forecast_storage_tb]), storage_12m_forecast[forecast_month] = DATE(2025,1,1) )` |
| 51 | `[Avg Peak Month Forecast]` | `storage_12m_forecast` | null | false | null | `MAXX( storage_12m_forecast, storage_12m_forecast[forecast_storage_tb] )` |
| 52 | `[Peak_Month]` | `storage_12m_forecast` | General Date | false | null | `CALCULATE( SELECTEDVALUE(storage_12m_forecast[forecast_month]), FILTER( storage_12m_forecast, storage_12m_forecast[forecast_storage_tb] = [Avg Peak Month Forecast] ) )` |
| 53 | `[Cumulative_Forecast]` | `storage_12m_forecast` | null | false | null | `CALCULATE( SUM(storage_12m_forecast[forecast_storage_tb]), FILTER( ALLSELECTED(storage_12m_forecast), storage_12m_forecast[forecast_month] <= MAX(storage_12m_forecast[forecast_month]) ) )` |
| 54 | `[forecast_storage_tb_raw]` | `storage_12m_forecast` | null | false | null | `storage_12m_forecast[forecast_storage_tb]` |
| 55 | `[Next Month Compute Forecast]` | `compute_forecast_single` | null | false | null | `VAR MaxDate = CALCULATE(MAX('compute_forecast_single'[date])) RETURN CALCULATE( SUM('compute_forecast_single'[forecast_demand_actual]), 'compute_forecast_single'[date] = MaxDate )` |
| 56 | `[Forecast_Compute_Month]` | `compute_forecast_single` | null | false | null | `SUM( compute_forecast_single[forecast_demand_actual] )` |
| 57 | `[Compute_MAPE_Month]` | `compute_forecast_single` | null | false | null | `DIVIDE( ABS([Actual_Compute_Month] - [Forecast_Compute_Month]), [Actual_Compute_Month] ) * 100` |
| 58 | `[Total Compute Forecast Jan 2025]` | `compute_forecast_single` | null | false | null | `SUM(compute_forecast_single[forecast_demand_actual])` |
| 59 | `[Avg_Daily_Compute_Forecast]` | `compute_forecast_single` | null | false | null | `AVERAGE(compute_forecast_single[forecast_demand_actual])` |
| 60 | `[Peak Compute Forecast in Jan 2025]` | `compute_forecast_single` | null | false | null | `MAX(compute_forecast_single[forecast_demand_actual])` |
| 61 | `[Weekly_Compute_Forecast]` | `compute_forecast_single` | null | false | null | `CALCULATE( SUM(compute_forecast_single[forecast_demand_actual]), ALLEXCEPT(compute_forecast_single, compute_forecast_single[WeekStart]) )` |
| 62 | `[WoW_Change]` | `compute_forecast_single` | null | false | null | `VAR PrevWeek = CALCULATE( [Weekly_Compute_Forecast], DATEADD(compute_forecast_single[date], -7, DAY) ) RETURN [Weekly_Compute_Forecast] - PrevWeek` |
| 63 | `[WoW_Change_Percent]` | `compute_forecast_single` | null | false | null | `DIVIDE([WoW_Change], CALCULATE([Weekly_Compute_Forecast], DATEADD(compute_forecast_single[date], -7, DAY)))` |
| 64 | `[Total_Compute_Forecast_All]` | `compute_forecast_single` | null | false | null | `SUM(compute_forecast_single[forecast_demand_actual])` |
| 65 | `[ARIMA MAPE]` | `model_comparison_all_models` | null | false | null | `AVERAGE('model_comparison_all_models'[ARIMA])` |
| 66 | `[SARIMAX MAPE]` | `model_comparison_all_models` | null | false | null | `AVERAGE('model_comparison_all_models'[SARIMAX])` |
| 67 | `[Holt MAPE]` | `model_comparison_all_models` | null | false | null | `AVERAGE('model_comparison_all_models'[Holt_Winters])` |
| 68 | `[RF MAPE]` | `model_comparison_all_models` | null | false | null | `AVERAGE('model_comparison_all_models'[Random_Forest])` |
| 69 | `[XGB MAPE]` | `model_comparison_all_models` | null | false | null | `AVERAGE('model_comparison_all_models'[XGBoost])` |
| 70 | `[Best Compute Model]` | `model_comparison_all_models` | null | false | null | `VAR M1 = [ARIMA MAPE] VAR M2 = [SARIMAX MAPE] VAR M3 = [Holt MAPE] VAR M4 = [RF MAPE] VAR M5 = [XGB MAPE] VAR ModelTable = UNION( ROW("Model","ARIMA","MAPE",M1), ROW("Model","SARIMAX","MAPE",M2), ROW("Model","Holt_Winters","MAPE",M3), ROW("Model","Random Forest","MAPE",M4), ROW("Model","XGBoost","MAPE",M5) ) VAR BestRow = TOPN( 1, ModelTable, [MAPE], ASC ) RETURN MAXX(BestRow, [Model])` |
| 71 | `[Selected Model MAPE]` | `model_comparison_all_models` | null | false | null | `SWITCH( SELECTEDVALUE(ModelList[Model]), "ARIMA", [ARIMA MAPE], "SARIMAX", [SARIMAX MAPE], "Holt-Winters", [Holt MAPE], "Random Forest", [RF MAPE], "XGBoost", [XGB MAPE] )` |
| 72 | `[Best ML Model]` | `model_comparison_rf_xgb` | null | false | null | `VAR RF = CALCULATE( AVERAGE('model_comparison_rf_xgb'[RF_MAPE]) ) VAR XGB = CALCULATE( AVERAGE('model_comparison_rf_xgb'[XGB_MAPE]) ) RETURN IF(RF < XGB, "Random Forest", "XGBoost")` |
| 73 | `[Total_Compute_Forecast]` | `DateTable` | null | false | null | `SUM(compute_forecast_single[forecast_demand_actual])` |

## 2. Complete Relationship Inventory (4 User Relationships & 8 Disconnected Tables)

| From Table & Column | To Table & Column | Cardinality | Active | Cross-Filter Direction | Security Filtering |
|---|---|---|---|---|---|
| `Storage_Gold[Date]` | `DateTable[Date]` | Many-to-One | true | Single | OneDirection |
| `Storage_Gold[region]` | `RegionTable[region]` | Many-to-One | true | Single | OneDirection |
| `storage_12m_forecast[region]` | `RegionTable[region]` | Many-to-One | true | Single | OneDirection |
| `Gold_final[region]` | `compute_forecast_single[region]` | Many-to-Many | true | Both | OneDirection |

**Disconnected User Tables (8):** `storage_model_comparison`, `model_comparison_all_models`, `model_comparison_rf_xgb`, `ModelList`, `YearMonth`, `Storage_Actual_2024`, `Storage_Combined`, `Storage_Forecast_Raw`

## 3. Application Schema Retrieval Diagnosis
### Why `fetchFullSchema()` Returns 0 Measures
- server.cjs fetchFullSchema() first calls measure_operations with { operation: "List", tableName: "All Measures" }.
- Because no table named "All Measures" exists in the model, powerbi-modeling-mcp.exe returns a JSON error envelope ({ "success": false, "errorMessage": "Failed to execute List operation: Table 'All Measures' not found" }) with isError: true.
- server.cjs does not check measResult.isError or measPayload.success === false before calling JSON.parse() and extractMeasures(measPayload).
- JSON.parse() succeeds on the error JSON and extractMeasures() returns [], so no exception is thrown and the catch fallback { operation: "List" } (without tableName) never executes.

### Live MCP `measure_operations` Probe (`{ operation: "List" }` without `tableName`)
- **Success:** true
- **Returned Count:** 73
- **Fields Returned:** `["name"]` (expressions NOT included in `List`; requires `Get` per measure or `INFO.MEASURES()`).

### Relationship Object Sent to Gemini
- **Included in `schema.relationships`:** `fromTable, fromColumn, toTable, toColumn, isActive`
- **Omitted from `schema.relationships`:** `cardinality, crossFilterDirection, securityFilteringBehavior`
- **Exact Prompt Line Format:** `'${r.fromTable}'[${r.fromColumn}] -> '${r.toTable}'[${r.toColumn}]${r.isActive === false ? ' (inactive)' : ''}`

## 4. Date Table Verification
- **Dedicated Date Table:** `DateTable` (Column: `Date`, DateTime)
- **Marked as Date Table (`DataCategory=Time`):** false
- **Relationship to `Storage_Gold`:** `Storage_Gold[Date] -> DateTable[Date]` (Many-to-One, Active, Single)
- **`Gold_final` Disconnected from `DateTable`:** true
- **Application Recognizes Date-Table Constraints:** false (server.cjs fetchFullSchema() does not retrieve DataCategory ("Time") or mark which table is a marked Date Table, nor does it warn Gemini that Gold_final is disconnected from DateTable.)

| Table.Column | MinDate | MaxDate | DistinctDates | CalendarSpan | Gaps | Rows |
|---|---|---|---:|---:|---:|---:|
| `Gold_final.date` | 2020-01-01 | 2024-12-31 | 1827 | 1827 | 0 | 10962 |
| `DateTable.Date` | 2019-01-01 | 2025-12-31 | 2557 | 2557 | 0 | 2557 |
| `Storage_Gold.date` | 2020-01-01 | 2024-12-31 | 1827 | 1827 | 0 | 5481 |
| `Storage_Actual_2024.date` | 2024-01-01 | 2024-12-31 | 366 | 366 | 0 | 1098 |
