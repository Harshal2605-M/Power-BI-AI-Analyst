# Phase 4 — `v5` → `v6` Prompt Changes & Rationale (Revised)

## 1. Summary of `v5` Patterns Addressed

On the historical `v5` baseline (`78` DAX-bearing cases: `70 / 78` = `89.7%` DAX generation, `64 / 78` = `82.1%` gate allowed; plus separate refusal checks: `9 / 9` deterministic pre-LLM refusals and `3 / 3` Gemini refusals), `v5` exhibited four model-independent areas for improvement:

| Pattern | Historical `v5` Cases | `v6` Change Addressing It |
|---|---|---|
| **Inherited / contradictory measure filters** | `GD008`, `GD052`, `GD072`, `GD092` | Section 3 distinguishes measure reuse (when business definition + internal filter match) from copying unrelated internal predicates or combining contradictory filters, and guards against silently replacing established business logic. |
| **Column availability vs. measure filter scope & multi-table evidence** | `GD079`, `GD095` | Section 2 separates column availability from measure filter scope, and requires evaluating measure definitions, grain, metadata, relationships, and context across candidate tables rather than selecting by column co-occurrence or table size. |
| **False refusals on valid empty-result date boundaries** | `GD080` | Section 4 clarifies that valid date/numeric filters returning 0 rows are valid queries rather than unsupported requests, while preserving ambiguity clarifications (`GD001`, `GD009`, `GD033`, `GD067`). |
| **Missing explicit year filter / conditional `COALESCE` / filter style** | `GD076`, `GD064`, `GD065` | Section 1 requires preserving every explicit filter, applies `COALESCE(COUNTROWS(...), 0)` conditionally for numeric row-count queries where 0 is appropriate, and prefers Boolean predicates for simple filters while retaining `FILTER(...)` when needed. |

---

## 2. Generalization & Safeguard Preservation

- **Zero hardcoding:** No Azure identifiers, table names, column names, filter values, or case IDs appear in `proposed_prompt_v6.md`.
- **Refusal denominators kept separate:** Deterministic pre-LLM refusals (`9` cases) are reported separately from Gemini refusal checks (`3` cases) and DAX-bearing false refusals; `12 / 12` is never presented as a prompt-only achievement.
- **All safeguards preserved:** Schema validation, `validateIntentToSchemaGrounding()`, `evaluatePreExecutionGate()`, contradictory-filter detection, and date-intelligence validation remain completely unmodified.
