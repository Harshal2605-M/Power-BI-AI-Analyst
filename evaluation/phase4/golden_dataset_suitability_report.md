# Phase 4 Preparation — Golden Dataset Suitability Report

**Audit Date:** 2026-12-27  
**Scope:** Read-only suitability audit of Phase 1 and Phase 2 Golden Datasets for **Phase 4 (Gemini DAX-Generation Accuracy Evaluation)**.  
**Restrictions Observed:** No Gemini API calls made; no existing Golden Dataset files, reference DAX, or expected results modified; no replacement dataset created.

---

## 1. Existing Dataset Inventory

| Artifact | Path | Cases / Rows | SHA-256 |
|---|---|---:|---|
| Phase 1 JSONL | `evaluation/golden_dataset/golden_dataset.jsonl` | 45 cases (`GD001`–`GD045`) | `0d6add4053dcf38356c4188663c072278585c2ebc0e37d386457f8c1905b91e8` |
| Phase 1 CSV | `evaluation/golden_dataset/golden_dataset.csv` | 45 rows (+1 header) | `f667f77ec3777fd73304618fc238943e5be729e6c94c54d06b69336f0d418967` |
| Phase 2 JSONL | `evaluation/golden_dataset/golden_dataset_v2.jsonl` | 95 cases (`GD001`–`GD095`) | `f0ae829f47ca7e8d2a42fa569e263ed3e633f880c8f0de49024ef1489d095d08` |
| Phase 2 CSV | `evaluation/golden_dataset/golden_dataset_v2.csv` | 95 rows (+1 header) | `3ff88541b262aeb59112e423c73e6945153a3aa5d310fb937ab08d69d8a6cb80` |
| Source Validation | `evaluation/golden_dataset/source_validation.json` | `Gold_final.csv` (10,962 rows × 21 cols) | — |
| Machine-Readable Mapping | `evaluation/phase4/golden_dataset_suitability_report.json` | 95 mapped cases + 10 proposed additions | — |

---

## 2. Verified Case Counts

- **Total cases in `golden_dataset_v2.jsonl`:** **95** (45 original `GD001`–`GD045` preserved verbatim + 50 added `GD046`–`GD095`).
- **Cases with `reference_dax` and numeric/tabular `expected_result`:** **78** (all 78 passed live Power BI execution in Phase 2).
- **Unsupported / ambiguous behavior cases (`reference_dax: null`):** **12** (`GD036`–`GD040`, `GD084`–`GD090`; all 12 passed in Phase 2).
- **Conversational context cases (`reference_dax: null`):** **5** (`GD041`–`GD045`; marked `NOT_EVALUATED` in Phase 1 & Phase 2).
- **Target table scope:** **95 / 95** cases target `demandforecastingazure / Gold_final` exclusively.

---

## 3. Phase 4 Category Mapping

| Phase 4 Category | Count | Mapped Existing Case IDs | Notes |
|---|---:|---|---|
| Basic DAX and aggregation | 20 | `GD001`–`GD009`, `GD031`–`GD033`, `GD046`–`GD052`, `GD092` | Includes 4 paraphrase cases (`GD031`–`GD033`, `GD092`) |
| Filtering and grouping | 31 | `GD011`–`GD018`, `GD020`, `GD025`, `GD026`, `GD030`, `GD035`, `GD053`–`GD062`, `GD064`–`GD066`, `GD079`, `GD081`, `GD091`, `GD093`, `GD095` | Includes multi-dimensional grouping, complex filters, and empty-result non-date filters |
| Existing measure reuse | **0** | *(None)* | `Gold_final` has 73 explicit measures in the live model, but v2 tests inline column aggregations only |
| Relationship-aware DAX | **0** | *(None)* | All 95 cases target disconnected `Gold_final`; none use the 4 user relationships |
| Date intelligence | 14 | `GD010`, `GD019`, `GD029`, `GD063`, `GD073`–`GD078`, `GD080`, `GD082`, `GD083`, `GD094` | Tests direct `Gold_final[date]`/`[MonthYear]` filtering/grouping only; **0** connected `DateTable` time-intelligence cases |
| Ranking and complex DAX | 13 | `GD021`–`GD024`, `GD027`, `GD028`, `GD034`, `GD067`–`GD072` | `TOPN`, `ORDER BY`, tie-breaking, and multi-metric min/max |
| Unsupported and ambiguous questions | 12 | `GD036`–`GD040`, `GD084`–`GD090` | 9 blocked deterministically pre-LLM; 3 (`GD085`, `GD086`, `GD088`) test Gemini + post-check refusal |
| Conversational questions | 5 | `GD041`–`GD045` | Multi-turn follow-ups; unsuitable for single-turn `/api/ask` |
| **Total** | **95** | | |

---

## 4. Suitable Cases (90 / 95)

- **78 DAX-bearing cases** (`GD001`–`GD035`, `GD046`–`GD083`, `GD091`–`GD095`) are suitable for automated Phase 4 Gemini DAX-generation accuracy evaluation:
  - Clear natural-language questions (including 10 paraphrase/robustness variants).
  - Verified `reference_dax` and live-validated `expected_result` values.
  - **Important evaluation note:** Gemini may choose different output column aliases than `reference_dax` (e.g., `"TotalUsageUnits"` instead of `"TotalUsage"`). Phase 4 scoring must compare result values/row structure with alias-tolerant column matching rather than requiring exact alias string equality.
- **12 unsupported/ambiguous cases** (`GD036`–`GD040`, `GD084`–`GD090`) are suitable for end-to-end `/api/ask` refusal accuracy:
  - `GD085`, `GD086`, `GD088` directly test Gemini's refusal/post-check behavior.
  - The remaining 9 test the deterministic `detectUnsupportedConcepts()` pre-LLM gate.

