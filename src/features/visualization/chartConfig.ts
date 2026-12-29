import type { ChartData, ChartOptions, Plugin } from 'chart.js';
import type { DaxResult } from '../../db/daxEngine';
import { parseDateValue, parseNumericValue } from './resultAnalyzer';
import type { AnalyzedColumn, AnalyzedResult, ConcreteChartType, DateGranularity } from './types';

const SERIES_PALETTE = [
  '#172B27', // Deep Forest
  '#7FB800', // Crisp Olive-Lime (high contrast on white)
  '#3A5A40', // Muted Pine
  '#D97706', // Warm Amber
  '#2563EB', // Cobalt
  '#64748B', // Slate
  '#DC2626', // Crimson
  '#0D9488'  // Teal
];

const SERIES_FILLS = [
  'rgba(23, 43, 39, 0.14)',
  'rgba(199, 234, 109, 0.35)',
  'rgba(58, 90, 64, 0.16)',
  'rgba(217, 119, 6, 0.16)',
  'rgba(37, 99, 235, 0.16)'
];

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function formatDateLabel(ms: number, granularity: DateGranularity, rawFallback: string): string {
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return rawFallback;
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth();
  const day = d.getUTCDate();

  if (granularity === 'yearly') return String(y);
  if (granularity === 'quarterly') {
    const q = Math.floor(m / 3) + 1;
    return `Q${q} ${y}`;
  }
  if (granularity === 'monthly') {
    return `${MONTH_SHORT[m]} ${y}`;
  }
  if (granularity === 'datetime') {
    const hh = String(d.getUTCHours()).padStart(2, '0');
    const mm = String(d.getUTCMinutes()).padStart(2, '0');
    return `${MONTH_SHORT[m]} ${day} ${hh}:${mm}`;
  }
  return `${MONTH_SHORT[m]} ${day}, ${y}`;
}

