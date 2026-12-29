# Offline Investigation Report — `GD032` and `GD033` (Phase 4)

---

## A. Investigation Summary

- **Files & Functions Inspected:**
  - [golden_dataset_v2.jsonl](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/evaluation/golden_dataset/golden_dataset_v2.jsonl) (`GD032`, `GD033` records)
  - [batch2_generation_execution_results.json](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/evaluation/phase4/batch2_generation_execution_results.json) (`GD032`, `GD033` Gemini `v5` outputs)
  - [run_batch2.cjs](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/evaluation/phase4/run_batch2.cjs) (`compareDaxStructurally()`)
  - [phase3_model_discovery_report.json](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/evaluation/reports/phase3_model_discovery_report.json) (`tablesInventory`)
  - [phase3_discovery_supplement.json](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/evaluation/reports/phase3_discovery_supplement.json) (`completeMeasureInventory`, `completeRelationshipInventory`)
  - [phase4_budget.json](file:///c:/Users/harsh/Desktop/powerbi-mcp-analyst/evaluation/phase4/phase4_budget.json)
- **Strict Offline Confirmation:** Zero Gemini API calls, zero live Power BI MCP queries, zero HTTP requests, and zero modifications to any code, tests, Golden Datasets, historical reports, or budget (`62 / null`).

---

## B. `GD032` Findings

- **Question:** `"Give me the number of unique geographic regions."` (`category: "language_robustness"`, paraphrase of `GD002`)
- **Reference DAX:** `EVALUATE ROW("RegionCount", DISTINCTCOUNT('Gold_final'[region]))` (expected `RegionCount: 3`)
- **Gemini `v5` Generated DAX:**
  ```dax
  EVALUATE
  ROW(
      "UniqueRegionsCount", 
      DISTINCTCOUNT('RegionTable'[region])
  )
  ```
- **Validation & Gate Results:**
  - `daxGenerationSuccess`: `true`
  - `objectValidity`: `true` (`'RegionTable'[region]` exists in discovered schema)
  - `intentToSchemaGrounding`: `"valid"`
  - `preExecutionGate`: `allowed: true` (`blockStatus: "allowed"`)
  - `referenceDaxComparison`: `equivalentOrCompatible: false`, `matchType: "structural_mismatch"` (`genRefs: ["regiontable[region]"]` vs `refRefs: ["gold_final[region]"]`)
- **Exact Structural Difference:** Both queries execute `EVALUATE ROW("<Alias>", DISTINCTCOUNT(<table>[region]))`, but Gemini targeted the 3-row dimension table `'RegionTable'[region]` rather than the fact table `'Gold_final'[region]`. `compareDaxStructurally()` flagged `structural_mismatch` because it requires every `table[column]` pair in `refRefs` to appear verbatim in `genRefs`.
- **Classification of Difference & Offline Limits:**
  - **Syntactic/Structural:** Different table reference (`RegionTable` vs `Gold_final`) with identical `DISTINCTCOUNT(...[region])` structure.
  - **What cannot be verified offline:** `RegionTable` has no direct relationship to `Gold_final` (`RegionTable` connects to `Storage_Gold` and `storage_12m_forecast`, while `Gold_final` connects to `compute_forecast_single`). Without live MCP execution, we cannot prove `DISTINCTCOUNT('RegionTable'[region])` returns `3` and matches `DISTINCTCOUNT('Gold_final'[region])` (e.g., if `Gold_final` had a region missing from `RegionTable` or vice versa).
- **Recommended Action:** Keep `compareDaxStructurally()` strict (do **not** equate arbitrary different tables offline without execution evidence) and verify `GD032` via live Power BI MCP execution when authorized.

---

## C. `GD033` Findings

- **Question:** `"Calculate aggregate usage units across the entire dataset."` (`category: "language_robustness"`, paraphrase of `GD004`)
- **Reference DAX:** `EVALUATE ROW("TotalUsage", SUM('Gold_final'[usage_units]))` (expected `TotalUsage: 629100022`)
- **Gemini `v5` Response (`BLOCKED_BY_GATE` / `unsupported`):**
  > *"The query is ambiguous because multiple tables contain the [usage_units] column ('Gold_final', 'Storage_Gold', and 'Storage_Actual_2024'). Please specify which table you would like to calculate the aggregate usage units from."*
- **Why Multiple `[usage_units]` Candidates Exist:**
  - `phase3_model_discovery_report.json` confirms **3** visible user tables contain `[usage_units]`: `Gold_final` (all services, `10,962` rows), `Storage_Gold` (Storage-only, `5,481` rows), and `Storage_Actual_2024` (disconnected 2024 Storage actuals, `1,098` rows).
  - No unfiltered `Total Usage Units` measure exists in `completeMeasureInventory` (existing `usage_units` measures apply `service = "Compute"` filters or other transformations).
- **Can Metadata Safely Resolve the Intended Table?**
  - **No.** Neither relationships nor measure metadata establish `Gold_final` as the unique target for `"across the entire dataset"`. Automatically selecting `Gold_final` by table name or row count would introduce an unsafe model-specific or largest-table heuristic. Moreover, unlike `GD001` (`COUNTROWS`), `Storage_Gold` and `Storage_Actual_2024` are overlapping subsets of `Gold_final`, so summing or combining them without user clarification would be semantically wrong.
- **Recommended Action:** Leave `GD033`'s clarification behavior unchanged; asking the user to specify the table is the correct, safe, model-independent behavior.

---

## D. Generalization Assessment

- Both behaviors reflect **generic, model-independent** behavior rather than Azure-specific defects:
  - In `GD032`, Gemini preferred a dedicated dimension table (`RegionTable`) over a fact table (`Gold_final`) for a distinct-dimension-count question—a common pattern across star schemas.
  - In `GD033`, refusing to guess among 3 tables sharing an identically named numeric column (`usage_units`) prevents silent double-counting or subset selection on any multi-fact semantic model.
- Introducing automatic table selection (e.g., picking `Gold_final` or largest table) or relaxing `compareDaxStructurally()` to ignore table mismatches would create **high regression and false-positive risks** across other semantic models.

---

## E. Recommended Next Steps (Separate)

1. **`GD032`:** Keep validator and `compareDaxStructurally()` unchanged; schedule `GD032` for live MCP execution to verify whether `DISTINCTCOUNT('RegionTable'[region])` equals `3`.
2. **`GD033`:** No code or prompt change needed; treat Gemini's clarification request as expected safe behavior for ambiguous multi-fact column requests.

---

## F. Final Decision

| Case | Classification | Evidence |
|---|---|---|
| `GD032` | **`NEEDS FURTHER VALIDATION`** | Generated valid, gate-allowed DAX (`DISTINCTCOUNT('RegionTable'[region])`), but semantic equivalence to `DISTINCTCOUNT('Gold_final'[region]) = 3` cannot be confirmed without live MCP execution. |
| `GD033` | **`CORRECT CLARIFICATION`** | Three visible tables (`Gold_final`, `Storage_Gold`, `Storage_Actual_2024`) contain `[usage_units]` with different scopes and no unambiguous metadata/measure disambiguation; asking the user is the only safe model-independent behavior. |

---

## Verification & Restrictions Log

- **Files inspected:** `golden_dataset_v2.jsonl`, `batch2_generation_execution_results.json`, `run_batch2.cjs`, `phase3_model_discovery_report.json`, `phase3_discovery_supplement.json`, `phase4_budget.json`.
- **Files changed:** **NONE** (only this investigation report created).
- **Tests run:** None (read-only offline inspection).
- **Gemini budget before and after:** `62 / null` (unchanged).
- **Zero Gemini calls:** Confirmed.
- **Zero Power BI MCP calls:** Confirmed.
