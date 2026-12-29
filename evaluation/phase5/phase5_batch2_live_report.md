# Phase 5 — Controlled 30-Case Live Semantic Execution Report (Batch 2)

**Timestamp (UTC):** 2026-12-29T10:52:13.343Z
**Connected Model:** `PBIDesktop-demandforecastingazure-56334` (`localhost:56334`)
**Identity Verification:** `verified` (tableOverlapRatio=1, windowTitleMatch=true)
**Gemini API Calls:** `0` | **Automatic Retries:** `0` | **MCP Errors:** `0`

## 1. Aggregate Metrics (30-Case Batch Only)

| Metric | Value |
|---|---:|
| Selected cases | 30 |
| Queries attempted | 30 |
| Queries completed | 30 |
| Comparator PASS | 25 |
| Comparator FAIL | 0 |
| Comparator INCONCLUSIVE | 0 |
| Comparator NEEDS_REVIEW | 5 |
| Semantic execution accuracy (PASS / completed) | 25/30 (83.3%) |
| Average wall-clock duration (ms) | 2091.8 |
| Unavailable timing count | 0 |
| Queries with extra unverified output fields | 5 |
| Gemini API calls | 0 |
| Automatic retries | 0 |

## 2. Selected Case IDs (30)

`GD002, GD003, GD005, GD006, GD007, GD010, GD011, GD012, GD013, GD014, GD015, GD017, GD018, GD019, GD020, GD021, GD023, GD024, GD025, GD026, GD027, GD028, GD029, GD030, GD031, GD035, GD046, GD047, GD048, GD049`

## 3. Individual Execution Results

