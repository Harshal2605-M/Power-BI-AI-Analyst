# Generalization Audit — Power BI MCP AI Analyst

## 1. Executive Summary

This audit evaluates whether **Power BI MCP AI Analyst** operates as a genuinely general-purpose semantic model analyst without depending on the current `demandforecastingazure.pbix` evaluation fixture.

**Overall Generalization Readiness:** **Mostly Generic, with 2 Confirmed Production Hardcoded Dependencies and 5 Generalization Risks.**

- **What is already generic:** The core metadata discovery pipeline (`measureDiscovery.cjs`, `relationshipDiscovery.cjs`, `dateIntelligence.cjs`), schema-scoped caching (`server.cjs`), DAX object/intent validation (`schemaGrounding.cjs`), pre-execution gate, and the Phase 4 evaluation runner (`evaluation/phase4/phase4_runner.cjs`) are model-agnostic and adapt dynamically to arbitrary tables, columns, measures, relationships, and date structures.
- **What is hardcoded in production:**
  1. `schemaPrompt.cjs` embeds Azure Demand Forecasting identifiers (`'Gold_final'[region]`, `usage_units`, `peak_usage_units`, `service`, `region`, `"East US"`, `"Compute"`) as prompt examples sent to Gemini for every connected model.
  2. `src/App.tsx` constructs a hardcoded Sales/Finance fallback schema (`${model}_Fact`, `Dim_Calendar`, `Revenue`, `Cost`) for non-live Fabric XMLA connections.
- **Key generalization risks:** `FiscalCalendar` naming heuristic misses disconnected compound calendar names; `OrderDate` stem-matching treats `"order"` in `"order amount"` as an explicit date-role selection; `DOMAIN_BUSINESS_CONCEPTS` and date-context checks are English-only; sequential distinct-value probing can add latency on wide models.

All checks were performed **read-only** with **zero Gemini API calls**, **zero live MCP calls**, and `evaluation/phase4/phase4_budget.json` untouched at **27 / 30**.

---

## 2. Architecture Dependency Map

```mermaid
flowchart LR
  UI["src/App.tsx & PbixStudio.tsx"] -->|"/api/ask (live or customSchema)"| Server["server.cjs"]
  Server -->|"fetchFullSchema() keyed by connectedDataSource"| Discovery
  subgraph Discovery["Dynamic MCP + INFO.* Discovery (Generic)"]
    MD["measureDiscovery.cjs"]
    RD["relationshipDiscovery.cjs"]
    DI["dateIntelligence.cjs"]
  end
  Discovery --> Prompt["schemaPrompt.cjs (buildSystemPrompt) [Has Azure Examples]"]
  Discovery --> Grounding["schemaGrounding.cjs (validateDax / Intent / Gate)"]
  Prompt --> Gemini["Gemini LLM"]
  Gemini --> Grounding
  Grounding -->|"Allowed"| MCP["MCP dax_query_operations"]
  UI -.->|"Fabric XMLA fallback customSchema [Hardcoded Star Schema]"| Server
```

---

## 3. Classified Findings

### A. `HARDCODED_MODEL_DEPENDENCY` (Production)

