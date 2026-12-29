import React, { useMemo } from 'react';
import {
  ArcElement,
  BarElement,
  CategoryScale,
  Chart as ChartJS,
  Filler,
  Legend,
  LinearScale,
  LineElement,
  PointElement,
  Tooltip
} from 'chart.js';
import { AlertCircle, Table as TableIcon } from 'lucide-react';
import { Bar, Doughnut, Line, Scatter } from 'react-chartjs-2';
import type { DaxResult } from '../../db/daxEngine';
import { buildChartConfig } from './chartConfig';
import { validateChartData } from './chartSelector';
import type { AnalyzedResult, ConcreteChartType } from './types';

ChartJS.register(
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  BarElement,
  ArcElement,
  Filler,
  Tooltip,
  Legend
);

interface ChartRendererProps {
  daxResult: DaxResult;
  analysis: AnalyzedResult;
  chartType: ConcreteChartType;
  stacked?: boolean;
  onSwitchToTable?: () => void;
}

export const ChartRenderer: React.FC<ChartRendererProps> = ({
  daxResult,
  analysis,
  chartType,
  stacked = false,
  onSwitchToTable
}) => {
  const validation = useMemo(() => validateChartData(analysis, chartType), [analysis, chartType]);

  const built = useMemo(() => {
    if (!validation.valid || chartType === 'table') return null;
    return buildChartConfig(daxResult, analysis, chartType, { stacked });
  }, [daxResult, analysis, chartType, stacked, validation.valid]);

  if (!validation.valid || !built) {
    return (
      <div
        style={{
          padding: '2rem',
          borderRadius: '12px',
          border: '1px solid var(--glass-border)',
          background: 'var(--bg-elevated)',
          textAlign: 'center',
          maxWidth: '460px',
          margin: '0 auto',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: '0.75rem'
        }}
      >
        <AlertCircle size={24} style={{ color: 'var(--warning)' }} />
        <div style={{ fontSize: '0.9rem', fontWeight: 700, color: 'var(--text-primary)' }}>
          Chart Unavailable for This Result
        </div>
        <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
          {validation.reason || 'This result cannot be plotted cleanly as a chart.'}
        </p>
        {onSwitchToTable && (
          <button
            type="button"
            className="btn btn-primary"
            onClick={onSwitchToTable}
            style={{ fontSize: '0.78rem', padding: '0.4rem 0.85rem' }}
          >
            <TableIcon size={13} />
            <span>View Data Grid</span>
          </button>
        )}
      </div>
    );
  }

  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        minHeight: '320px',
        position: 'relative',
        background: '#FFFFFF',
        border: '1px solid var(--glass-border)',
        borderRadius: '12px',
        padding: '1rem 1.15rem'
      }}
    >
      {(built.chartType === 'line' || built.chartType === 'area') && (
        <Line data={built.data} options={built.options} />
      )}
      {(built.chartType === 'bar' || built.chartType === 'column') && (
        <Bar data={built.data} options={built.options} plugins={built.plugins} />
      )}
      {(built.chartType === 'donut' || built.chartType === 'pie') && (
        <Doughnut data={built.data} options={built.options} plugins={built.plugins} />
      )}
      {built.chartType === 'scatter' && (
        <Scatter data={built.data} options={built.options} />
      )}
    </div>
  );
};
