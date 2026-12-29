# Prompt `v6` Final Review Corrections Report

## Corrections Applied (Draft Stage Only — `v6` Not Activated)

1. **Multi-Table Candidate Selection ([proposed_prompt_v6.md](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/evaluation/phase4/proposed_prompt_v6.md), Section 2):**
   - Replaced column co-occurrence sufficiency with evidence-based selection: discover all candidate tables, evaluate measure definitions, table grain, semantic metadata, relationships, and question context; select only when evidence supports it; never use largest-table or first-match heuristics; clarify when multiple candidates remain plausible.
2. **Measure Reuse & Filter Semantics ([proposed_prompt_v6.md](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/evaluation/phase4/proposed_prompt_v6.md), Sections 2 & 3):**
   - Explicitly distinguished (a) referencing an existing measure, (b) understanding its business definition and internal filter context, (c) copying internal predicates into a new expression, and (d) applying explicit outer user filters. Preserved reuse of semantically appropriate filtered measures and forbade silently replacing established business logic with raw `SUM`/`COUNTROWS`.
3. **Conditional Generic DAX Patterns ([proposed_prompt_v6.md](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/evaluation/phase4/proposed_prompt_v6.md), Sections 1, 5, 6):**
   - Made `COALESCE(COUNTROWS(...), 0)` conditional on numeric row-count queries where 0 is appropriate; made `CALCULATE` vs `FILTER` conditional on predicate complexity/DAX restrictions; removed universal nested-`CALCULATE` assumption in date intelligence; aligned query grammar with Analysis Services (`DEFINE` + `EVALUATE`, `ORDER BY`, `START AT`).
4. **Controlled Comparison Methodology ([phase4_v5_v6_prompt_comparison_plan.md](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/evaluation/phase4/phase4_v5_v6_prompt_comparison_plan.md)):**
   - Separated **Comparison A (Historical Reference)** from **Comparison B (Fair Paired Experiment)** where both `v5` and `v6` run fresh under the exact same post-remediation validator/gate with isolated cache namespaces.
5. **Separate Refusal Denominators ([phase4_v5_v6_prompt_comparison_plan.md](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/evaluation/phase4/phase4_v5_v6_prompt_comparison_plan.md) & [phase4_v5_v6_prompt_changes.md](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/evaluation/phase4/phase4_v5_v6_prompt_changes.md)):**
   - Separated `9` deterministic pre-LLM refusals, `3` Gemini refusal checks, and DAX-bearing false refusals; never reports `12 / 12` as a prompt-only achievement.
6. **Restrictions Verified:** Zero production-code changes, `schemaPrompt.cjs` (`v5`) unchanged, `v6` not activated, zero Gemini/MCP calls, Golden Dataset v2 and `phase4_budget.json` untouched.

Stopped and waiting for approval.
