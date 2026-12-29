# Generalization Readiness Audit — Power BI MCP AI Analyst

**Overall Verdict:** **READY WITH LIMITATIONS**

---

## 1. Executive Summary

A strict **read-only audit** was conducted after Generalization Remediation Parts 1–4 with **zero Gemini API calls**, **zero live Power BI MCP calls**, **zero file modifications** to production/test/historical artifacts, and `phase4_budget.json` untouched at **27 / 30**.

- **Production Hardcoding (`GR-001` — `PASS`):** All Azure Demand Forecasting identifiers (`Gold_final`, `Storage_Gold`, `usage_units`, `demand_actual`, `peak_usage_units`, `East US`, `West Europe`, `Central India`, `Compute`, `Storage`) and fabricated Fabric schemas are absent from production code.
- **Dynamic Schema Discovery & `GEN-003`/`GEN-004`/`GEN-006`/`GEN-007` (`GR-002`, `GR-003`, `GR-004`, `GR-006`, `GR-007` — `PASS`):** Measures, relationships, compound/multiple calendars, explicit date-role selection, numeric/abbreviated/fiscal/locale date periods, and bounded concurrent column-value discovery all operate generically.
- **Special Audit of `GEN-005` (`GR-005` — `PARTIAL`):** While concepts in `DOMAIN_BUSINESS_CONCEPTS` (25 items) or `schema.domainConcepts` are dynamically grounded against `index.allTokens` and `synonyms`, `DOMAIN_BUSINESS_CONCEPTS` remains an authoritative fixed English list for deterministic pre-LLM refusal; `m.expression` is not indexed into `allTokens`; and `classifyConceptGrounding()` is not yet wired into `executeGroundedAsk()`.
- **Fabric XMLA Live Auth (`GR-008` — `NOT_VERIFIED`):** Non-fallback failure handling is verified in code, but live XMLA Entra ID / OAuth authentication was not tested offline.
- **Synthetic Fixtures & Historical Integrity (`GR-009`, `GR-010` — `PASS`):** Sales, Financial, Telecom, Shipments, and Edge-Case fixtures test genuinely distinct models; `GD008`, `GD064`, `P4_009`, and `P4_010` remain `FAIL` (unresolved); Stage 5 has not been executed; `phase4_budget.json` remains `27 / 30`.

---

## 2. Findings Summary Table

| Finding ID | File & Function | Status | Summary |
|---|---|---|---|
| `GR-001` | `schemaPrompt.cjs`, `server.cjs`, `src/App.tsx` | **PASS** | Zero Azure identifiers or fabricated fallback schemas in production code |
| `GR-002` | `measureDiscovery.cjs`, `relationshipDiscovery.cjs`, `server.cjs`, `schemaPrompt.cjs` | **PASS** | Full dynamic discovery & schema-driven prompt generation |
| `GR-003` | `dateIntelligence.cjs` (`classifyDateRole`, `assessDateIntelligenceReadiness`) | **PASS** | Evidence-based compound/multiple calendar detection |
| `GR-004` | `dateIntelligence.cjs` (`isExplicitDateRoleMention`, `assessDateIntelligenceReadiness`) | **PASS** | Subject nouns (`"order amount"`) separated from explicit date roles |
| `GR-005` | `schemaGrounding.cjs` (`DOMAIN_BUSINESS_CONCEPTS`, `detectUnsupportedConcepts`, `classifyConceptGrounding`) | **PARTIAL** | Fixed 25-item English vocabulary still governs deterministic pre-LLM refusal; `classifyConceptGrounding` not wired into `executeGroundedAsk()` |
| `GR-006` | `schemaGrounding.cjs` (`validateIntentToSchemaGrounding`) | **PASS** | Full/abbrev months, `localeMonths`, numeric dates, fiscal periods + comment/alias immunity |
| `GR-007` | `schemaValueDiscovery.cjs`, `server.cjs` (`fetchFullSchema`) | **PASS** | Bounded concurrency (`3`), `maxQueries=15`, timeout (`2500ms`), non-exhaustive flags, `_inFlightBySource` dedup |
| `GR-008` | `server.cjs` (`/api/connect-fabric`), `src/App.tsx` | **NOT_VERIFIED** | Non-fallback error path verified statically; live Fabric XMLA Entra ID auth untested offline |
| `GR-009` | `evaluation/generalization/generalization_part1..4.test.cjs` | **PASS** | Distinct domain fixtures (Sales, Finance, Telecom, Shipments, Edge-Case M2M/0-measure) |
| `GR-010` | `evaluation/phase4/phase4_budget.json`, `remediation_live_retest.json`, `stage2_results.json` | **PASS** | Budget `27/30`, Stage 5 not executed, `GD008`/`GD064`/`P4_009`/`P4_010` still `FAIL` |

