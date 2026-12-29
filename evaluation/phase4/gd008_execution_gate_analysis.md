# GD008 Pre-Execution Gate — Pipeline Analysis

**Restrictions Observed:** Zero Gemini API calls; zero `/api/ask` calls; Golden Datasets, `phase4_budget.json` (`8/30`), `stage1_results.*`, and `gd008_final_live_regression.*` preserved untouched.

---

## 1. Execution Flow Before Remediation

### Phase 4 Runner (`phase4_runner.cjs` -> `Phase4Runner.evaluateCase`)
1. `dispatchGeminiFn()` generated DAX.
2. `validateAskGrounding()` checked **Object Validity** (`grounding.allowed`).
3. `validateIntentToSchemaGrounding()` computed `intentGrounding` (`status: 'invalid'`), **but the result was only recorded**.
4. `if (grounding.allowed && typeof executeDaxFn === 'function')` still executed `executeDaxFn(grounding.dax)` — ignoring `intentGrounding.valid === false`!

### Production Pipeline (`schemaGrounding.cjs` -> `executeGroundedAsk`)
1. `detectUnsupportedConcepts()` + `assessDateIntelligenceReadiness()` pre-LLM gates ran.
2. `generateDaxFn()` generated DAX.
3. `validateAskGrounding()` checked **Object Validity** (`grounding.allowed`).
4. `executeDaxFn(grounding.dax)` ran immediately **without** invoking `validateIntentToSchemaGrounding()`.

---

## 2. Why Invalid DAX Was Executed
Both the evaluation runner and production `executeGroundedAsk()` gated MCP execution exclusively on `grounding.allowed` (Object Validity), treating `intentGrounding` as passive metadata rather than a mandatory pre-execution gate.