export function formatMetricValue(val: number | null, col?: AnalyzedColumn | null, compact = false): string {
  if (val === null || val === undefined || Number.isNaN(val)) return '—';
  if (col?.isPercentLike) {
    const pct = Math.abs(val) <= 1.0 && (col.maxNumeric ?? 0) <= 1.0 ? val * 100 : val;
    return `${pct.toFixed(1)}%`;
  }
  if (compact && Math.abs(val) >= 1_000_000) {
    const prefix = col?.isCurrencyLike ? '$' : '';
    return `${prefix}${(val / 1_000_000).toFixed(1)}M`;
  }
  if (compact && Math.abs(val) >= 10_000) {
    const prefix = col?.isCurrencyLike ? '$' : '';
    return `${prefix}${(val / 1_000).toFixed(1)}k`;
  }
  const prefix = col?.isCurrencyLike ? '$' : '';
  return `${prefix}${Number.isInteger(val) ? val.toLocaleString() : val.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
}

export type BuiltChartPayload =
  | { chartType: 'line' | 'area'; data: ChartData<'line'>; options: ChartOptions<'line'>; plugins?: Plugin<'line'>[] }
  | { chartType: 'bar' | 'column'; data: ChartData<'bar'>; options: ChartOptions<'bar'>; plugins?: Plugin<'bar'>[] }
  | { chartType: 'donut' | 'pie'; data: ChartData<'doughnut'>; options: ChartOptions<'doughnut'>; plugins?: Plugin<'doughnut'>[] }
  | { chartType: 'scatter'; data: ChartData<'scatter'>; options: ChartOptions<'scatter'>; plugins?: Plugin<'scatter'>[] };

function createDonutCenterPlugin(totalLabel: string, caption: string): Plugin<'doughnut'> {
  return {
    id: 'donutCenterMetric',
    afterDraw(chart) {
      const meta = chart.getDatasetMeta(0);
      if (!meta || !meta.data || meta.data.length === 0) return;
      const firstArc = meta.data[0] as unknown as { x?: number; y?: number };
      if (typeof firstArc.x !== 'number' || typeof firstArc.y !== 'number') return;

      const { ctx } = chart;
      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '800 18px "DM Sans", -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.fillStyle = '#14221F';
      ctx.fillText(totalLabel, firstArc.x, firstArc.y - 7);
      ctx.font = '600 11px "DM Sans", -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.fillStyle = '#76847F';
      ctx.fillText(caption, firstArc.x, firstArc.y + 13);
      ctx.restore();
    }
  };
}

function createBarDataLabelsPlugin(primaryCol: AnalyzedColumn, isHorizontal: boolean): Plugin<'bar'> {
  return {
    id: 'barDataLabels',
    afterDatasetsDraw(chart) {
      const { ctx } = chart;
      const totalBars = chart.data.labels?.length ?? 0;
      if (totalBars === 0 || totalBars > 8 || chart.data.datasets.length !== 1) return;

      ctx.save();
      ctx.font = '600 11px "DM Sans", -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.fillStyle = '#14221F';

      const ds = chart.data.datasets[0];
      const meta = chart.getDatasetMeta(0);
      if (meta.hidden) {
        ctx.restore();
        return;
      }

      meta.data.forEach((element, idx) => {
        const rawVal = ds.data[idx];
        if (rawVal === null || rawVal === undefined || typeof rawVal !== 'number') return;
        const barProps = element.getProps(['width', 'height'], true) as { width?: number; height?: number };
        if (!isHorizontal && (barProps.width ?? 0) < 26) return;
        if (isHorizontal && (barProps.height ?? 0) < 16) return;

        const label = formatMetricValue(rawVal, primaryCol, true);
        const pos = element.tooltipPosition(true);
        if (pos.x === null || pos.y === null) return;
        if (isHorizontal) {
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillText(label, pos.x + 6, pos.y);
        } else {
          ctx.textAlign = 'center';
          ctx.textBaseline = 'bottom';
          ctx.fillText(label, pos.x, pos.y - 4);
        }
      });
      ctx.restore();
    }
  };
}

export function buildChartConfig(
  daxResult: DaxResult,
  analysis: AnalyzedResult,
  chartType: ConcreteChartType,
  options: { stacked?: boolean } = {}
): BuiltChartPayload {
  const rows = daxResult.rows || [];
  const dateCol = analysis.primaryDateColumn;
  const catCol = analysis.primaryCategoryColumn;
  const metricCols = analysis.numericColumns;

  // ── Scatter Plot ──────────────────────────────────────────────────────────
  if (chartType === 'scatter' && metricCols.length >= 2) {
    const xCol = metricCols[0];
    const yCol = metricCols[1];
    const points = rows
      .map((r) => {
        const x = parseNumericValue(r[xCol.name]);
        const y = parseNumericValue(r[yCol.name]);
        return x !== null && y !== null ? { x, y } : null;
      })
      .filter((p): p is { x: number; y: number } => p !== null);

    return {
      chartType: 'scatter',
      data: {
        datasets: [
          {
            label: `${yCol.name} vs ${xCol.name}`,
            data: points,
            backgroundColor: '#172B27',
            borderColor: '#C7EA6D',
            borderWidth: 1.5,
            pointRadius: 5,
            pointHoverRadius: 7
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: '#172B27',
            titleColor: '#FFFFFF',
            bodyColor: '#E7F5DC',
            padding: 10,
            cornerRadius: 8
          }
        },
        scales: {
          x: {
            title: { display: true, text: xCol.name, color: '#4F5D59', font: { weight: 'bold', size: 12 } },
            grid: { color: 'rgba(23, 43, 39, 0.06)' },
            ticks: { color: '#4F5D59', callback: (v) => formatMetricValue(Number(v), xCol, true) }
          },
          y: {
            title: { display: true, text: yCol.name, color: '#4F5D59', font: { weight: 'bold', size: 12 } },
            grid: { color: 'rgba(23, 43, 39, 0.06)' },
            ticks: { color: '#4F5D59', callback: (v) => formatMetricValue(Number(v), yCol, true) }
          }
        }
      }
    };
  }

  // ── Time-Series Ordering & Multi-Series Pivot (when Date + 1 Category + 1 Metric) ──
  const isDateAxis = Boolean(dateCol && (chartType === 'line' || chartType === 'area' || !catCol));

  let orderedRows = [...rows];
  if (isDateAxis && dateCol) {
    orderedRows = orderedRows
      .map((r) => {
        const raw = r[dateCol.name];
        const parsed = parseDateValue(raw);
        const yrFallback = typeof raw === 'number' && raw >= 1900 && raw <= 2150 ? Date.UTC(raw, 0, 1) : null;
        return { row: r, ts: parsed ? parsed.timestamp : yrFallback };
      })
      .sort((a, b) => {
        if (a.ts === null && b.ts === null) return 0;
        if (a.ts === null) return 1;
        if (b.ts === null) return -1;
        return a.ts - b.ts;
      })
      .map((entry) => entry.row);
  }

  // Pivoted multi-series time chart: Date + 1 small Category + 1 Measure
  if (isDateAxis && dateCol && catCol && metricCols.length === 1 && catCol.uniqueCount <= 8) {
    const measure = metricCols[0];
    const dateKeyEntries: Array<{ key: string; label: string; ts: number }> = [];
    const seenDates = new Set<string>();

    for (const r of orderedRows) {
      const raw = r[dateCol.name];
      const parsed = parseDateValue(raw);
      const ts = parsed ? parsed.timestamp : (typeof raw === 'number' ? Date.UTC(raw, 0, 1) : NaN);
      const key = Number.isNaN(ts) ? String(raw ?? '') : String(ts);
      if (!seenDates.has(key)) {
        seenDates.add(key);
        const label = !Number.isNaN(ts)
          ? formatDateLabel(ts, dateCol.dateGranularity, String(raw ?? ''))
          : String(raw ?? '');
        dateKeyEntries.push({ key, label, ts: Number.isNaN(ts) ? 0 : ts });
      }
    }

    const categories = Array.from(new Set(orderedRows.map((r) => String(r[catCol.name] ?? 'Unknown'))));
    const lookup = new Map<string, number | null>();
    for (const r of orderedRows) {
      const raw = r[dateCol.name];
      const parsed = parseDateValue(raw);
      const ts = parsed ? parsed.timestamp : (typeof raw === 'number' ? Date.UTC(raw, 0, 1) : NaN);
      const dKey = Number.isNaN(ts) ? String(raw ?? '') : String(ts);
      const cKey = String(r[catCol.name] ?? 'Unknown');
      lookup.set(`${dKey}|${cKey}`, parseNumericValue(r[measure.name]));
    }

    const datasets = categories.map((cat, idx) => ({
      label: cat,
      data: dateKeyEntries.map((d) => lookup.get(`${d.key}|${cat}`) ?? null),
      borderColor: SERIES_PALETTE[idx % SERIES_PALETTE.length],
      backgroundColor: chartType === 'area' ? SERIES_FILLS[idx % SERIES_FILLS.length] : SERIES_PALETTE[idx % SERIES_PALETTE.length],
      fill: chartType === 'area',
      tension: 0.25,
      spanGaps: false,
      pointRadius: dateKeyEntries.length > 30 ? 0 : 3.5,
      pointHoverRadius: 5,
      borderWidth: 2.2
    }));

    return {
      chartType,
      data: { labels: dateKeyEntries.map((d) => d.label), datasets },
      options: buildCommonOptions({
        chartType,
        xTitle: dateCol.name,
        yTitle: measure.name,
        primaryCol: measure,
        showLegend: categories.length > 1,
        labelCount: dateKeyEntries.length,
        isDateAxis: true,
        tooltipTitles: dateKeyEntries.map((d) => d.ts ? new Date(d.ts).toISOString().slice(0, 10) : d.label)
      })
    } as BuiltChartPayload;
  }

  // Grouped 2-category comparison: cat1 (axis) + cat2 (series) + 1 measure
  if (analysis.shape === 'categorical_grouped' && analysis.categoricalColumns.length >= 2 && metricCols.length === 1) {
    const cat1 = analysis.categoricalColumns[0];
    const cat2 = analysis.categoricalColumns[1];
    const measure = metricCols[0];
    const xCats = Array.from(new Set(orderedRows.map((r) => String(r[cat1.name] ?? 'Unknown'))));
    const seriesCats = Array.from(new Set(orderedRows.map((r) => String(r[cat2.name] ?? 'Unknown'))));
    const lookup = new Map<string, number | null>();
    for (const r of orderedRows) {
      lookup.set(`${String(r[cat1.name] ?? 'Unknown')}|${String(r[cat2.name] ?? 'Unknown')}`, parseNumericValue(r[measure.name]));
    }

    const datasets = seriesCats.map((sCat, idx) => {
      const barColor = idx === 0 ? '#172B27' : idx === 1 ? '#C7EA6D' : SERIES_PALETTE[idx % SERIES_PALETTE.length];
      return {
        label: sCat,
        data: xCats.map((xc) => lookup.get(`${xc}|${sCat}`) ?? null),
        borderColor: barColor,
        backgroundColor: barColor,
        borderRadius: 5,
        maxBarThickness: 36
      };
    });

    return {
      chartType,
      data: { labels: xCats, datasets },
      options: buildCommonOptions({
        chartType,
        xTitle: cat1.name,
        yTitle: measure.name,
        primaryCol: measure,
        showLegend: seriesCats.length > 1,
        labelCount: xCats.length,
        isDateAxis: false,
        tooltipTitles: xCats,
        stacked: Boolean(options.stacked)
      })
    } as BuiltChartPayload;
  }

  // High-cardinality cap for non-date bar/column: keep top 20 sorted by primary metric
  const axisCol = isDateAxis && dateCol ? dateCol : (catCol || dateCol);
  if (!isDateAxis && (chartType === 'bar' || chartType === 'column') && orderedRows.length > 20 && metricCols.length > 0) {
    const primaryName = metricCols[0].name;
    orderedRows = [...orderedRows]
      .sort((a, b) => (parseNumericValue(b[primaryName]) ?? -Infinity) - (parseNumericValue(a[primaryName]) ?? -Infinity))
      .slice(0, 20);
  }

  // Standard 1 axis (Date or Category) + 1..N numeric series
  const tooltipTitles: string[] = [];
  const labels = orderedRows.map((r) => {
    const raw = axisCol ? r[axisCol.name] : '';
    if (axisCol?.kind === 'date') {
      const parsed = parseDateValue(raw);
      const ts = parsed ? parsed.timestamp : (typeof raw === 'number' && raw >= 1900 && raw <= 2150 ? Date.UTC(raw, 0, 1) : NaN);
      if (!Number.isNaN(ts)) {
        tooltipTitles.push(new Date(ts).toISOString().slice(0, 10));
        return formatDateLabel(ts, axisCol.dateGranularity, String(raw ?? ''));
      }
    }
    const fullStr = String(raw ?? '—');
    tooltipTitles.push(fullStr);
    return fullStr;
  });

  if (chartType === 'donut' || chartType === 'pie') {
    const measure = metricCols[0];
    const rawValues = orderedRows.map((r) => parseNumericValue(r[measure.name]) ?? 0);
    const totalSum = rawValues.reduce((acc, v) => acc + Math.max(0, v), 0);
    const donutColors = ['#172B27', '#C7EA6D', '#4D7C0F', '#879591', '#3A5A40', '#D97706', '#2563EB', '#64748B', '#0D9488', '#DC2626'];
    const labelsWithPct = labels.map((lbl, idx) => {
      if (totalSum <= 0) return lbl;
      const pct = (Math.max(0, rawValues[idx]) / totalSum) * 100;
      return `${lbl} (${pct.toFixed(1)}%)`;
    });
    const showCenterMetric = chartType === 'donut' && !measure.isPercentLike && !measure.hasNegative && totalSum > 0;
    const centerPlugins = showCenterMetric
      ? [createDonutCenterPlugin(formatMetricValue(totalSum, measure, true), 'Total')]
      : undefined;

    return {
      chartType,
      data: {
        labels: labelsWithPct,
        datasets: [
          {
            label: measure.name,
            data: rawValues,
            backgroundColor: labels.map((_, i) => donutColors[i % donutColors.length]),
            borderColor: '#FFFFFF',
            borderWidth: 2
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: chartType === 'pie' ? '0%' : '66%',
        plugins: {
          legend: {
            position: 'right',
            labels: { color: '#14221F', boxWidth: 12, padding: 14, font: { size: 12, weight: 600 } }
          },
          tooltip: {
            backgroundColor: '#172B27',
            titleColor: '#FFFFFF',
            bodyColor: '#E7F5DC',
            padding: 10,
            cornerRadius: 8,
            callbacks: {
              label: (ctx) => {
                const val = Number(ctx.raw);
                const pct = totalSum > 0 ? ` (${((Math.max(0, val) / totalSum) * 100).toFixed(1)}%)` : '';
                return `${labels[ctx.dataIndex] || ctx.label}: ${formatMetricValue(val, measure, false)}${pct}`;
              }
            }
          }
        }
      } as ChartOptions<'doughnut'>,
      ...(centerPlugins ? { plugins: centerPlugins } : {})
    };
  }

  const datasets = metricCols.map((mCol, idx) => {
    const color = SERIES_PALETTE[idx % SERIES_PALETTE.length];
    const barColor = idx === 0 ? '#172B27' : idx === 1 ? '#C7EA6D' : color;
    return {
      label: mCol.name,
      data: orderedRows.map((r) => parseNumericValue(r[mCol.name])),
      borderColor: chartType === 'bar' || chartType === 'column' ? barColor : color,
      backgroundColor:
        chartType === 'area'
          ? SERIES_FILLS[idx % SERIES_FILLS.length]
          : chartType === 'bar' || chartType === 'column'
            ? barColor
            : color,
      fill: chartType === 'area',
      tension: 0.25,
      spanGaps: false,
      borderRadius: chartType === 'bar' || chartType === 'column' ? 6 : 0,
      maxBarThickness: 44,
      pointRadius: labels.length > 35 ? 0 : 3.5,
      pointHoverRadius: 5,
      borderWidth: 2.2
    };
  });

  const plugins =
    chartType === 'bar' || chartType === 'column'
      ? [createBarDataLabelsPlugin(metricCols[0], chartType === 'bar')]
      : undefined;

  return {
    chartType,
    data: { labels, datasets },
    options: buildCommonOptions({
      chartType,
      xTitle: axisCol?.name || '',
      yTitle: metricCols.length === 1 ? metricCols[0].name : 'Value',
      primaryCol: metricCols[0],
      showLegend: metricCols.length > 1,
      labelCount: labels.length,
      isDateAxis,
      tooltipTitles,
      stacked: Boolean(options.stacked)
    }),
    ...(plugins ? { plugins } : {})
  } as BuiltChartPayload;
}

function buildCommonOptions({
  chartType,
  xTitle,
  yTitle,
  primaryCol,
  showLegend,
  labelCount,
  isDateAxis = false,
  tooltipTitles = [],
  stacked = false
}: {
  chartType: ConcreteChartType;
  xTitle: string;
  yTitle: string;
  primaryCol: AnalyzedColumn;
  showLegend: boolean;
  labelCount: number;
  isDateAxis?: boolean;
  tooltipTitles?: string[];
  stacked?: boolean;
}): ChartOptions<'line' | 'bar'> {
  const isHorizontal = chartType === 'bar';
  const maxTicks = labelCount >= 24 ? 8 : labelCount > 12 ? 9 : labelCount;

  const valueScale = {
    stacked,
    beginAtZero: chartType === 'bar' || chartType === 'column' || primaryCol.hasNegative ? true : undefined,
    grace: chartType === 'line' || chartType === 'area' ? '8%' : '5%',
    title: {
      display: Boolean(yTitle),
      text: yTitle,
      color: '#4F5D59',
      font: { weight: 'bold' as const, size: 11 }
    },
    grid: { color: 'rgba(23, 43, 39, 0.06)' },
    ticks: {
      color: '#4F5D59',
      font: { size: 11 },
      callback: (v: string | number) => formatMetricValue(Number(v), primaryCol, true)
    }
  };

  const categoryScale = {
    stacked,
    title: {
      display: Boolean(xTitle),
      text: xTitle,
      color: '#4F5D59',
      font: { weight: 'bold' as const, size: 11 }
    },
    grid: { display: isHorizontal },
    ticks: {
      color: '#4F5D59',
      font: { size: 11 },
      autoSkip: !isHorizontal || isDateAxis,
      maxTicksLimit: isHorizontal && !isDateAxis ? undefined : maxTicks,
      maxRotation: 0,
      minRotation: 0,
      callback(this: { getLabelForValue?: (v: number) => string }, _val: string | number, index: number) {
        const rawLabel = typeof this?.getLabelForValue === 'function'
          ? this.getLabelForValue(index)
          : String(_val);
        if (isDateAxis) return rawLabel;
        return rawLabel.length > 20 ? `${rawLabel.slice(0, 18)}…` : rawLabel;
      }
    }
  };

  return {
    responsive: true,
    maintainAspectRatio: false,
    indexAxis: isHorizontal ? ('y' as const) : ('x' as const),
    interaction: {
      mode: 'index' as const,
      intersect: false
    },
    plugins: {
      legend: {
        display: showLegend,
        position: 'top' as const,
        align: 'end' as const,
        labels: { color: '#14221F', boxWidth: 12, padding: 14, font: { size: 11, weight: 600 } }
      },
      tooltip: {
        backgroundColor: '#172B27',
        titleColor: '#FFFFFF',
        bodyColor: '#E7F5DC',
        padding: 10,
        cornerRadius: 8,
        callbacks: {
          title: (items) => {
            if (!items || items.length === 0) return '';
            const idx = items[0].dataIndex;
            const full = tooltipTitles[idx];
            if (full && full !== items[0].label) {
              return isDateAxis ? `${items[0].label} (${full})` : full;
            }
            return items[0].label;
          },
          label: (ctx) => {
            const val = ctx.raw === null || ctx.raw === undefined ? null : Number(ctx.raw);
            return `${ctx.dataset.label}: ${formatMetricValue(val, primaryCol, false)}`;
          }
        }
      }
    },
    scales: isHorizontal
      ? { x: valueScale, y: categoryScale }
      : { x: categoryScale, y: valueScale }
  };
}
