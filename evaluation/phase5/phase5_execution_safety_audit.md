# Phase 5 — Execution Safety Audit (Offline Source Review)

**Date:** 2026-12-28  
**Mode:** Read-Only Source Inspection (`server.cjs`, `schemaGrounding.cjs`, `evaluation/phase1/validator.cjs`)

---

## 1. Safety Controls Verified in Existing Code

| Control | Implementation Location | Verified Behavior |
|---|---|---|
| **Model Identity Verification** | `server.cjs` `verifyModelIdentity()` (L1427–1515) | Requires `bridge.activeConnection` & `bridge.connectedDataSource`, `tableOverlapRatio >= 0.7`, and `windowTitleMatch === true` (`normalizeModelLabel` exact match) before returning `identityStatus: 'verified'`. Unverified/mismatch models cannot enter `connected_ready`. |
| **Live Readiness Check** | `evaluation/phase1/validator.cjs` `verifyLiveModelAndSchema()` (L53–138) | Checks `/api/status` (`activeConnection` truthy, `readinessStatus === 'ready'`), retrieves `/api/schema`, verifies required tables/columns exist, and calls `/api/pbix/verify-identity`. |
| **Data-Source Pinning** | `server.cjs` `/api/query` (L1602–1608) & `/api/ask` (L1800–1808) | When `expectedDataSource` is supplied, rejects execution with `HTTP 409` if `bridge.connectedDataSource !== expectedDataSource`. |
| **Schema & Intent Grounding + Gate** | `schemaGrounding.cjs` (`validateDaxAgainstSchema`, `validateIntentToSchemaGrounding`, `evaluatePreExecutionGate` L591+) | Blocks execution deterministically if object validation fails, intent grounding is `invalid`/`uncertain`, or grounding metadata is missing. Note: In Phase 5, `evaluatePreExecutionGate()` must be re-run before `/api/query` (this catches `GD076` post-remediation). |
| **MCP Error Transparency** | `server.cjs` `executeDax()` (L589–635) | Uses `dax_query_operations` (`operation: 'Execute'`), checks `result.isError`, `payload.success === false`, `payload.error`, and `payload.errorMessage`, throwing explicitly rather than returning empty rows silently. |
| **No Auto-Retry** | `evaluation/phase4/phase4_runner.cjs` & `server.cjs` | Neither `/api/query` nor `executeDax()` retries failed DAX executions automatically. |

---

## 2. Identified Safety Gaps & Required Phase 5 Runner Guardrails

1. **`/api/query` Does Not Enforce `evaluatePreExecutionGate()` or Read-Only Syntax Check:**
   - **Observation:** `server.cjs` `/api/query` (L1577–1645) passes `req.body.query` directly to `executeDax(query)`.
   - **Risk:** If a caller submits unvalidated or non-`EVALUATE` DAX, `/api/query` will forward it to `dax_query_operations`.
   - **Required Phase 5 Guardrail (in `phase5_runner.cjs`, without modifying `server.cjs`):**
     - Re-run `validateAskGrounding()`, `validateIntentToSchemaGrounding()`, and `evaluatePreExecutionGate()` against the live `/api/schema` snapshot immediately before every `/api/query` call.
     - Enforce a strict read-only DAX syntax check: query (after stripping comments/leading whitespace) must begin with `EVALUATE` or `DEFINE ... EVALUATE` and must not contain mutating/DDL/TMSL keywords (`CREATE`, `ALTER`, `DROP`, `DELETE`, `UPDATE`, `INSERT`).
     - Never invoke `model_operations`, `table_operations`, `measure_operations`, or `relationship_operations` write operations.

2. **Mandatory `expectedDataSource` Passing:**
   - Every `/api/query` request in Phase 5 must include `expectedDataSource: verification.connectedDataSource` captured during preflight so `server.cjs` L1602 enforces `HTTP 409` if the active Power BI Desktop instance changes mid-run.

3. **Zero Gemini Dispatch Guarantee:**
   - Phase 5 must read `generatedDax` exclusively from frozen Phase 4 `v5` result JSONs and must not import or invoke `OpenAI` / Gemini SDKs or `/api/ask`.
