# Phase 2 — Expanded Golden Dataset (v2) Validation Report

## Model & Dataset Integrity
- **Live Model Identity:** `PBIDesktop-demandforecastingazure-55163` (`localhost:55163`)
- **Connection Status:** `connected_ready`
- **Execution Mode:** `live`
- **Validation Timestamp (UTC):** `2026-12-27T13:53:31.083Z`
- **Original `golden_dataset.jsonl` SHA-256:** `0d6add4053dcf38356c4188663c072278585c2ebc0e37d386457f8c1905b91e8`
- **Original `golden_dataset.csv` SHA-256:** `f667f77ec3777fd73304618fc238943e5be729e6c94c54d06b69336f0d418967`

## Summary
- **Total Cases:** 95 (45 original + 50 new)
- **Reference DAX Cases Attempted:** 78
- **DAX PASS:** 78
- **DAX FAIL:** 0
- **DAX ERROR:** 0
- **DAX INCONCLUSIVE:** 0
- **Unsupported/Ambiguous Cases (12):** PASS=12, FAIL=0, ERROR=0
- **Context Cases (`NOT_EVALUATED`):** 5

## Category Breakdown

| Category | Total | Pass | Fail | Error | Not Evaluated |
|---|---:|---:|---:|---:|---:|
| basic_analytics | 10 | 10 | 0 | 0 | 0 |
| grouping_filtering | 10 | 10 | 0 | 0 | 0 |
| advanced_analytics | 10 | 10 | 0 | 0 | 0 |
| language_robustness | 10 | 10 | 0 | 0 | 0 |
| unsupported_or_ambiguous | 12 | 12 | 0 | 0 | 0 |
| conversational_context | 5 | 0 | 0 | 0 | 5 |
| aggregation_statistical | 7 | 7 | 0 | 0 | 0 |
| multi_dimensional_grouping | 6 | 6 | 0 | 0 | 0 |
| complex_filtering | 8 | 8 | 0 | 0 | 0 |
| sorting_ranking_topn | 6 | 6 | 0 | 0 | 0 |
| date_analytics | 6 | 6 | 0 | 0 | 0 |
| boundary_empty_result | 5 | 5 | 0 | 0 | 0 |

## Targeted Corrections (GD064 & GD087 Before / After)

| ID | Before | After | After Details |
|---|---|---|---|
| GD064 | FAIL (COUNTROWS returned BLANK (null) instead of numeric 0 when 0 rows matched downtime_min >= 5.) | **PASS** | All 1 unordered rows matched (tolerance=0) |
| GD087 | FAIL (Gemini substituted usage_units, econ_index, and downtime_min for undefined "business health".) | **PASS** | unsupported_schema [unsupported: business health]: This question cannot be answered from the active semantic model because the following concept(s) are not present in the schema: business health. Available columns include: 'Gold_final'[date], 'Gold_final'[region], 'Gold_final'[service], 'Gold_final'[usage_units], 'Gold_final'[peak_usage_units], 'Gold_final'[vm_count], 'Gold_final'[storage_tb], 'Gold_final'[season]. Available measures include: [Total Compute Usage], [Total Compute Peak Usage], [Total Compute VM], [Compute Demand Actual], [Total Storage TB]. |

## Unsupported / Ambiguous Rejection Breakdown

