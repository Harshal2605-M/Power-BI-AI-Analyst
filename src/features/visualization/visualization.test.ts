import assert from 'node:assert/strict';
import type { DaxResult } from '../../db/daxEngine';
import { buildChartConfig, formatDateLabel } from './chartConfig';
import { recommendChart, validateChartData } from './chartSelector';
import { classifyAnalyticalIntent } from './intentClassifier';
import { analyzeQueryResult, parseDateValue, parseNumericValue } from './resultAnalyzer';

function makeResult(columns: string[], rows: Record<string, unknown>[]): DaxResult {
  return { columns, rows, executionTimeMs: 12 };
}

// 1. Single scalar KPI
{
  const scalar = analyzeQueryResult(makeResult(['Total Revenue'], [{ 'Total Revenue': 125000 }]));
  assert.equal(scalar.shape, 'scalar');
  assert.equal(recommendChart(scalar, classifyAnalyticalIntent('What is total revenue?', scalar)).recommendedType, 'kpi');
}

// 2. Category vs numeric measure
{
  const catRes = makeResult(
    ['Region', 'Sales'],
    [
      { Region: 'North', Sales: 500 },
      { Region: 'South', Sales: 420 },
      { Region: 'West', Sales: 390 }
    ]
  );
  const catA = analyzeQueryResult(catRes);
  assert.equal(catA.shape, 'categorical_single');
  assert.equal(recommendChart(catA, classifyAnalyticalIntent('Compare sales by region', catA)).recommendedType, 'column');
}

// 3. Monthly time-series with 36+ periods
{
  const monthly36 = Array.from({ length: 36 }, (_, i) => {
    const y = 2023 + Math.floor(i / 12);
    const m = String((i % 12) + 1).padStart(2, '0');
    return { Month: `${y}-${m}-01`, Val: 100 + i * 5 };
  });
  const r = makeResult(['Month', 'Val'], monthly36);
  const a = analyzeQueryResult(r);
  assert.equal(a.dateColumns[0].dateGranularity, 'monthly');
  assert.equal(recommendChart(a, classifyAnalyticalIntent('Show monthly trend', a)).recommendedType, 'line');
  const cfg = buildChartConfig(r, a, 'line');
  const xTicks = (cfg.options as { scales?: { x?: { ticks?: { autoSkip?: boolean; maxTicksLimit?: number } } } }).scales?.x?.ticks;
  assert.equal(xTicks?.autoSkip, true);
  assert.ok((xTicks?.maxTicksLimit ?? 99) <= 8);
}

// 4. Daily time-series data
{
  const daily = Array.from({ length: 14 }, (_, i) => ({
    Date: `2025-01-${String(i + 1).padStart(2, '0')}`,
    Usage: 200 + i * 3
  }));
  const r = makeResult(['Date', 'Usage'], daily);
  const a = analyzeQueryResult(r);
  assert.equal(a.dateColumns[0].dateGranularity, 'daily');
  assert.equal(formatDateLabel(Date.UTC(2025, 0, 15), 'daily', ''), 'Jan 15, 2025');
}

// 5. Multiple numeric series
{
  const multiSeries = makeResult(
    ['Month', 'Actual', 'Forecast'],
    [
      { Month: '2025-01-01', Actual: 100, Forecast: 105 },
      { Month: '2025-02-01', Actual: 120, Forecast: 118 }
    ]
  );
  const msA = analyzeQueryResult(multiSeries);
  assert.equal(msA.shape, 'multi_series_time');
  const msCfg = buildChartConfig(multiSeries, msA, 'line');
  assert.equal(msCfg.data.datasets.length, 2);
}

// 6. High-cardinality categories (25 -> capped top 20 sorted horizontal bar; 55 -> table)
{
  const cats25 = Array.from({ length: 25 }, (_, i) => ({ Item: `Item_${i}`, Val: (i + 1) * 10 }));
  const r25 = makeResult(['Item', 'Val'], cats25);
  const a25 = analyzeQueryResult(r25);
  const rec25 = recommendChart(a25, classifyAnalyticalIntent('Show Val by Item', a25));
  assert.equal(rec25.recommendedType, 'bar');
  const cfg25 = buildChartConfig(r25, a25, 'bar');
  assert.equal(cfg25.data.labels?.length, 20);
  assert.equal(cfg25.data.labels?.[0], 'Item_24');

  const cats55 = Array.from({ length: 55 }, (_, i) => ({ Item: `Item_${i}`, Val: i + 1 }));
  const a55 = analyzeQueryResult(makeResult(['Item', 'Val'], cats55));
  assert.equal(recommendChart(a55, classifyAnalyticalIntent('Show Val by Item', a55)).recommendedType, 'table');
}

// 7 & 8. Donut with small categories vs too many categories
{
  const smallCat = makeResult(
    ['Segment', 'Share'],
    [
      { Segment: 'Enterprise', Share: 60 },
      { Segment: 'SMB', Share: 30 },
      { Segment: 'Consumer', Share: 10 }
    ]
  );
  const smallA = analyzeQueryResult(smallCat);
  assert.equal(recommendChart(smallA, classifyAnalyticalIntent('Share breakdown by segment', smallA)).recommendedType, 'donut');
  const donutCfg = buildChartConfig(smallCat, smallA, 'donut');
  assert.ok(String(donutCfg.data.labels?.[0]).includes('60.0%'));

  const nineCats = Array.from({ length: 9 }, (_, i) => ({ Cat: `C${i}`, Val: 10 }));
  const nineA = analyzeQueryResult(makeResult(['Cat', 'Val'], nineCats));
  assert.equal(validateChartData(nineA, 'donut').valid, false);
  assert.notEqual(recommendChart(nineA, classifyAnalyticalIntent('Share breakdown by cat', nineA)).recommendedType, 'donut');
}

