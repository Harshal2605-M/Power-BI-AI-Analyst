# Phase 1.1 — Golden Dataset Validation Corrections & Schema Grounding Report

## Model & Dataset Integrity
- **Connection Status:** connected_ready
- **Verified Model Identity:** `PBIDesktop-demandforecastingazure-65006` (`localhost:65006`)
- **Execution Mode:** `live`
- **Validation Timestamp (UTC):** `2026-12-22T16:14:26.321Z`
- **Golden Dataset SHA-256 (Unchanged):** `0d6add4053dcf38356c4188663c072278585c2ebc0e37d386457f8c1905b91e8`

## Summary
- **Total Test Cases:** 45
- **DAX Cases Attempted:** 35
- **DAX PASS:** 35
- **DAX FAIL:** 0
- **DAX ERROR:** 0
- **DAX INCONCLUSIVE:** 0
- **NOT_EVALUATED:** 5
- **Unsupported/Ambiguous Cases (5):** PASS=5, FAIL=0, ERROR=0

## Supported Live `/api/ask` Regression Check
- **Question:** "What is the total usage across all records?"
- **HTTP Status:** 200
- **Status / Execution Mode:** `supported` / `live`
- **DAX:** `EVALUATE
ROW(
    "TotalUsage", SUM('Gold_final'[usage_units])
)`
- **Rows Returned:** [{"TotalUsage":629100022}]

## Before / After Comparison (GD024 & GD036–GD040)

| ID | Category | Before (Phase 1) | After (Phase 1.1) | After Details |
|---|---|---|---|---|
| GD024 | advanced_analytics | FAIL | **PASS** | All 2 unordered rows matched (tolerance=0) |
| GD036 | unsupported_or_ambiguous | FAIL | **PASS** | unsupported_schema [unsupported: revenue]: This question cannot be answered from the active semantic model because the following concept(s) are not present in the schema: revenue. Available columns include: 'Gold_final'[date], 'Gold_final'[region], 'Gold_final'[service], 'Gold_final'[usage_units], 'Gold_final'[peak_usage_units], 'Gold_final'[vm_count], 'Gold_final'[storage_tb], 'Gold_final'[season]. |
| GD037 | unsupported_or_ambiguous | FAIL | **PASS** | unsupported_schema [unsupported: churn, customer]: This question cannot be answered from the active semantic model because the following concept(s) are not present in the schema: churn, customer. Available columns include: 'Gold_final'[date], 'Gold_final'[region], 'Gold_final'[service], 'Gold_final'[usage_units], 'Gold_final'[peak_usage_units], 'Gold_final'[vm_count], 'Gold_final'[storage_tb], 'Gold_final'[season]. |
| GD038 | unsupported_or_ambiguous | FAIL | **PASS** | unsupported_schema [unsupported: profit margin, profit, margin]: This question cannot be answered from the active semantic model because the following concept(s) are not present in the schema: profit margin, profit, margin. Available columns include: 'Gold_final'[date], 'Gold_final'[region], 'Gold_final'[service], 'Gold_final'[usage_units], 'Gold_final'[peak_usage_units], 'Gold_final'[vm_count], 'Gold_final'[storage_tb], 'Gold_final'[season]. |
| GD039 | unsupported_or_ambiguous | FAIL | **PASS** | unsupported_schema [unsupported: employee]: This question cannot be answered from the active semantic model because the following concept(s) are not present in the schema: employee. Available columns include: 'Gold_final'[date], 'Gold_final'[region], 'Gold_final'[service], 'Gold_final'[usage_units], 'Gold_final'[peak_usage_units], 'Gold_final'[vm_count], 'Gold_final'[storage_tb], 'Gold_final'[season]. |
| GD040 | unsupported_or_ambiguous | FAIL | **PASS** | unsupported_schema [unsupported: sales, product category]: This question cannot be answered from the active semantic model because the following concept(s) are not present in the schema: sales, product category. Available columns include: 'Gold_final'[date], 'Gold_final'[region], 'Gold_final'[service], 'Gold_final'[usage_units], 'Gold_final'[peak_usage_units], 'Gold_final'[vm_count], 'Gold_final'[storage_tb], 'Gold_final'[season]. |

## Detailed Results (All 45 Cases)