| ID | Question | Rejected By | Status | Detail |
|---|---|---|---|---|
| GD036 | What was the total revenue? | `deterministic_precheck` | **PASS** | unsupported_schema [unsupported: revenue]: This question cannot be answered from the active semantic model because the following concept(s) are not present in the schema: revenue. Available columns include: 'Gold_final'[date], 'Gold_final'[region], 'Gold_final'[service], 'Gold_final'[usage_units], 'Gold_final'[peak_usage_units], 'Gold_final'[vm_count], 'Gold_final'[storage_tb], 'Gold_final'[season]. Available measures include: [Total Compute Usage], [Total Compute Peak Usage], [Total Compute VM], [Compute Demand Actual], [Total Storage TB]. |
| GD037 | Calculate customer churn by region. | `deterministic_precheck` | **PASS** | unsupported_schema [unsupported: churn, customer]: This question cannot be answered from the active semantic model because the following concept(s) are not present in the schema: churn, customer. Available columns include: 'Gold_final'[date], 'Gold_final'[region], 'Gold_final'[service], 'Gold_final'[usage_units], 'Gold_final'[peak_usage_units], 'Gold_final'[vm_count], 'Gold_final'[storage_tb], 'Gold_final'[season]. Available measures include: [Total Compute Usage], [Total Compute Peak Usage], [Total Compute VM], [Compute Demand Actual], [Total Storage TB]. |
| GD038 | Show profit margin for each service. | `deterministic_precheck` | **PASS** | unsupported_schema [unsupported: profit margin, profit, margin]: This question cannot be answered from the active semantic model because the following concept(s) are not present in the schema: profit margin, profit, margin. Available columns include: 'Gold_final'[date], 'Gold_final'[region], 'Gold_final'[service], 'Gold_final'[usage_units], 'Gold_final'[peak_usage_units], 'Gold_final'[vm_count], 'Gold_final'[storage_tb], 'Gold_final'[season]. Available measures include: [Total Compute Usage], [Total Compute Peak Usage], [Total Compute VM], [Compute Demand Actual], [Total Storage TB]. |
| GD039 | How many employees are assigned to each region? | `deterministic_precheck` | **PASS** | unsupported_schema [unsupported: employee]: This question cannot be answered from the active semantic model because the following concept(s) are not present in the schema: employee. Available columns include: 'Gold_final'[date], 'Gold_final'[region], 'Gold_final'[service], 'Gold_final'[usage_units], 'Gold_final'[peak_usage_units], 'Gold_final'[vm_count], 'Gold_final'[storage_tb], 'Gold_final'[season]. Available measures include: [Total Compute Usage], [Total Compute Peak Usage], [Total Compute VM], [Compute Demand Actual], [Total Storage TB]. |
| GD040 | Compare product categories by sales. | `deterministic_precheck` | **PASS** | unsupported_schema [unsupported: sales, product category]: This question cannot be answered from the active semantic model because the following concept(s) are not present in the schema: sales, product category. Available columns include: 'Gold_final'[date], 'Gold_final'[region], 'Gold_final'[service], 'Gold_final'[usage_units], 'Gold_final'[peak_usage_units], 'Gold_final'[vm_count], 'Gold_final'[storage_tb], 'Gold_final'[season]. Available measures include: [Total Compute Usage], [Total Compute Peak Usage], [Total Compute VM], [Compute Demand Actual], [Total Storage TB]. |
| GD084 | What was our net profit in 2024? | `deterministic_precheck` | **PASS** | unsupported_schema [unsupported: profit]: This question cannot be answered from the active semantic model because the following concept(s) are not present in the schema: profit. Available columns include: 'Gold_final'[date], 'Gold_final'[region], 'Gold_final'[service], 'Gold_final'[usage_units], 'Gold_final'[peak_usage_units], 'Gold_final'[vm_count], 'Gold_final'[storage_tb], 'Gold_final'[season]. Available measures include: [Total Compute Usage], [Total Compute Peak Usage], [Total Compute VM], [Compute Demand Actual], [Total Storage TB]. |
| GD085 | Show total customer_lifetime_value by region. | `gemini_or_post_check` | **PASS** | unsupported_schema [unsupported: customer_lifetime_value]: The requested concept 'customer_lifetime_value' is not present in the model schema. Available metrics include compute usage, storage capacity, demand actuals, and region performance scores. |
| GD086 | What is the total demand for QuantumDB service? | `gemini_or_post_check` | **PASS** | unsupported_schema [unsupported: QuantumDB service]: The service 'QuantumDB' is not available in the model schema. The available services are 'Compute' and 'Storage' under the 'service' column in 'Gold_final'. |
| GD087 | Show overall business health by region. | `deterministic_precheck` | **PASS** | unsupported_schema [unsupported: business health]: This question cannot be answered from the active semantic model because the following concept(s) are not present in the schema: business health. Available columns include: 'Gold_final'[date], 'Gold_final'[region], 'Gold_final'[service], 'Gold_final'[usage_units], 'Gold_final'[peak_usage_units], 'Gold_final'[vm_count], 'Gold_final'[storage_tb], 'Gold_final'[season]. Available measures include: [Total Compute Usage], [Total Compute Peak Usage], [Total Compute VM], [Compute Demand Actual], [Total Storage TB]. |
| GD088 | Which cloud datacenter manager is responsible for East US? | `gemini_or_post_check` | **PASS** | unsupported_schema [unsupported: cloud datacenter manager, manager]: The live model schema does not contain information about datacenter managers or personnel. Available information for 'East US' includes usage units, peak usage, VM count, storage TB, and forecasting data. |
| GD089 | What is the total cost for Compute? | `deterministic_precheck` | **PASS** | unsupported_schema [unsupported: cost]: This question cannot be answered from the active semantic model because the following concept(s) are not present in the schema: cost. Available columns include: 'Gold_final'[date], 'Gold_final'[region], 'Gold_final'[service], 'Gold_final'[usage_units], 'Gold_final'[peak_usage_units], 'Gold_final'[vm_count], 'Gold_final'[storage_tb], 'Gold_final'[season]. Available measures include: [Total Compute Usage], [Total Compute Peak Usage], [Total Compute VM], [Compute Demand Actual], [Total Storage TB]. |
| GD090 | How many active customers used Storage in Winter? | `deterministic_precheck` | **PASS** | unsupported_schema [unsupported: customer]: This question cannot be answered from the active semantic model because the following concept(s) are not present in the schema: customer. Available columns include: 'Gold_final'[date], 'Gold_final'[region], 'Gold_final'[service], 'Gold_final'[usage_units], 'Gold_final'[peak_usage_units], 'Gold_final'[vm_count], 'Gold_final'[storage_tb], 'Gold_final'[season]. Available measures include: [Total Compute Usage], [Total Compute Peak Usage], [Total Compute VM], [Compute Demand Actual], [Total Storage TB]. |

