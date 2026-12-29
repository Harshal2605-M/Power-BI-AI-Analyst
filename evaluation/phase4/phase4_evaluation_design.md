# Phase 4 — Gemini DAX-Generation Accuracy: Evaluation Design

**Status:** Design Only (No Gemini API calls made; no live Phase 4 evaluation started)  
**Target Model:** `demandforecastingazure.pbix` (evaluation environment only; production logic remains model-agnostic)  
**Baseline Assets:** `evaluation/golden_dataset/golden_dataset.jsonl` (45 cases, preserved), `evaluation/golden_dataset/golden_dataset_v2.jsonl` (95 cases, preserved)

---

## 1. Objective & Scope

Phase 4 evaluates whether Google Gemini, when grounded by the Phase 3 integrated discovery pipeline (`fetchFullSchema()` + `buildSystemPrompt()` + `executeGroundedAsk()`), generates **syntactically valid, schema-grounded, executable, and semantically accurate DAX** from natural-language questions.

### Scope Breakdown
- **Eligible Existing Cases (90 / 95):**
  - **78 DAX-bearing cases** (`GD001`–`GD035`, `GD046`–`GD083`, `GD091`–`GD095`) with live-verified `expected_result` values.
  - **12 unsupported/ambiguous cases** (`GD036`–`GD040`, `GD084`–`GD090`), separating deterministic pre-LLM rejections (9 cases) from Gemini/post-check rejections (3 cases: `GD085`, `GD086`, `GD088`).
- **Excluded Existing Cases (5 / 95):**
  - **`GD041`–`GD045` (`conversational_context`):** Excluded from the Phase 4 denominator because `POST /api/ask` is single-turn and does not yet accept multi-turn conversation history.
- **Proposed Additional Cases (10):**
  - **`P4_001`–`P4_010`** covering **Existing Measure Reuse** (3), **Relationship-Aware DAX** (4), and **Connected DateTable Time Intelligence** (3).

---

## 2. Evaluation Pipeline Under Test

1. `GET /api/status` & `GET /api/schema` verify Power BI Desktop readiness and retrieve the integrated schema (23 tables, 73 measures, 4 user relationships, 8 disconnected user tables, 9 candidate date columns).
2. `POST /api/ask` (`requireLive: true`, `expectedDataSource` set) invokes `executeGroundedAsk()`:
   - Pre-LLM deterministic gates (`detectUnsupportedConcepts`, `isDateIntelligenceQuestion` + `assessDateIntelligenceReadiness`).
   - Gemini DAX generation (`generateDaxWithGPT()` using `buildSystemPrompt()`).
   - Post-LLM schema validation (`validateAskGrounding()` / `validateDaxAgainstSchema()`).
   - Live MCP execution (`executeDax()` via `dax_query_operations`).
3. The Phase 4 evaluator records the generated DAX, grounding status, execution status, actual returned rows, token usage, latency, and compares results against verified ground truth.

---

## 3. Eight Evaluation Dimensions

Every evaluated case is scored independently across applicable dimensions (see `phase4_scoring_methodology.md`):
1. **Generation accuracy:** Valid DAX produced for the question (for answerable cases).
2. **Schema grounding accuracy:** Generated DAX references only existing tables, columns, and measures.
3. **DAX execution accuracy:** Generated DAX executes without Analysis Services error via `dax_query_operations`.
4. **Semantic result accuracy:** Returned rows match independently verified `expected_result` (numeric tolerance `1e-5` for floats, alias-tolerant column matching, order-sensitive only when query/question requires ordering).
5. **Measure reuse accuracy:** Reuses an appropriate existing explicit measure (`[MeasureName]`) rather than rewriting or inventing one.
6. **Relationship accuracy:** Uses valid active relationship paths and respects disconnected-table boundaries.
7. **Date-intelligence accuracy:** Uses connected `DateTable[Date]` with `TOTALYTD`, `SAMEPERIODLASTYEAR`, `PREVIOUSMONTH`, or direct fact-date filtering when disconnected.
8. **Unsupported-question behaviour:** Rejects or requests clarification cleanly without executing fabricated DAX, distinguishing deterministic pre-LLM blocks from Gemini + post-check blocks.

---

## 4. Controlled Gemini Quota Protocol

- **Project-level maximum:** **30** dispatched Gemini requests (the staged plan uses at most **28** calls, leaving a 2-call buffer).
- **No automatic retries** during Phase 4 evaluation runs.
- **Immediate stop** on HTTP `429` / `RESOURCE_EXHAUSTED`.
- **Response caching:** Persist every `(question, schemaHash, model, promptVersion)` response to disk so identical inputs are never re-dispatched.
- **Fixed settings:** Same `GEMINI_MODEL`, `temperature: 0.1`, and `buildSystemPrompt()` version within each comparison stage; log `prompt_tokens`, `completion_tokens`, and `total_tokens` when returned.
- **Offline-first:** Deterministic pre-LLM refusal cases (`GD036`–`GD040`, `GD084`, `GD087`, `GD089`, `GD090`) consume **0** Gemini API calls.

---

## 5. Companion Design Documents

- Machine-readable specification: `evaluation/phase4/phase4_evaluation_design.json`
- Full 95-case mapping: `evaluation/phase4/phase4_case_mapping.md`
- 10 new case proposals: `evaluation/phase4/phase4_additional_cases_proposal.md`
- Scoring formulas & denominators: `evaluation/phase4/phase4_scoring_methodology.md`
- 5-stage execution plan: `evaluation/phase4/phase4_execution_plan.md`
