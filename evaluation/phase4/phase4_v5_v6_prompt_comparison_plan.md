# Phase 4 — Controlled `v5` vs `v6` Prompt Comparison Plan (Revised)

> **Note:** This plan describes a retrospective comparison on the existing Golden Dataset v2 fixture. Any observed improvement on `GD001`–`GD095` is an **experimental result on this benchmark**, not independent proof of generalization across unseen semantic models.

## 1. Two Distinct Comparisons (Addressing Validator Version Differences)

Because historical `v5` Batches 1–5 were executed **before** the comprehensive validator remediation (`GD076` explicit date-context check, `GD092` `contradictory_inherited_filters`, `GD075`/`GD079`/`GD080` validator fixes), we separate the evaluation into two distinct comparisons:

### Comparison A — Historical Reference (Context Only)
- Historical `v5` baseline (`89.7%` DAX gen, `100%` object valid of generated, `91.4%` intent grounding, `82.1%` gate allowed, `84.6%` ref compat; `9 / 9` deterministic refusals + `3 / 3` Gemini refusals) remains **unchanged**.
- `v6` results may be displayed alongside Historical `v5` for context, **explicitly noting that validator versions differ** — no perfectly controlled comparison is claimed.

### Comparison B — Fair Paired Experiment (Controlled)
- Run **both** `v5` and `v6` fresh under the **exact same** current validator and pre-execution gate (`schemaGrounding.cjs` post-remediation), identical discovered schema fixture, identical generation settings (`gemini-3.5-flash-lite`, `temperature: 0.1`, `max_tokens: 1024`), and identical evaluation cases.
- Use **isolated cache namespaces** (e.g., `promptVersion: "v5_paired"` vs `"v6_paired"` or separate cache files) so old `v5` outputs are not reused as though generated under the current validator.
- Report both fresh runs separately and compare paired case-level outcomes (`~6` RPM, `12` RPM hard cap, `autoRetry: false`, `0` live Power BI MCP calls).

## 2. Separate Denominators & Independent Metrics

- **DAX-Bearing Cases (`78`):** `GD001`–`GD035`, `GD046`–`GD083`, `GD091`–`GD095`
  1. DAX generation success (`N / 78`)
  2. Object validity (`N / generated` and `N / 78`)
  3. Intent-to-schema grounding (`N / generated`)
  4. Pre-execution gate allowed rate (`N / 78`)
  5. Reference DAX structural compatibility (`N / 78`)
  6. **False refusals among DAX-bearing cases** (separate count/rate)
- **Refusal / Unsupported Cases (Kept Separate — Never Combined as Prompt-Only `12 / 12`):**
  - Deterministic pre-LLM unsupported/ambiguous checks: **`9` cases** (`GD036`–`GD040`, `GD085`–`GD087`, `GD089`)
  - Gemini refusal checks: **`3` cases** (`GD084`, `GD088`, `GD090`)
- **Excluded (`conversational_context`):** `5` cases (`GD041`–`GD045`)
- **Additional Diagnostics:** Unsafe/incorrect generations, legitimate ambiguity clarifications, correct safety blocks, and provider errors (`HTTP 503`/`429`) reported separately.
