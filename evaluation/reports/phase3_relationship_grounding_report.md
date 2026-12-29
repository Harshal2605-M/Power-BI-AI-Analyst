# Phase 3 — Step 3: Generic Relationship Discovery & Grounding Report

- **Connected Model:** `PBIDesktop-demandforecastingazure-55163` (`localhost:55163`)
- **Timestamp (UTC):** `2026-12-27T13:48:30.793Z`
- **User Relationships Discovered:** 4
- **Disconnected User Tables (8):** `storage_model_comparison`, `model_comparison_all_models`, `model_comparison_rf_xgb`, `ModelList`, `YearMonth`, `Storage_Actual_2024`, `Storage_Combined`, `Storage_Forecast_Raw`

## Live Relationship Inventory
| From | To | Cardinality | Active | Cross-Filter | Security |
|---|---|---|---|---|---|
| `Storage_Gold[date]` | `DateTable[Date]` | Many-to-One | true | Single | OneDirection |
| `Storage_Gold[region]` | `RegionTable[region]` | Many-to-One | true | Single | OneDirection |
| `storage_12m_forecast[region]` | `RegionTable[region]` | Many-to-One | true | Single | OneDirection |
| `Gold_final[region]` | `compute_forecast_single[region]` | Many-to-Many | true | Both | OneDirection |

## Live Reference DAX Relationship Validation
| ID | Scenario | Rows | Verification | Status |
|---|---|---:|---|---|
| REL_01 | Connected dimension -> fact (RegionTable -> Storage_Gold) | 3 | 3 regions summed to 4120965 (matches Gold_final total storage_tb) | **PASS** |
| REL_02 | Different connected path (DateTable -> Storage_Gold for 2024) | 1 | DateTable 2024 filter propagated to Storage_Gold: 812245 | **PASS** |
| REL_03 | Many-to-Many Bidirectional (Gold_final <-> compute_forecast_single) | 3 | All 3 regions matched exact expected TotalUsage (209469235/209847261/209783526) and ForecastRows (30 each) | **PASS** |
| REL_04 | Disconnected table (RegionTable filter does NOT propagate to Storage_Actual_2024) | 1 | Confirmed no automatic propagation: UnfilteredRows=1098 === WithRegionFilter=1098 | **PASS** |
