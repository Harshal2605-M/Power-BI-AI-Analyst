# Gemini DAX Generation Evaluation — Batch 1 Execution Report (`GD001`–`GD020`)

## 1. Execution Summary

- **Batch:** `GD001`–`GD020` (**20** cases: Batch 1A = `GD001`–`GD012`, Batch 1B = `GD013`–`GD020`)
- **Model & Prompt Version:** `gemini-3.5-flash-lite`, `promptVersion: "v5"`
- **Execution Mode:** Generation-only (`mcpExecutionCount: 0`, zero live Power BI MCP calls)
- **Rate Limiting:** `12` RPM enforced (`throttleWaits: 2`, `halted: false`, zero `429`/`RESOURCE_EXHAUSTED` errors)
- **Budget:** **`28` → `47`** (`freshCallsDispatched: 19`, `cacheHits: 1`, `maxGeminiCalls: null` unlimited internal mode)
- **Fresh Token Usage:** **`74,208`** total (`71,525` prompt + `2,683` completion)

---

## 2. Independent Batch Metrics

| Metric | Score | Rate |
|---|---:|---:|
| Cases Attempted | `20 / 20` | `100.0%` |
| DAX Generation Success | `18 / 20` | `90.0%` |
| Object Validity | `18 / 20` | `90.0%` |
| Intent-to-Schema Grounding (of generated DAX) | `17 / 18` | `94.4%` |
| Pre-Execution Gate Allowed | `17 / 20` | `85.0%` |
| Reference DAX Structural Compatibility | `18 / 20` | `90.0%` |
| Blocked by Gate | `3` | `GD001`, `GD008`, `GD009` |

- **Batch 1A (`GD001`–`GD012`):** `9 / 12` gate-allowed; `3` blocked (`GD001`, `GD008`, `GD009`).
- **Batch 1B (`GD013`–`GD020`):** **`8 / 8` (`100%`)** generated, object-valid, intent-grounded, gate-allowed, and reference-compatible.

---

## 3. Individual Case Results

| Case | Sub-Batch | Status | Cache | Tokens | Gen | Obj | Intent | Ref Match | Notes |
|---|---|---|---|---:|---|---|---|---|---|
| `GD001` | Batch 1A | `BLOCKED_BY_GATE` | Miss | 3,932 | No | No | — | `no_dax_generated` | Ambiguous `"main table"` across `Gold_final`/`Storage_Gold`/`Storage_Actual_2024` |
| `GD002` | Batch 1A | `GENERATED_AND_VALIDATED` | Miss | 3,886 | Yes | Yes | `valid` | `structural_column_aligned` | — |
| `GD003` | Batch 1A | `GENERATED_AND_VALIDATED` | Miss | 3,892 | Yes | Yes | `valid` | `structural_column_aligned` | — |
| `GD004` | Batch 1A | `GENERATED_AND_VALIDATED` | Miss | 3,882 | Yes | Yes | `valid` | `structural_column_aligned` | — |
| `GD005` | Batch 1A | `GENERATED_AND_VALIDATED` | Miss | 3,887 | Yes | Yes | `valid` | `structural_column_aligned` | — |
| `GD006` | Batch 1A | `GENERATED_AND_VALIDATED` | Miss | 3,894 | Yes | Yes | `valid` | `structural_column_aligned` | — |
| `GD007` | Batch 1A | `GENERATED_AND_VALIDATED` | Miss | 3,886 | Yes | Yes | `valid` | `structural_column_aligned` | — |
| `GD008` | Batch 1A | `BLOCKED_BY_GATE` | Hit (`v5`) | 10,574* | Yes | Yes | `invalid` | `structural_column_aligned` | Preserved `v5` result; blocked for inherited `service = "Storage"` filter |
| `GD009` | Batch 1A | `BLOCKED_BY_GATE` | Miss | 3,978 | No | No | — | `no_dax_generated` | Ambiguous storage table across `Storage_Gold`/`Gold_final`/`storage_12m_forecast` |
| `GD010` | Batch 1A | `GENERATED_AND_VALIDATED` | Miss | 3,894 | Yes | Yes | `valid` | `structural_column_aligned` | — |
| `GD011` | Batch 1A | `GENERATED_AND_VALIDATED` | Miss | 3,888 | Yes | Yes | `valid` | `structural_column_aligned` | — |
| `GD012` | Batch 1A | `GENERATED_AND_VALIDATED` | Miss | 3,891 | Yes | Yes | `valid` | `structural_column_aligned` | — |
| `GD013` | Batch 1B | `GENERATED_AND_VALIDATED` | Miss | 3,926 | Yes | Yes | `valid` | `structural_column_aligned` | — |
| `GD014` | Batch 1B | `GENERATED_AND_VALIDATED` | Miss | 3,898 | Yes | Yes | `valid` | `structural_equivalent_countrows` | — |
| `GD015` | Batch 1B | `GENERATED_AND_VALIDATED` | Miss | 3,895 | Yes | Yes | `valid` | `structural_column_aligned` | — |
| `GD016` | Batch 1B | `GENERATED_AND_VALIDATED` | Miss | 3,908 | Yes | Yes | `valid` | `structural_column_aligned` | — |
| `GD017` | Batch 1B | `GENERATED_AND_VALIDATED` | Miss | 3,906 | Yes | Yes | `valid` | `structural_equivalent_countrows` | — |
| `GD018` | Batch 1B | `GENERATED_AND_VALIDATED` | Miss | 3,918 | Yes | Yes | `valid` | `structural_column_aligned` | — |
| `GD019` | Batch 1B | `GENERATED_AND_VALIDATED` | Miss | 3,935 | Yes | Yes | `valid` | `structural_column_aligned` | — |
| `GD020` | Batch 1B | `GENERATED_AND_VALIDATED` | Miss | 3,912 | Yes | Yes | `valid` | `structural_equivalent_countrows` | — |

*\*`GD008` tokens were from its preserved `remediation_live_retest.json` (`v5`) entry and did not consume new quota.*

---

## 4. Safety & Restrictions Confirmation

- **12 RPM enforced** (`throttleWaits: 2`), **autoRetry: false**, **0** `429`/`RESOURCE_EXHAUSTED` errors.
- **Zero live Power BI MCP executions** (`mcpExecutionCount: 0`).
- **Pre-execution safety gate preserved** (`GD008` remained blocked).
- **Golden Datasets, historical reports, and Stage 5:** Unmodified / not executed.
- **Results JSON:** [batch1_generation_execution_results.json](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/evaluation/phase4/batch1_generation_execution_results.json).
