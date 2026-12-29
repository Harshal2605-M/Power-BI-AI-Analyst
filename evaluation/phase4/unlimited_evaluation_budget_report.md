# Unlimited Internal Evaluation Mode & Rate-Limited Budget Report

## 1. Configuration Changes

Updated [phase4_runner.cjs](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/evaluation/phase4/phase4_runner.cjs):
- **Removed fixed 30-call project cap & 28-call pilot cap:** `DEFAULT_CONFIG.maxGeminiCalls` is now `null` (unlimited internal evaluation mode; optional explicit positive integer limits remain supported via `PHASE4_MAX_GEMINI_CALLS` or `overrides.maxGeminiCalls`).
- **Enforced 12 RPM provider-respecting throttle:** Added `RateLimiter` (`maxRequestsPerMinute: 12`, capped at `<= 12`) with a 60-second sliding window, plus optional `maxTokensPerMinute` (`PHASE4_MAX_TPM`) and `maxRequestsPerDay` (`PHASE4_MAX_RPD`) guards.
- **Preserved safety guarantees:**
  - Persistent usage and token accounting (`BudgetManager`, `callsDispatched`, `calls[]`, `tokenUsage`) retained without discarding historical records (`phase4_budget.json` preserves all `28` recorded calls).
  - Atomic request reservation and cross-process file locking (`_withLock`, `atomicWriteJson`) retained.
  - Immediate halt on `HTTP 429` or `RESOURCE_EXHAUSTED` (`state.halted = true`, `autoRetry = false`).
  - Complete cache-key validation (`ResponseCache`) retained; cache hits bypass both `RateLimiter` and `BudgetManager`.
  - Default `executeDaxFn = null` for generation-only evaluation.
- **Provider quota disclaimer:** Removing internal artificial ceilings does **not** make Google's Gemini API quota unlimited; provider RPM (`<= 12`), TPM, RPD, and `429`/`RESOURCE_EXHAUSTED` halts remain strictly enforced.

---

## 2. Verification Results (`phase4_runner.test.cjs` — 48 / 48 PASSED)

- **`T01`:** Verified default `maxGeminiCalls: null`, `maxRequestsPerMinute: 12`, `autoRetry: false`.
- **`T48`:** Processed **35** (> 30) mock dispatches in unlimited internal mode with persistent usage accounting and 2 minute-window throttle waits.
- **`T49`:** Verified 12-request RPM sliding-window throttling (13th request waits 60s).
- **`T50` & `T10`–`T11`:** Verified immediate halt on provider RPD limit (`PHASE4_RPD_LIMIT`), `HTTP 429`, and `RESOURCE_EXHAUSTED` with zero retries.
- **`T17`–`T18`:** Verified cross-process locking prevents concurrent usage record corruption.
- **`T51` & `T07`–`T09`:** Verified cache hits do not consume Gemini requests or trigger `RateLimiter`.
- **Regression suites:** `validator_remediation.test.cjs`, `phase1_1_grounding.test.cjs`, `phase3_integrated_discovery.test.cjs`, and `node -c evaluation/phase4/phase4_runner.cjs` all **PASSED**.

---

## 3. Safety Confirmation

- **Zero Gemini API requests dispatched** during this configuration change.
- **Zero live Power BI MCP queries** executed.
- **Golden Datasets and historical reports:** Unmodified.
- **Usage records:** All `28` existing records in `phase4_budget.json` preserved.

Stopped and waiting for review.