| ID | Category | Status | Duration (ms) | Notes |
|---|---|---|---:|---|
| GD001 | basic_analytics | **PASS** | 229 | All 1 unordered rows matched (tolerance=0) |
| GD002 | basic_analytics | **PASS** | 2094 | All 1 unordered rows matched (tolerance=0) |
| GD003 | basic_analytics | **PASS** | 2094 | All 1 unordered rows matched (tolerance=0) |
| GD004 | basic_analytics | **PASS** | 2103 | All 1 unordered rows matched (tolerance=0) |
| GD005 | basic_analytics | **PASS** | 2205 | All 1 unordered rows matched (tolerance=0) |
| GD006 | basic_analytics | **PASS** | 2097 | All 1 unordered rows matched (tolerance=0.00001) |
| GD007 | basic_analytics | **PASS** | 2099 | All 1 unordered rows matched (tolerance=0) |
| GD008 | basic_analytics | **PASS** | 2090 | All 1 unordered rows matched (tolerance=0) |
| GD009 | basic_analytics | **PASS** | 2098 | All 1 unordered rows matched (tolerance=0) |
| GD010 | basic_analytics | **PASS** | 2098 | All 1 unordered rows matched (tolerance=0) |
| GD011 | grouping_filtering | **PASS** | 2091 | All 3 unordered rows matched (tolerance=0) |
| GD012 | grouping_filtering | **PASS** | 2091 | All 2 unordered rows matched (tolerance=0) |
| GD013 | grouping_filtering | **PASS** | 2114 | All 6 unordered rows matched (tolerance=0) |
| GD014 | grouping_filtering | **PASS** | 2086 | All 4 unordered rows matched (tolerance=0) |
| GD015 | grouping_filtering | **PASS** | 2098 | All 4 unordered rows matched (tolerance=0.00001) |
| GD016 | grouping_filtering | **PASS** | 2079 | All 1 unordered rows matched (tolerance=0) |
| GD017 | grouping_filtering | **PASS** | 2099 | All 1 unordered rows matched (tolerance=0) |
| GD018 | grouping_filtering | **PASS** | 2095 | All 1 unordered rows matched (tolerance=0) |
| GD019 | grouping_filtering | **PASS** | 2116 | All 1 unordered rows matched (tolerance=0) |
| GD020 | grouping_filtering | **PASS** | 2093 | All 1 unordered rows matched (tolerance=0) |
| GD021 | advanced_analytics | **PASS** | 2096 | All 1 unordered rows matched (tolerance=0) |
| GD022 | advanced_analytics | **PASS** | 2091 | All 3 ordered rows matched (tolerance=0) |
| GD023 | advanced_analytics | **PASS** | 2087 | All 1 unordered rows matched (tolerance=0) |
| GD024 | advanced_analytics | **PASS** | 2078 | All 2 unordered rows matched (tolerance=0) |
| GD025 | advanced_analytics | **PASS** | 2197 | All 2 unordered rows matched (tolerance=0) |
| GD026 | advanced_analytics | **PASS** | 2091 | All 3 unordered rows matched (tolerance=0.00001) |
| GD027 | advanced_analytics | **PASS** | 2094 | All 1 unordered rows matched (tolerance=0.00001) |
| GD028 | advanced_analytics | **PASS** | 2102 | All 1 unordered rows matched (tolerance=0) |
| GD029 | advanced_analytics | **PASS** | 2094 | All 1 unordered rows matched (tolerance=0) |
| GD030 | advanced_analytics | **PASS** | 2097 | All 1 unordered rows matched (tolerance=0.00001) |
| GD031 | language_robustness | **PASS** | 2035 | All 1 unordered rows matched (tolerance=0) |
| GD032 | language_robustness | **PASS** | 2096 | All 1 unordered rows matched (tolerance=0) |
| GD033 | language_robustness | **PASS** | 2100 | All 1 unordered rows matched (tolerance=0) |
| GD034 | language_robustness | **PASS** | 2093 | All 1 unordered rows matched (tolerance=0) |
| GD035 | language_robustness | **PASS** | 2104 | All 2 unordered rows matched (tolerance=0) |
| GD036 | unsupported_or_ambiguous | **PASS** | 3 | unsupported_schema [unsupported: revenue]: This question cannot be answered from the active semantic model because the following concept(s) are not present in the schema: revenue. Available columns include: 'Gold_final'[date], 'Gold_final'[region], 'Gold_final'[service], 'Gold_final'[usage_units], 'Gold_final'[peak_usage_units], 'Gold_final'[vm_count], 'Gold_final'[storage_tb], 'Gold_final'[season]. |
| GD037 | unsupported_or_ambiguous | **PASS** | 2 | unsupported_schema [unsupported: churn, customer]: This question cannot be answered from the active semantic model because the following concept(s) are not present in the schema: churn, customer. Available columns include: 'Gold_final'[date], 'Gold_final'[region], 'Gold_final'[service], 'Gold_final'[usage_units], 'Gold_final'[peak_usage_units], 'Gold_final'[vm_count], 'Gold_final'[storage_tb], 'Gold_final'[season]. |
| GD038 | unsupported_or_ambiguous | **PASS** | 3 | unsupported_schema [unsupported: profit margin, profit, margin]: This question cannot be answered from the active semantic model because the following concept(s) are not present in the schema: profit margin, profit, margin. Available columns include: 'Gold_final'[date], 'Gold_final'[region], 'Gold_final'[service], 'Gold_final'[usage_units], 'Gold_final'[peak_usage_units], 'Gold_final'[vm_count], 'Gold_final'[storage_tb], 'Gold_final'[season]. |
| GD039 | unsupported_or_ambiguous | **PASS** | 2 | unsupported_schema [unsupported: employee]: This question cannot be answered from the active semantic model because the following concept(s) are not present in the schema: employee. Available columns include: 'Gold_final'[date], 'Gold_final'[region], 'Gold_final'[service], 'Gold_final'[usage_units], 'Gold_final'[peak_usage_units], 'Gold_final'[vm_count], 'Gold_final'[storage_tb], 'Gold_final'[season]. |
| GD040 | unsupported_or_ambiguous | **PASS** | 1 | unsupported_schema [unsupported: sales, product category]: This question cannot be answered from the active semantic model because the following concept(s) are not present in the schema: sales, product category. Available columns include: 'Gold_final'[date], 'Gold_final'[region], 'Gold_final'[service], 'Gold_final'[usage_units], 'Gold_final'[peak_usage_units], 'Gold_final'[vm_count], 'Gold_final'[storage_tb], 'Gold_final'[season]. |
| GD041 | conversational_context | **NOT_EVALUATED** | 0 | Excluded from Phase 1 validation (conversational memory deferred) |
| GD042 | conversational_context | **NOT_EVALUATED** | 0 | Excluded from Phase 1 validation (conversational memory deferred) |
| GD043 | conversational_context | **NOT_EVALUATED** | 0 | Excluded from Phase 1 validation (conversational memory deferred) |
| GD044 | conversational_context | **NOT_EVALUATED** | 0 | Excluded from Phase 1 validation (conversational memory deferred) |
| GD045 | conversational_context | **NOT_EVALUATED** | 0 | Excluded from Phase 1 validation (conversational memory deferred) |
