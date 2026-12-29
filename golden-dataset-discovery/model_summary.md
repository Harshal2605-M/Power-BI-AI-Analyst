# Golden Dataset Discovery Summary

- **Connected Power BI Instance:** `PBIDesktop-demandforecastingazure-60593`
- **Data Source:** `localhost:60593`
- **Extracted At (UTC):** `2026-12-20T17:09:00.611Z`
- **User Tables:** 2
- **User Columns:** 27
- **User Explicit Measures:** 44 *(+0 internal auto-date-table measures in `INFO.MEASURES()`; `measure_operations` returned 0)*
- **Internal Date-Template Tables:** 5
- **Relationships:** 4
- **Reference Queries Executed:** 16/16 succeeded

## User Tables

| Table Name | Row Count | Columns | Hidden |
|---|---:|---:|---|
| `Gold_final` | 10962 | 21 | false |
| `Query1` | 3 | 6 | false |

## Relationships

| From | To | Active | Cross-Filter | Internal Date Table |
|---|---|---|---|---|
| `Gold_final`[`date`] | `LocalDateTable_8affabef-27da-4999-8aeb-c528d3f2a790`[`Date`] | true | 1 | true |
| `Query1`[`Date accessed`] | `LocalDateTable_e37f5cb1-f83e-4d68-8f61-11f092bb87a3`[`Date`] | true | 1 | true |
| `Query1`[`Date modified`] | `LocalDateTable_e30a620a-c49c-428a-b88c-e8fa80aa9bbf`[`Date`] | true | 1 | true |
| `Query1`[`Date created`] | `LocalDateTable_62d2f13e-0a24-412d-b44a-f465b7723003`[`Date`] | true | 1 | true |

## Key Analytical Findings (Verified via Live DAX)

- `Gold_final` contains **10962** rows across **2** services (`Compute`: 5,481 rows, `Storage`: 5,481 rows) and **3** regions (`East US`, `West Europe`, `Central India`: 3,654 rows each).
- `Storage` rows have `usage_units = 0` and `demand_actual = 0`, while `Compute` rows have `storage_tb = 0` (or capacity tracked in `storage_tb` for Storage).
- `RQ-15` verified `DifferingRowCount = null (0)` between `usage_units` and `demand_actual`, confirming those two columns hold identical numeric values in this dataset.
