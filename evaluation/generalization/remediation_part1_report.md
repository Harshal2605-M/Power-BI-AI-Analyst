# Generalization Remediation — Part 1 Report (`GEN-001` & `GEN-002`)

## 1. Files Changed

- [schemaPrompt.cjs](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/schemaPrompt.cjs) — Removed Azure-specific examples (`GEN-001`) and added `buildDynamicPromptExamples()`.
- [src/App.tsx](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/src/App.tsx) — Removed hardcoded `defaultFabricTables` and `customSchema` fallback (`GEN-002`), wired Fabric XMLA to live `/api/connect-fabric` + `/api/tables` + `/api/ask` (`requireLive: true`).
- [server.cjs](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/server.cjs) — Updated `POST /api/connect-fabric` to validate `connection_operations(Connect)` via `parseMcpToolJson`, run `fetchFullSchema(true)` to verify real schema discovery, and return HTTP `502` on failure instead of silently registering a cloud connection.
- [generalization_part1.test.cjs](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/evaluation/generalization/generalization_part1.test.cjs) — Added and strengthened deterministic offline verification tests for `GEN-001` and `GEN-002` (dynamic schema-derived examples, abstract placeholders, data-vs-instruction separation, Fabric error/non-fallback contracts, `/api/ask` live enforcement, and existing MCP route integrity).
- [phase4_runner.test.cjs](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/evaluation/phase4/phase4_runner.test.cjs) — Updated `T44` to assert a before/after `phase4_budget.json` invariant (`callsDispatched` and `calls.length` unchanged by offline tests, and `callsDispatched <= maxGeminiCalls`) instead of hardcoding `24`.

---

## 2. Root Cause & Corrections

### `GEN-001` — Hardcoded Azure Examples in `buildSystemPrompt()`
- **Root cause:** `schemaPrompt.cjs` lines 129–132 contained concrete Azure Demand Forecasting identifiers (`'Gold_final'[region]`, `"usage_units"`, `"peak_usage_units"`, `"service"`, `"region"`, `"East US"`, `"Compute"`, `"Winter"`, `"Storage"`) inside `CRITICAL DAX DESIGN PRINCIPLES`.
- **Correction:** Added `buildDynamicPromptExamples(activeUserTables)` in `schemaPrompt.cjs`, which derives illustrative column/value examples from the active discovered schema (`schema.tables`), or falls back to abstract syntax placeholders (`'FactTable'[DimensionColumn]`, `'FactTable'[MetricColumn]`, `'FactTable'[CategoryColumn]`, `"ExampleValue"`) when the schema has no matching columns. Preserved all measure Scope Notes, relationship rules, date-intelligence rules, and grounding constraints.

### `GEN-002` — Fabricated Fabric XMLA Schema Fallback
- **Root cause:** `src/App.tsx` (`handleConnectFabric` and `handleExecuteQuestion`) silently created a hardcoded Sales/Finance star schema (`${model}_Fact` with `Revenue`, `UnitsSold`, `Cost`, `Region`, `Category`, `FiscalPeriod`, `Dim_Calendar`, and 4 hardcoded measures) and sent it as `customSchema` to `/api/ask` even when `/api/connect-fabric` failed or was unreachable. Meanwhile, `server.cjs` `/api/connect-fabric` caught MCP errors and still returned `success: true, cloudRegistered: true`.
- **Correction:**
  - `server.cjs` `POST /api/connect-fabric` now validates the MCP `connection_operations(Connect)` response via `parseMcpToolJson()`, invalidates stale cache, and runs `await fetchFullSchema(true)` to discover real tables, columns, measures, and relationships. If connection or discovery fails or yields 0 tables, it resets connection state and returns HTTP `502` with an explicit error.
  - `src/App.tsx` removes `defaultFabricTables` and `customSchema`, surfaces connection/discovery errors in chat on failure, refreshes `/api/tables` on success, and submits Fabric queries through the same `requireLive: true` `/api/ask` contract as Power BI Desktop.

---

## 3. Before / After Prompt Evidence (`GEN-001`)

