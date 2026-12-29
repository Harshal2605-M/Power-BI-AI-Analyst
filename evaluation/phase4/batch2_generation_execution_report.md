# Gemini DAX Generation Evaluation — Batch 2 Execution Report (`GD021`–`GD035`)

## 1. Execution Summary

- **Batch:** `GD021`–`GD035` (**15** cases: Batch 2A = `GD021`–`GD032`, Batch 2B = `GD033`–`GD035`)
- **Model & Prompt Version:** `gemini-3.5-flash-lite`, `promptVersion: "v5"`
- **Execution Mode:** Generation-only (`mcpExecutionCount: 0`, zero live Power BI MCP calls)
- **Rate Limiting:** `12` RPM enforced (`throttleWaits: 3`, `halted: false`, zero `429`/`RESOURCE_EXHAUSTED` errors)
- **Budget:** **`47` → `62`** (`freshCallsDispatched: 15`, `cacheHits: 0`, `maxGeminiCalls: null` unlimited internal mode)
- **Fresh Token Usage:** **`58,678`** total (`56,456` prompt + `2,222` completion)

---

## 2. Independent Batch Metrics

| Metric | Score | Rate |
|---|---:|---:|
| Cases Attempted | `15 / 15` | `100.0%` |
| DAX Generation Success | `14 / 15` | `93.3%` |
| Object Validity | `14 / 15` | `93.3%` |
| Intent-to-Schema Grounding (of generated DAX) | `14 / 14` | `100.0%` |
| Pre-Execution Gate Allowed | `14 / 15` | `93.3%` |
| Reference DAX Structural Compatibility | `13 / 15` | `86.7%` |
| Blocked by Gate | `1` | `GD033` |

- **Batch 2A (`GD021`–`GD032`):** **`12 / 12` (`100%`)** generated, object-valid, intent-grounded, and gate-allowed (`11 / 12` reference-compatible; `GD032` `structural_mismatch`).
- **Batch 2B (`GD033`–`GD035`):** `2 / 3` generated, valid, intent-grounded, gate-allowed, and reference-compatible; `1` blocked (`GD033` requested clarification because `[usage_units]` appears in `'Gold_final'`, `'Storage_Gold'`, and `'Storage_Actual_2024'`).

---

## 3. Individual Case Results

| Case | Sub-Batch | Status | Cache | Tokens | Gen | Obj | Intent | Ref Match | Notes |
|---|---|---|---|---:|---|---|---|---|---|
| `GD021` | Batch 2A | `GENERATED_AND_VALIDATED` | Miss | 3,931 | Yes | Yes | `valid` | `structural_column_aligned` | — |
| `GD022` | Batch 2A | `GENERATED_AND_VALIDATED` | Miss | 3,963 | Yes | Yes | `valid` | `structural_column_aligned` | — |
| `GD023` | Batch 2A | `GENERATED_AND_VALIDATED` | Miss | 3,910 | Yes | Yes | `valid` | `structural_column_aligned` | — |
| `GD024` | Batch 2A | `GENERATED_AND_VALIDATED` | Miss | 3,921 | Yes | Yes | `valid` | `structural_column_aligned` | — |
| `GD025` | Batch 2A | `GENERATED_AND_VALIDATED` | Miss | 3,911 | Yes | Yes | `valid` | `structural_column_aligned` | — |
| `GD026` | Batch 2A | `GENERATED_AND_VALIDATED` | Miss | 3,883 | Yes | Yes | `valid` | `structural_column_aligned` | — |
| `GD027` | Batch 2A | `GENERATED_AND_VALIDATED` | Miss | 3,917 | Yes | Yes | `valid` | `structural_column_aligned` | — |
| `GD028` | Batch 2A | `GENERATED_AND_VALIDATED` | Miss | 3,911 | Yes | Yes | `valid` | `structural_column_aligned` | — |
| `GD029` | Batch 2A | `GENERATED_AND_VALIDATED` | Miss | 3,891 | Yes | Yes | `valid` | `structural_column_aligned` | — |
| `GD030` | Batch 2A | `GENERATED_AND_VALIDATED` | Miss | 3,919 | Yes | Yes | `valid` | `structural_column_aligned` | — |
| `GD031` | Batch 2A | `GENERATED_AND_VALIDATED` | Miss | 3,884 | Yes | Yes | `valid` | `structural_equivalent_countrows` | — |
| `GD032` | Batch 2A | `GENERATED_AND_VALIDATED` | Miss | 3,891 | Yes | Yes | `valid` | `structural_mismatch` | Valid DAX; differs structurally from reference expression |
| `GD033` | Batch 2B | `BLOCKED_BY_GATE` | Miss | 3,925 | No | No | — | `no_dax_generated` | Ambiguous `[usage_units]` across `Gold_final`/`Storage_Gold`/`Storage_Actual_2024` |
| `GD034` | Batch 2B | `GENERATED_AND_VALIDATED` | Miss | 3,925 | Yes | Yes | `valid` | `structural_column_aligned` | — |
| `GD035` | Batch 2B | `GENERATED_AND_VALIDATED` | Miss | 3,896 | Yes | Yes | `valid` | `structural_column_aligned` | — |

---

## 4. Safety & Restrictions Confirmation

- **12 RPM enforced** (`throttleWaits: 3`), **autoRetry: false**, **0** `429`/`RESOURCE_EXHAUSTED` errors.
- **Zero live Power BI MCP executions** (`mcpExecutionCount: 0`).
- **Batch 1 results, Golden Datasets, historical reports, production prompts/validators, and Stage 5:** Preserved / unmodified / not executed.
- **Results JSON:** [batch2_generation_execution_results.json](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/evaluation/phase4/batch2_generation_execution_results.json).
