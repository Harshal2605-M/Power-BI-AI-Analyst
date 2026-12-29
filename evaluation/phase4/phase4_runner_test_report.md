# Phase 4 Runner Foundation — Offline Test Report

**Execution Date:** 2026-12-27  
**Runner Under Test:** [phase4_runner.cjs](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/evaluation/phase4/phase4_runner.cjs)  
**Test Suite:** [phase4_runner.test.cjs](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/evaluation/phase4/phase4_runner.test.cjs)  
**Gemini API Calls Dispatched:** **0** (100% offline/mocked)

---

## Summary
- **Phase 4 Runner Foundation Tests:** **16 / 16 PASSED**
- **Syntax Check (`node -c evaluation/phase4/phase4_runner.cjs`):** **PASS**
- **Offline Regressions:** Phase 1 (**12/12**), Phase 1.1 (**11/11**), Phase 2 (**6/6**), Phase 3 Step 5 (**8/8**), Schema Cache Refresh (**6/6**) — **ALL PASSED**

---

## Individual Test Outcomes

| ID | Test Case | Outcome |
|---|---|---|
| `T01` | Evaluation disabled by default with safe quota defaults (`PHASE4_EVALUATION_ENABLED=false`, `PHASE4_MAX_GEMINI_CALLS=30`, `PHASE4_AUTO_RETRY=false`, `PHASE4_MAX_OUTPUT_TOKENS=1024`) | **PASS** |
| `T02` | Disabled evaluation cannot dispatch Gemini | **PASS** |
| `T03` | Offline mode never dispatches Gemini even if `evaluationEnabled=true` | **PASS** |
| `T04` | Call counter increments and persists before dispatch | **PASS** |
| `T05` | Call limit (`maxGeminiCalls`) is enforced strictly | **PASS** |
| `T06` | Concurrent requests serialized; cannot exceed call limit | **PASS** |
| `T07` | Cache hit returns cached result without consuming dispatch budget | **PASS** |
| `T08` | Cache key changes when schema hash changes | **PASS** |
| `T09` | Cache key changes when prompt version changes | **PASS** |
| `T10` | HTTP 429 stops execution immediately with zero retries | **PASS** |
| `T11` | `RESOURCE_EXHAUSTED` stops execution immediately | **PASS** |
| `T12` | Missing token usage normalized to `'unknown'` (never `0`) | **PASS** |
| `T13` | Corrupt cache JSON and malformed cache entries handled safely | **PASS** |
| `T14` | All 9 deterministic pre-LLM refusal cases (`GD036`–`GD040`, `GD084`, `GD087`, `GD089`, `GD090`) passed offline with 0 Gemini/MCP calls | **PASS** |
| `T15` | `NOT_EVALUATED` and `REQUIRES_LIVE_VALIDATION` excluded from denominators; original categories preserved (`GD010` remains `date_intelligence`) | **PASS** |
| `T16` | Existing Golden Dataset v1 and v2 SHA-256 hashes unchanged | **PASS** |

---

## Golden Dataset Integrity (SHA-256 Verified)
- `golden_dataset.jsonl`: `0d6add4053dcf38356c4188663c072278585c2ebc0e37d386457f8c1905b91e8`
- `golden_dataset.csv`: `f667f77ec3777fd73304618fc238943e5be729e6c94c54d06b69336f0d418967`
- `golden_dataset_v2.jsonl`: `f0ae829f47ca7e8d2a42fa569e263ed3e633f880c8f0de49024ef1489d095d08`
- `golden_dataset_v2.csv`: `3ff88541b262aeb59112e423c73e6945153a3aa5d310fb937ab08d69d8a6cb80`