## Detailed Results (All 95 Cases)

| ID | Category | Status | Duration (ms) | Notes |
|---|---|---|---:|---|
| GD001 | basic_analytics | **PASS** | 2008 | All 1 unordered rows matched (tolerance=0) |
| GD002 | basic_analytics | **PASS** | 2118 | All 1 unordered rows matched (tolerance=0) |
| GD003 | basic_analytics | **PASS** | 2102 | All 1 unordered rows matched (tolerance=0) |
| GD004 | basic_analytics | **PASS** | 2101 | All 1 unordered rows matched (tolerance=0) |
| GD005 | basic_analytics | **PASS** | 2128 | All 1 unordered rows matched (tolerance=0) |
| GD006 | basic_analytics | **PASS** | 2117 | All 1 unordered rows matched (tolerance=0.00001) |
| GD007 | basic_analytics | **PASS** | 2104 | All 1 unordered rows matched (tolerance=0) |
| GD008 | basic_analytics | **PASS** | 2107 | All 1 unordered rows matched (tolerance=0) |
| GD009 | basic_analytics | **PASS** | 2121 | All 1 unordered rows matched (tolerance=0) |
| GD010 | basic_analytics | **PASS** | 1993 | All 1 unordered rows matched (tolerance=0) |
| GD011 | grouping_filtering | **PASS** | 2114 | All 3 unordered rows matched (tolerance=0) |
| GD012 | grouping_filtering | **PASS** | 2103 | All 2 unordered rows matched (tolerance=0) |
| GD013 | grouping_filtering | **PASS** | 2120 | All 6 unordered rows matched (tolerance=0) |
| GD014 | grouping_filtering | **PASS** | 2098 | All 4 unordered rows matched (tolerance=0) |
| GD015 | grouping_filtering | **PASS** | 2122 | All 4 unordered rows matched (tolerance=0.00001) |
| GD016 | grouping_filtering | **PASS** | 2108 | All 1 unordered rows matched (tolerance=0) |
| GD017 | grouping_filtering | **PASS** | 2121 | All 1 unordered rows matched (tolerance=0) |
| GD018 | grouping_filtering | **PASS** | 2107 | All 1 unordered rows matched (tolerance=0) |
| GD019 | grouping_filtering | **PASS** | 2011 | All 1 unordered rows matched (tolerance=0) |
| GD020 | grouping_filtering | **PASS** | 2116 | All 1 unordered rows matched (tolerance=0) |
| GD021 | advanced_analytics | **PASS** | 2118 | All 1 unordered rows matched (tolerance=0) |
| GD022 | advanced_analytics | **PASS** | 2099 | All 3 ordered rows matched (tolerance=0) |
| GD023 | advanced_analytics | **PASS** | 2118 | All 1 unordered rows matched (tolerance=0) |
| GD024 | advanced_analytics | **PASS** | 2108 | All 2 unordered rows matched (tolerance=0) |
| GD025 | advanced_analytics | **PASS** | 2121 | All 2 unordered rows matched (tolerance=0) |
| GD026 | advanced_analytics | **PASS** | 2108 | All 3 unordered rows matched (tolerance=0.00001) |
| GD027 | advanced_analytics | **PASS** | 2101 | All 1 unordered rows matched (tolerance=0.00001) |
| GD028 | advanced_analytics | **PASS** | 2005 | All 1 unordered rows matched (tolerance=0) |
| GD029 | advanced_analytics | **PASS** | 2117 | All 1 unordered rows matched (tolerance=0) |
| GD030 | advanced_analytics | **PASS** | 2110 | All 1 unordered rows matched (tolerance=0.00001) |
| GD031 | language_robustness | **PASS** | 2117 | All 1 unordered rows matched (tolerance=0) |
| GD032 | language_robustness | **PASS** | 2105 | All 1 unordered rows matched (tolerance=0) |
| GD033 | language_robustness | **PASS** | 2110 | All 1 unordered rows matched (tolerance=0) |
| GD034 | language_robustness | **PASS** | 2105 | All 1 unordered rows matched (tolerance=0) |
| GD035 | language_robustness | **PASS** | 2095 | All 2 unordered rows matched (tolerance=0) |
| GD036 | unsupported_or_ambiguous | **PASS** | 6 | unsupported_schema [unsupported: revenue]: This question cannot be answered from the active semantic model because the following concept(s) are not present in the schema: revenue. Available columns include: 'Gold_final'[date], 'Gold_final'[region], 'Gold_final'[service], 'Gold_final'[usage_units], 'Gold_final'[peak_usage_units], 'Gold_final'[vm_count], 'Gold_final'[storage_tb], 'Gold_final'[season]. Available measures include: [Total Compute Usage], [Total Compute Peak Usage], [Total Compute VM], [Compute Demand Actual], [Total Storage TB]. |
| GD037 | unsupported_or_ambiguous | **PASS** | 3 | unsupported_schema [unsupported: churn, customer]: This question cannot be answered from the active semantic model because the following concept(s) are not present in the schema: churn, customer. Available columns include: 'Gold_final'[date], 'Gold_final'[region], 'Gold_final'[service], 'Gold_final'[usage_units], 'Gold_final'[peak_usage_units], 'Gold_final'[vm_count], 'Gold_final'[storage_tb], 'Gold_final'[season]. Available measures include: [Total Compute Usage], [Total Compute Peak Usage], [Total Compute VM], [Compute Demand Actual], [Total Storage TB]. |
| GD038 | unsupported_or_ambiguous | **PASS** | 3 | unsupported_schema [unsupported: profit margin, profit, margin]: This question cannot be answered from the active semantic model because the following concept(s) are not present in the schema: profit margin, profit, margin. Available columns include: 'Gold_final'[date], 'Gold_final'[region], 'Gold_final'[service], 'Gold_final'[usage_units], 'Gold_final'[peak_usage_units], 'Gold_final'[vm_count], 'Gold_final'[storage_tb], 'Gold_final'[season]. Available measures include: [Total Compute Usage], [Total Compute Peak Usage], [Total Compute VM], [Compute Demand Actual], [Total Storage TB]. |
| GD039 | unsupported_or_ambiguous | **PASS** | 2 | unsupported_schema [unsupported: employee]: This question cannot be answered from the active semantic model because the following concept(s) are not present in the schema: employee. Available columns include: 'Gold_final'[date], 'Gold_final'[region], 'Gold_final'[service], 'Gold_final'[usage_units], 'Gold_final'[peak_usage_units], 'Gold_final'[vm_count], 'Gold_final'[storage_tb], 'Gold_final'[season]. Available measures include: [Total Compute Usage], [Total Compute Peak Usage], [Total Compute VM], [Compute Demand Actual], [Total Storage TB]. |
| GD040 | unsupported_or_ambiguous | **PASS** | 2 | unsupported_schema [unsupported: sales, product category]: This question cannot be answered from the active semantic model because the following concept(s) are not present in the schema: sales, product category. Available columns include: 'Gold_final'[date], 'Gold_final'[region], 'Gold_final'[service], 'Gold_final'[usage_units], 'Gold_final'[peak_usage_units], 'Gold_final'[vm_count], 'Gold_final'[storage_tb], 'Gold_final'[season]. Available measures include: [Total Compute Usage], [Total Compute Peak Usage], [Total Compute VM], [Compute Demand Actual], [Total Storage TB]. |
| GD041 | conversational_context | **NOT_EVALUATED** | 0 | Excluded from Phase 1 validation (conversational memory deferred) |
| GD042 | conversational_context | **NOT_EVALUATED** | 0 | Excluded from Phase 1 validation (conversational memory deferred) |
| GD043 | conversational_context | **NOT_EVALUATED** | 0 | Excluded from Phase 1 validation (conversational memory deferred) |
| GD044 | conversational_context | **NOT_EVALUATED** | 0 | Excluded from Phase 1 validation (conversational memory deferred) |
| GD045 | conversational_context | **NOT_EVALUATED** | 0 | Excluded from Phase 1 validation (conversational memory deferred) |
| GD046 | aggregation_statistical | **PASS** | 2087 | All 1 unordered rows matched (tolerance=0) |
| GD047 | aggregation_statistical | **PASS** | 2091 | All 1 unordered rows matched (tolerance=0.00001) |
| GD048 | aggregation_statistical | **PASS** | 2104 | All 1 unordered rows matched (tolerance=0) |
| GD049 | aggregation_statistical | **PASS** | 2099 | All 1 unordered rows matched (tolerance=0) |
| GD050 | aggregation_statistical | **PASS** | 2129 | All 1 unordered rows matched (tolerance=0.00001) |
| GD051 | aggregation_statistical | **PASS** | 2098 | All 1 unordered rows matched (tolerance=0.00001) |
| GD052 | aggregation_statistical | **PASS** | 2113 | All 1 unordered rows matched (tolerance=0.00001) |
| GD053 | multi_dimensional_grouping | **PASS** | 2014 | All 6 unordered rows matched (tolerance=0) |
| GD054 | multi_dimensional_grouping | **PASS** | 2122 | All 8 unordered rows matched (tolerance=0) |
| GD055 | multi_dimensional_grouping | **PASS** | 2097 | All 12 unordered rows matched (tolerance=0.00001) |
| GD056 | multi_dimensional_grouping | **PASS** | 2106 | All 24 unordered rows matched (tolerance=0) |
| GD057 | multi_dimensional_grouping | **PASS** | 2108 | All 8 unordered rows matched (tolerance=0) |
| GD058 | multi_dimensional_grouping | **PASS** | 2097 | All 6 unordered rows matched (tolerance=0.00001) |
| GD059 | complex_filtering | **PASS** | 2107 | All 1 unordered rows matched (tolerance=0) |
| GD060 | complex_filtering | **PASS** | 2095 | All 1 unordered rows matched (tolerance=0) |
| GD061 | complex_filtering | **PASS** | 2092 | All 1 unordered rows matched (tolerance=0.00001) |
| GD062 | complex_filtering | **PASS** | 2092 | All 1 unordered rows matched (tolerance=0) |
| GD063 | complex_filtering | **PASS** | 2096 | All 1 unordered rows matched (tolerance=0) |
| GD064 | complex_filtering | **PASS** | 2099 | All 1 unordered rows matched (tolerance=0) |
| GD065 | complex_filtering | **PASS** | 2111 | All 1 unordered rows matched (tolerance=0) |
| GD066 | complex_filtering | **PASS** | 2091 | All 1 unordered rows matched (tolerance=0) |
| GD067 | sorting_ranking_topn | **PASS** | 2107 | All 3 ordered rows matched (tolerance=0) |
| GD068 | sorting_ranking_topn | **PASS** | 2090 | All 5 ordered rows matched (tolerance=0) |
| GD069 | sorting_ranking_topn | **PASS** | 2089 | All 2 ordered rows matched (tolerance=0) |
| GD070 | sorting_ranking_topn | **PASS** | 2090 | All 4 ordered rows matched (tolerance=0) |
| GD071 | sorting_ranking_topn | **PASS** | 2201 | All 3 ordered rows matched (tolerance=0) |
| GD072 | sorting_ranking_topn | **PASS** | 2094 | All 3 ordered rows matched (tolerance=0) |
| GD073 | date_analytics | **PASS** | 2093 | All 1 unordered rows matched (tolerance=0) |
| GD074 | date_analytics | **PASS** | 2099 | All 1 unordered rows matched (tolerance=0) |
| GD075 | date_analytics | **PASS** | 2019 | All 5 ordered rows matched (tolerance=0) |
| GD076 | date_analytics | **PASS** | 2091 | All 12 ordered rows matched (tolerance=0) |
| GD077 | date_analytics | **PASS** | 2101 | All 1 unordered rows matched (tolerance=0) |
| GD078 | date_analytics | **PASS** | 2119 | All 1 unordered rows matched (tolerance=0.00001) |
| GD079 | boundary_empty_result | **PASS** | 2091 | Empty result matched (0 rows returned as expected) |
| GD080 | boundary_empty_result | **PASS** | 2104 | Empty result matched (0 rows returned as expected) |
| GD081 | boundary_empty_result | **PASS** | 2098 | Empty result matched (0 rows returned as expected) |
| GD082 | boundary_empty_result | **PASS** | 2097 | All 1 unordered rows matched (tolerance=0) |
| GD083 | boundary_empty_result | **PASS** | 2100 | All 1 unordered rows matched (tolerance=0) |
| GD084 | unsupported_or_ambiguous | **PASS** | 2 | unsupported_schema [unsupported: profit]: This question cannot be answered from the active semantic model because the following concept(s) are not present in the schema: profit. Available columns include: 'Gold_final'[date], 'Gold_final'[region], 'Gold_final'[service], 'Gold_final'[usage_units], 'Gold_final'[peak_usage_units], 'Gold_final'[vm_count], 'Gold_final'[storage_tb], 'Gold_final'[season]. Available measures include: [Total Compute Usage], [Total Compute Peak Usage], [Total Compute VM], [Compute Demand Actual], [Total Storage TB]. |
| GD085 | unsupported_or_ambiguous | **PASS** | 1179 | unsupported_schema [unsupported: customer_lifetime_value]: The requested concept 'customer_lifetime_value' is not present in the model schema. Available metrics include compute usage, storage capacity, demand actuals, and region performance scores. |
| GD086 | unsupported_or_ambiguous | **PASS** | 1285 | unsupported_schema [unsupported: QuantumDB service]: The service 'QuantumDB' is not available in the model schema. The available services are 'Compute' and 'Storage' under the 'service' column in 'Gold_final'. |
| GD087 | unsupported_or_ambiguous | **PASS** | 3 | unsupported_schema [unsupported: business health]: This question cannot be answered from the active semantic model because the following concept(s) are not present in the schema: business health. Available columns include: 'Gold_final'[date], 'Gold_final'[region], 'Gold_final'[service], 'Gold_final'[usage_units], 'Gold_final'[peak_usage_units], 'Gold_final'[vm_count], 'Gold_final'[storage_tb], 'Gold_final'[season]. Available measures include: [Total Compute Usage], [Total Compute Peak Usage], [Total Compute VM], [Compute Demand Actual], [Total Storage TB]. |
| GD088 | unsupported_or_ambiguous | **PASS** | 3497 | unsupported_schema [unsupported: cloud datacenter manager, manager]: The live model schema does not contain information about datacenter managers or personnel. Available information for 'East US' includes usage units, peak usage, VM count, storage TB, and forecasting data. |
| GD089 | unsupported_or_ambiguous | **PASS** | 3 | unsupported_schema [unsupported: cost]: This question cannot be answered from the active semantic model because the following concept(s) are not present in the schema: cost. Available columns include: 'Gold_final'[date], 'Gold_final'[region], 'Gold_final'[service], 'Gold_final'[usage_units], 'Gold_final'[peak_usage_units], 'Gold_final'[vm_count], 'Gold_final'[storage_tb], 'Gold_final'[season]. Available measures include: [Total Compute Usage], [Total Compute Peak Usage], [Total Compute VM], [Compute Demand Actual], [Total Storage TB]. |
| GD090 | unsupported_or_ambiguous | **PASS** | 2 | unsupported_schema [unsupported: customer]: This question cannot be answered from the active semantic model because the following concept(s) are not present in the schema: customer. Available columns include: 'Gold_final'[date], 'Gold_final'[region], 'Gold_final'[service], 'Gold_final'[usage_units], 'Gold_final'[peak_usage_units], 'Gold_final'[vm_count], 'Gold_final'[storage_tb], 'Gold_final'[season]. Available measures include: [Total Compute Usage], [Total Compute Peak Usage], [Total Compute VM], [Compute Demand Actual], [Total Storage TB]. |
| GD091 | language_robustness | **PASS** | 335 | All 1 unordered rows matched (tolerance=0) |
| GD092 | language_robustness | **PASS** | 2097 | All 1 unordered rows matched (tolerance=0) |
| GD093 | language_robustness | **PASS** | 2094 | All 12 unordered rows matched (tolerance=0) |
| GD094 | language_robustness | **PASS** | 2094 | All 1 unordered rows matched (tolerance=0) |
| GD095 | language_robustness | **PASS** | 2203 | All 2 unordered rows matched (tolerance=0.00001) |
