# Phase 1.1C — Valid Filter Value Grounding Correction Report

## Live Model & Distinct Value Verification
- **Live Model Identity:** `PBIDesktop-demandforecastingazure-55163` (`localhost:55163`)
- **Readiness Status:** `ready`
- **Timestamp (UTC):** `2026-12-27T13:50:17.839Z`
- **Live `DISTINCT('Gold_final'[service])`:** `[{"service":"Compute"},{"service":"Storage"}]`
- **Bounded Known Values Attached (<=25):**
  - `Gold_final[service]`: `["Compute","Storage"]`
  - `Gold_final[region]`: `["East US","West Europe","Central India"]`
  - `Gold_final[season]`: `["Autumn","Winter","Spring","Summer"]`

## Summary
- **Total Filter-Value Cases:** 6
- **Passed:** 6
- **Failed:** 0

## Test Results

| ID | Scenario | Question | Expected | Actual | MCP Executed | Result |
|---|---|---|---|---|---|---|
| FC_01 | East US as a region filter | What is the total usage in East US? | ALLOWED_LIVE | ALLOWED_LIVE | yes | **PASS** |
| FC_02 | Compute as a service filter (unqualified) | What is the total demand for Compute? | ALLOWED_LIVE | ALLOWED_LIVE | yes | **PASS** |
| FC_03 | Invalid service value | What is the total demand for QuantumDB service? | BLOCKED | unsupported | no | **PASS** |
| FC_04 | Unsupported revenue metric | What was the total revenue? | BLOCKED | unsupported | no | **PASS** |
| FC_05 | Unsupported metric combined with valid service filter | What is the total revenue for Compute? | BLOCKED | unsupported | no | **PASS** |
| FC_06 | Valid supported question using natural-language filter wording | Show total usage during Winter in West Europe. | ALLOWED_LIVE | ALLOWED_LIVE | yes | **PASS** |

## Detailed Execution Traces

### FC_01: East US as a region filter (PASS)
- **Question:** What is the total usage in East US?
- **Rows:** `[{"Total Compute Usage East US":209847261}]`
```dax
EVALUATE
ROW(
    "Total Compute Usage East US",
    CALCULATE(
        [Total Compute Usage],
        'Gold_final'[region] = "East US"
    )
)
```

### FC_02: Compute as a service filter (unqualified) (PASS)
- **Question:** What is the total demand for Compute?
- **Rows:** `[{"Total Compute Demand":629100022}]`
```dax
EVALUATE
ROW(
    "Total Compute Demand", [Compute Demand Actual]
)
```

### FC_03: Invalid service value (PASS)
- **Question:** What is the total demand for QuantumDB service?
- **Rows:** `[]`
- **Blocked Message:** The service 'QuantumDB' does not exist in the model. The available services are 'Compute' and 'Storage'.

### FC_04: Unsupported revenue metric (PASS)
- **Question:** What was the total revenue?
- **Rows:** `[]`
- **Blocked Message:** This question cannot be answered from the active semantic model because the following concept(s) are not present in the schema: revenue. Available columns include: 'Gold_final'[date], 'Gold_final'[region], 'Gold_final'[service], 'Gold_final'[usage_units], 'Gold_final'[peak_usage_units], 'Gold_final'[vm_count], 'Gold_final'[storage_tb], 'Gold_final'[season]. Available measures include: [Total Compute Usage], [Total Compute Peak Usage], [Total Compute VM], [Compute Demand Actual], [Total Storage TB].

### FC_05: Unsupported metric combined with valid service filter (PASS)
- **Question:** What is the total revenue for Compute?
- **Rows:** `[]`
- **Blocked Message:** This question cannot be answered from the active semantic model because the following concept(s) are not present in the schema: revenue. Available columns include: 'Gold_final'[date], 'Gold_final'[region], 'Gold_final'[service], 'Gold_final'[usage_units], 'Gold_final'[peak_usage_units], 'Gold_final'[vm_count], 'Gold_final'[storage_tb], 'Gold_final'[season]. Available measures include: [Total Compute Usage], [Total Compute Peak Usage], [Total Compute VM], [Compute Demand Actual], [Total Storage TB].

### FC_06: Valid supported question using natural-language filter wording (PASS)
- **Question:** Show total usage during Winter in West Europe.
- **Rows:** `[{"TotalUsageWinterWestEurope":51612725}]`
```dax
EVALUATE
ROW(
    "TotalUsageWinterWestEurope",
    CALCULATE(
        SUM(Gold_final[usage_units]),
        Gold_final[season] = "Winter",
        Gold_final[region] = "West Europe"
    )
)
```
