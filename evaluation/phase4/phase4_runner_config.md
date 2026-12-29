# Phase 4 Runner Configuration

The Phase 4 runner foundation ([phase4_runner.cjs](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/evaluation/phase4/phase4_runner.cjs)) is **disabled by default** (`PHASE4_EVALUATION_ENABLED=false`) and operates in `offline` mode unless explicitly enabled after Phase 4 review.

---

## Environment Variables & Defaults

| Variable | Default | Description |
|---|---|---|
| `PHASE4_EVALUATION_ENABLED` | `false` | Master switch. Must be `'true'` to permit any non-cached Gemini dispatch. |
| `PHASE4_MAX_GEMINI_CALLS` | `30` | Hard project-level dispatch cap enforced atomically before every dispatch. |
| `PHASE4_AUTO_RETRY` | `false` | Strictly `false`. Automatic retries on failure or HTTP 429 are disabled. |
| `PHASE4_MAX_OUTPUT_TOKENS` | `1024` | Output token cap recorded in generation settings and cache keys. |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | Model identifier included in budget logs and cache keys. |

---

## Quota-Safety & Persistence Guarantees

1. **Pre-Dispatch Reservation:** `BudgetManager.reserveSlot()` acquires an in-process mutex, verifies `!halted` and `callsDispatched < maxGeminiCalls`, increments `callsDispatched`, and atomically writes the budget JSON file **before** `dispatchGeminiFn()` is invoked.
2. **Immediate Quota Halt:** Any error with HTTP `429` or `RESOURCE_EXHAUSTED` marks the persistent budget state `halted = true`, records `haltedReason`, and blocks all future dispatches.
3. **Token Usage Accounting:** Missing token usage is persisted as `'unknown'` (never coerced to `0`).
4. **Deterministic Cache Key:** `computeCacheKey()` hashes `{ question, schemaHash, model, promptVersion, generationSettings }`. Cache hits return `EVALUATED_FROM_CACHE` without reserving or consuming budget.
5. **Corrupt Cache Resilience:** Malformed cache JSON or incomplete cache entries emit a warning and fall back to a cache miss safely.
6. **Offline Deterministic Refusals:** `Phase4Runner.runDeterministicRefusals()` evaluates `GD036`–`GD040`, `GD084`, `GD087`, `GD089`, `GD090` offline without an API key, asserting 0 Gemini and 0 MCP calls.
