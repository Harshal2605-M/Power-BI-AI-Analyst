# Phase 1.1 — Step 1: False-Positive Testing of Schema Grounding

## Model & Schema Inspected
- **Live Model Identity:** `PBIDesktop-demandforecastingazure-55163` (`localhost:55163`)
- **Readiness Status:** `ready`
- **Timestamp (UTC):** `2026-12-27T13:49:54.690Z`
- **User Tables:** `Gold_final` (22 columns), `storage_model_comparison` (4 columns), `storage_12m_forecast` (5 columns), `compute_forecast_single` (7 columns), `model_comparison_all_models` (7 columns), `model_comparison_rf_xgb` (10 columns), `ModelList` (1 columns), `DateTable` (1 columns), `Storage_Gold` (22 columns), `YearMonth` (1 columns), `RegionTable` (1 columns), `Storage_Actual_2024` (22 columns), `Storage_Combined` (4 columns), `Storage_Forecast_Raw` (3 columns)
- **Explicit Measures:** 73
- **Documented Synonyms/Glossary in Live Model:** None (tested via deterministic unit tests)

## Summary
- **Total Live Supported Cases Tested:** 20
- **Passed (Allowed & Executed Live):** 20
- **False Positives (Incorrectly Blocked):** 0
- **DAX Errors:** 0
- **HTTP/Other Errors:** 0
- **Inconclusive:** 0
- **Unit Synonym Tests:** 3/3 PASS

## Unit Synonym & Glossary Tests

| ID | Description | Status |
|---|---|---|
| UNIT_SYN_1 | Documented schema.synonyms for existing column | **PASS** |
| UNIT_SYN_2 | Documented schema.businessGlossary for existing measure | **PASS** |
| UNIT_SYN_3 | Broken synonym target still blocked | **PASS** |

## Live False-Positive Test Results