// 9. Null and missing values preserved (never converted to 0)
{
  assert.equal(parseNumericValue(null), null);
  assert.equal(parseNumericValue(undefined), null);
  assert.equal(parseNumericValue('N/A'), null);
  assert.equal(parseDateValue('not-a-date'), null);
  assert.equal(parseDateValue(12345), null);

  const withNulls = makeResult(
    ['Date', 'Usage'],
    [
      { Date: '2025-01-01', Usage: 100 },
      { Date: '2025-02-01', Usage: null },
      { Date: '2025-03-01', Usage: 300 }
    ]
  );
  const a = analyzeQueryResult(withNulls);
  const cfg = buildChartConfig(withNulls, a, 'line');
  assert.deepEqual(cfg.data.datasets[0].data, [100, null, 300]);
}

// 10. Unsorted dates sorted chronologically (never alphabetically)
{
  const unsorted = makeResult(
    ['Month', 'Revenue'],
    [
      { Month: '2025-03-01', Revenue: 300 },
      { Month: '2025-01-01', Revenue: 100 },
      { Month: '2025-02-01', Revenue: 200 }
    ]
  );
  const a = analyzeQueryResult(unsorted);
  const cfg = buildChartConfig(unsorted, a, 'line');
  assert.deepEqual(cfg.data.labels, ['Jan 2025', 'Feb 2025', 'Mar 2025']);
  assert.deepEqual(cfg.data.datasets[0].data, [100, 200, 300]);
}

// 11. Long category labels preserved in full (axis callback truncates display only)
{
  const longLabel = 'Very Long Enterprise Cloud Storage Tier Name Exceeding Twenty Characters';
  const longRes = makeResult(
    ['Category', 'Spend'],
    [
      { Category: longLabel, Spend: 450 },
      { Category: 'Short', Spend: 120 }
    ]
  );
  const a = analyzeQueryResult(longRes);
  const cfg = buildChartConfig(longRes, a, 'column');
  assert.equal(cfg.data.labels?.[0], longLabel);
}

// 12. Detailed transactional results -> table; 2-category grouped -> grouped column
{
  const detailRes = makeResult(
    ['OrderID', 'Customer', 'Region', 'Category', 'Amount'],
    [{ OrderID: '1', Customer: 'A', Region: 'E', Category: 'X', Amount: 10 }]
  );
  const detailA = analyzeQueryResult(detailRes);
  assert.equal(recommendChart(detailA, classifyAnalyticalIntent('List all order records', detailA)).recommendedType, 'table');

  const groupedRes = makeResult(
    ['Region', 'Tier', 'Sales'],
    [
      { Region: 'North', Tier: 'Gold', Sales: 100 },
      { Region: 'North', Tier: 'Silver', Sales: 60 },
      { Region: 'South', Tier: 'Gold', Sales: 90 },
      { Region: 'South', Tier: 'Silver', Sales: 50 }
    ]
  );
  const groupedA = analyzeQueryResult(groupedRes);
  assert.equal(groupedA.shape, 'categorical_grouped');
  const groupedCfg = buildChartConfig(groupedRes, groupedA, 'column', { stacked: true });
  assert.equal(groupedCfg.data.datasets.length, 2);
  assert.equal((groupedCfg.options as { scales?: { y?: { stacked?: boolean } } }).scales?.y?.stacked, true);
}

// 13. Pie chart, Donut center metric, Negative values, and Empty results
{
  const smallCat = makeResult(
    ['Segment', 'Revenue'],
    [
      { Segment: 'Enterprise', Revenue: 600 },
      { Segment: 'SMB', Revenue: 300 },
      { Segment: 'Consumer', Revenue: 100 }
    ]
  );
  const smallA = analyzeQueryResult(smallCat);
  const recSmall = recommendChart(smallA, classifyAnalyticalIntent('Compare revenue by segment', smallA));
  assert.ok(recSmall.compatibleTypes.includes('pie'));
  assert.ok(recSmall.compatibleTypes.includes('donut'));

  const pieCfg = buildChartConfig(smallCat, smallA, 'pie');
  assert.equal(pieCfg.chartType, 'pie');
  assert.equal((pieCfg.options as { cutout?: string }).cutout, '0%');
  assert.ok(String(pieCfg.data.labels?.[0]).includes('60.0%'));

  const donutCfg = buildChartConfig(smallCat, smallA, 'donut');
  assert.equal(donutCfg.chartType, 'donut');
  assert.equal((donutCfg.options as { cutout?: string }).cutout, '66%');
  assert.equal(donutCfg.plugins?.length, 1);

  // Negative values: allowed in column, rejected in pie & donut
  const negRes = makeResult(
    ['Region', 'Variance'],
    [
      { Region: 'North', Variance: 120 },
      { Region: 'South', Variance: -45 }
    ]
  );
  const negA = analyzeQueryResult(negRes);
  assert.equal(validateChartData(negA, 'pie').valid, false);
  assert.equal(validateChartData(negA, 'donut').valid, false);
  assert.equal(validateChartData(negA, 'column').valid, true);
  const negRec = recommendChart(negA, classifyAnalyticalIntent('Variance by region', negA));
  assert.equal(negRec.compatibleTypes.includes('pie'), false);
  assert.equal(negRec.compatibleTypes.includes('donut'), false);

  // Empty result
  const emptyA = analyzeQueryResult(makeResult(['A', 'B'], []));
  assert.equal(emptyA.isEmpty, true);
  assert.equal(validateChartData(emptyA, 'bar').valid, false);
}

console.log('ALL VISUALIZATION V1.1 UNIT TESTS PASSED.');
