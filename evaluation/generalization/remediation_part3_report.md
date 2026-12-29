# Generalization Remediation — Part 3 Report (`GEN-005` & `GEN-006`)

## 1. Root Causes & Design Decisions

### `GEN-005` — Fixed Business-Concept Vocabulary (`schemaGrounding.cjs`)
- **Root cause:** `DOMAIN_BUSINESS_CONCEPTS` was limited to 19 English terms and `detectUnsupportedConcepts()` only returned a binary `supported`/`unsupported` flag, without distinguishing synonym-mapped concepts or ambiguous multi-measure matches.
- **Design decision:**
  - Extended `DOMAIN_BUSINESS_CONCEPTS` with cross-industry concepts (`utilization`, `claims`, `inventory turnover`, `loan delinquency`, `occupancy`, `manufacturing yield`) and support for model-supplied `schema.domainConcepts`. Because `conceptSupportedInSchema()` checks `index.allTokens` (tables, columns, descriptions, measures) and `index.synonyms` first, any concept present in the connected model (e.g., `[Customer Churn Rate]`, `[Network Utilization]`) is supported dynamically while absent concepts remain deterministically blocked.
  - Added `classifyConceptGrounding(question, schema)` returning a 4-way classification (`supported`, `mapped_by_synonym`, `ambiguous`, `unsupported`) to detect both synonym mappings and ambiguous multi-measure matches (e.g., `[Monthly Revenue]` vs `[Annual Revenue]`).

### `GEN-006` — English-Only Month/Year Detection (`schemaGrounding.cjs`)
- **Root cause:** `validateIntentToSchemaGrounding()` section 4 only recognized English full month names (`january`–`december`) and 4-digit calendar years (`19xx`/`20xx`).
- **Design decision:** Generalized date-expression recognition while preserving `stripDaxCommentsAndStrings()` and comment/alias immunity:
  - Full & abbreviated English months (`Jan`, `Feb`, `Sept`/`Sep`, etc.) + extensible `schema.localeMonths` mapping for non-English locales.
  - Numeric month/year formats: `YYYY-MM`, `MM/YYYY` (`M/YYYY`), and `YYYYMM`.
  - Fiscal periods (`FY2024`, `FY24`, `Fiscal Q1 2024`): validated against discovered fiscal columns/metadata (`FiscalYear`, `FiscalQuarter`, `schema.fiscalConfig`) without assuming fiscal years equal calendar years. When fiscal metadata is absent, fiscal period requests return `status: 'uncertain'` (`ambiguous_fiscal_period`) and are held at the pre-execution gate (`clarification_needed`).

---

## 2. Files Changed

- [schemaGrounding.cjs](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/schemaGrounding.cjs) — `DOMAIN_BUSINESS_CONCEPTS`, `detectUnsupportedConcepts()`, `classifyConceptGrounding()`, `validateIntentToSchemaGrounding()`.
- [generalization_part3.test.cjs](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/evaluation/generalization/generalization_part3.test.cjs) — 12 test suites covering all 14 Part 3 scenarios.

---

## 3. Tests & Results

- `node evaluation/generalization/generalization_part3.test.cjs`: **12 / 12 suites (14 scenarios) PASSED** (known measure-backed concept, unfamiliar/synonym concept, unsupported concepts, ambiguous multi-measure concept, full month, abbreviated month, `YYYYMM`, `YYYY-MM` & `MM/YYYY`, `FY2024` with and without fiscal metadata, `Fiscal Q1 2024`, comment/alias immunity, incorrect vs correct period, and `localeMonths`).
- `node evaluation/phase1/phase1_1_grounding.test.cjs`: **11 / 11 PASSED**.
- `node evaluation/phase4/phase4_runner.test.cjs`: **44 / 44 PASSED (`T01`–`T47`)**.

---

## 4. Safety & Budget Confirmation

- **Zero Gemini API calls** and **zero live Power BI MCP calls**.
- **`phase4_budget.json`:** Unchanged at **27 / 30**.