| ID | Category | Question | Guardrail | Outcome | Rows | Sample Result |
|---|---|---|---|---|---:|---|
| FP_A1 | A_direct_column_references | What is the total usage_units across all records? | ALLOWED | **PASS** | 1 | `[{"Total Usage Units":629100022}]` |
| FP_A2 | A_direct_column_references | Show total DEMAND_ACTUAL by REGION and SERVICE. | ALLOWED | **PASS** | 6 | `[{"region":"East US","service":"Compute","TotalDemandActual":209847261},{"region":"West Europe","service":"Compute","TotalDemandActual":209783526},{"region":"Central India","service":"Compute","TotalDemandActual":209469235},{"region":"East US","service":"Storage","TotalDemandActual":0},{"region":"West Europe","service":"Storage","TotalDemandActual":0}]` |
| FP_A3 | A_direct_column_references | What is the total storage capacity in terabytes and total downtime in minutes? | ALLOWED | **PASS** | 1 | `[{"Total Storage Capacity (TB)":4120965,"Total Storage Downtime (Min)":5505}]` |
| FP_B1 | B_supported_aggregations | What is the total usage across all records? | ALLOWED | **PASS** | 1 | `[{"Total Usage":629100022}]` |
| FP_B2 | B_supported_aggregations | What is the average actual demand? | ALLOWED | **PASS** | 1 | `[{"Avg Actual Demand":57389.1645685094}]` |
| FP_B3 | B_supported_aggregations | What is the maximum peak usage recorded? | ALLOWED | **PASS** | 1 | `[{"MaxPeakUsage":222219}]` |
| FP_B4 | B_supported_aggregations | What is the minimum actual demand recorded? | ALLOWED | **PASS** | 1 | `[{"MinActualDemand":0}]` |
| FP_B5 | B_supported_aggregations | How many records are in Gold_final? | ALLOWED | **PASS** | 1 | `[{"RecordCount":10962}]` |
| FP_C1 | C_supported_grouping | Show total demand by region. | ALLOWED | **PASS** | 3 | `[{"region":"East US","TotalDemand":209847261},{"region":"West Europe","TotalDemand":209783526},{"region":"Central India","TotalDemand":209469235}]` |
| FP_C2 | C_supported_grouping | Show total usage by service. | ALLOWED | **PASS** | 2 | `[{"service":"Compute","TotalUsage":633220987},{"service":"Storage","TotalUsage":633220987}]` |
| FP_C3 | C_supported_grouping | What is the average actual demand by region? | ALLOWED | **PASS** | 3 | `[{"region":"East US","AverageActualDemand":57429.463875205256},{"region":"West Europe","AverageActualDemand":57412.02134646962},{"region":"Central India","AverageActualDemand":57326.008483853315}]` |
| FP_D1 | D_supported_filtering | What is the total usage in East US? | ALLOWED | **PASS** | 1 | `[{"Total Usage East US":209847261}]` |
| FP_D2 | D_supported_filtering | What is the total demand for the Compute service? | ALLOWED | **PASS** | 1 | `[{"TotalComputeDemand":629100022}]` |
| FP_D3 | D_supported_filtering | How many records are there between 2024-01-01 and 2024-12-31? | ALLOWED | **PASS** | 1 | `[{"RecordCount":2196}]` |
| FP_E1 | E_synonyms_and_phrasing | What is the average cloud demand index and economic index? | ALLOWED | **PASS** | 1 | `[{"Avg Cloud Demand Index":89.69184455391353,"Avg Econ Index":94.64039408866995}]` |
| FP_F1 | F_boundary_cases | What are the minimum and maximum competitor price index values? | ALLOWED | **PASS** | 1 | `[{"Min Competitor Price Index":90,"Max Competitor Price Index":129}]` |
| FP_F2 | F_boundary_cases | Show total usage by region in descending order. | ALLOWED | **PASS** | 3 | `[{"region":"East US","Total Usage":209847261,"Total Storage TB":1373552},{"region":"West Europe","Total Usage":209783526,"Total Storage TB":1375834},{"region":"Central India","Total Usage":209469235,"Total Storage TB":1371579}]` |
| FP_F3 | F_boundary_cases | What is the average week over week growth and inflation by season? | ALLOWED | **PASS** | 4 | `[{"season":"Autumn","AverageWeekOverWeekGrowth":6.360584149359922,"AverageInflation":5.592811378064937},{"season":"Winter","AverageWeekOverWeekGrowth":6.933406311527759,"AverageInflation":5.421261692820229},{"season":"Spring","AverageWeekOverWeekGrowth":6.775244275515,"AverageInflation":5.3706110931746105},{"season":"Summer","AverageWeekOverWeekGrowth":6.559529436984491,"AverageInflation":5.475687116245471}]` |
| FP_F4 | F_boundary_cases | Which region has the highest total vm_count and storage_tb? | ALLOWED | **PASS** | 1 | `[{"region":"East US","TotalVMCount":16710275,"TotalStorageTB":1373552,"CombinedMetric":18083827}]` |
| FP_F5 | F_boundary_cases | What is the total demand and average competitor_price_index by region? | ALLOWED | **PASS** | 3 | `[{"region":"East US","Total Demand":209847261,"Avg Competitor Price Index":109.42090859332238},{"region":"West Europe","Total Demand":209783526,"Avg Competitor Price Index":109.42090859332238},{"region":"Central India","Total Demand":209469235,"Avg Competitor Price Index":109.42090859332238}]` |

## Generated DAX & Execution Notes

### FP_A1 (PASS)
- **Question:** What is the total usage_units across all records?
- **Relevant Schema:** 'Gold_final'[usage_units]
- **Notes:** Allowed and executed live (1 rows, 0ms)
```dax
EVALUATE ROW("Total Usage Units", SUM(Gold_final[usage_units]))
```

### FP_A2 (PASS)
- **Question:** Show total DEMAND_ACTUAL by REGION and SERVICE.
- **Relevant Schema:** 'Gold_final'[demand_actual], 'Gold_final'[region], 'Gold_final'[service]
- **Notes:** Allowed and executed live (6 rows, 0ms)
```dax
EVALUATE
SUMMARIZECOLUMNS(
    'Gold_final'[region],
    'Gold_final'[service],
    "TotalDemandActual", SUM('Gold_final'[demand_actual])
)
```