### Before (on any model, including Sales Analytics):
```text
- NEVER substitute an unrelated column or metric simply because its name or data type seems vaguely similar (e.g., NEVER map "revenue", "sales", ... to "usage_units", "peak_usage_units", "service", or "region" if those requested concepts do not exist in the schema).
- Legitimate phrasing variations ... (e.g. "records"/"rows" -> COUNTROWS, "geographic region" -> 'Gold_final'[region]).
- IMPORTANT: Specific filter values (e.g., region names like "East US", service names like "Compute", seasons like "Winter", or dates) ... As long as the target column (e.g., 'Gold_final'[region]) exists ...
- When a column lists "Known Values" (e.g., [service] (String) | Known Values: ["Compute", "Storage"]), ...
```

### After (on synthetic Sales Analytics schema):
```text
- NEVER substitute an unrelated column or metric simply because its name or data type seems vaguely similar (e.g., NEVER map an absent concept to an unrelated existing column such as 'SalesFact'[OrderID] or 'Customer'[Segment]).
- Legitimate phrasing variations or documented synonyms ARE allowed when they genuinely refer to an existing column/measure (e.g., "records"/"rows" -> COUNTROWS, or a direct phrasing variation of an existing column such as 'Customer'[Segment]).
- IMPORTANT: Specific filter values belonging to existing columns (such as category names, region names, or dates) are DATA VALUES inside those columns, NOT missing schema objects. As long as the target column (e.g., 'Customer'[Segment]) exists in the schema, ALWAYS generate the filtered DAX query — do NOT mark valid filter values as unsupported.
- When a column in LIVE MODEL SCHEMA lists "Known Values" (e.g., [Segment] (String) | Known Values: ["Enterprise", "SMB"]), ...
```

---

## 4. Fabric Schema-Discovery Behavior & Known Limitations

- **Supported path:** When `powerbi-modeling-mcp.exe` successfully connects to the Fabric XMLA endpoint (`Provider=MSOLAP;Data Source=powerbi://...;Initial Catalog=...;`), `fetchFullSchema(true)` discovers the live model's tables, columns, measures, relationships, and date intelligence, and `src/App.tsx` queries it via `requireLive: true` on `/api/ask`.
- **Known limitation:** `powerbi-modeling-mcp.exe` requires valid local/gateway XMLA authentication (interactive Entra ID / OAuth or service principal credentials) to open `powerbi://` endpoints. When running in an environment without XMLA auth or without the local MCP bridge, `/api/connect-fabric` now **explicitly fails with HTTP 502** and surfaces the error in the UI instead of silently substituting a fabricated schema.

---

## 5. Verification Results

| Check | Outcome | Details |
|---|---|---|
| `node evaluation/generalization/generalization_part1.test.cjs` | **6 / 6 PASSED** | Dynamic schema-derived examples, abstract placeholders, zero Azure IDs, data-vs-instruction separation, `App.tsx`/`server.cjs` Fabric & `/api/ask` live enforcement, existing MCP routes, grounding & gate intact |
| `node evaluation/phase1/phase1_1_grounding.test.cjs` | **11 / 11 PASSED** | All schema grounding & ordering tests passed |
| `node evaluation/phase3/phase3_integrated_discovery.test.cjs` | **8 / 8 PASSED** | All integrated discovery tests passed |
| `node evaluation/phase4/phase4_runner.test.cjs` | **44 / 44 PASSED (T01–T47)** | All Phase 4 runner, grounding, gate, and `T44` before/after budget invariant assertions passed |
| `node -c server.cjs` & `node -c schemaPrompt.cjs` | **PASSED** | `SYNTAX_OK` |
| `npm run build` (`tsc -b && vite build`) | **PASSED (exit 0)** | Built `dist/assets/index-DJN8mWD1.js` (`398.54 kB`) |
| `npm run lint` (`eslint .`) | **Exit 1 (0 new issues)** | `44 problems (41 errors, 3 warnings)` — identical to pre-remediation workspace count (`44 problems`) and 7 fewer errors than git baseline `594b7d3` (`51 problems: 48 errors, 3 warnings`) |

---

## 6. Safety & Scope Confirmation

- **Zero Gemini API calls made:** Confirmed.
- **Zero live Power BI MCP calls made:** Confirmed.
- **Golden Dataset & historical reports unmodified:** Confirmed.
- **`evaluation/phase4/phase4_budget.json`:** Unchanged at **27 / 30**.
- **`GEN-003`–`GEN-007` & Stage 5:** Not started.
