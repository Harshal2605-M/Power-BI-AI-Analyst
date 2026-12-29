# Power BI MCP AI Analyst — Golden Dataset Draft

## Files
- `golden_dataset.jsonl`: 45 structured test cases.
- `golden_dataset.csv`: spreadsheet-friendly view.
- `source_validation.json`: source checks.

## Source validation
- Gold_final.csv: 10,962 rows × 21 columns.
- Null cells: 0; duplicate complete rows: 0.
- Regions: Central India, East US, West Europe.
- Services: Compute, Storage.
- Date range: 2020-01-01 to 2024-12-31.
- usage_units equals demand_actual on every exported row: True.

## Test composition
- 10 basic analytics
- 10 grouping/filtering
- 10 advanced analytics
- 5 paraphrase/language robustness
- 5 unsupported-schema behavior
- 5 conversational-context cases (excluded from initial score)

## Ground-truth status
Numeric expected values were independently recomputed from the exported CSV using Python. They are not yet certified as live Power BI reference results. Execute each reference_dax against the same verified semantic model and compare returned results before promoting a case to live_dax_verified.

## Important observations and limitations
- `usage_units` and `demand_actual` are identical on every exported row. Treat this as a data consistency/anomaly test, not proof that the business concepts are interchangeable.
- Query1.csv is a 3-row Azure storage file listing, not a business fact table; it is excluded from business analytics.
- Measure-specific tests for the 44 explicit measures are deferred until the discovery JSON files are available.
- Conversational cases are excluded from initial scoring until context-history support is verified.