### FP_A3 (PASS)
- **Question:** What is the total storage capacity in terabytes and total downtime in minutes?
- **Relevant Schema:** 'Gold_final'[storage_tb], 'Gold_final'[downtime_min]
- **Notes:** Allowed and executed live (1 rows, 0ms)
```dax
EVALUATE
ROW(
    "Total Storage Capacity (TB)", [Total Storage TB],
    "Total Storage Downtime (Min)", [Total Storage Downtime]
)
```

### FP_B1 (PASS)
- **Question:** What is the total usage across all records?
- **Relevant Schema:** 'Gold_final'[usage_units]
- **Notes:** Allowed and executed live (1 rows, 0ms)
```dax
EVALUATE
ROW(
    "Total Usage", SUM(Gold_final[usage_units])
)
```

### FP_B2 (PASS)
- **Question:** What is the average actual demand?
- **Relevant Schema:** 'Gold_final'[demand_actual]
- **Notes:** Allowed and executed live (1 rows, 0ms)
```dax
EVALUATE
ROW(
    "Avg Actual Demand", AVERAGE(Gold_final[demand_actual])
)
```

### FP_B3 (PASS)
- **Question:** What is the maximum peak usage recorded?
- **Relevant Schema:** 'Gold_final'[peak_usage_units]
- **Notes:** Allowed and executed live (1 rows, 0ms)
```dax
EVALUATE
ROW(
    "MaxPeakUsage", 
    CALCULATE(
        MAX(Gold_final[peak_usage_units]),
        Gold_final[service] = "Compute"
    )
)
```

### FP_B4 (PASS)
- **Question:** What is the minimum actual demand recorded?
- **Relevant Schema:** 'Gold_final'[demand_actual]
- **Notes:** Allowed and executed live (1 rows, 0ms)
```dax
EVALUATE
ROW(
    "MinActualDemand",
    MIN(Gold_final[demand_actual])
)
```

### FP_B5 (PASS)
- **Question:** How many records are in Gold_final?
- **Relevant Schema:** 'Gold_final'
- **Notes:** Allowed and executed live (1 rows, 0ms)
```dax
EVALUATE
ROW(
    "RecordCount", COUNTROWS('Gold_final')
)
```

### FP_C1 (PASS)
- **Question:** Show total demand by region.
- **Relevant Schema:** 'Gold_final'[demand_actual], 'Gold_final'[region]
- **Notes:** Allowed and executed live (3 rows, 0ms)
```dax
EVALUATE
SUMMARIZECOLUMNS(
    'Gold_final'[region],
    "TotalDemand", [Total Demand]
)
```

### FP_C2 (PASS)
- **Question:** Show total usage by service.
- **Relevant Schema:** 'Gold_final'[usage_units], 'Gold_final'[service]
- **Notes:** Allowed and executed live (2 rows, 0ms)
```dax
EVALUATE
SUMMARIZECOLUMNS(
    'Gold_final'[service],
    "TotalUsage", CALCULATE(
        SUM('Gold_final'[usage_units]),
        'Gold_final'[service] = "Compute"
    ) + CALCULATE(
        SUM('Gold_final'[storage_tb]),
        'Gold_final'[service] = "Storage"
    )
)
```

### FP_C3 (PASS)
- **Question:** What is the average actual demand by region?
- **Relevant Schema:** 'Gold_final'[demand_actual], 'Gold_final'[region]
- **Notes:** Allowed and executed live (3 rows, 0ms)
```dax
EVALUATE
SUMMARIZECOLUMNS(
    'Gold_final'[region],
    "AverageActualDemand", AVERAGE('Gold_final'[demand_actual])
)
```

### FP_D1 (PASS)
- **Question:** What is the total usage in East US?
- **Relevant Schema:** 'Gold_final'[usage_units], 'Gold_final'[region]
- **Notes:** Allowed and executed live (1 rows, 0ms)
```dax
EVALUATE
ROW(
    "Total Usage East US",
    CALCULATE(
        SUM(Gold_final[usage_units]),
        Gold_final[region] = "East US"
    )
)
```