#### `GEN-001` — Azure Identifiers in Production System Prompt
- **File & Function:** [schemaPrompt.cjs](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/schemaPrompt.cjs#L129-L132) — `buildSystemPrompt`
- **What it does:** Injects `'Gold_final'[region]`, `usage_units`, `peak_usage_units`, `service`, `region`, `"East US"`, and `"Compute"` as inline examples in `CRITICAL DAX DESIGN PRINCIPLES`.
- **Why model-specific:** These are exact table, column, and data-value names from `demandforecastingazure.pbix`.
- **Scope:** Production (every live `/api/ask` call).
- **Behavior on another model:** Confirmed in offline Scenario A (Sales Analytics): the generated Sales prompt still contained Azure-specific identifiers (`promptContainsAzureExamples: true`).
- **Recommended correction:** Replace with generic placeholders (`'FactTable'[Category]`, `"CategoryA"`) or dynamically sample 1–2 examples from `schema.tables`.

#### `GEN-002` — Hardcoded Fabric XMLA Fallback Schema in Frontend
- **File & Function:** [src/App.tsx](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/src/App.tsx#L413-L446) & [src/App.tsx](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/src/App.tsx#L538-L550) — `handleConnectFabric`, `handleExecuteQuestion`
- **What it does:** Fabricates a fixed star schema (`${model}_Fact` with `Revenue`, `UnitsSold`, `Cost`, `Region`, `Category`, `FiscalPeriod`, `Dim_Calendar`, and 4 measures) and submits it as `customSchema` to `/api/ask` when Fabric XMLA is used without a live MCP desktop connection.
- **Why model-specific:** Assumes every cloud Fabric semantic model has the same Sales/Finance tables, columns, and measures.
- **Scope:** Production frontend.
- **Behavior on another model:** An HR, Inventory, or Forecasting Fabric model queried in this mode is simulated against a fabricated Revenue/Cost schema instead of its real schema.
- **Recommended correction:** Discover Fabric XMLA metadata dynamically via `fetchFullSchema()` / `/api/schema` through the MCP bridge rather than hardcoding `customSchema`.

---

### B. `POTENTIAL_GENERALIZATION_RISK` (Production)

#### `GEN-003` — Calendar Name Heuristic Misses Compound Names When Disconnected
- **File & Function:** [dateIntelligence.cjs](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/dateIntelligence.cjs#L58-L61) — `classifyDateRole`
- **What it does:** Uses `/\b(calendar|datetable|dim_?date)\b/i` when a table is not marked `DataCategory="Time"` and has no Many-to-One date relationship.
- **Behavior on another model:** Verified in Scenario B: `FiscalCalendar` was detected when connected via Many-to-One relationship (`fiscalCalendarDetectedViaRel: true`), but missed when disconnected without `DataCategory="Time"` (`disconnectedFiscalCalendarDetectedAsCalendar: false`).
- **Recommended correction:** Match `/(calendar|datetable|dim_?date|date_?dim)/i` while keeping the `columnCount <= 12` guard.

#### `GEN-004` — Date-Role Stem Matching Collides With Fact Entity Nouns
- **File & Function:** [dateIntelligence.cjs](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/dateIntelligence.cjs#L408-L415) — `assessDateIntelligenceReadiness`
- **What it does:** Strips `date` from column names and stem-matches remaining tokens (e.g., `OrderDate` → `order`) against the question.
- **Behavior on another model:** Verified in Scenario C (`Orders` table with `OrderDate`, `ShipDate`, `CreatedAt`): `"Show monthly order amount"` matched `OrderDate` via `"order"`, bypassing `multiple_date_columns` clarification (`ambiguousMultiDateClarification: false`).
- **Recommended correction:** Require full column-name match or date-role phrasing (`by order date`, `order date`) before treating a shared entity noun as an explicit date-role choice.

#### `GEN-005` — Fixed English Concept List & Strict Literal Filter Grounding
- **File & Function:** [schemaGrounding.cjs](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/schemaGrounding.cjs#L17-L37) & [schemaGrounding.cjs](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/schemaGrounding.cjs#L608-L677)
- **What it does:** `DOMAIN_BUSINESS_CONCEPTS` checks 19 English concepts against `index.allTokens`; `validateIntentToSchemaGrounding` requires inline equality literals to appear in the question or `schema.synonyms`.
- **Behavior on another model:** Sales/Finance concepts in the 19-item list pass automatically when present in schema (verified in Scenarios A & B). Concepts outside the list or non-English terms rely on Gemini + `validateDaxAgainstSchema`, and paraphrased filter values without synonyms are blocked as `unrequested_inline_filter`.

#### `GEN-006` — English-Only Month & Year Extraction in Date-Context Check
- **File & Function:** [schemaGrounding.cjs](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/schemaGrounding.cjs#L758-L790) — `validateIntentToSchemaGrounding`
- **What it does:** Checks `missing_requested_date_context` using English month names (`january`–`december`) and 4-digit years (`19xx`/`20xx`).
- **Behavior on another model:** Fiscal period requests (`FY25`, `P01`, `Q1`) or non-English month names do not trigger this post-check.

#### `GEN-007` — Sequential Distinct-Value Probing on Wide Models
- **File & Function:** [server.cjs](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/server.cjs#L502-L523) — `fetchFullSchema`
- **What it does:** Executes `TOPN(26, DISTINCT(...))` sequentially for every `String`/`Text` column in user tables on cold schema fetch.
- **Behavior on another model:** Safe (errors are caught), but adds cold-start latency on enterprise models with many text columns.

---

### C. `GENERIC_LOGIC` (Production & Evaluation Runner)

- **[measureDiscovery.cjs](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/measureDiscovery.cjs):** Dynamically discovers 0, 1, or N measures via `measure_operations(List)` (without `tableName`) + `INFO.MEASURES()` + `INFO.TABLES()`.
- **[relationshipDiscovery.cjs](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/relationshipDiscovery.cjs):** Handles 0..N relationships, `One-to-Many`, `Many-to-One`, `Many-to-Many`, `One-to-One`, `Active`/`Inactive`, `Single`/`Both` cross-filtering, and computes `disconnectedUserTables` dynamically.
- **[dateIntelligence.cjs](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/dateIntelligence.cjs):** Dynamically discovers `Date`/`DateTime` columns, profiles `MIN`/`MAX`/`DistinctDays`/`gapCount`, and classifies roles without assuming `DateTable[Date]`.
- **[schemaGrounding.cjs](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/schemaGrounding.cjs):** Dynamically indexes arbitrary tables/columns/measures/synonyms and validates DAX references, `VAR`s, `ORDER BY` aliases, and multi-key `TOPN` sort scopes.
- **[server.cjs](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/server.cjs):** Caches schemas per `connectedDataSource`, discovers local Power BI Desktop instances dynamically, and verifies PBIX identity via normalized window title + dynamic table overlap.
- **[src/db/daxEngine.ts](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/src/db/daxEngine.ts), [src/db/mockData.ts](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/src/db/mockData.ts), [src/services/llmService.ts](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/src/services/llmService.ts), [src/services/daxGenerator.ts](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/src/services/daxGenerator.ts):** Generic client/UI utilities with no hardcoded Azure schema.
- **[evaluation/phase4/phase4_runner.cjs](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/evaluation/phase4/phase4_runner.cjs):** Fully parameterized by `schema`, `cases`, `model`, `promptVersion`, `BudgetManager`, and `ResponseCache`.

---

### D. `TEST_FIXTURE_ONLY`

- `evaluation/golden_dataset/*`, `evaluation/phase1/*`, `evaluation/phase2/*`, `evaluation/phase3/*`, and `evaluation/phase4/run_*.cjs` / reports contain `demandforecastingazure.pbix` table, column, and measure names solely as evaluation fixtures and reference queries.

---

## 4. Architectural Questions

1. **Schema discovery:** **Yes.** `fetchFullSchema()` discovers tables, columns, measures, relationships, low-cardinality distinct values, and date profiles dynamically for any connected model.
2. **Measure understanding:** **Yes.** `discoverMeasuresFromModel()` and `schemaPrompt.cjs` extract arbitrary measure names, home tables, DAX formulas, descriptions, and internal filter Scope Notes without knowing measure names in advance.
3. **Filter grounding:** **Yes, with a caveat.** `validateIntentToSchemaGrounding()` dynamically extracts `[col] = "lit"` predicates from discovered measure formulas and compares inline DAX filters against the question and `schema.synonyms`, without fixed column/value names. However, paraphrased filter values without synonyms are blocked.
4. **Relationships:** **Yes.** `discoverRelationshipsFromModel()` and `schemaPrompt.cjs` represent `One-to-Many`, `Many-to-One`, `Many-to-Many`, `One-to-One`, `Active`/`Inactive` (`USERELATIONSHIP`), `Single`/`Both` cross-filtering, and `disconnectedUserTables` generically.
5. **Date intelligence:** **Yes, with two minor risks.** `dateIntelligence.cjs` discovers `Date`/`DateTime` columns and calendar tables via `DataCategory="Time"`, relationship cardinality, and naming hints without assuming `DateTable[Date]`, though compound names (`FiscalCalendar` when disconnected) and entity-noun stem collisions (`OrderDate` vs `"order amount"`) need refinement.
6. **DAX generation:** **Mostly.** The structure is dynamic, but `schemaPrompt.cjs` still carries 4 lines of Azure-specific examples (`GEN-001`).
7. **Validation:** **Yes.** `validateDaxAgainstSchema()` and `evaluatePreExecutionGate()` validate arbitrary discovered tables/columns/measures and block unknown or unrequested objects before MCP execution.
8. **Evaluation:** **Yes.** `phase4_runner.cjs` accepts any `schema` and `cases` array without touching production code.

---

## 5. Offline Synthetic Schema Fixture Results

Executed offline (no Gemini, no MCP) against `measureDiscovery.cjs`, `relationshipDiscovery.cjs`, `dateIntelligence.cjs`, `schemaPrompt.cjs`, and `schemaGrounding.cjs`:

| Scenario | Key Checks | Observed Result |
|---|---|---|
| **A. Sales Analytics** (`SalesFact`, `Customer`, `Product`, `Calendar`, Revenue measures) | Discovery, Revenue/Customer supported, Churn blocked, valid DAX allowed, unrequested `[Enterprise Revenue]` blocked, YTD readiness, prompt check | `measuresDiscovered=2`, `relationshipsDiscovered=3`, `revenueSupported=true`, `churnBlocked=true`, `validDaxAllowed=true`, `unrequestedMeasureFilterBlocked=true`, `dateReadinessStatus="fully_supported"`, **`promptContainsAzureExamples=true` (`GEN-001`)** |
| **B. Financial Analytics** (`Transactions`, `Accounts`, `CostCenter`, `FiscalCalendar`, Profit/Expense measures) | Profit/Expense supported, Salary blocked, `FiscalCalendar` detection (connected vs disconnected), inherited IT filter blocked | `profitAndExpenseSupported=true`, `salaryBlocked=true`, `fiscalCalendarDetectedViaRel=true`, **`disconnectedFiscalCalendarDetectedAsCalendar=false` (`GEN-003`)**, `dateReadinessStatus="fully_supported"`, `inheritedItFilterBlocked=true` |
| **C. Edge-Case Model** (0 measures, no calendar, `AuditLog`/`ExchangeRates` disconnected, `Orders` with 3 dates, M2M `Both`) | 0-measure handling, M2M `Both`, disconnected list, multi-date clarification (`"Show monthly order amount"` vs `"by OrderDate"`), measureless DAX valid | `measuresDiscovered=0`, `m2mCardinality="Many-to-Many"`, `m2mCrossFilter="Both"`, `disconnectedTables=["AuditLog","ExchangeRates"]`, `promptHandlesNoMeasures=true`, `promptIncludesM2M=true`, **`ambiguousMultiDateClarification=false` (`GEN-004`)**, `explicitDateRoleSupported=true`, `daxWithoutMeasuresValid=true` |

---

## 6. Recommended Remediation Priorities

1. **Priority 1 (`GEN-001`):** Remove Azure-specific table/column/value examples from `schemaPrompt.cjs` lines 129–132 and replace with generic placeholders or dynamically sampled schema examples.
2. **Priority 2 (`GEN-002`):** Remove the hardcoded Fabric XMLA `customSchema` fallback from `src/App.tsx` and use dynamic MCP schema discovery.
3. **Priority 3 (`GEN-003`, `GEN-004`):** Broaden calendar-name matching for compound names like `FiscalCalendar` and tighten date-role stem matching in `dateIntelligence.cjs` so fact nouns (`"order amount"`) do not falsely resolve `OrderDate`.
4. **Priority 4 (`GEN-005`–`GEN-007`):** Add fiscal-period patterns to `missing_requested_date_context` and bound distinct-value probing in `server.cjs` for wide enterprise models.
