# Generalization Remediation — Part 4 Report (`GEN-007`)

## 1. Root Cause & Design Decisions

### `GEN-007` — Sequential `TOPN(26, DISTINCT(...))` Probing (`server.cjs`)
- **Root cause:** `fetchFullSchema()` in `server.cjs` previously iterated sequentially over every `String`/`Text` column across all user tables and executed `TOPN(26, DISTINCT(...))` with no query budget, no concurrency bounding, no per-query timeout, no cardinality/relevance filtering, and no concurrent-fetch deduplication.
- **Design decision:** Extracted `discoverBoundedColumnValues()` in [schemaValueDiscovery.cjs](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/schemaValueDiscovery.cjs) and wired it into `server.cjs` `fetchFullSchema()`:
  - **Relevance & cardinality filtering:** Skips hidden columns, columns with `cardinality > maxDistinctValues`, and identifier/free-text columns (`*_id`, `email`, `phone`, `address`, `description`, `comments`, `notes`, `url`, `hash`, `token`, `payload`, `json`, `xml`).
  - **Bounded budgets & concurrency:** Default `maxQueries = 15`, `concurrency = 3`, `queryTimeoutMs = 2500`, `maxDistinctValues = 25`.
  - **Explicit status & non-exhaustive protection:** Tracks `valueDiscoveryStatus` (`complete`, `skipped_high_cardinality`, `skipped_irrelevant_or_id`, `skipped_hidden`, `not_discovered_budget_exceeded`, `timeout`, `failed`) and `distinctValuesExhaustive` (`false` when truncated, skipped, timed out, or failed).
  - **Concurrent fetch deduplication:** `fetchFullSchema._inFlightBySource` deduplicates concurrent cold-cache requests for the same `sourceKey` when `forceRefresh === false`, while preserving `forceRefresh` error propagation and `schemaCacheBySource` isolation.

---

## 2. Files Changed

- [schemaValueDiscovery.cjs](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/schemaValueDiscovery.cjs) — New module for controlled, bounded column value discovery.
- [server.cjs](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/server.cjs) — Integrated `discoverBoundedColumnValues()` and `_inFlightBySource` deduplication in `fetchFullSchema()`.
- [phase3_schema_cache_refresh.test.cjs](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/evaluation/phase3/phase3_schema_cache_refresh.test.cjs) — Provided `discoverBoundedColumnValues` in the isolated `vm` sandbox.
- [generalization_part4.test.cjs](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/evaluation/generalization/generalization_part4.test.cjs) — 9 synthetic performance & reliability test suites (10 scenarios).

---

## 3. Synthetic Performance Measurements (`generalization_part4.test.cjs`)

| Scenario | MCP Queries | Inspected | Skipped | Duration | Status / Behavior |
|---|---:|---:|---:|---:|---|
| 1. Small model (2 tables, 3 string cols) | 3 | 3 | 0 | 2 ms | `complete`, `distinctValuesExhaustive=true` |
| 2. Medium model (4 tables, 12 string cols) | 12 | 12 | 0 | 60 ms | `complete`, `maxActive=3` (<= concurrency 3) |
| 3. Large model (10 tables, 50 string cols) | 15 | 15 | 35 | 0 ms | `partial`, capped at `maxQueries=15` (`budgetExceededCount=35`) |
| 4. High-cardinality cols (metadata + >25 rows) | 1 | 1 | 1 | — | Both marked `skipped_high_cardinality`, `distinctValuesExhaustive=false` |
| 5. Irrelevant text cols (IDs, email, comments, hidden) | 1 | 1 | 9 | — | 9 irrelevant/hidden columns skipped with 0 queries |
| 6. Partial MCP failure | 2 | 2 | 0 | — | `partial` (`failedCount=1`), successful column preserved |
| 7 & 8. Cache hit & `forceRefresh` failure | — | — | — | — | Verified in `phase3_schema_cache_refresh.test.cjs` (6/6 passed) |
| 9. Per-query timeout (50 ms limit) | 1 | 1 | 0 | 58 ms | `partial` (`timedOutCount=1`), marked `timeout` |
| 10. Concurrent bounded pool (`concurrency=2`) | 10 | 10 | 2 | — | `maxConc=2` (<= 2), `partial` (`budgetExceededCount=2`) |

---

## 4. Safety & Budget Confirmation

- **Zero Gemini API calls** and **zero live Power BI MCP calls**.
- **`phase4_budget.json`:** Unchanged at **27 / 30**.
