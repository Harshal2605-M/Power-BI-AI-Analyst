# Phase 4 — Scoring Methodology

All metrics are reported **separately** with exact `numerator / denominator`. Unrelated metrics are never collapsed into a single composite score, and `NOT_EVALUATED` / `REQUIRES_LIVE_VALIDATION` cases are excluded from denominators.

---

## 1. Evaluation Metrics & Denominators

| Metric | Definition | Numerator | Denominator |
|---|---|---|---|
| **DAX generation success** | Gemini produced a non-empty syntactically valid DAX query for an answerable question | Cases with valid `dax` returned | Eligible answerable cases dispatched to Gemini |
| **Schema grounding accuracy (Object Validity)** | Generated DAX passes `validateDaxAgainstSchema()` (zero unknown tables, columns, or measures) | Object-valid DAX cases | Generated DAX cases |
| **Intent-to-schema grounding accuracy** | Generated DAX passes `validateIntentToSchemaGrounding()` (`status === 'valid'`: no filtered-measure scope mismatch, no unrequested or inherited inline filter, no calendar-dimension table used for fact-date range; `uncertain` results are NOT counted as PASS) | Intent-grounded DAX cases (`status === 'valid'`) | Generated DAX cases evaluated for intent grounding |
| **Execution success** | Generated DAX executes without Analysis Services error (`executionFailed === false`) | Successfully executed cases | Grounded DAX cases sent to MCP |
| **Semantic result accuracy** | Returned rows match verified `expected_result` (numeric tolerance `1e-5`, alias-tolerant column matching, order-checked only when semantically required) | Semantically matching cases | Executed cases with verified `expected_result` (excludes `REQUIRES_LIVE_VALIDATION`) |
| **Measure reuse accuracy** | Generated DAX references an appropriate existing `[MeasureName]` rather than rewriting or inventing one | Cases reusing expected measure(s) | Applicable measure-reuse cases (`P4_001`–`P4_003`) |
| **Relationship accuracy** | Generated DAX uses the valid active relationship path and respects disconnected-table boundaries | Cases with valid relationship semantics | Applicable relationship cases (`P4_004`–`P4_007`) |
| **Date-intelligence accuracy** | Generated DAX uses connected `DateTable[Date]` time-intelligence functions accurately and returns verified results | Correct time-intelligence cases | Applicable date-intelligence cases with verified expected results |
| **Refusal accuracy (Pre-LLM vs Gemini)** | Unsupported/ambiguous queries are blocked without executing DAX; reported separately for deterministic pre-LLM blocks vs. Gemini + post-check blocks | Correctly blocked/clarified cases | Applicable unsupported/ambiguous cases |

---

## 2. Result Comparison Rules

1. **Syntax validity != semantic correctness:** A query that executes without error is still marked **FAIL** on Semantic Result Accuracy if its values, row count, or filter context disagree with `expected_result`.
2. **Alias-tolerant comparison:** Because Gemini may name output columns differently from `reference_dax` (e.g., `"Total_Usage"` vs `"TotalUsage"`), single-row/multi-row comparisons match dimension keys and numeric values within tolerance (`1e-5` for floating-point metrics, `0` for integers) rather than failing on harmless alias differences.
3. **Order sensitivity:** Row order is enforced only when the question or `reference_dax` specifies an explicit `ORDER BY` ranking; otherwise unordered set matching is used (consistent with Phase 1.1 `GD024`).
4. **Deterministic vs. Gemini separation:** Cases blocked by `detectUnsupportedConcepts()` or `assessDateIntelligenceReadiness()` before calling Gemini are recorded as `deterministic_precheck` and excluded from Gemini generation denominators.
5. **Pre-execution gate & failure taxonomy:** Both Object Validity (`validateAskGrounding`) and Intent-to-Schema Grounding (`validateIntentToSchemaGrounding`) must pass (`status === 'valid'`) before MCP DAX execution. Blocked queries (`executionBlocked === true`) cannot be counted as executed or semantically passing, and failures are classified distinctly across `generation_failure`, `object_validation_failure`, `intent_grounding_failure`, `execution_blocked_by_validation`, `execution_failure`, and `semantic_mismatch`.
