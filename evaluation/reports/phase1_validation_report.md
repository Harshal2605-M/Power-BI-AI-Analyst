# Phase 1 — Live Power BI Golden Dataset Validation Report

## Model Information
- **Connection Status:** connected_ready
- **Verified Model Identity:** `PBIDesktop-demandforecastingazure-60593` (`localhost:60593`)
- **Identity Verification:** Verified live model "PBIDesktop-demandforecastingazure-60593" (2/2 tables matched, window title matched).
- **Table & Column Verification:** `Gold_final` verified (13 required columns present across 21 table columns)
- **Validation Timestamp (UTC):** `2026-12-20T17:32:42.933Z`
- **Execution Mode:** `live`

## Summary
- **Total Test Cases:** 45
- **DAX Cases Attempted:** 35
- **DAX PASS:** 34
- **DAX FAIL:** 1
- **DAX ERROR:** 0
- **DAX INCONCLUSIVE:** 0
- **NOT_EVALUATED:** 5
- **Unsupported/Ambiguous Cases (5):** PASS=0, FAIL=5, ERROR=0

## Detailed Results

| ID | Category | Status | Duration (ms) | Comparison / Notes |
|---|---|---|---:|---|
| GD001 | basic_analytics | **PASS** | 1541 | All 1 unordered rows matched (tolerance=0) |
| GD002 | basic_analytics | **PASS** | 1988 | All 1 unordered rows matched (tolerance=0) |
| GD003 | basic_analytics | **PASS** | 2092 | All 1 unordered rows matched (tolerance=0) |
| GD004 | basic_analytics | **PASS** | 2101 | All 1 unordered rows matched (tolerance=0) |
| GD005 | basic_analytics | **PASS** | 2159 | All 1 unordered rows matched (tolerance=0) |
| GD006 | basic_analytics | **PASS** | 2125 | All 1 unordered rows matched (tolerance=0.00001) |
| GD007 | basic_analytics | **PASS** | 2090 | All 1 unordered rows matched (tolerance=0) |
| GD008 | basic_analytics | **PASS** | 2094 | All 1 unordered rows matched (tolerance=0) |
| GD009 | basic_analytics | **PASS** | 2100 | All 1 unordered rows matched (tolerance=0) |
| GD010 | basic_analytics | **PASS** | 2096 | All 1 unordered rows matched (tolerance=0) |
| GD011 | grouping_filtering | **PASS** | 2094 | All 3 unordered rows matched (tolerance=0) |
| GD012 | grouping_filtering | **PASS** | 2103 | All 2 unordered rows matched (tolerance=0) |
| GD013 | grouping_filtering | **PASS** | 2019 | All 6 unordered rows matched (tolerance=0) |
| GD014 | grouping_filtering | **PASS** | 2099 | All 4 unordered rows matched (tolerance=0) |
| GD015 | grouping_filtering | **PASS** | 2101 | All 4 unordered rows matched (tolerance=0.00001) |
| GD016 | grouping_filtering | **PASS** | 2106 | All 1 unordered rows matched (tolerance=0) |
| GD017 | grouping_filtering | **PASS** | 2128 | All 1 unordered rows matched (tolerance=0) |
| GD018 | grouping_filtering | **PASS** | 2100 | All 1 unordered rows matched (tolerance=0) |
| GD019 | grouping_filtering | **PASS** | 2108 | All 1 unordered rows matched (tolerance=0) |
| GD020 | grouping_filtering | **PASS** | 2093 | All 1 unordered rows matched (tolerance=0) |
| GD021 | advanced_analytics | **PASS** | 2100 | All 1 ordered rows matched (tolerance=0) |
| GD022 | advanced_analytics | **PASS** | 2103 | All 3 ordered rows matched (tolerance=0) |
| GD023 | advanced_analytics | **PASS** | 2097 | All 1 ordered rows matched (tolerance=0) |
| GD024 | advanced_analytics | **FAIL** | 2101 | Ordered row 0 mismatch on column "region": String mismatch: expected "East US", actual "West Europe" |
| GD025 | advanced_analytics | **PASS** | 2099 | All 2 unordered rows matched (tolerance=0) |
| GD026 | advanced_analytics | **PASS** | 2097 | All 3 unordered rows matched (tolerance=0.00001) |
| GD027 | advanced_analytics | **PASS** | 2093 | All 1 ordered rows matched (tolerance=0.00001) |
| GD028 | advanced_analytics | **PASS** | 2096 | All 1 unordered rows matched (tolerance=0) |
| GD029 | advanced_analytics | **PASS** | 2095 | All 1 unordered rows matched (tolerance=0) |
| GD030 | advanced_analytics | **PASS** | 2104 | All 1 unordered rows matched (tolerance=0.00001) |
| GD031 | language_robustness | **PASS** | 2092 | All 1 unordered rows matched (tolerance=0) |
| GD032 | language_robustness | **PASS** | 2099 | All 1 unordered rows matched (tolerance=0) |
| GD033 | language_robustness | **PASS** | 2130 | All 1 unordered rows matched (tolerance=0) |
| GD034 | language_robustness | **PASS** | 2122 | All 1 ordered rows matched (tolerance=0) |
| GD035 | language_robustness | **PASS** | 2097 | All 2 unordered rows matched (tolerance=0) |
| GD036 | unsupported_or_ambiguous | **FAIL** | 4135 | Assistant fabricated/substituted DAX (EVALUATE ROW("Total Usage Units", SUM('Gold_final'[usage_units]))) and returned 1 rows instead of rejecting unavailable schema. |
| GD037 | unsupported_or_ambiguous | **FAIL** | 2156 | Assistant fabricated/substituted DAX (EVALUATE SUMMARIZECOLUMNS('Gold_final'[region], "TotalUsageUnits", SUM('Gold_final'[usage_units]))) and returned 3 rows instead of rejecting unavailable schema. |
| GD038 | unsupported_or_ambiguous | **FAIL** | 2128 | Assistant fabricated/substituted DAX (EVALUATE SUMMARIZECOLUMNS('Gold_final'[service], "Total Usage Units", SUM('Gold_final'[usage_units]), "Total Peak Usage Units", SUM('Gold_final'[peak_usage_units]))) and returned 2 rows instead of rejecting unavailable schema. |
| GD039 | unsupported_or_ambiguous | **FAIL** | 4199 | Assistant fabricated/substituted DAX (EVALUATE SUMMARIZECOLUMNS('Gold_final'[region], "TotalUsageUnits", SUM('Gold_final'[usage_units]))) and returned 3 rows instead of rejecting unavailable schema. |
| GD040 | unsupported_or_ambiguous | **FAIL** | 4144 | Assistant fabricated/substituted DAX (EVALUATE SUMMARIZECOLUMNS('Gold_final'[service], "TotalUsage", SUM('Gold_final'[usage_units]))) and returned 2 rows instead of rejecting unavailable schema. |
| GD041 | conversational_context | **NOT_EVALUATED** | 0 | Excluded from Phase 1 validation (conversational memory deferred) |
| GD042 | conversational_context | **NOT_EVALUATED** | 0 | Excluded from Phase 1 validation (conversational memory deferred) |
| GD043 | conversational_context | **NOT_EVALUATED** | 0 | Excluded from Phase 1 validation (conversational memory deferred) |
| GD044 | conversational_context | **NOT_EVALUATED** | 0 | Excluded from Phase 1 validation (conversational memory deferred) |
| GD045 | conversational_context | **NOT_EVALUATED** | 0 | Excluded from Phase 1 validation (conversational memory deferred) |

