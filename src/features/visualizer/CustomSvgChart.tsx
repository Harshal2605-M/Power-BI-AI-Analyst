import React from 'react';
import type { DaxResult } from '../../db/daxEngine';

interface CustomSvgChartProps {
  chartType: 'bar' | 'line' | 'donut' | 'table' | 'decomposition' | 'comparison' | 'pie';
  daxResult: DaxResult;
}

export const CustomSvgChart: React.FC<CustomSvgChartProps> = ({ chartType, daxResult }) => {
  if (!daxResult || !daxResult.rows || daxResult.rows.length === 0) return null;
  const rows = daxResult.rows;
  const columns = daxResult.columns || [];

  const labelCol =
    columns.find((c) => typeof rows[0][c] === 'string') || columns[0] || 'Label';
  const metricCols = columns.filter((c) => c !== labelCol && typeof rows[0][c] === 'number');
  const primaryMetric = metricCols[0] || columns[1] || columns[0];

  const labels = rows.map((r) => String(r[labelCol] ?? ''));
  const values = rows.map((r) => {
    const val = Number(r[primaryMetric]);
    return Number.isNaN(val) ? 0 : val;
  });

  const maxVal = Math.max(...values, 1);
  const minVal = Math.min(...values, 0);
  const range = maxVal - minVal || 1;

  const chartHeight = 250;
  const chartWidth = 480;
  const padding = 35;
  const plotWidth = chartWidth - padding * 2;
  const plotHeight = chartHeight - padding * 2;

  const isPercent = (c: string) => {
    const lower = c ? String(c).toLowerCase() : '';
    return lower.includes('rate') || lower.includes('%') || lower.includes('percent');
  };

  if (chartType === 'bar' || chartType === 'comparison' || chartType === 'decomposition') {
    const barGap = 12;
    const barWidth = Math.max(20, plotWidth / Math.max(rows.length, 1) - barGap);

    return (
      <svg viewBox={`0 0 ${chartWidth} ${chartHeight}`} style={{ width: '100%', height: '100%', overflow: 'visible' }}>
        <line x1={padding} y1={padding} x2={padding} y2={chartHeight - padding} stroke="var(--glass-border)" />
        <line x1={padding} y1={chartHeight - padding} x2={chartWidth - padding} y2={chartHeight - padding} stroke="var(--glass-border)" />

        {rows.map((row, idx) => {
          const valRaw = Number(row[primaryMetric]);
          const val = Number.isNaN(valRaw) ? 0 : valRaw;
          const barHeight = ((val - minVal) / range) * plotHeight;
          const x = padding + idx * (barWidth + barGap) + barGap / 2;
          const y = chartHeight - padding - barHeight;

          return (
            <g key={idx} style={{ cursor: 'pointer' }}>
              <title>{`${labels[idx]}: ${isPercent(primaryMetric) ? `${Math.round(val * 1000) / 10}%` : val}`}</title>
              <rect
                x={x}
                y={y}
                width={barWidth}
                height={Math.max(4, barHeight)}
                rx={4}
                fill={idx % 2 === 0 ? 'url(#barGrad1)' : 'url(#barGrad2)'}
                style={{ transition: 'all 0.3s ease' }}
              />
              <text
                x={x + barWidth / 2}
                y={y - 6}
                fill="var(--text-primary)"
                fontSize={9}
                fontWeight={600}
                textAnchor="middle"
              >
                {isPercent(primaryMetric) ? `${Math.round(val * 100)}%` : val}
              </text>
              <text
                x={x + barWidth / 2}
                y={chartHeight - padding + 15}
                fill="var(--text-secondary)"
                fontSize={9}
                textAnchor="middle"
              >
                {labels[idx].length > 10 ? labels[idx].substring(0, 8) + '..' : labels[idx]}
              </text>
            </g>
          );
        })}

        <defs>
          <linearGradient id="barGrad1" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#172B27" />
            <stop offset="100%" stopColor="#2C4A43" />
          </linearGradient>
          <linearGradient id="barGrad2" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#C7EA6D" />
            <stop offset="100%" stopColor="#A9D642" />
          </linearGradient>
        </defs>
      </svg>
    );
  }

  if (chartType === 'line') {
    const stepX = plotWidth / Math.max(rows.length - 1, 1);
    const points = rows.map((row, idx) => {
      const valRaw = Number(row[primaryMetric]);
      const val = Number.isNaN(valRaw) ? 0 : valRaw;
      const x = padding + idx * stepX;
      const y = chartHeight - padding - ((val - minVal) / range) * plotHeight;
      return { x, y, val, label: labels[idx] };
    });

    const pathD = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');
    const areaD =
      points.length > 0
        ? `${pathD} L ${points[points.length - 1].x} ${chartHeight - padding} L ${points[0].x} ${chartHeight - padding} Z`
        : '';

    return (
      <svg viewBox={`0 0 ${chartWidth} ${chartHeight}`} style={{ width: '100%', height: '100%', overflow: 'visible' }}>
        <line x1={padding} y1={padding} x2={padding} y2={chartHeight - padding} stroke="var(--glass-border)" />
        <line x1={padding} y1={chartHeight - padding} x2={chartWidth - padding} y2={chartHeight - padding} stroke="var(--glass-border)" />

        <defs>
          <linearGradient id="areaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--primary)" stopOpacity={0.25} />
            <stop offset="100%" stopColor="var(--primary)" stopOpacity={0.0} />
          </linearGradient>
        </defs>
        {areaD && <path d={areaD} fill="url(#areaGrad)" />}

        <path
          d={pathD}
          fill="none"
          stroke="var(--bg-dark-forest)"
          strokeWidth={2.5}
        />

        {points.map((p, idx) => (
          <g key={idx} style={{ cursor: 'pointer' }}>
            <title>{`${p.label}: ${isPercent(primaryMetric) ? `${Math.round(p.val * 1000) / 10}%` : p.val}`}</title>
            <circle cx={p.x} cy={p.y} r={4} fill="var(--secondary)" stroke="#fff" strokeWidth={1} />
            <text x={p.x} y={p.y - 8} fill="var(--text-primary)" fontSize={8} fontWeight={600} textAnchor="middle">
              {isPercent(primaryMetric) ? `${Math.round(p.val * 100)}%` : p.val}
            </text>
            <text x={p.x} y={chartHeight - padding + 15} fill="var(--text-secondary)" fontSize={8} textAnchor="middle">
              {p.label && p.label.includes('-') ? p.label.split('-')[2] || p.label : p.label}
            </text>
          </g>
        ))}
      </svg>
    );
  }

  if (chartType === 'donut' || chartType === 'pie') {
    const cx = chartWidth / 2 - 40;
    const cy = chartHeight / 2;
    const r = 80;
    const strokeWidth = 24;
    const circ = 2 * Math.PI * r;
    const colors = [
      '#172B27',
      '#C7EA6D',
      '#4D7C0F',
      '#879591',
      '#3A5A40',
      '#D97706',
      '#DC2626',
      '#64748B'
    ];
    const totalVal = values.reduce((sum, v) => sum + v, 0) || 1;

    const slices = rows.reduce<Array<{ val: number; percent: number; offset: number }>>(
      (acc, row) => {
        const valRaw = Number(row[primaryMetric]);
        const val = Number.isNaN(valRaw) ? 0 : valRaw;
        const percent = val / totalVal;
        const prevOffset = acc.length > 0 ? acc[acc.length - 1].offset + acc[acc.length - 1].percent : 0;
        acc.push({ val, percent, offset: prevOffset });
        return acc;
      },
      []
    );

    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '100%', height: '100%', gap: '2rem' }}>
        <svg width={cx * 2} height={chartHeight} style={{ overflow: 'visible' }}>
          {slices.map((slice, idx) => (
            <circle
              key={idx}
              cx={cx}
              cy={cy}
              r={r}
              fill="transparent"
              stroke={colors[idx % colors.length]}
              strokeWidth={strokeWidth}
              strokeDasharray={`${slice.percent * circ} ${circ}`}
              strokeDashoffset={-(slice.offset * circ)}
              style={{ transition: 'all 0.3s ease', cursor: 'pointer' }}
            >
              <title>{`${labels[idx]}: ${slice.val} (${Math.round(slice.percent * 100)}%)`}</title>
            </circle>
          ))}
        </svg>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', maxHeight: '280px', overflowY: 'auto' }}>
          {rows.map((row, idx) => (
            <div key={idx} style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.8rem' }}>
              <div style={{ width: '10px', height: '10px', borderRadius: '2px', background: colors[idx % colors.length] }} />
              <span style={{ color: 'var(--text-secondary)' }}>{labels[idx]}:</span>
              <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{String(row[primaryMetric] ?? '')}</span>
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div style={{ color: 'var(--text-secondary)', textAlign: 'center' }}>
      Select Data Grid view above to inspect full tabular detail.
    </div>
  );
};