---

## 3. Detailed Audit Evidence

### 1. Production Hardcoding (`GR-001` — `PASS`)
Read-only `Select-String` across `schemaPrompt.cjs`, `schemaGrounding.cjs`, `measureDiscovery.cjs`, `relationshipDiscovery.cjs`, `dateIntelligence.cjs`, `schemaValueDiscovery.cjs`, `server.cjs`, and `src/` found **0** references to `Gold_final`, `Storage_Gold`, `Compute_Gold`, `usage_units`, `demand_actual`, `peak_usage_units`, `East US`, `West Europe`, `Central India`, `Compute`, `Storage`, or `demandforecastingazure` (the single match at `schemaPrompt.cjs:211` is the English verb `"compute"`). `src/App.tsx` no longer constructs `defaultFabricTables` or `customSchema`.

### 2. `GEN-005` Deep-Dive (`GR-005` — `PARTIAL`)
- **What works dynamically:** When a concept in `DOMAIN_BUSINESS_CONCEPTS` (or `schema.domainConcepts`) appears in a question, `conceptSupportedInSchema()` checks `index.synonyms` and `index.allTokens` (built from table names, column names/descriptions, and measure names/descriptions). Thus `[Customer Churn Rate]` is approved on a Telecom model and blocked on a Sales model.
- **Remaining limitation:** `DOMAIN_BUSINESS_CONCEPTS` (25 English items) is still the authoritative list for deterministic pre-LLM refusal. Unfamiliar domain metrics outside those 25 items (e.g., `"hospital readmission"`, `"SLA breach"`) are not deterministically pre-checked against model metadata (`detectUnsupportedConcepts` returns `supported: true` and relies on Gemini + `validateDaxAgainstSchema`). Additionally, `buildSchemaIndex()` does not index `m.expression`, and `classifyConceptGrounding()` is not yet wired into `executeGroundedAsk()`.

### 3. Existing Evaluation Integrity (`GR-010` — `PASS`)
- `evaluation/phase4/phase4_budget.json`: `callsDispatched = 27`, `maxGeminiCalls = 30`, `halted = false`.
- Stage 5: No `stage5*` files exist; not executed.
- Unresolved cases verified intact: `GD008`, `P4_009`, `P4_010` (`outcome: "FAIL"` in `remediation_live_retest.json`), `GD064` (`outcome: "FAIL"` in `stage2_results.json`).

---

## 4. Recommended Next Actions

1. **Ready for Demand Forecasting Integration Validation** with the documented `GEN-005` caveat (deterministic pre-LLM refusal covers the 25-item `DOMAIN_BUSINESS_CONCEPTS` + `schema.domainConcepts`, while other unseen concepts are guarded post-LLM by `validateDaxAgainstSchema()`).
2. *(Optional follow-up)* Wire `classifyConceptGrounding()` into `executeGroundedAsk()` and index `m.expression` tokens if pre-LLM ambiguity/concept refusal is desired for arbitrary domain KPIs.
3. Await explicit user authorization before any live Demand Forecasting validation or Stage 5 execution.
