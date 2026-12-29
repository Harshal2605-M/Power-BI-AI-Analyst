# Golden Dataset v2 (Phase 2 Expanded Dataset)

- **Total Cases:** 95 (45 original `GD001`–`GD045` preserved verbatim + 50 new `GD046`–`GD095`)
- **Original `golden_dataset.jsonl` SHA-256:** `0d6add4053dcf38356c4188663c072278585c2ebc0e37d386457f8c1905b91e8`
- **Original `golden_dataset.csv` SHA-256:** `f667f77ec3777fd73304618fc238943e5be729e6c94c54d06b69336f0d418967`
- **Target Model:** `demandforecastingazure` (`Gold_final`: 10,962 rows, 21 columns, 0 nulls, date range `2020-01-01` to `2024-12-31`)

## Category Breakdown
- `basic_analytics`: 10
- `grouping_filtering`: 10
- `advanced_analytics`: 10
- `language_robustness`: 10
- `unsupported_or_ambiguous`: 12
- `conversational_context`: 5
- `aggregation_statistical`: 7
- `multi_dimensional_grouping`: 6
- `complex_filtering`: 8
- `sorting_ranking_topn`: 6
- `date_analytics`: 6
- `boundary_empty_result`: 5

## Notes
- All new DAX-bearing expected results (`GD046`–`GD083`, `GD091`–`GD095`) were independently computed from `golden-dataset-discovery/raw-data/Gold_final.csv` and validated against the live Power BI Desktop semantic model.
- `GD041`–`GD045` (`conversational_context`) remain preserved and excluded from single-turn scoring.