| Case ID | Category | Exec Status | Wall-Clock (ms) | Comparator | Extra Ignored Columns | Notes / Reason |
|---|---|---|---:|---|---|---|
| GD002 | basic_analytics | SUCCESS | 2003 | **PASS** | None | Matched 1/1 scalar row(s) semantically. |
| GD003 | basic_analytics | SUCCESS | 2096 | **PASS** | None | Matched 1/1 scalar row(s) semantically. |
| GD005 | basic_analytics | SUCCESS | 2091 | **PASS** | None | Matched 1/1 scalar row(s) semantically. |
| GD006 | basic_analytics | SUCCESS | 2113 | **PASS** | None | Matched 1/1 scalar row(s) semantically. |
| GD007 | basic_analytics | SUCCESS | 2007 | **PASS** | None | Matched 1/1 scalar row(s) semantically. |
| GD010 | basic_analytics | SUCCESS | 2096 | **NEEDS_REVIEW** | Start Date, End Date | Ambiguous or unmapped expected column(s): [FirstDate, LastDate] against remaining actual column(s): [Start Date, End Date] |
| GD011 | grouping_filtering | SUCCESS | 2097 | **PASS** | None | All 3 grouped row(s) matched semantically. |
| GD012 | grouping_filtering | SUCCESS | 2097 | **PASS** | None | All 2 grouped row(s) matched semantically. |
| GD013 | grouping_filtering | SUCCESS | 2101 | **NEEDS_REVIEW** | TotalUsageUnits, TotalDemandActual | Ambiguous or unmapped expected column(s): [TotalUsage, TotalDemand] against remaining actual column(s): [TotalUsageUnits, TotalDemandActual] |
| GD014 | grouping_filtering | SUCCESS | 2105 | **PASS** | None | All 4 grouped row(s) matched semantically. |
| GD015 | grouping_filtering | SUCCESS | 2120 | **PASS** | None | All 4 grouped row(s) matched semantically. |
| GD017 | grouping_filtering | SUCCESS | 2097 | **PASS** | None | Matched 1/1 scalar row(s) semantically. |
| GD018 | grouping_filtering | SUCCESS | 2111 | **PASS** | None | Matched 1/1 scalar row(s) semantically. |
| GD019 | grouping_filtering | SUCCESS | 2109 | **PASS** | None | Matched 1/1 scalar row(s) semantically. |
| GD020 | grouping_filtering | SUCCESS | 2019 | **PASS** | None | Matched 1/1 scalar row(s) semantically. |
| GD021 | advanced_analytics | SUCCESS | 2092 | **PASS** | None | All 1 grouped row(s) matched semantically. |
| GD023 | advanced_analytics | SUCCESS | 2200 | **PASS** | None | All 1 grouped row(s) matched semantically. |
| GD024 | advanced_analytics | SUCCESS | 2097 | **PASS** | None | All 2 grouped row(s) matched semantically. |
| GD025 | advanced_analytics | SUCCESS | 1992 | **PASS** | None | All 2 grouped row(s) matched semantically. |
| GD026 | advanced_analytics | SUCCESS | 2092 | **PASS** | None | All 3 grouped row(s) matched semantically. |
| GD027 | advanced_analytics | SUCCESS | 2101 | **PASS** | None | All 1 grouped row(s) matched semantically. |
| GD028 | advanced_analytics | SUCCESS | 2091 | **NEEDS_REVIEW** | Min Competitor Price Index, Max Competitor Price Index | Ambiguous or unmapped expected column(s): [MinIndex, MaxIndex] against remaining actual column(s): [Min Competitor Price Index, Max Competitor Price Index] |
| GD029 | advanced_analytics | SUCCESS | 2097 | **PASS** | None | Matched 1/1 scalar row(s) semantically. |
| GD030 | advanced_analytics | SUCCESS | 2119 | **PASS** | None | Matched 1/1 scalar row(s) semantically. |
| GD031 | language_robustness | SUCCESS | 2119 | **PASS** | None | Matched 1/1 scalar row(s) semantically. |
| GD035 | language_robustness | SUCCESS | 2107 | **PASS** | None | All 2 grouped row(s) matched semantically. |
| GD046 | aggregation_statistical | SUCCESS | 2092 | **PASS** | None | Matched 1/1 scalar row(s) semantically. |
| GD047 | aggregation_statistical | SUCCESS | 2102 | **PASS** | None | Matched 1/1 scalar row(s) semantically. |
| GD048 | aggregation_statistical | SUCCESS | 2097 | **NEEDS_REVIEW** | Min Economic Index, Max Economic Index | Ambiguous or unmapped expected column(s): [MinEconIndex, MaxEconIndex] against remaining actual column(s): [Min Economic Index, Max Economic Index] |
| GD049 | aggregation_statistical | SUCCESS | 2093 | **NEEDS_REVIEW** | Distinct Seasons, Distinct Regions | Ambiguous or unmapped expected column(s): [SeasonCount, RegionCount] against remaining actual column(s): [Distinct Seasons, Distinct Regions] |

## 4. Baseline Integrity Verification

All frozen baseline SHA-256 hashes unchanged: **true**

| Artifact | SHA-256 |
|---|---|
| `schemaPrompt.cjs` | `bfb397fa603dfa3ad6c51b31f72e52232d5fc186a63e6d805cb2f9af4f170acb` |
| `evaluation/golden_dataset/golden_dataset_v2.jsonl` | `f0ae829f47ca7e8d2a42fa569e263ed3e633f880c8f0de49024ef1489d095d08` |
| `evaluation/phase4/phase4_budget.json` | `c4fbf723ab6f8b8df7b9868dcecc0bb1ffe9221c05dae52b158b618979e4ad56` |
| `evaluation/phase4/phase4_cache.json` | `5c06f6f21935a0ced4b2315d4d589f0c5654cfa6546c158199699e5f9d0c1ce8` |
| `evaluation/phase5/phase5_live_pilot_report.md` | `2499e3d133e92c82f4c87cfd45af116437ad9fb0b5c2d376a81c8e5c30546712` |
| `evaluation/phase5/phase5_live_pilot_results.json` | `911c5dcfa4351dcdc04c0b7f89d40d5b211f401c300d66c49d31f6fb80e6559b` |
