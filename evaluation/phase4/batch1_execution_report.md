# Gemini DAX Generation Evaluation — Batch 1 Execution Report (`GD001`–`GD020`)

## 1. Execution Summary

- **Batch:** `GD001`–`GD020` (`20` cases)
- **Mode:** Generation-only (`mcpExecutionCount: 0`, zero live Power BI MCP calls)
- **Model & Prompt Version:** `gemini-3.5-flash-lite`, `promptVersion: "v5"`
- **Timestamp (UTC):** `2026-12-27T20:43:32.721Z`
- **Budget:** **`27` → `28`** (`freshCallsDispatched: 1`, `pilotCap: 28`, `maxGeminiCalls: 30`, `halted: false`)
- **Cache Hits:** `0` (stopped immediately upon reaching the `28`-call pilot cap after `GD001`)

| Metric | Result (Attempted = 1) |
|---|---:|
| Cases Attempted | **1 / 20** (`GD001`) |
| Cases Not Attempted (Budget Cap) | **19 / 20** (`GD002`–`GD020`) |
| Cache Hits | **0** |
| Fresh Gemini Calls | **1** |
| DAX Generation Success | **0 / 1** (Gemini returned clarification/unsupported) |
| Object Validity | **0 / 1** |
| Intent-to-Schema Grounding | **N/A** (no DAX generated) |
| Reference DAX Comparison | **0 / 1** |
| Blocked by Gate | **1 / 1** (`object_validation_failure`) |

---

## 2. Attempted Case Detail

### `GD001` (`basic_analytics`) — `BLOCKED_BY_GATE` (`clarification / unsupported`)
- **Question:** `"How many records are in the main table?"`
- **Reference DAX:** `EVALUATE ROW("TotalRows", COUNTROWS('Gold_final'))`
- **Gemini Response:** Returned `dax: ""` (`status: "unsupported"`):
  > *"The model has multiple fact tables ('Gold_final', 'Storage_Gold', 'Storage_Actual_2024') but no designated 'main table'. Please specify which table you would like to count the records for."*
- **Token Usage:** `3,759` prompt / `165` completion / `3,924` total tokens.
- **Pre-Execution Gate:** `allowed: false`, `blockStatus: "unsupported"`, `failureCategory: "object_validation_failure"`.
- **Diagnosis:** With `GEN-001` removed, the generic prompt no longer biases Gemini toward assuming `'Gold_final'` is the `"main table"` in a multi-fact model (`Gold_final`, `Storage_Gold`, `Storage_Actual_2024`). Gemini requested clarification rather than guessing.

---

## 3. Unattempted Cases (`GD002`–`GD020`)

All **19** remaining cases (`GD002`–`GD020`) were stopped cleanly before dispatch and recorded as **`NOT_ATTEMPTED_BUDGET_CAP`** (not marked as failures) once the `28`-call pilot cap was reached.

---

## 4. Safety & Restrictions Confirmation

- **Automatic retries disabled:** Confirmed.
- **Pre-execution safety gate preserved:** Confirmed.
- **Zero live Power BI MCP calls executed:** Confirmed (`mcpExecutionCount: 0`).
- **Golden Datasets, historical reports, and `maxGeminiCalls` (`30`):** Unmodified (`phase4_budget.json` is at `28 / 30`).
- **Deliverables:** [batch1_execution_report.md](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/evaluation/phase4/batch1_execution_report.md), [batch1_execution_results.json](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/evaluation/phase4/batch1_execution_results.json), [run_batch1_controlled.cjs](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/evaluation/phase4/run_batch1_controlled.cjs).

Stopped immediately at pilot cap (`28 / 30`). Waiting for review.
