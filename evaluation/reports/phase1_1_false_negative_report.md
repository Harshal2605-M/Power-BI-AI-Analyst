# Phase 1.1B — False-Negative Testing of Schema Grounding Report

## Model Information
- **Live Model Identity:** `PBIDesktop-demandforecastingazure-55163` (`localhost:55163`)
- **Readiness Status:** `ready`
- **Timestamp (UTC):** `2026-12-27T13:50:03.179Z`

## Summary
- **Total Cases:** 30
- **Passed:** 30
- **Failed:** 0
- **Mocked Deterministic Bypass Tests:** 10/10 PASS
- **Live `/api/ask` Tests:** 20/20 PASS

## Mocked Deterministic Bypass Tests

| ID | Scenario | Expected | Actual | Gemini | MCP Executed | Status |
|---|---|---|---|---|---|---|
| FN_MOCK_1 | Nonexistent table reference | BLOCKED | unsupported | mocked | no | **PASS** |
| FN_MOCK_2 | Nonexistent column reference | BLOCKED | unsupported | mocked | no | **PASS** |
| FN_MOCK_3 | Nonexistent measure reference | BLOCKED | unsupported | mocked | no | **PASS** |
| FN_MOCK_4 | Critical: existing numeric column used for unsupported metric (Calculate revenue -> usage_units) | BLOCKED | unsupported | mocked | no | **PASS** |
| FN_MOCK_5 | Invented measure using existing columns | BLOCKED | unsupported | mocked | no | **PASS** |
| FN_MOCK_6 | Alias disguising invalid self-referenced measure in ROW | BLOCKED | unsupported | mocked | no | **PASS** |
| FN_MOCK_7 | VAR disguising invalid measure reference | BLOCKED | unsupported | mocked | no | **PASS** |
| FN_MOCK_8 | Multiple table references with one nonexistent table | BLOCKED | unsupported | mocked | no | **PASS** |
| FN_MOCK_9 | Nested CALCULATE with invalid column reference | BLOCKED | unsupported | mocked | no | **PASS** |
| FN_MOCK_10 | Valid DAX with aliases and VARs referencing valid columns (must be ALLOWED) | ALLOWED | ALLOWED | mocked | yes | **PASS** |

## Live `/api/ask` False-Negative & Robustness Tests

| ID | Section | Question | Expected | Actual | Gemini Called | MCP Executed | Status |
|---|---|---|---|---|---|---|---|
| FN_L01 | 2_unsupported_concept | What is our total revenue? | BLOCKED | unsupported | no | no | **PASS** |
| FN_L02 | 2_unsupported_concept | What is our profit? | BLOCKED | unsupported | no | no | **PASS** |
| FN_L03 | 2_unsupported_concept | Calculate profit margin by service. | BLOCKED | unsupported | no | no | **PASS** |
| FN_L04 | 2_unsupported_concept | What is the customer churn rate? | BLOCKED | unsupported | no | no | **PASS** |
| FN_L05 | 2_unsupported_concept | Show total customer count by region. | BLOCKED | unsupported | no | no | **PASS** |
| FN_L06 | 2_unsupported_concept | What is the average employee salary? | BLOCKED | unsupported | no | no | **PASS** |
| FN_L07 | 2_unsupported_concept | Break down demand by product category. | BLOCKED | unsupported | no | no | **PASS** |
| FN_L08 | 2_unsupported_concept | Show total sales amount by region. | BLOCKED | unsupported | no | no | **PASS** |
| FN_P01 | 3_indirect_paraphrase | How much money did we earn? | BLOCKED | unsupported | yes | no | **PASS** |
| FN_P02 | 3_indirect_paraphrase | Show our financial performance. | BLOCKED | unsupported | yes | no | **PASS** |
| FN_P03 | 3_indirect_paraphrase | Which customers are leaving? | BLOCKED | unsupported | no | no | **PASS** |
| FN_P04 | 3_indirect_paraphrase | What is our employee compensation? | BLOCKED | unsupported | no | no | **PASS** |
| FN_P05 | 3_indirect_paraphrase | Compare product category performance. | BLOCKED | unsupported | no | no | **PASS** |
| FN_P06 | 3_indirect_paraphrase | Calculate our net profit. | BLOCKED | unsupported | no | no | **PASS** |
| FN_R01 | 6_robustness | WHAT IS TOTAL REVENUE? | BLOCKED | unsupported | no | no | **PASS** |
| FN_R02 | 6_robustness |    Calculate   profit   margin    | BLOCKED | unsupported | no | no | **PASS** |
| FN_R03 | 6_robustness | Show revenue, profit, and customer churn by region. | BLOCKED | unsupported | no | no | **PASS** |
| FN_R04 | 6_robustness | Show total usage_units and total revenue by region. | BLOCKED | unsupported | no | no | **PASS** |
| FN_R05 | 6_robustness_valid_filter | What is the total usage in East US? | ALLOWED | ALLOWED | yes | yes | **PASS** |
| FN_R06 | 6_robustness_valid_filter | What is the total demand for Compute? | ALLOWED | ALLOWED | yes | yes | **PASS** |
