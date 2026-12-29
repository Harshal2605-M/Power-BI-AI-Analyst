# Phase 5 — Final Batch: 23-Case Live Semantic Execution Report (Batch 3)

**Timestamp (UTC):** 2026-12-29T10:57:55.624Z
**Connected Model:** `PBIDesktop-demandforecastingazure-56334` (`localhost:56334`)
**Identity Verification:** `verified` (tableOverlapRatio=1, windowTitleMatch=true)
**Gemini API Calls:** `0` | **Automatic Retries:** `0` | **MCP Errors:** `1`

## 1. Aggregate Metrics (23-Case Batch 3 Only)

| Metric | Value |
|---|---:|
| Selected cases | 23 |
| Queries attempted | 23 |
| Queries completed | 22 |
| Comparator PASS | 17 |
| Comparator FAIL | 1 |
| Comparator INCONCLUSIVE | 1 |
| Comparator NEEDS_REVIEW | 4 |
| Semantic execution accuracy (PASS / completed) | 17/22 (77.3%) |
| Average wall-clock duration (ms) | 1817 |
| Unavailable timing count | 0 |
| Unverified output-field count | 6 |
| Gemini API calls | 0 |
| Automatic retries | 0 |

## 2. Selected Case IDs (23)

`GD050, GD051, GD053, GD054, GD055, GD056, GD058, GD059, GD060, GD062, GD063, GD066, GD068, GD069, GD070, GD071, GD073, GD074, GD075, GD082, GD083, GD093, GD094`

## 3. Individual Execution Results

| Case ID | Category | Exec Status | Wall-Clock (ms) | Comparator | Extra Ignored Columns | Notes / Reason |
|---|---|---|---:|---|---|---|
| GD050 | aggregation_statistical | SUCCESS | 2011 | **NEEDS_REVIEW** | Count, Sum, Average, Min, Max | Ambiguous or unmapped expected column(s): [RowCount, TotalUsage, AvgUsage, MinUsage, MaxUsage] against remaining actual column(s): [Count, Sum, Average, Min, Max] |
| GD051 | aggregation_statistical | SUCCESS | 2104 | **NEEDS_REVIEW** | Average Inflation, Average GDP Growth | Ambiguous or unmapped expected column(s): [AvgInflation, AvgGDPGrowth] against remaining actual column(s): [Average Inflation, Average GDP Growth] |
| GD053 | multi_dimensional_grouping | SUCCESS | 2111 | **PASS** | None | All 6 grouped row(s) matched semantically. |
| GD054 | multi_dimensional_grouping | SUCCESS | 2093 | **PASS** | None | All 8 grouped row(s) matched semantically. |
| GD055 | multi_dimensional_grouping | SUCCESS | 2100 | **NEEDS_REVIEW** | TotalActualDemand, AvgSeasonalityFactor | Ambiguous or unmapped expected column(s): [TotalDemand, AvgSeasonality] against remaining actual column(s): [TotalActualDemand, AvgSeasonalityFactor] |
| GD056 | multi_dimensional_grouping | SUCCESS | 2097 | **PASS** | None | All 24 grouped row(s) matched semantically. |
| GD058 | multi_dimensional_grouping | SUCCESS | 2007 | **NEEDS_REVIEW** | Average Economic Index, Average Competitor Price Index | Ambiguous or unmapped expected column(s): [AvgEconIndex, AvgCompPriceIndex] against remaining actual column(s): [Average Economic Index, Average Competitor Price Index] |
| GD059 | complex_filtering | SUCCESS | 2094 | **PASS** | None | Matched 1/1 scalar row(s) semantically. |
| GD060 | complex_filtering | SUCCESS | 2098 | **PASS** | None | Matched 1/1 scalar row(s) semantically. |
| GD062 | complex_filtering | SUCCESS | 2091 | **PASS** | None | Matched 1/1 single_row row(s) semantically. |
| GD063 | complex_filtering | SUCCESS | 2102 | **PASS** | None | Matched 1/1 single_row row(s) semantically. |
| GD066 | complex_filtering | SUCCESS | 2120 | **PASS** | region | Matched 1/1 single_row row(s) semantically. |
| GD068 | sorting_ranking_topn | SUCCESS | 2103 | **PASS** | None | All 5 grouped row(s) matched semantically. |
| GD069 | sorting_ranking_topn | SUCCESS | 2100 | **PASS** | None | All 2 grouped row(s) matched semantically. |
| GD070 | sorting_ranking_topn | SUCCESS | 2100 | **FAIL** | None | String mismatch: expected "Winter", actual "Autumn" |
| GD071 | sorting_ranking_topn | SUCCESS | 2108 | **PASS** | MonthYearSort | All 3 grouped row(s) matched semantically. |
| GD073 | date_analytics | SUCCESS | 2108 | **PASS** | None | Matched 1/1 single_row row(s) semantically. |
| GD074 | date_analytics | SUCCESS | 2095 | **PASS** | None | Matched 1/1 single_row row(s) semantically. |
| GD075 | date_analytics | ERROR | 37 | **INCONCLUSIVE** | None | DAX query execution failed: Query (5, 9) Function SUMMARIZE expects a column name as argument number 2. |
| GD082 | boundary_empty_result | SUCCESS | 1442 | **PASS** | None | Matched 1/1 single_row row(s) semantically. |
| GD083 | boundary_empty_result | SUCCESS | 561 | **PASS** | None | Matched 1/1 single_row row(s) semantically. |
| GD093 | language_robustness | SUCCESS | 1547 | **PASS** | None | All 12 grouped row(s) matched semantically. |
| GD094 | language_robustness | SUCCESS | 561 | **PASS** | None | Matched 1/1 scalar row(s) semantically. |

## 4. Baseline Integrity Verification

All frozen baseline & prior Phase 5 SHA-256 hashes unchanged: **true**

| Artifact | SHA-256 |
|---|---|
| `schemaPrompt.cjs` | `bfb397fa603dfa3ad6c51b31f72e52232d5fc186a63e6d805cb2f9af4f170acb` |
| `evaluation/golden_dataset/golden_dataset_v2.jsonl` | `f0ae829f47ca7e8d2a42fa569e263ed3e633f880c8f0de49024ef1489d095d08` |
| `evaluation/phase4/phase4_budget.json` | `c4fbf723ab6f8b8df7b9868dcecc0bb1ffe9221c05dae52b158b618979e4ad56` |
| `evaluation/phase4/phase4_cache.json` | `5c06f6f21935a0ced4b2315d4d589f0c5654cfa6546c158199699e5f9d0c1ce8` |
| `evaluation/phase5/phase5_live_pilot_report.md` | `2499e3d133e92c82f4c87cfd45af116437ad9fb0b5c2d376a81c8e5c30546712` |
| `evaluation/phase5/phase5_live_pilot_results.json` | `911c5dcfa4351dcdc04c0b7f89d40d5b211f401c300d66c49d31f6fb80e6559b` |
| `evaluation/phase5/phase5_batch2_live_report.md` | `ea8f6e88d35015f11847284604e1a0c044234d11d8faceb78db272ad93b9624d` |
| `evaluation/phase5/phase5_batch2_live_results.json` | `4c0bb8d6e77ff92bdf3e759d8b0a0129139721a5d77d006f9aed50ba0c1904ac` |
