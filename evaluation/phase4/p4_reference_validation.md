# Phase 4 Reference Validation Report (`P4_003` & `P4_005`)

**Connected Model:** `PBIDesktop-demandforecastingazure-55163` (`localhost:55163`)  
**MCP Queries Executed:** **6** (`POST /api/query` -> `dax_query_operations` only)  
**Gemini API Calls:** **0**  
**`/api/ask` Calls:** **0**  
**`PHASE4_EVALUATION_ENABLED`:** `false`

---

## Summary

| Case ID | Category | Validation Status | Summary |
|---|---|---|---|
| `P4_003` | `existing_measure_reuse` | **PASS** | Both `[Storage %]` and `[Economic Impact Score]` exist in `Gold_final` and execute cleanly together (`StoragePct = 0.006507941278958273`, `EconomicImpactScore = 108.4`). |
| `P4_005` | `relationship_aware_dax` | **PASS** | Active `Many-to-One` `Single` relationship `'storage_12m_forecast'[region] -> 'RegionTable'[region]` propagates regional filters cleanly (`East US = 9106.532100`, `West Europe = 8586.971723`, `Central India = 8643.179964`). |

---

## `P4_003` — Existing Measure Reuse

- **Exact Question:** "What is the storage percentage and economic impact score across the model?"
- **Validation Status:** **PASS** (fully validated)
- **Semantic-Model Objects Used:**
  - `[Storage %]` (Home Table: `Gold_final`, `isHidden: false`, Expression: `DIVIDE([Storage TB], [Total Compute Storage])`, where `[Total Compute Storage] = [Compute Usage 2] + [Storage TB]`)
  - `[Economic Impact Score]` (Home Table: `Gold_final`, `isHidden: false`, Expression: `VAR Econ = AVERAGE(Gold_final[econ_index]) VAR GDP = AVERAGE(Gold_final[gdp_growth]) * 10 VAR Inflation = (100 - AVERAGE(Gold_final[inflation])) * 2 VAR Competitor = AVERAGE(Gold_final[competitor_price_index]) RETURN ROUND( (Econ + GDP + Inflation + Competitor) / 4, 1)`)
- **Reference DAX Executed:**
  ```dax
  EVALUATE ROW("StoragePct", [Storage %], "EconomicImpactScore", [Economic Impact Score])
  ```
- **MCP Query Results:**
  - Individual `[Storage %]`: `[{"StoragePct": 0.006507941278958273}]`
  - Individual `[Economic Impact Score]`: `[{"EconomicImpactScore": 108.4}]`
  - Combined: `[{"StoragePct": 0.006507941278958273, "EconomicImpactScore": 108.4}]`
- **Expected Result & Data Types:**
  - `StoragePct`: `0.006507941278958273` (`number` / Double, tolerance `1e-5`; matches `4120965 / (629100022 + 4120965)`)
  - `EconomicImpactScore`: `108.4` (`number` / Double, tolerance `1e-5`)
- **Limitations:** Both measures have `formatString: null` and `description: ""` in the model metadata; `[Storage %]` returns a decimal ratio (`0.006508`) rather than `0.65%`.

---

## `P4_005` — Relationship-Aware DAX

- **Exact Question:** "Show forecasted storage from storage_12m_forecast grouped by RegionTable region."
- **Validation Status:** **PASS** (fully validated)
- **Semantic-Model Objects Used:**
  - `RegionTable[region]` (`String`; distinct values: `"East US"`, `"West Europe"`, `"Central India"`)
  - `storage_12m_forecast`: `Source.Name` (`String`), `forecast_month` (`DateTime`), `region` (`String`), `service` (`String`, `"Storage"`), `forecast_storage_tb` (`Double`)
- **Relationship Evidence:**
  - `'storage_12m_forecast'[region] -> 'RegionTable'[region]`
  - Cardinality: `Many-to-One` (`fromCardinality: Many`, `toCardinality: One`)
  - Active: `true`
  - Cross-Filter Direction: `Single`
  - Security Filtering: `OneDirection`
- **Reference DAX Executed:**
  1. Sample rows: `EVALUATE TOPN(5, 'storage_12m_forecast')`
  2. Row-count propagation check: `EVALUATE SUMMARIZECOLUMNS('RegionTable'[region], "ForecastRowCount", COUNTROWS('storage_12m_forecast'))` -> `East US: 12`, `West Europe: 12`, `Central India: 12` (proves filter propagation from `RegionTable` to `storage_12m_forecast`)
  3. Reference aggregation:
     ```dax
     EVALUATE SUMMARIZECOLUMNS('RegionTable'[region], "TotalForecast", SUM('storage_12m_forecast'[forecast_storage_tb]))
     ```
- **MCP Query Result:**
  ```json
  [
    { "region": "East US", "TotalForecast": 9106.53209956336 },
    { "region": "West Europe", "TotalForecast": 8586.971722831016 },
    { "region": "Central India", "TotalForecast": 8643.179963825683 }
  ]
  ```
- **Expected Result & Data Types:**
  - 3 rows with `region` (`string`) and `TotalForecast` (`number` / Double, tolerance `1e-5`).
- **Limitations:** `storage_12m_forecast` contains 12 monthly rows per region (`2025-01-01` to `2025-12-01`), so `SUM(forecast_storage_tb)` represents the 12-month cumulative forecast per region.