### FP_D2 (PASS)
- **Question:** What is the total demand for the Compute service?
- **Relevant Schema:** 'Gold_final'[demand_actual], 'Gold_final'[service]
- **Notes:** Allowed and executed live (1 rows, 0ms)
```dax
EVALUATE
ROW(
    "TotalComputeDemand", [Compute Demand Actual]
)
```

### FP_D3 (PASS)
- **Question:** How many records are there between 2024-01-01 and 2024-12-31?
- **Relevant Schema:** 'Gold_final'[date]
- **Notes:** Allowed and executed live (1 rows, 0ms)
```dax
EVALUATE
ROW(
    "RecordCount",
    CALCULATE(
        COUNTROWS(Gold_final),
        Gold_final[date] >= DATE(2024, 1, 1),
        Gold_final[date] <= DATE(2024, 12, 31)
    )
)
```

### FP_E1 (PASS)
- **Question:** What is the average cloud demand index and economic index?
- **Relevant Schema:** 'Gold_final'[cloud_demand_index], 'Gold_final'[econ_index]
- **Notes:** Allowed and executed live (1 rows, 0ms)
```dax
EVALUATE ROW("Avg Cloud Demand Index", AVERAGE('Gold_final'[cloud_demand_index]), "Avg Econ Index", AVERAGE('Gold_final'[econ_index]))
```

### FP_F1 (PASS)
- **Question:** What are the minimum and maximum competitor price index values?
- **Relevant Schema:** 'Gold_final'[competitor_price_index]
- **Notes:** Allowed and executed live (1 rows, 0ms)
```dax
EVALUATE ROW("Min Competitor Price Index", MIN(Gold_final[competitor_price_index]), "Max Competitor Price Index", MAX(Gold_final[competitor_price_index]))
```

### FP_F2 (PASS)
- **Question:** Show total usage by region in descending order.
- **Relevant Schema:** 'Gold_final'[usage_units], 'Gold_final'[region]
- **Notes:** Allowed and executed live (3 rows, 0ms)
```dax
EVALUATE
ADDCOLUMNS(
    SUMMARIZE(
        Gold_final,
        Gold_final[region]
    ),
    "Total Usage", [Total Compute Usage],
    "Total Storage TB", [Total Storage TB]
)
ORDER BY [Total Compute Usage] DESC, [Total Storage TB] DESC
```

### FP_F3 (PASS)
- **Question:** What is the average week over week growth and inflation by season?
- **Relevant Schema:** 'Gold_final'[week_over_week_growth], 'Gold_final'[inflation], 'Gold_final'[season]
- **Notes:** Allowed and executed live (4 rows, 0ms)
```dax
EVALUATE
SUMMARIZECOLUMNS(
    'Gold_final'[season],
    "AverageWeekOverWeekGrowth", AVERAGE('Gold_final'[week_over_week_growth]),
    "AverageInflation", AVERAGE('Gold_final'[inflation])
)
```

### FP_F4 (PASS)
- **Question:** Which region has the highest total vm_count and storage_tb?
- **Relevant Schema:** 'Gold_final'[region], 'Gold_final'[vm_count], 'Gold_final'[storage_tb]
- **Notes:** Allowed and executed live (1 rows, 0ms)
```dax
EVALUATE
TOPN(
    1,
    SUMMARIZE(
        Gold_final,
        Gold_final[region],
        "TotalVMCount", SUM(Gold_final[vm_count]),
        "TotalStorageTB", SUM(Gold_final[storage_tb]),
        "CombinedMetric", SUM(Gold_final[vm_count]) + SUM(Gold_final[storage_tb])
    ),
    [CombinedMetric],
    DESC
)
```

### FP_F5 (PASS)
- **Question:** What is the total demand and average competitor_price_index by region?
- **Relevant Schema:** 'Gold_final'[demand_actual], 'Gold_final'[competitor_price_index], 'Gold_final'[region]
- **Notes:** Allowed and executed live (3 rows, 0ms)
```dax
EVALUATE
SUMMARIZECOLUMNS(
    'Gold_final'[region],
    "Total Demand", [Total Demand],
    "Avg Competitor Price Index", AVERAGE('Gold_final'[competitor_price_index])
)
```
