# Gemini DAX Generation Evaluation — Batch 1 Preparation Report (`GD001`–`GD020`)

**Recommendation:** **`NOT READY`** (Budget Insufficient: **19** fresh Gemini calls required vs. **3** remaining under `30`-call cap and **1** remaining under `28`-call pilot cap).

---

## 1. Batch 1 Configuration & Budget Summary

- **Batch Scope:** `GD001`–`GD020` (**20** cases: `10` `basic_analytics`, `10` `grouping_filtering`)
- **Evaluation Mode:** Generation-only (`daxGenerationSuccess`, `objectValidity`, `intentToSchemaGrounding`, `referenceDaxComparison`, `failureClassification` — execution success & semantic result accuracy kept separate)
- **Model:** `gemini-3.5-flash-lite`
- **Prompt Version:** `v5` (note: `schemaPrompt.cjs` was updated in Generalization Part 1, so `v5` cache keys only match `v5` + exact `schemaHash`)
- **Total Cases:** **20**
- **Valid `v5` Cache Hits:** **1** (`GD008`)
- **Stale Cache Entries (older prompt versions):** **6** (`GD001` v1, `GD004` v1, `GD006` v1, `GD010` v1/v2, `GD011` v4, `GD016` v4)
- **Cache Misses:** **13**
- **Expected Fresh Gemini Calls:** **19**
- **Estimated Token Usage (19 calls × `10,656` avg `v5` tokens/call):** **~202,464** tokens
- **Persistent Budget (`phase4_budget.json`):** **`27 / 30`** (`3` remaining project slots; `1` remaining pilot slot under `28`)
- **Remaining Budget After Batch 1 (if executed):** **`-16`** (would halt at `PHASE4_BUDGET_EXHAUSTED` after 3 calls)

---

## 2. Runner Infrastructure Behavior (`phase4_runner.cjs`)

- **Cache lookup:** `ResponseCache` keys entries by `SHA-256(question + schemaHash + model + promptVersion + generationSettings)`. Cache hits return immediately without reserving or consuming budget.
- **Budget reservation:** `BudgetManager.reserveCall()` acquires a cross-process lock, checks `halted === false` and `callsDispatched < maxGeminiCalls`, and atomically increments & persists `callsDispatched` **before** dispatching Gemini.
- **Retries & quota exhaustion:** `autoRetry` is strictly `false`. HTTP `429` or `RESOURCE_EXHAUSTED` immediately marks `halted: true` and stops execution.
- **Pre-execution gate & `GD008`:** `GD008` has a `v5` cache hit whose DAX still injects `'Gold_final'[service] = "Storage"`; `validateIntentToSchemaGrounding()` + `evaluatePreExecutionGate()` block it (`intent_grounding_failure`) and do **not** mark it as a pass.

---

## 3. Case-by-Case Batch 1 Matrix (`GD001`–`GD020`)

| Case ID | Category | Cache Status (`v5`) | Fresh Call Needed? |
|---|---|---|---|
| `GD001` | `basic_analytics` | `STALE_CACHE_ONLY (v1)` | Yes |
| `GD002` | `basic_analytics` | `CACHE_MISS` | Yes |
| `GD003` | `basic_analytics` | `CACHE_MISS` | Yes |
| `GD004` | `basic_analytics` | `STALE_CACHE_ONLY (v1)` | Yes |
| `GD005` | `basic_analytics` | `CACHE_MISS` | Yes |
| `GD006` | `basic_analytics` | `STALE_CACHE_ONLY (v1)` | Yes |
| `GD007` | `basic_analytics` | `CACHE_MISS` | Yes |
| `GD008` | `basic_analytics` | `VALID_CACHE_HIT_V5` *(blocked by gate)* | No (0 new calls) |
| `GD009` | `basic_analytics` | `CACHE_MISS` | Yes |
| `GD010` | `basic_analytics` | `STALE_CACHE_ONLY (v1,v2)` | Yes |
| `GD011` | `grouping_filtering` | `STALE_CACHE_ONLY (v4)` | Yes |
| `GD012` | `grouping_filtering` | `CACHE_MISS` | Yes |
| `GD013` | `grouping_filtering` | `CACHE_MISS` | Yes |
| `GD014` | `grouping_filtering` | `CACHE_MISS` | Yes |
| `GD015` | `grouping_filtering` | `CACHE_MISS` | Yes |
| `GD016` | `grouping_filtering` | `STALE_CACHE_ONLY (v4)` | Yes |
| `GD017` | `grouping_filtering` | `CACHE_MISS` | Yes |
| `GD018` | `grouping_filtering` | `CACHE_MISS` | Yes |
| `GD019` | `grouping_filtering` | `CACHE_MISS` | Yes |
| `GD020` | `grouping_filtering` | `CACHE_MISS` | Yes |

*(Full per-case questions, reference DAX, expected tables/columns, and filter/date context are stored in [batch1_evaluation_config.json](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/evaluation/phase4/batch1_evaluation_config.json).)*

---

## 4. Safety & Restrictions Confirmation

- **Zero Gemini API calls** and **zero live MCP executions** performed.
- **`phase4_budget.json` (`27 / 30`), Golden Datasets, historical reports, production prompts, and validator logic:** Unmodified.
- **Stage 5:** Not executed.

Stopped and waiting for explicit authorization (and either a budget cap increase to >= `46` or a smaller sub-batch scope) before dispatching any Gemini request.