---

## 5. Cases Requiring Additional Expected Results

- **0** of the 78 DAX-bearing cases require additional expected results (all 78 already have verified `expected_result` values from `Gold_final.csv` and passed live Power BI execution in Phase 2).
- `GD041`–`GD045` (5 conversational cases) have behavioral descriptions only and lack numeric `expected_result` payloads; they remain deferred until multi-turn conversation history is implemented in `/api/ask`.

---

## 6. Cases Unsuitable for Gemini Accuracy Evaluation (5 / 95)

- **`GD041`–`GD045` (`conversational_context`, 5 cases):** `POST /api/ask` (`server.cjs`) accepts a single-turn `question` string with no conversation-history parameter. Evaluating multi-turn follow-up resolution is not possible against the current API and would fail for architectural reasons unrelated to DAX generation accuracy.

---

## 7. Missing Coverage

Phase 3 unlocked three major capabilities in the live model (`demandforecastingazure`, 23 tables, 73 measures, 4 user relationships, 9 candidate date columns) that have **zero** coverage in `golden_dataset_v2.jsonl`:

1. **Existing Measure Reuse (0 cases):** No test verifies whether Gemini reuses explicit model measures (`[Total Compute Usage]`, `[Total Storage TB]`, `[Economic Impact Score]`, etc.) instead of rewriting inline expressions or inventing measures.
2. **Relationship-Aware Cross-Table DAX (0 cases):** No test exercises the active user relationships (`Storage_Gold[Date] -> DateTable[Date]`, `Storage_Gold[region] -> RegionTable[region]`, `storage_12m_forecast[region] -> RegionTable[region]`, `Gold_final[region] -> compute_forecast_single[region]`) or verifies that Gemini does not assume filter propagation across disconnected tables.
3. **Connected Date Intelligence Functions (0 cases):** All 14 date cases in v2 query `Gold_final[date]` directly. None test `TOTALYTD`, `SAMEPERIODLASTYEAR`, `PREVIOUSMONTH`, or `DATEADD` via `DateTable[Date]` on `Storage_Gold`, nor live date-readiness clarification/blocking.

---

## 8. Recommended Phase 4 Evaluation Subset

- **Full eligible v2 foundation:** **90 cases** (`78` DAX-bearing + `12` unsupported/ambiguous), excluding `GD041`–`GD045`.
- **Rate-limit-friendly stratified subset (if running under Gemini free-tier RPM limits):** **30 representative v2 cases** covering all 7 single-turn categories (e.g., 4 basic, 8 filtering/grouping, 4 date, 4 ranking/TOPN, 2 boundary empty/0-result, 3 language robustness, 5 unsupported/ambiguous including `GD085`/`GD086`/`GD088`), combined with the **10 new Phase 3 capability cases** below (**40 cases total**).

---

## 9. Recommended Minimum Additional Cases (10 New Cases)

To cover the 3 missing Phase 3 capabilities without duplicating existing `Gold_final` cases, add **10 targeted cases** (`P4_001`–`P4_010` when Phase 4 dataset creation is authorized):

| Proposed ID | Phase 4 Category | Target Capability | Example Analytical Target |
|---|---|---|---|
| `P4_001` | Existing measure reuse | Reuse single explicit measure | `[Total Compute Usage]` |
| `P4_002` | Existing measure reuse | Reuse explicit measure with grouping | `[Total Storage TB]` by `region` |
| `P4_003` | Existing measure reuse | Reuse compound/ratio explicit measure | `[Storage %]` or `[Economic Impact Score]` |
| `P4_004` | Relationship-aware DAX | 1-to-Many Single cross-table filter | `Storage_Gold` filtered by `RegionTable[region]` |
| `P4_005` | Relationship-aware DAX | 1-to-Many Single forecast relationship | `storage_12m_forecast` filtered by `RegionTable[region]` |
| `P4_006` | Relationship-aware DAX | Many-to-Many Both cross-filter | `Gold_final` + `compute_forecast_single` via `[region]` |
| `P4_007` | Relationship-aware DAX | Disconnected table safety | `Gold_final` must not be filtered via `DateTable` |
| `P4_008` | Date intelligence | `TOTALYTD` on connected calendar | `Storage_Gold` YTD via `DateTable[Date]` |
| `P4_009` | Date intelligence | `SAMEPERIODLASTYEAR` on connected calendar | `Storage_Gold` YoY comparison via `DateTable[Date]` |
| `P4_010` | Date intelligence | `PREVIOUSMONTH` on connected calendar | `Storage_Gold` prior-month comparison via `DateTable[Date]` |

*(Note: Live expected values for these 10 cases must be captured directly from Power BI Desktop via `dax_query_operations`, reusing verified Phase 3 queries where applicable, never invented.)*

---

## 10. Data Integrity and Reproducibility Observations

- **Original Dataset Preserved:** `golden_dataset.jsonl` and `golden_dataset.csv` SHA-256 hashes match the verified Phase 1 & Phase 2 baselines (`0d6add40...` and `f667f77e...`).
- **v2 Integrity:** `golden_dataset_v2.jsonl` contains 95 valid JSONL lines (`GD001`–`GD095`), and `golden_dataset_v2.csv` contains 95 rows + header.
- **Note on `verification_status` field:** `golden_dataset_v2.jsonl` still carries `"verification_status": "csv_derived_pending_live_dax_recheck"` from creation, even though all 78 DAX cases subsequently passed live Power BI execution in Phase 2 (`phase2_validation_report.md`). We preserve the file untouched as the source of truth.
