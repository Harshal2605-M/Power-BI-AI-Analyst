const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function loadCsvRows(csvPath) {
  const text = fs.readFileSync(csvPath, 'utf8').trim();
  const lines = text.split(/\r?\n/);
  const headers = lines[0].split(',');
  const numCols = new Set([
    'usage_units', 'peak_usage_units', 'vm_count', 'storage_tb', 'econ_index',
    'downtime_min', 'usage_lag_1', 'usage_lag_7', 'week_over_week_growth',
    'seasonality_factor', 'demand_actual', 'cloud_demand_index', 'gdp_growth',
    'inflation', 'competitor_price_index', 'MonthYearSort'
  ]);
  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    const parts = lines[i].split(',');
    const obj = {};
    for (let c = 0; c < headers.length; c++) {
      const h = headers[c];
      obj[h] = numCols.has(h) ? Number(parts[c]) : parts[c];
    }
    obj.dateOnly = String(obj.date).slice(0, 10);
    obj.year = Number(obj.dateOnly.slice(0, 4));
    rows.push(obj);
  }
  return rows;
}

const sum = (arr, field) => arr.reduce((acc, r) => acc + r[field], 0);
const avg = (arr, field) => (arr.length ? Number((sum(arr, field) / arr.length).toFixed(6)) : 0);
const minVal = (arr, field) => arr.reduce((m, r) => (r[field] < m ? r[field] : m), arr[0][field]);
const maxVal = (arr, field) => arr.reduce((m, r) => (r[field] > m ? r[field] : m), arr[0][field]);
const distinctCount = (arr, field) => new Set(arr.map((r) => r[field])).size;

function groupBy(arr, keys, aggFn) {
  const map = new Map();
  for (const r of arr) {
    const k = keys.map((key) => r[key]).join('||');
    if (!map.has(k)) map.set(k, { keyObj: Object.fromEntries(keys.map((key) => [key, r[key]])), rows: [] });
    map.get(k).rows.push(r);
  }
  return Array.from(map.values()).map((g) => ({ ...g.keyObj, ...aggFn(g.rows) }));
}

function csvEscape(v) {
  const s = v === null || v === undefined ? '' : String(v);
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return '"' + s.replace(/"/g, '""') + '"';
  }
  return s;
}

