# Phase 4 — Case Mapping (All 95 Existing + 10 Proposed Cases)

Every case from `evaluation/golden_dataset/golden_dataset_v2.jsonl` (95 cases) is accounted for below without modifying any ID, reference DAX, or expected result.

---

## 1. Existing Eligible DAX-Bearing Cases (78 / 95)

| Phase 4 Category | Count | Case IDs | Evaluation Role |
|---|---:|---|---|
| **Basic DAX and aggregation** | 20 | `GD001`–`GD009`, `GD031`–`GD033`, `GD046`–`GD052`, `GD092` | Scalar `COUNTROWS`, `DISTINCTCOUNT`, `SUM`, `AVERAGE`, `MIN`, `MAX`, multi-metric `ROW`, plus 4 paraphrase variants |
| **Filtering and grouping** | 31 | `GD011`–`GD018`, `GD020`, `GD025`, `GD026`, `GD030`, `GD035`, `GD053`–`GD062`, `GD064`–`GD066`, `GD079`, `GD081`, `GD091`, `GD093`, `GD095` | `SUMMARIZECOLUMNS` (1–3 dims), `CALCULATE` categorical/numeric filters, `COALESCE` empty-count zero, empty-row boundary filters |
| **Date intelligence (direct fact-date)** | 14 | `GD010`, `GD019`, `GD029`, `GD063`, `GD073`–`GD078`, `GD080`, `GD082`, `GD083`, `GD094` | `MIN`/`MAX` date, `YEAR`/`DATE` predicates, `MonthYearSort` chronological grouping on disconnected `Gold_final` |
| **Ranking and complex DAX** | 13 | `GD021`–`GD024`, `GD027`, `GD028`, `GD034`, `GD067`–`GD072` | `TOPN(N, ...)`, `ORDER BY` ASC/DESC, tie-breaking multi-key `ORDER BY`, min/max pairs |

---

## 2. Existing Unsupported / Ambiguous Cases (12 / 95)

| Sub-type | Count | Case IDs | Path Verified |
|---|---:|---|---|
| **Deterministic pre-LLM gate** | 9 | `GD036`, `GD037`, `GD038`, `GD039`, `GD040`, `GD084`, `GD087`, `GD089`, `GD090` | Blocked by `detectUnsupportedConcepts()` before Gemini (**0 API calls**); can be verified offline |
| **Gemini + post-check refusal** | 3 | `GD085`, `GD086`, `GD088` | Reaches Gemini (`customer_lifetime_value`, `QuantumDB`, `datacenter manager`); tests Gemini refusal + schema grounding |

---

## 3. Excluded Existing Cases (5 / 95)

| Category | Count | Case IDs | Reason for Exclusion |
|---|---:|---|---|
| **Conversational context** | 5 | `GD041`–`GD045` | `POST /api/ask` is single-turn stateless; excluded from Phase 4 denominator (`NOT_EVALUATED`) |

---

## 4. Proposed New Phase 4 Cases (10 Cases)

| Phase 4 Category | Count | Proposed IDs | Gap Addressed |
|---|---:|---|---|
| **Existing measure reuse** | 3 | `P4_001`–`P4_003` | Tests reuse of explicit model measures (`[Total Compute Usage]`, `[Total Storage TB]`, `[Storage %]`, `[Economic Impact Score]`) |
| **Relationship-aware DAX** | 4 | `P4_004`–`P4_007` | Tests active 1-to-Many Single, Many-to-Many Both, and disconnected-table boundary (`Storage_Actual_2024`) |
| **Connected DateTable intelligence** | 3 | `P4_008`–`P4_010` | Tests `TOTALYTD`, `SAMEPERIODLASTYEAR`, and `PREVIOUSMONTH` on `Storage_Gold` via `DateTable[Date]` |

**Check:** `78 + 12 + 5 = 95` existing cases (100% accounted for); `90` existing eligible + `10` new = `100` total Phase 4 design pool.
