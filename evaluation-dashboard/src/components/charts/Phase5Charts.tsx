import React from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from 'recharts';
import type { Phase5BatchReport, Phase5ConsolidatedMetrics } from '@/types/phase5';

const STATUS_COLORS = {
  PASS: '#22C55E',
  NEEDS_REVIEW: '#F59E0B',
  FAIL: '#EF4444',
  INCONCLUSIVE: '#94A3B8'
};

export const DARK_TOOLTIP_STYLE = {
  backgroundColor: '#172033',
  borderColor: '#263247',
  borderRadius: '6px',
  fontSize: '12px',
  color: '#F1F5F9'
};

export const Phase5StatusDistributionChart: React.FC<{
  metrics: Phase5ConsolidatedMetrics;
}> = ({ metrics }) => {
  const data = [
    { name: 'PASS', count: metrics.pass, color: STATUS_COLORS.PASS },
    { name: 'NEEDS_REVIEW', count: metrics.needsReview, color: STATUS_COLORS.NEEDS_REVIEW },
    { name: 'FAIL', count: metrics.fail, color: STATUS_COLORS.FAIL },
    { name: 'INCONCLUSIVE', count: metrics.inconclusive, color: STATUS_COLORS.INCONCLUSIVE }
  ];

  return (
    <div className="h-60 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 10, right: 16, left: -12, bottom: 4 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#263247" vertical={false} />
          <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#94A3B8' }} axisLine={{ stroke: '#263247' }} />
          <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#94A3B8' }} axisLine={{ stroke: '#263247' }} />
          <Tooltip contentStyle={DARK_TOOLTIP_STYLE} cursor={{ fill: 'rgba(38,50,71,0.3)' }} />
          <Bar dataKey="count" name="Cases" radius={[4, 4, 0, 0]}>
            {data.map((entry) => (
              <Cell key={entry.name} fill={entry.color} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
};

export const Phase5BatchComparisonChart: React.FC<{
  batches: Phase5BatchReport[];
}> = ({ batches }) => {
  const data = batches.map((b) => ({
    name: b.label,
    PASS: b.pass,
    NEEDS_REVIEW: b.needsReview,
    FAIL: b.fail,
    INCONCLUSIVE: b.inconclusive
  }));

  return (
    <div className="h-60 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 10, right: 16, left: -12, bottom: 4 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#263247" vertical={false} />
          <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#94A3B8' }} axisLine={{ stroke: '#263247' }} />
          <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#94A3B8' }} axisLine={{ stroke: '#263247' }} />
          <Tooltip contentStyle={DARK_TOOLTIP_STYLE} cursor={{ fill: 'rgba(38,50,71,0.3)' }} />
          <Legend wrapperStyle={{ fontSize: '11px', color: '#94A3B8' }} />
          <Bar dataKey="PASS" stackId="a" fill={STATUS_COLORS.PASS} />
          <Bar dataKey="NEEDS_REVIEW" stackId="a" fill={STATUS_COLORS.NEEDS_REVIEW} />
          <Bar dataKey="FAIL" stackId="a" fill={STATUS_COLORS.FAIL} />
          <Bar dataKey="INCONCLUSIVE" stackId="a" fill={STATUS_COLORS.INCONCLUSIVE} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
};
