# `GD001` Remediation — Multi-Table Discovery Implementation Report

## 1. Architecture & Design Decisions

- **Integration Point (`executeGroundedAsk()` in [schemaGrounding.cjs](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/schemaGrounding.cjs)):**
  - Integrating at `executeGroundedAsk()` ensures both `server.cjs` (`/api/ask`) and evaluation runners share the exact same deterministic multi-table discovery behavior without duplicating endpoint logic or modifying `src/App.tsx` (which already renders `columns` + `rows` + `explanation` as a comparison table and chart).
- **New Reusable Module ([multiTableDiscovery.cjs](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/multiTableDiscovery.cjs)):**
  - `detectAmbiguousRecordCountRequest(question, schema)`: Detects record-count intent + ambiguous table phrasing (`"main table"`, `"primary table"`, `"core table"`, `"fact table"`, `"default table"`, `"the table"`, `"the dataset"`, `"this model"`), while deferring to the normal path whenever a specific table or column is named.
  - `discoverQueryableUserTables(schema)`: Excludes internal date tables (`LocalDateTable_*`, `DateTableTemplate_*`) and hidden tables (`isHidden === true`), tracking excluded tables transparently.
  - `executeMultiTableRecordCounts()`: Generates escaped `EVALUATE ROW("RecordCount", COUNTROWS('<escapedTable>'))` per visible table, validates each query through `validateAskGrounding()`, `validateIntentToSchemaGrounding()`, and `evaluatePreExecutionGate()`, executes each validated query via `executeDaxFn` with per-table error isolation, never combines counts into a single total, and explains that record counts do not establish which table is the primary business table.
- **Hidden-Table Metadata ([server.cjs](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/server.cjs)):**
  - `fetchFullSchema()` now propagates `isHidden` from `table_operations(List)` and `INFO.TABLES()` (`IsHidden`) onto `schema.tables` entries.

---

## 2. Files Changed

- [multiTableDiscovery.cjs](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/multiTableDiscovery.cjs) (new)
- [schemaGrounding.cjs](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/schemaGrounding.cjs) (`executeGroundedAsk` integration)
- [server.cjs](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/server.cjs) (`isHidden` propagation in `fetchFullSchema`)
- [multi_table_discovery.test.cjs](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/evaluation/phase4/multi_table_discovery.test.cjs) (new synthetic generalization & regression tests)

---

## 3. Tests & Build Results

- `evaluation/phase4/multi_table_discovery.test.cjs`: **9 / 9 PASSED** (multiple fact tables + hidden exclusion, fact+dim+disconnected without combining totals, empty table `null -> 0`, single visible table, 0 queryable tables blocked transparently, special characters `O'Reilly Sales` / `Q1-2024 Summary`, per-table failure isolation, explicit table + `GD008` regression protection).
- **All 15 offline test suites:** **PASSED** (`multi_table_discovery`, `validator_remediation`, `generalization_part1..4`, `phase1_validation`, `phase1_1_grounding`, `phase2_validation`, `phase3_*`, `phase4_runner`).
- **Node syntax checks (`node -c`):** **PASSED** (`multiTableDiscovery.cjs`, `schemaGrounding.cjs`, `server.cjs`).
- **`npm run build`:** **PASSED** (`tsc -b && vite build`, `2.03s`).

---

## 4. Remaining Limitations & Safety Confirmation

- **Limitations:** If `INFO.TABLES()` fails and `table_operations(List)` omits `isHidden`, hidden user tables may not be flagged as hidden (internal `LocalDateTable_*`/`DateTableTemplate_*` are still excluded).
- **Safety:** Zero Gemini calls, zero live MCP calls, Golden Datasets/historical reports/reference DAX/budget unmodified, Batch 2 not executed.

Stopped after implementation and offline testing. Waiting for review before live integration validation.