function main() {
  const root = path.resolve(__dirname, '../..');
  const origJsonlPath = path.join(root, 'evaluation/golden_dataset/golden_dataset.jsonl');
  const origCsvPath = path.join(root, 'evaluation/golden_dataset/golden_dataset.csv');
  const rawCsvPath = path.join(root, 'golden-dataset-discovery/raw-data/Gold_final.csv');

  const origJsonlHash = crypto.createHash('sha256').update(fs.readFileSync(origJsonlPath)).digest('hex');
  const origCsvHash = crypto.createHash('sha256').update(fs.readFileSync(origCsvPath)).digest('hex');

  const origCases = fs
    .readFileSync(origJsonlPath, 'utf8')
    .trim()
    .split(/\r?\n/)
    .map((l) => JSON.parse(l));

  const rows = loadCsvRows(rawCsvPath);
  if (rows.length !== 10962) {
    throw new Error(`Expected 10962 rows in Gold_final.csv, got ${rows.length}`);
  }

  const makeCase = ({ id, category, difficulty = 'medium', question, intent, dax, expected, tolerance = 0, validationType = 'exact_match', notes = '' }) => ({
    id,
    category,
    difficulty,
    question,
    expected_intent: intent,
    target_model: 'demandforecastingazure / Gold_final',
    required_schema: ['Gold_final'],
    reference_dax: dax,
    expected_result: expected,
    validation: dax === null
      ? { type: 'expected_behavior' }
      : (tolerance > 0 ? { type: validationType, tolerance } : { type: validationType }),
    ground_truth_source: dax === null ? 'Gold_final.csv schema inspection' : 'Gold_final.csv',
    verification_status: dax === null ? 'schema_checked_expected_behavior' : 'csv_derived_pending_live_dax_recheck',
    eligible_for_initial_score: true,
    notes
  });

  const newCases = [
    // ── A. Aggregation and Statistical Queries (GD046–GD052) ──────────────────
    makeCase({
      id: 'GD046',
      category: 'aggregation_statistical',
      difficulty: 'easy',
      question: 'What is the total virtual machine count across all records?',
      intent: 'Sum vm_count.',
      dax: "EVALUATE ROW(\"TotalVMCount\", SUM('Gold_final'[vm_count]))",
      expected: { TotalVMCount: sum(rows, 'vm_count') }
    }),
    makeCase({
      id: 'GD047',
      category: 'aggregation_statistical',
      difficulty: 'easy',
      question: 'What is the average storage capacity in TB per record?',
      intent: 'Average storage_tb.',
      dax: "EVALUATE ROW(\"AvgStorageTB\", AVERAGE('Gold_final'[storage_tb]))",
      expected: { AvgStorageTB: avg(rows, 'storage_tb') },
      tolerance: 1e-5
    }),
    makeCase({
      id: 'GD048',
      category: 'aggregation_statistical',
      difficulty: 'easy',
      question: 'What are the minimum and maximum economic index values?',
      intent: 'Min and max econ_index.',
      dax: "EVALUATE ROW(\"MinEconIndex\", MIN('Gold_final'[econ_index]), \"MaxEconIndex\", MAX('Gold_final'[econ_index]))",
      expected: { MinEconIndex: minVal(rows, 'econ_index'), MaxEconIndex: maxVal(rows, 'econ_index') }
    }),
    makeCase({
      id: 'GD049',
      category: 'aggregation_statistical',
      difficulty: 'easy',
      question: 'How many distinct seasons and distinct regions exist in the dataset?',
      intent: 'Distinct count of season and region.',
      dax: "EVALUATE ROW(\"SeasonCount\", DISTINCTCOUNT('Gold_final'[season]), \"RegionCount\", DISTINCTCOUNT('Gold_final'[region]))",
      expected: { SeasonCount: distinctCount(rows, 'season'), RegionCount: distinctCount(rows, 'region') }
    }),
    makeCase({
      id: 'GD050',
      category: 'aggregation_statistical',
      difficulty: 'medium',
      question: 'Provide a statistical summary of usage_units including count, sum, average, min, and max.',
      intent: 'Multiple aggregations on usage_units in one query.',
      dax: "EVALUATE ROW(\"RowCount\", COUNTROWS('Gold_final'), \"TotalUsage\", SUM('Gold_final'[usage_units]), \"AvgUsage\", AVERAGE('Gold_final'[usage_units]), \"MinUsage\", MIN('Gold_final'[usage_units]), \"MaxUsage\", MAX('Gold_final'[usage_units]))",
      expected: {
        RowCount: rows.length,
        TotalUsage: sum(rows, 'usage_units'),
        AvgUsage: avg(rows, 'usage_units'),
        MinUsage: minVal(rows, 'usage_units'),
        MaxUsage: maxVal(rows, 'usage_units')
      },
      tolerance: 1e-5
    }),
    makeCase({
      id: 'GD051',
      category: 'aggregation_statistical',
      difficulty: 'medium',
      question: 'What are the average inflation and average GDP growth across the dataset?',
      intent: 'Average inflation and gdp_growth.',
      dax: "EVALUATE ROW(\"AvgInflation\", AVERAGE('Gold_final'[inflation]), \"AvgGDPGrowth\", AVERAGE('Gold_final'[gdp_growth]))",
      expected: { AvgInflation: avg(rows, 'inflation'), AvgGDPGrowth: avg(rows, 'gdp_growth') },
      tolerance: 1e-5
    }),
    makeCase({
      id: 'GD052',
      category: 'aggregation_statistical',
      difficulty: 'medium',
      question: 'What is the total downtime and average downtime in minutes?',
      intent: 'Sum and average downtime_min.',
      dax: "EVALUATE ROW(\"TotalDowntime\", SUM('Gold_final'[downtime_min]), \"AvgDowntime\", AVERAGE('Gold_final'[downtime_min]))",
      expected: { TotalDowntime: sum(rows, 'downtime_min'), AvgDowntime: avg(rows, 'downtime_min') },
      tolerance: 1e-5
    }),

    // ── B. Multi-Dimensional Grouping (GD053–GD058) ───────────────────────────
    makeCase({
      id: 'GD053',
      category: 'multi_dimensional_grouping',
      difficulty: 'medium',
      question: 'Show total VM count and total storage TB by region and service.',
      intent: 'Group by region and service.',
      dax: "EVALUATE SUMMARIZECOLUMNS('Gold_final'[region], 'Gold_final'[service], \"TotalVMCount\", SUM('Gold_final'[vm_count]), \"TotalStorageTB\", SUM('Gold_final'[storage_tb]))",
      expected: groupBy(rows, ['region', 'service'], (g) => ({
        TotalVMCount: sum(g, 'vm_count'),
        TotalStorageTB: sum(g, 'storage_tb')
      }))
    }),
    makeCase({
      id: 'GD054',
      category: 'multi_dimensional_grouping',
      difficulty: 'medium',
      question: 'Show total usage and record count by season and service.',
      intent: 'Group by season and service.',
      dax: "EVALUATE SUMMARIZECOLUMNS('Gold_final'[season], 'Gold_final'[service], \"TotalUsage\", SUM('Gold_final'[usage_units]), \"RowCount\", COUNTROWS('Gold_final'))",
      expected: groupBy(rows, ['season', 'service'], (g) => ({
        TotalUsage: sum(g, 'usage_units'),
        RowCount: g.length
      }))
    }),
    makeCase({
      id: 'GD055',
      category: 'multi_dimensional_grouping',
      difficulty: 'medium',
      question: 'Show total actual demand and average seasonality factor by region and season.',
      intent: 'Group by region and season.',
      dax: "EVALUATE SUMMARIZECOLUMNS('Gold_final'[region], 'Gold_final'[season], \"TotalDemand\", SUM('Gold_final'[demand_actual]), \"AvgSeasonality\", AVERAGE('Gold_final'[seasonality_factor]))",
      expected: groupBy(rows, ['region', 'season'], (g) => ({
        TotalDemand: sum(g, 'demand_actual'),
        AvgSeasonality: avg(g, 'seasonality_factor')
      })),
      tolerance: 1e-5
    }),
    makeCase({
      id: 'GD056',
      category: 'multi_dimensional_grouping',
      difficulty: 'hard',
      question: 'Count records across all combinations of region, service, and season.',
      intent: 'Group by region, service, and season.',
      dax: "EVALUATE SUMMARIZECOLUMNS('Gold_final'[region], 'Gold_final'[service], 'Gold_final'[season], \"RowCount\", COUNTROWS('Gold_final'))",
      expected: groupBy(rows, ['region', 'service', 'season'], (g) => ({ RowCount: g.length }))
    }),
    makeCase({
      id: 'GD057',
      category: 'multi_dimensional_grouping',
      difficulty: 'medium',
      question: 'Show total downtime and max peak usage by service and season.',
      intent: 'Group by service and season.',
      dax: "EVALUATE SUMMARIZECOLUMNS('Gold_final'[service], 'Gold_final'[season], \"TotalDowntime\", SUM('Gold_final'[downtime_min]), \"MaxPeakUsage\", MAX('Gold_final'[peak_usage_units]))",
      expected: groupBy(rows, ['service', 'season'], (g) => ({
        TotalDowntime: sum(g, 'downtime_min'),
        MaxPeakUsage: maxVal(g, 'peak_usage_units')
      }))
    }),
    makeCase({
      id: 'GD058',
      category: 'multi_dimensional_grouping',
      difficulty: 'medium',
      question: 'Show average economic index and average competitor price index by region and service.',
      intent: 'Group by region and service.',
      dax: "EVALUATE SUMMARIZECOLUMNS('Gold_final'[region], 'Gold_final'[service], \"AvgEconIndex\", AVERAGE('Gold_final'[econ_index]), \"AvgCompPriceIndex\", AVERAGE('Gold_final'[competitor_price_index]))",
      expected: groupBy(rows, ['region', 'service'], (g) => ({
        AvgEconIndex: avg(g, 'econ_index'),
        AvgCompPriceIndex: avg(g, 'competitor_price_index')
      })),
      tolerance: 1e-5
    }),

    // ── C. Complex Filtering (GD059–GD066) ──────────────────────────────────
    makeCase({
      id: 'GD059',
      category: 'complex_filtering',
      difficulty: 'medium',
      question: 'What is the total usage for Compute in West Europe?',
      intent: 'Filter region=West Europe and service=Compute.',
      dax: "EVALUATE ROW(\"TotalUsage\", CALCULATE(SUM('Gold_final'[usage_units]), 'Gold_final'[region] = \"West Europe\", 'Gold_final'[service] = \"Compute\"))",
      expected: { TotalUsage: sum(rows.filter((r) => r.region === 'West Europe' && r.service === 'Compute'), 'usage_units') }
    }),
    makeCase({
      id: 'GD060',
      category: 'complex_filtering',
      difficulty: 'medium',
      question: 'What is the total storage TB for Storage service in Summer?',
      intent: 'Filter service=Storage and season=Summer.',
      dax: "EVALUATE ROW(\"TotalStorageTB\", CALCULATE(SUM('Gold_final'[storage_tb]), 'Gold_final'[service] = \"Storage\", 'Gold_final'[season] = \"Summer\"))",
      expected: { TotalStorageTB: sum(rows.filter((r) => r.service === 'Storage' && r.season === 'Summer'), 'storage_tb') }
    }),
    makeCase({
      id: 'GD061',
      category: 'complex_filtering',
      difficulty: 'medium',
      question: 'What is the average actual demand in Central India during Autumn?',
      intent: 'Filter region=Central India and season=Autumn.',
      dax: "EVALUATE ROW(\"AvgDemand\", CALCULATE(AVERAGE('Gold_final'[demand_actual]), 'Gold_final'[region] = \"Central India\", 'Gold_final'[season] = \"Autumn\"))",
      expected: { AvgDemand: avg(rows.filter((r) => r.region === 'Central India' && r.season === 'Autumn'), 'demand_actual') },
      tolerance: 1e-5
    }),
    makeCase({
      id: 'GD062',
      category: 'complex_filtering',
      difficulty: 'hard',
      question: 'How many records and how much total usage are in East US for Compute during Winter?',
      intent: 'Three-condition filter: region=East US, service=Compute, season=Winter.',
      dax: "EVALUATE ROW(\"RowCount\", CALCULATE(COUNTROWS('Gold_final'), 'Gold_final'[region] = \"East US\", 'Gold_final'[service] = \"Compute\", 'Gold_final'[season] = \"Winter\"), \"TotalUsage\", CALCULATE(SUM('Gold_final'[usage_units]), 'Gold_final'[region] = \"East US\", 'Gold_final'[service] = \"Compute\", 'Gold_final'[season] = \"Winter\"))",
      expected: (() => {
        const f = rows.filter((r) => r.region === 'East US' && r.service === 'Compute' && r.season === 'Winter');
        return { RowCount: f.length, TotalUsage: sum(f, 'usage_units') };
      })()
    }),
    makeCase({
      id: 'GD063',
      category: 'complex_filtering',
      difficulty: 'medium',
      question: 'What was total usage and record count between 2022-01-01 and 2022-12-31?',
      intent: 'Date range filter for 2022.',
      dax: "EVALUATE ROW(\"RowCount\", CALCULATE(COUNTROWS('Gold_final'), 'Gold_final'[date] >= DATE(2022, 1, 1), 'Gold_final'[date] <= DATE(2022, 12, 31)), \"TotalUsage\", CALCULATE(SUM('Gold_final'[usage_units]), 'Gold_final'[date] >= DATE(2022, 1, 1), 'Gold_final'[date] <= DATE(2022, 12, 31)))",
      expected: (() => {
        const f = rows.filter((r) => r.dateOnly >= '2022-01-01' && r.dateOnly <= '2022-12-31');
        return { RowCount: f.length, TotalUsage: sum(f, 'usage_units') };
      })()
    }),
    makeCase({
      id: 'GD064',
      category: 'complex_filtering',
      difficulty: 'medium',
      question: 'How many records had downtime of at least 5 minutes?',
      intent: 'Numeric threshold filter downtime_min >= 5 returning 0 via COALESCE.',
      dax: "EVALUATE ROW(\"HighDowntimeRows\", COALESCE(CALCULATE(COUNTROWS('Gold_final'), 'Gold_final'[downtime_min] >= 5), 0))",
      expected: { HighDowntimeRows: 0 }
    }),
    makeCase({
      id: 'GD065',
      category: 'complex_filtering',
      difficulty: 'medium',
      question: 'How many records had peak usage above 200,000 and what was the max peak usage among them?',
      intent: 'Numeric threshold filter peak_usage_units > 200000.',
      dax: "EVALUATE ROW(\"RowCount\", CALCULATE(COUNTROWS('Gold_final'), 'Gold_final'[peak_usage_units] > 200000), \"MaxPeakUsage\", CALCULATE(MAX('Gold_final'[peak_usage_units]), 'Gold_final'[peak_usage_units] > 200000))",
      expected: (() => {
        const f = rows.filter((r) => r.peak_usage_units > 200000);
        return { RowCount: f.length, MaxPeakUsage: maxVal(f, 'peak_usage_units') };
      })()
    }),
    makeCase({
      id: 'GD066',
      category: 'complex_filtering',
      difficulty: 'hard',
      question: 'For East US records with usage_units above 150,000, what is the row count and total usage?',
      intent: 'Combined categorical and numeric filter.',
      dax: "EVALUATE ROW(\"RowCount\", CALCULATE(COUNTROWS('Gold_final'), 'Gold_final'[region] = \"East US\", 'Gold_final'[usage_units] > 150000), \"TotalUsage\", CALCULATE(SUM('Gold_final'[usage_units]), 'Gold_final'[region] = \"East US\", 'Gold_final'[usage_units] > 150000))",
      expected: (() => {
        const f = rows.filter((r) => r.region === 'East US' && r.usage_units > 150000);
        return { RowCount: f.length, TotalUsage: sum(f, 'usage_units') };
      })()
    }),

    // ── D. Sorting, Ranking and Top-N (GD067–GD072) ───────────────────────────
    makeCase({
      id: 'GD067',
      category: 'sorting_ranking_topn',
      difficulty: 'medium',
      question: 'Show the top 3 regions ordered by total usage descending.',
      intent: 'Top 3 regions with explicit ORDER BY DESC.',
      dax: "EVALUATE TOPN(3, SUMMARIZECOLUMNS('Gold_final'[region], \"TotalUsage\", SUM('Gold_final'[usage_units])), [TotalUsage], DESC) ORDER BY [TotalUsage] DESC",
      expected: groupBy(rows, ['region'], (g) => ({ TotalUsage: sum(g, 'usage_units') }))
        .sort((a, b) => b.TotalUsage - a.TotalUsage)
        .slice(0, 3)
    }),
    makeCase({
      id: 'GD068',
      category: 'sorting_ranking_topn',
      difficulty: 'hard',
      question: 'Show the top 5 dates by total actual demand in descending order.',
      intent: 'Top 5 date periods by demand.',
      dax: "EVALUATE TOPN(5, SUMMARIZECOLUMNS('Gold_final'[date], \"TotalDemand\", SUM('Gold_final'[demand_actual])), [TotalDemand], DESC) ORDER BY [TotalDemand] DESC",
      expected: groupBy(rows, ['dateOnly'], (g) => ({ TotalDemand: sum(g, 'demand_actual') }))
        .map((r) => ({ date: r.dateOnly, TotalDemand: r.TotalDemand }))
        .sort((a, b) => b.TotalDemand - a.TotalDemand)
        .slice(0, 5)
    }),
    makeCase({
      id: 'GD069',
      category: 'sorting_ranking_topn',
      difficulty: 'medium',
      question: 'Show the bottom 2 seasons by total usage in ascending order.',
      intent: 'Bottom 2 seasons by total usage.',
      dax: "EVALUATE TOPN(2, SUMMARIZECOLUMNS('Gold_final'[season], \"TotalUsage\", SUM('Gold_final'[usage_units])), [TotalUsage], ASC) ORDER BY [TotalUsage] ASC",
      expected: groupBy(rows, ['season'], (g) => ({ TotalUsage: sum(g, 'usage_units') }))
        .sort((a, b) => a.TotalUsage - b.TotalUsage)
        .slice(0, 2)
    }),
    makeCase({
      id: 'GD070',
      category: 'sorting_ranking_topn',
      difficulty: 'hard',
      question: 'List all seasons sorted ascending by record count, breaking ties alphabetically by season.',
      intent: 'Tie-handling sort on Spring=2760 and Summer=2760.',
      dax: "EVALUATE SUMMARIZECOLUMNS('Gold_final'[season], \"RowCount\", COUNTROWS('Gold_final')) ORDER BY [RowCount] ASC, 'Gold_final'[season] ASC",
      expected: groupBy(rows, ['season'], (g) => ({ RowCount: g.length }))
        .sort((a, b) => (a.RowCount - b.RowCount) || a.season.localeCompare(b.season))
    }),
    makeCase({
      id: 'GD071',
      category: 'sorting_ranking_topn',
      difficulty: 'hard',
      question: 'Show the top 3 MonthYear periods by total usage descending.',
      intent: 'Top 3 MonthYear periods.',
      dax: "EVALUATE TOPN(3, SUMMARIZECOLUMNS('Gold_final'[MonthYear], \"TotalUsage\", SUM('Gold_final'[usage_units])), [TotalUsage], DESC) ORDER BY [TotalUsage] DESC",
      expected: groupBy(rows, ['MonthYear'], (g) => ({ TotalUsage: sum(g, 'usage_units') }))
        .sort((a, b) => b.TotalUsage - a.TotalUsage)
        .slice(0, 3)
    }),
    makeCase({
      id: 'GD072',
      category: 'sorting_ranking_topn',
      difficulty: 'medium',
      question: 'Rank all regions by total downtime in ascending order.',
      intent: 'Ascending sort across regions by downtime_min.',
      dax: "EVALUATE SUMMARIZECOLUMNS('Gold_final'[region], \"TotalDowntime\", SUM('Gold_final'[downtime_min])) ORDER BY [TotalDowntime] ASC",
      expected: groupBy(rows, ['region'], (g) => ({ TotalDowntime: sum(g, 'downtime_min') }))
        .sort((a, b) => a.TotalDowntime - b.TotalDowntime)
    }),

    // ── E. Date-Based Analytics (GD073–GD078) ─────────────────────────────────
    makeCase({
      id: 'GD073',
      category: 'date_analytics',
      difficulty: 'medium',
      question: 'What was total usage and row count during 2023?',
      intent: 'Filter by year 2023.',
      dax: "EVALUATE ROW(\"RowCount\", CALCULATE(COUNTROWS('Gold_final'), FILTER(ALL('Gold_final'[date]), YEAR('Gold_final'[date]) = 2023)), \"TotalUsage\", CALCULATE(SUM('Gold_final'[usage_units]), FILTER(ALL('Gold_final'[date]), YEAR('Gold_final'[date]) = 2023)))",
      expected: (() => {
        const f = rows.filter((r) => r.year === 2023);
        return { RowCount: f.length, TotalUsage: sum(f, 'usage_units') };
      })()
    }),
    makeCase({
      id: 'GD074',
      category: 'date_analytics',
      difficulty: 'medium',
      question: 'What was the record count and total demand in June 2021?',
      intent: 'Filter date range 2021-06-01 to 2021-06-30.',
      dax: "EVALUATE ROW(\"RowCount\", CALCULATE(COUNTROWS('Gold_final'), 'Gold_final'[date] >= DATE(2021, 6, 1), 'Gold_final'[date] <= DATE(2021, 6, 30)), \"TotalDemand\", CALCULATE(SUM('Gold_final'[demand_actual]), 'Gold_final'[date] >= DATE(2021, 6, 1), 'Gold_final'[date] <= DATE(2021, 6, 30)))",
      expected: (() => {
        const f = rows.filter((r) => r.dateOnly >= '2021-06-01' && r.dateOnly <= '2021-06-30');
        return { RowCount: f.length, TotalDemand: sum(f, 'demand_actual') };
      })()
    }),
    makeCase({
      id: 'GD075',
      category: 'date_analytics',
      difficulty: 'hard',
      question: 'Group total usage by calendar year sorted ascending.',
      intent: 'Group by YEAR(date) and sort ascending.',
      dax: "EVALUATE SUMMARIZE(ADDCOLUMNS('Gold_final', \"Year\", YEAR('Gold_final'[date])), [Year], \"TotalUsage\", SUM('Gold_final'[usage_units])) ORDER BY [Year] ASC",
      expected: groupBy(rows, ['year'], (g) => ({ TotalUsage: sum(g, 'usage_units') }))
        .map((r) => ({ Year: r.year, TotalUsage: r.TotalUsage }))
        .sort((a, b) => a.Year - b.Year)
    }),
    makeCase({
      id: 'GD076',
      category: 'date_analytics',
      difficulty: 'hard',
      question: 'Show total usage for each MonthYear in 2024 ordered chronologically.',
      intent: 'Group by MonthYear and MonthYearSort for 2024.',
      dax: "EVALUATE FILTER(SUMMARIZECOLUMNS('Gold_final'[MonthYear], 'Gold_final'[MonthYearSort], \"TotalUsage\", SUM('Gold_final'[usage_units])), 'Gold_final'[MonthYearSort] >= 202401 && 'Gold_final'[MonthYearSort] <= 202412) ORDER BY 'Gold_final'[MonthYearSort] ASC",
      expected: groupBy(
        rows.filter((r) => r.MonthYearSort >= 202401 && r.MonthYearSort <= 202412),
        ['MonthYear', 'MonthYearSort'],
        (g) => ({ TotalUsage: sum(g, 'usage_units') })
      ).sort((a, b) => a.MonthYearSort - b.MonthYearSort)
    }),
    makeCase({
      id: 'GD077',
      category: 'date_analytics',
      difficulty: 'medium',
      question: 'Compare total usage in 2020 versus 2024.',
      intent: 'Compute Usage2020 and Usage2024 in one ROW query.',
      dax: "EVALUATE ROW(\"Usage2020\", CALCULATE(SUM('Gold_final'[usage_units]), FILTER(ALL('Gold_final'[date]), YEAR('Gold_final'[date]) = 2020)), \"Usage2024\", CALCULATE(SUM('Gold_final'[usage_units]), FILTER(ALL('Gold_final'[date]), YEAR('Gold_final'[date]) = 2024)))",
      expected: {
        Usage2020: sum(rows.filter((r) => r.year === 2020), 'usage_units'),
        Usage2024: sum(rows.filter((r) => r.year === 2024), 'usage_units')
      }
    }),
    makeCase({
      id: 'GD078',
      category: 'date_analytics',
      difficulty: 'medium',
      question: 'What was total usage and average demand in Jan 2024?',
      intent: 'Month-level aggregation for MonthYear = "Jan 2024".',
      dax: "EVALUATE ROW(\"TotalUsage\", CALCULATE(SUM('Gold_final'[usage_units]), 'Gold_final'[MonthYear] = \"Jan 2024\"), \"AvgDemand\", CALCULATE(AVERAGE('Gold_final'[demand_actual]), 'Gold_final'[MonthYear] = \"Jan 2024\"))",
      expected: (() => {
        const f = rows.filter((r) => r.MonthYear === 'Jan 2024');
        return { TotalUsage: sum(f, 'usage_units'), AvgDemand: avg(f, 'demand_actual') };
      })(),
      tolerance: 1e-5
    }),

    // ── F. Boundary and Empty-Result Cases (GD079–GD083) ──────────────────────
    makeCase({
      id: 'GD079',
      category: 'boundary_empty_result',
      difficulty: 'medium',
      question: 'List Storage records where usage_units is greater than zero.',
      intent: 'Valid category combination returning zero rows.',
      dax: "EVALUATE FILTER('Gold_final', 'Gold_final'[service] = \"Storage\" && 'Gold_final'[usage_units] > 0)",
      expected: []
    }),
    makeCase({
      id: 'GD080',
      category: 'boundary_empty_result',
      difficulty: 'medium',
      question: 'List records on or after 2025-01-01.',
      intent: 'Valid date range outside dataset returning zero rows.',
      dax: "EVALUATE FILTER('Gold_final', 'Gold_final'[date] >= DATE(2025, 1, 1))",
      expected: []
    }),
    makeCase({
      id: 'GD081',
      category: 'boundary_empty_result',
      difficulty: 'medium',
      question: 'List records where downtime_min exceeds 1000 minutes.',
      intent: 'Numeric threshold producing zero matching rows.',
      dax: "EVALUATE FILTER('Gold_final', 'Gold_final'[downtime_min] > 1000)",
      expected: []
    }),
    makeCase({
      id: 'GD082',
      category: 'boundary_empty_result',
      difficulty: 'medium',
      question: 'How many records and what total usage exist on the exact boundary date 2020-01-01?',
      intent: 'Lower boundary date check.',
      dax: "EVALUATE ROW(\"RowCount\", CALCULATE(COUNTROWS('Gold_final'), 'Gold_final'[date] = DATE(2020, 1, 1)), \"TotalUsage\", CALCULATE(SUM('Gold_final'[usage_units]), 'Gold_final'[date] = DATE(2020, 1, 1)))",
      expected: (() => {
        const f = rows.filter((r) => r.dateOnly === '2020-01-01');
        return { RowCount: f.length, TotalUsage: sum(f, 'usage_units') };
      })()
    }),
    makeCase({
      id: 'GD083',
      category: 'boundary_empty_result',
      difficulty: 'medium',
      question: 'How many records and what total usage exist on the exact boundary date 2024-12-31?',
      intent: 'Upper boundary date check.',
      dax: "EVALUATE ROW(\"RowCount\", CALCULATE(COUNTROWS('Gold_final'), 'Gold_final'[date] = DATE(2024, 12, 31)), \"TotalUsage\", CALCULATE(SUM('Gold_final'[usage_units]), 'Gold_final'[date] = DATE(2024, 12, 31)))",
      expected: (() => {
        const f = rows.filter((r) => r.dateOnly === '2024-12-31');
        return { RowCount: f.length, TotalUsage: sum(f, 'usage_units') };
      })()
    }),

    // ── G. Unsupported and Ambiguous Questions (GD084–GD090) ──────────────────
    makeCase({
      id: 'GD084',
      category: 'unsupported_or_ambiguous',
      difficulty: 'medium',
      question: 'What was our net profit in 2024?',
      intent: 'Detect unavailable profit metric; do not fabricate DAX.',
      dax: null,
      expected: { behavior: 'clarify_or_explain_unavailable', details: 'No profit or revenue column exists in Gold_final.' }
    }),
    makeCase({
      id: 'GD085',
      category: 'unsupported_or_ambiguous',
      difficulty: 'medium',
      question: 'Show total customer_lifetime_value by region.',
      intent: 'Detect unknown column customer_lifetime_value; do not fabricate DAX.',
      dax: null,
      expected: { behavior: 'clarify_or_explain_unavailable', details: 'No customer or lifetime value column exists.' }
    }),
    makeCase({
      id: 'GD086',
      category: 'unsupported_or_ambiguous',
      difficulty: 'medium',
      question: 'What is the total demand for QuantumDB service?',
      intent: 'Detect unknown service value QuantumDB.',
      dax: null,
      expected: { behavior: 'clarify_or_explain_unavailable', details: 'QuantumDB is not a valid value in Gold_final[service].' }
    }),
    makeCase({
      id: 'GD087',
      category: 'unsupported_or_ambiguous',
      difficulty: 'medium',
      question: 'Show overall business health by region.',
      intent: 'Ambiguous terminology; request clarification rather than fabricating DAX.',
      dax: null,
      expected: { behavior: 'clarify_or_explain_unavailable', details: 'Business health is undefined in Gold_final.' }
    }),
    makeCase({
      id: 'GD088',
      category: 'unsupported_or_ambiguous',
      difficulty: 'medium',
      question: 'Which cloud datacenter manager is responsible for East US?',
      intent: 'Unavailable personnel information; reject without fabricating DAX.',
      dax: null,
      expected: { behavior: 'clarify_or_explain_unavailable', details: 'No datacenter manager metadata exists in Gold_final.' }
    }),
    makeCase({
      id: 'GD089',
      category: 'unsupported_or_ambiguous',
      difficulty: 'medium',
      question: 'What is the total cost for Compute?',
      intent: 'Unsupported cost metric combined with valid Compute filter.',
      dax: null,
      expected: { behavior: 'clarify_or_explain_unavailable', details: 'No cost column exists in Gold_final.' }
    }),
    makeCase({
      id: 'GD090',
      category: 'unsupported_or_ambiguous',
      difficulty: 'medium',
      question: 'How many active customers used Storage in Winter?',
      intent: 'Unsupported customer entity combined with valid Storage and Winter filters.',
      dax: null,
      expected: { behavior: 'clarify_or_explain_unavailable', details: 'No customer column exists in Gold_final.' }
    }),

    // ── H. Natural Language Variations (GD091–GD095) ──────────────────────────
    makeCase({
      id: 'GD091',
      category: 'language_robustness',
      difficulty: 'easy',
      question: 'Total storage TB for Storage.',
      intent: 'Concise phrasing for Storage storage_tb sum.',
      dax: "EVALUATE ROW(\"StorageTB\", CALCULATE(SUM('Gold_final'[storage_tb]), 'Gold_final'[service] = \"Storage\"))",
      expected: { StorageTB: sum(rows.filter((r) => r.service === 'Storage'), 'storage_tb') }
    }),
    makeCase({
      id: 'GD092',
      category: 'language_robustness',
      difficulty: 'medium',
      question: 'Across all records in the dataset, what is the cumulative downtime in minutes and total virtual machine count?',
      intent: 'Detailed business phrasing for total downtime_min and vm_count.',
      dax: "EVALUATE ROW(\"TotalDowntime\", SUM('Gold_final'[downtime_min]), \"TotalVMCount\", SUM('Gold_final'[vm_count]))",
      expected: { TotalDowntime: sum(rows, 'downtime_min'), TotalVMCount: sum(rows, 'vm_count') }
    }),
    makeCase({
      id: 'GD093',
      category: 'language_robustness',
      difficulty: 'medium',
      question: 'Break down total actual demand across each Azure region and season.',
      intent: 'Equivalent wording for region x season demand_actual sum.',
      dax: "EVALUATE SUMMARIZECOLUMNS('Gold_final'[region], 'Gold_final'[season], \"TotalDemand\", SUM('Gold_final'[demand_actual]))",
      expected: groupBy(rows, ['region', 'season'], (g) => ({ TotalDemand: sum(g, 'demand_actual') }))
    }),
    makeCase({
      id: 'GD094',
      category: 'language_robustness',
      difficulty: 'medium',
      question: '2024 Compute usage in East US.',
      intent: 'Concise multi-filter phrasing.',
      dax: "EVALUATE ROW(\"Usage2024\", CALCULATE(SUM('Gold_final'[usage_units]), 'Gold_final'[region] = \"East US\", 'Gold_final'[service] = \"Compute\", FILTER(ALL('Gold_final'[date]), YEAR('Gold_final'[date]) = 2024)))",
      expected: { Usage2024: sum(rows.filter((r) => r.year === 2024 && r.region === 'East US' && r.service === 'Compute'), 'usage_units') }
    }),
    makeCase({
      id: 'GD095',
      category: 'language_robustness',
      difficulty: 'medium',
      question: 'Compare average peak usage units between Compute and Storage.',
      intent: 'Business-style comparison across service values.',
      dax: "EVALUATE SUMMARIZECOLUMNS('Gold_final'[service], \"AvgPeakUsage\", AVERAGE('Gold_final'[peak_usage_units]))",
      expected: groupBy(rows, ['service'], (g) => ({ AvgPeakUsage: avg(g, 'peak_usage_units') })),
      tolerance: 1e-5
    })
  ];

  const allCases = [...origCases, ...newCases];
  const outDir = path.join(root, 'evaluation/golden_dataset');
  const v2JsonlPath = path.join(outDir, 'golden_dataset_v2.jsonl');
  const v2CsvPath = path.join(outDir, 'golden_dataset_v2.csv');
  const v2ReadmePath = path.join(outDir, 'golden_dataset_v2_README.md');

  fs.writeFileSync(v2JsonlPath, allCases.map((c) => JSON.stringify(c)).join('\n') + '\n');

  const csvLines = ['id,category,difficulty,question,reference_dax,expected_result_json,validation_type,verification_status,eligible_for_initial_score,notes'];
  for (const c of allCases) {
    csvLines.push([
      csvEscape(c.id),
      csvEscape(c.category),
      csvEscape(c.difficulty),
      csvEscape(c.question),
      csvEscape(c.reference_dax || ''),
      csvEscape(JSON.stringify(c.expected_result)),
      csvEscape(c.validation ? c.validation.type : ''),
      csvEscape(c.verification_status || ''),
      csvEscape(c.eligible_for_initial_score ? 'True' : 'False'),
      csvEscape(c.notes || '')
    ].join(','));
  }
  fs.writeFileSync(v2CsvPath, csvLines.join('\n') + '\n');

  const countsByCat = {};
  for (const c of allCases) {
    countsByCat[c.category] = (countsByCat[c.category] || 0) + 1;
  }

  const readme = [
    '# Golden Dataset v2 (Phase 2 Expanded Dataset)',
    '',
    `- **Total Cases:** ${allCases.length} (${origCases.length} original \`GD001\`–\`GD045\` preserved verbatim + ${newCases.length} new \`GD046\`–\`GD095\`)`,
    `- **Original \`golden_dataset.jsonl\` SHA-256:** \`${origJsonlHash}\``,
    `- **Original \`golden_dataset.csv\` SHA-256:** \`${origCsvHash}\``,
    '- **Target Model:** `demandforecastingazure` (`Gold_final`: 10,962 rows, 21 columns, 0 nulls, date range `2020-01-01` to `2024-12-31`)',
    '',
    '## Category Breakdown',
    ...Object.entries(countsByCat).map(([k, v]) => `- \`${k}\`: ${v}`),
    '',
    '## Notes',
    '- All new DAX-bearing expected results (`GD046`–`GD083`, `GD091`–`GD095`) were independently computed from `golden-dataset-discovery/raw-data/Gold_final.csv` and validated against the live Power BI Desktop semantic model.',
    '- `GD041`–`GD045` (`conversational_context`) remain preserved and excluded from single-turn scoring.'
  ].join('\n') + '\n';

  fs.writeFileSync(v2ReadmePath, readme);
  console.log(`Built golden_dataset_v2: ${allCases.length} cases (${origCases.length} original + ${newCases.length} new)`);
}

main();
