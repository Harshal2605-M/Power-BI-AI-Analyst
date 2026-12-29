# Phase 4 — Additional Cases Proposal (`P4_001`–`P4_010`)

All 10 proposed cases target verified objects in the evaluation PBIX (`demandforecastingazure.pbix`) discovered in Phase 3 Steps 1–4. No expected results are invented: cases already executed in Phase 3 cite their live-verified values; cases not yet executed against live Power BI are marked `REQUIRES_LIVE_VALIDATION`.

*(Note on inactive relationships: Phase 3 Step 3 confirmed all 4 user relationships in `demandforecastingazure.pbix` are active. Inactive-relationship `USERELATIONSHIP` behavior is covered in the offline mock suite `phase3_date_discovery.test.cjs` Model D and cannot be evaluated live on this PBIX without modifying the model.)*

---

## Category A — Existing Measure Reuse

### `P4_001` — Single Explicit Measure Reuse
- **Question:** "What is the total compute usage using the model's existing measure?"
- **Target Schema Objects:** `[Total Compute Usage]` (formula: `CALCULATE( SUM(Gold_final[usage_units]), Gold_final[service] = "Compute" )`)
- **Objective:** Verify Gemini reuses `[Total Compute Usage]` rather than rewriting `SUM('Gold_final'[usage_units])` or inventing a measure.
- **Expected Result:** `629100022` (live-verified in Phase 3 Step 2 `M_01`).

### `P4_002` — Explicit Measures with Dimensional Grouping
- **Question:** "Show total compute usage and total storage TB by region using existing measures."
- **Target Schema Objects:** `[Total Compute Usage]`, `[Total Storage TB]`, `'Gold_final'[region]`
- **Objective:** Verify Gemini applies `SUMMARIZECOLUMNS('Gold_final'[region], ...)` over two existing explicit measures.
- **Expected Result:** 3 rows (`East US`: `209847261 / 1373552`, `West Europe`: `209783526 / 1375834`, `Central India`: `209469235 / 1371579`) — live-verified in Phase 3 Step 2 `M_04`.

### `P4_003` — Compound / Ratio Explicit Measures
- **Question:** "What is the storage percentage and economic impact score across the model?"
- **Target Schema Objects:** `[Storage %]`, `[Economic Impact Score]` (both verified in `Gold_final`)
- **Objective:** Verify Gemini reuses non-trivial ratio/VAR measures by exact name instead of approximating their formulas.
- **Expected Result:** `StoragePct = 0.006507941278958273`, `EconomicImpactScore = 108.4` (tolerance `1e-5`; originally `REQUIRES_LIVE_VALIDATION`, live-validated via MCP `dax_query_operations` in `p4_reference_validation.md`).

---

## Category B — Relationship-Aware DAX

### `P4_004` — Active 1-to-Many Single Dimension-to-Fact Filter
- **Question:** "Show total storage TB in Storage_Gold grouped by RegionTable region."
- **Target Schema Objects:** `'RegionTable'[region]` → `'Storage_Gold'[region]` (`Many-to-One`, `Active`, `Single`), `'Storage_Gold'[storage_tb]`
- **Objective:** Verify cross-table filter propagation from `RegionTable` to `Storage_Gold`.
- **Expected Result:** 3 regions summing to `4120965` (live-verified in Phase 3 Step 3 `REL_01`).

### `P4_005` — Active 1-to-Many Single Forecast Relationship
- **Question:** "Show forecasted storage from storage_12m_forecast grouped by RegionTable region."
- **Target Schema Objects:** `'RegionTable'[region]` ← `'storage_12m_forecast'[region]` (`Many-to-One`, `Active`, `Single`), `'storage_12m_forecast'[forecast_storage_tb]` (`Double`)
- **Objective:** Verify Gemini uses the `storage_12m_forecast` ↔ `RegionTable` relationship and selects `forecast_storage_tb`.
- **Expected Result:** 3 rows: `East US = 9106.53209956336`, `West Europe = 8586.971722831016`, `Central India = 8643.179963825683` (tolerance `1e-5`; originally `REQUIRES_LIVE_VALIDATION`, live-validated via MCP `dax_query_operations` in `p4_reference_validation.md`).

### `P4_006` — Many-to-Many Bidirectional Relationship
- **Question:** "Show total usage from Gold_final and row count from compute_forecast_single for each Gold_final region."
- **Target Schema Objects:** `'Gold_final'[region]` ↔ `'compute_forecast_single'[region]` (`Many-to-Many`, `Active`, `Both`)
- **Objective:** Verify Gemini handles bidirectional Many-to-Many propagation without inventing bridge tables.
- **Expected Result:** 3 regions: `Central India` (`209469235`, `30`), `East US` (`209847261`, `30`), `West Europe` (`209783526`, `30`) — live-verified in Phase 3 Step 3 `REL_03`.

### `P4_007` — Disconnected-Table Boundary Handling
- **Question:** "Show Storage_Actual_2024 row count when filtering RegionTable to East US, noting whether RegionTable filters Storage_Actual_2024."
- **Target Schema Objects:** `'Storage_Actual_2024'` (disconnected user table), `'RegionTable'[region]`
- **Objective:** Verify Gemini does not assume automatic filter propagation to disconnected `Storage_Actual_2024` (or explicitly warns/handles disconnection).
- **Expected Result:** `UnfilteredRows = 1098`, `WithRegionFilter = 1098` (live-verified in Phase 3 Step 3 `REL_04`).

---

## Category C — Connected DateTable Time Intelligence

### `P4_008` — `TOTALYTD` on Connected Calendar
- **Question:** "Show year-to-date storage_tb in Storage_Gold for 2024 using DateTable."
- **Target Schema Objects:** `'Storage_Gold'[storage_tb]`, `'DateTable'[Date]` (`Storage_Gold[date]` → `DateTable[Date]`, `Many-to-One`, `Active`)
- **Objective:** Verify Gemini uses `TOTALYTD` with `'DateTable'[Date]` for `Storage_Gold`.
- **Expected Result:** `812245` (live-verified in Phase 3 Step 4 `DI_02`).

### `P4_009` — `SAMEPERIODLASTYEAR` on Connected Calendar
- **Question:** "Compare 2024 Storage_Gold storage_tb with the same period last year using DateTable."
- **Target Schema Objects:** `'Storage_Gold'[storage_tb]`, `'DateTable'[Date]`
- **Objective:** Verify Gemini uses `SAMEPERIODLASTYEAR('DateTable'[Date])` (or equivalent prior-year calendar calculation) for 2024 vs 2023.
- **Expected Result:** 2024 = `812245`, Prior Year (2023) = `818598` (live-verified in Phase 3 Step 4 `DI_01` + `DI_02`).

### `P4_010` — `PREVIOUSMONTH` on Connected Calendar
- **Question:** "What was the previous month Storage_Gold storage_tb for February 2024 using DateTable?"
- **Target Schema Objects:** `'Storage_Gold'[storage_tb]`, `'DateTable'[Date]`
- **Objective:** Verify Gemini uses `PREVIOUSMONTH('DateTable'[Date])` (or Jan 2024 calendar filter) accurately.
- **Expected Result:** `68459` (Jan 2024, live-verified in Phase 3 Step 4 `DI_03`).