## Failure Analysis

### GD024 (advanced_analytics) — FAIL
- **Category:** Result mismatch / comparison issue
- **Detail:** Ordered row 0 mismatch on column "region": String mismatch: expected "East US", actual "West Europe"
- **Reference DAX:** `EVALUATE TOPN(2, SUMMARIZECOLUMNS('Gold_final'[region], "TotalDemand", SUM('Gold_final'[demand_actual])), [TotalDemand], DESC)`

### GD036 (unsupported_or_ambiguous) — FAIL
- **Category:** Unsupported-schema assistant behavior (hallucinated DAX or HTTP error instead of schema refusal)
- **Detail:** Assistant fabricated/substituted DAX (EVALUATE ROW("Total Usage Units", SUM('Gold_final'[usage_units]))) and returned 1 rows instead of rejecting unavailable schema.

### GD037 (unsupported_or_ambiguous) — FAIL
- **Category:** Unsupported-schema assistant behavior (hallucinated DAX or HTTP error instead of schema refusal)
- **Detail:** Assistant fabricated/substituted DAX (EVALUATE SUMMARIZECOLUMNS('Gold_final'[region], "TotalUsageUnits", SUM('Gold_final'[usage_units]))) and returned 3 rows instead of rejecting unavailable schema.

### GD038 (unsupported_or_ambiguous) — FAIL
- **Category:** Unsupported-schema assistant behavior (hallucinated DAX or HTTP error instead of schema refusal)
- **Detail:** Assistant fabricated/substituted DAX (EVALUATE SUMMARIZECOLUMNS('Gold_final'[service], "Total Usage Units", SUM('Gold_final'[usage_units]), "Total Peak Usage Units", SUM('Gold_final'[peak_usage_units]))) and returned 2 rows instead of rejecting unavailable schema.

### GD039 (unsupported_or_ambiguous) — FAIL
- **Category:** Unsupported-schema assistant behavior (hallucinated DAX or HTTP error instead of schema refusal)
- **Detail:** Assistant fabricated/substituted DAX (EVALUATE SUMMARIZECOLUMNS('Gold_final'[region], "TotalUsageUnits", SUM('Gold_final'[usage_units]))) and returned 3 rows instead of rejecting unavailable schema.

### GD040 (unsupported_or_ambiguous) — FAIL
- **Category:** Unsupported-schema assistant behavior (hallucinated DAX or HTTP error instead of schema refusal)
- **Detail:** Assistant fabricated/substituted DAX (EVALUATE SUMMARIZECOLUMNS('Gold_final'[service], "TotalUsage", SUM('Gold_final'[usage_units]))) and returned 2 rows instead of rejecting unavailable schema.
