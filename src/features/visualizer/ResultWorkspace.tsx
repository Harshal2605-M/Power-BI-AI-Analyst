import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  BarChart2,
  Brain,
  HelpCircle,
  Loader2,
  Maximize2,
  Minimize2,
  Search,
  Sparkles,
  Table as TableIcon,
  X
} from 'lucide-react';
import { ErrorBoundary } from '../../components/common/ErrorBoundary';
import type { DaxResult } from '../../db/daxEngine';
import type { GroundedQuery } from '../../services/daxGenerator';
import type { ChatMessage, ConnectionStatus, CopilotClarification } from '../../types/powerbi';
import { ChartRenderer } from '../visualization/ChartRenderer';
import { formatDateLabel, formatMetricValue } from '../visualization/chartConfig';
import { recommendChart } from '../visualization/chartSelector';
import { classifyAnalyticalIntent } from '../visualization/intentClassifier';
import { analyzeQueryResult, parseDateValue, parseNumericValue } from '../visualization/resultAnalyzer';
import type { AnalyzedResult, ChartTypeOption, ConcreteChartType } from '../visualization/types';
import { resolveClarificationOutcome } from '../clarification/clarificationOutcome';

interface ResultWorkspaceProps {
  activeQuery: GroundedQuery | null;
  daxResult: DaxResult | null;
  viewTab: 'visual' | 'table';
  setViewTab: (tab: 'visual' | 'table') => void;
  gridSearch: string;
  setGridSearch: (val: string) => void;
  isVisualizerFullScreen: boolean;
  setIsVisualizerFullScreen: (open: boolean) => void;
  bridgeStatus: ConnectionStatus;
  messages: ChatMessage[];
  executionSource: 'live' | 'simulated' | 'manual' | null;
  isExecuting: boolean;
  latestClarification: CopilotClarification | null;
  clarificationError?: string | null;
  onSelectSuggestion: (q: string) => void;
  onCancelClarification?: () => void;
}

function formatCellValue(colName: string, val: unknown, analysis?: AnalyzedResult): string {
  if (val === null || val === undefined) return '—';
  const analyzedCol = analysis?.columns.find((c) => c.name === colName) ?? null;
  if (analyzedCol?.kind === 'date') {
    const parsed = parseDateValue(val);
    if (parsed) {
      return formatDateLabel(parsed.timestamp, analyzedCol.dateGranularity, String(val));
    }
  }
  if (typeof val === 'number') {
    if (analyzedCol) return formatMetricValue(val, analyzedCol, false);
    const cLower = colName.toLowerCase();
    if (cLower.includes('rate') || cLower.includes('%') || cLower.includes('percent')) {
      return val <= 1.0 ? `${(val * 100).toFixed(1)}%` : `${val.toFixed(1)}%`;
    }
    return Number.isInteger(val) ? val.toLocaleString() : val.toLocaleString(undefined, { maximumFractionDigits: 2 });
  }
  return String(val);
}

function renderDataGrid(
  filteredDaxResult: DaxResult,
  maxHeight: string,
  analysis: AnalyzedResult,
  sortConfig: { col: string; dir: 'asc' | 'desc' } | null,
  onToggleSort: (col: string) => void
) {
  const rowsToRender = sortConfig
    ? [...filteredDaxResult.rows].sort((a, b) => {
        const av = a[sortConfig.col];
        const bv = b[sortConfig.col];
        if (av === null || av === undefined) return 1;
        if (bv === null || bv === undefined) return -1;
        const ad = parseDateValue(av);
        const bd = parseDateValue(bv);
        if (ad && bd) {
          return sortConfig.dir === 'asc' ? ad.timestamp - bd.timestamp : bd.timestamp - ad.timestamp;
        }
        const an = parseNumericValue(av);
        const bn = parseNumericValue(bv);
        if (an !== null && bn !== null) {
          return sortConfig.dir === 'asc' ? an - bn : bn - an;
        }
        const cmp = String(av).localeCompare(String(bv));
        return sortConfig.dir === 'asc' ? cmp : -cmp;
      })
    : filteredDaxResult.rows;

  return (
    <div className="results-table-container" style={{ width: '100%', maxHeight, overflowY: 'auto', alignSelf: 'stretch' }}>
      <table className="results-table">
        <thead>
          <tr>
            {filteredDaxResult.columns.map((c) => {
              const isSorted = sortConfig?.col === c;
              return (
                <th
                  key={c}
                  onClick={() => onToggleSort(c)}
                  style={{ cursor: 'pointer', userSelect: 'none' }}
                  title={`Sort by ${c}`}
                >
                  <span>{c}</span>
                  <span style={{ marginLeft: '4px', opacity: isSorted ? 1 : 0.35, fontSize: '0.65rem' }}>
                    {isSorted ? (sortConfig.dir === 'asc' ? '▲' : '▼') : '↕'}
                  </span>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {rowsToRender.length > 0 ? (
            rowsToRender.map((row, idx) => (
              <tr key={idx}>
                {filteredDaxResult.columns.map((c) => (
                  <td key={c}>{formatCellValue(c, row[c], analysis)}</td>
                ))}
              </tr>
            ))
          ) : (
            <tr>
              <td
                colSpan={filteredDaxResult.columns.length}
                style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-muted)', fontSize: '0.8rem' }}
              >
                No matching rows.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

function renderScalarKpiView(daxResult: DaxResult, analysis: AnalyzedResult) {
  const row = daxResult.rows[0];
  return (
    <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: '1rem', justifyContent: 'center' }}>
      <div className="scalar-kpi-grid">
        {daxResult.columns.map((col) => {
          const analyzedCol = analysis.columns.find((c) => c.name === col) ?? null;
          const numVal = parseNumericValue(row[col]);
          const formatted = numVal !== null ? formatMetricValue(numVal, analyzedCol, false) : formatCellValue(col, row[col]);
          const isSignedDeltaContext = /\b(growth|change|yoy|mom|qoq|variance|delta|diff)\b/i.test(col);
          const showDeltaBadge = isSignedDeltaContext && numVal !== null && numVal !== 0;

          return (
            <div key={col} className="scalar-kpi-card" style={{ background: '#FFFFFF', border: '1px solid var(--glass-border)', boxShadow: 'var(--shadow-sm)' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
                <span className="scalar-kpi-label">{col}</span>
                {showDeltaBadge && (
                  <span
                    className="provenance-pill"
                    style={{
                      background: numVal > 0 ? 'var(--lime-accent-soft)' : 'var(--danger-glow)',
                      color: numVal > 0 ? 'var(--bg-dark-forest)' : 'var(--danger)',
                      borderColor: 'transparent',
                      fontSize: '0.68rem'
                    }}
                  >
                    {numVal > 0 ? '▲ Up' : '▼ Down'}
                  </span>
                )}
              </div>
              <span className="scalar-kpi-value">{formatted}</span>
              <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
                Scalar result · {daxResult.executionTimeMs}ms
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export const ResultWorkspace: React.FC<ResultWorkspaceProps> = ({
  activeQuery,
  daxResult,
  viewTab,
  setViewTab,
  gridSearch,
  setGridSearch,
  isVisualizerFullScreen,
  setIsVisualizerFullScreen,
  bridgeStatus,
  messages,
  executionSource,
  isExecuting,
  latestClarification,
  clarificationError,
  onSelectSuggestion,
  onCancelClarification
}) => {
  const [typedAnswer, setTypedAnswer] = useState('');
  const clarificationOutcome = latestClarification ? resolveClarificationOutcome(latestClarification) : null;
  const filteredDaxResult: DaxResult | null = useMemo(
    () =>
      daxResult
        ? {
            ...daxResult,
            rows: daxResult.rows
              ? daxResult.rows.filter((row) => {
                  if (!gridSearch) return true;
                  const q = gridSearch.toLowerCase();
                  return daxResult.columns.some((c) => {
                    const val = row[c];
                    return val !== null && val !== undefined && String(val).toLowerCase().includes(q);
                  });
                })
              : []
          }
        : null,
    [daxResult, gridSearch]
  );

  const latestInsights = messages.length > 0 ? messages[messages.length - 1]?.insights : undefined;

  const [chartOverride, setChartOverride] = useState<ChartTypeOption>('auto');
  const [stacked, setStacked] = useState(false);
  const [sortConfig, setSortConfig] = useState<{ col: string; dir: 'asc' | 'desc' } | null>(null);

  const handleToggleSort = (col: string) => {
    setSortConfig((prev) => {
      if (!prev || prev.col !== col) return { col, dir: 'asc' };
      if (prev.dir === 'asc') return { col, dir: 'desc' };
      return null;
    });
  };

  const analysis = useMemo(() => analyzeQueryResult(filteredDaxResult), [filteredDaxResult]);
  const intent = useMemo(
    () => classifyAnalyticalIntent(activeQuery?.question || '', analysis),
    [activeQuery?.question, analysis]
  );
  const recommendation = useMemo(
    () => recommendChart(analysis, intent),
    [analysis, intent]
  );

  const effectiveChartType: ConcreteChartType | 'kpi' = useMemo(() => {
    if (chartOverride !== 'auto' && recommendation.compatibleTypes.includes(chartOverride)) {
      return chartOverride;
    }
    return recommendation.recommendedType;
  }, [chartOverride, recommendation]);

  const isScalarResult = Boolean(
    filteredDaxResult &&
      filteredDaxResult.rows.length === 1 &&
      !filteredDaxResult.rows[0].Error &&
      (analysis.shape === 'scalar' || analysis.shape === 'multi_kpi')
  );

  const CHART_LABELS: Record<ChartTypeOption, string> = {
    auto: 'Auto',
    line: 'Line',
    area: 'Area',
    bar: 'Bar',
    column: 'Column',
    pie: 'Pie',
    donut: 'Donut',
    scatter: 'Scatter',
    table: 'Data Grid'
  };

  const canStack =
    (effectiveChartType === 'bar' || effectiveChartType === 'column') &&
    (analysis.shape === 'categorical_grouped' || analysis.numericColumns.length > 1);

  const renderChartSwitcher = () => {
    if (isScalarResult || recommendation.compatibleTypes.length <= 1) return null;
    const options = recommendation.compatibleTypes.filter((t) => t !== 'table');
    if (options.length <= 1) return null;
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem', paddingBottom: '0.5rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', flexWrap: 'wrap' }}>
          {options.map((opt) => {
            const active = chartOverride === opt;
            return (
              <button
                key={opt}
                type="button"
                className={`btn ${active ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => setChartOverride(opt)}
                style={{ padding: '0.2rem 0.55rem', fontSize: '0.7rem', borderRadius: '999px' }}
              >
                {CHART_LABELS[opt]}
              </button>
            );
          })}
          {canStack && (
            <button
              type="button"
              className={`btn ${stacked ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setStacked((s) => !s)}
              style={{ padding: '0.2rem 0.55rem', fontSize: '0.7rem', borderRadius: '999px', marginLeft: '0.35rem' }}
            >
              Stacked
            </button>
          )}
        </div>
        <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
          {chartOverride === 'auto' ? `Auto (${CHART_LABELS[recommendation.recommendedType === 'kpi' ? 'auto' : recommendation.recommendedType]}): ${recommendation.reason}` : recommendation.reason}
        </span>
      </div>
    );
  };

  const provenanceLabel =
    executionSource === 'live'
      ? 'Live Power BI (MCP)'
      : executionSource === 'simulated'
        ? 'Simulated Preview'
        : executionSource === 'manual'
          ? 'Manual DAX'
          : 'Awaiting Query';

  const provenanceClass =
    executionSource === 'live'
      ? 'live'
      : executionSource === 'simulated'
        ? 'simulated'
        : executionSource === 'manual'
          ? 'manual'
          : 'offline';

  return (
    <>
      <div className="charts-grid" style={{ gridTemplateColumns: '1fr' }}>
        <ErrorBoundary title="Result Visualizer Error">
          <div className="glass-panel" style={{ minHeight: '520px', padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '1.15rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '0.75rem' }}>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap', marginBottom: '0.25rem' }}>
                  <h3 style={{ fontSize: '1.05rem', color: 'var(--text-primary)', margin: 0 }}>
                    {activeQuery ? activeQuery.question : 'Analytics Result Workspace'}
                  </h3>
                  <span className={`provenance-pill ${provenanceClass}`}>{provenanceLabel}</span>
                  {filteredDaxResult && !filteredDaxResult.error && (
                    <span
                      style={{
                        fontSize: '0.7rem',
                        fontFamily: 'var(--font-mono)',
                        color: 'var(--text-secondary)',
                        background: 'var(--bg-elevated)',
                        border: '1px solid var(--glass-border)',
                        borderRadius: '999px',
                        padding: '0.18rem 0.55rem'
                      }}
                    >
                      {filteredDaxResult.executionTimeMs} ms · {filteredDaxResult.rows.length}{' '}
                      {filteredDaxResult.rows.length === 1 ? 'row' : 'rows'}
                    </span>
                  )}
                </div>
                <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                  {activeQuery
                    ? activeQuery.description
                    : 'Ask a question in the Copilot or run a DAX query to inspect KPIs, charts, and tables.'}
                </span>
                {!latestClarification && !filteredDaxResult?.error && (activeQuery?.queryUnderstanding || activeQuery?.daxPlan) && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem', alignItems: 'center', marginTop: '0.2rem' }}>
                    {activeQuery?.daxPlan?.operation && (
                      <span className="provenance-pill live" style={{ fontSize: '0.67rem' }}>
                        Plan: {activeQuery.daxPlan.operation}
                        {activeQuery.daxPlan.outputShape ? ` (${activeQuery.daxPlan.outputShape})` : ''}
                      </span>
                    )}
                    {!activeQuery?.daxPlan?.operation && activeQuery?.queryUnderstanding?.intent && (
                      <span className="provenance-pill live" style={{ fontSize: '0.67rem' }}>
                        Intent: {activeQuery.queryUnderstanding.intent}
                      </span>
                    )}
                    {(activeQuery?.daxPlan?.metric || activeQuery?.queryUnderstanding?.metric) && (
                      <span className="provenance-pill live" style={{ fontSize: '0.67rem' }}>
                        Metric: {activeQuery?.daxPlan?.metric || activeQuery?.queryUnderstanding?.metric}
                        {activeQuery?.daxPlan?.aggregation ? ` (${activeQuery.daxPlan.aggregation})` : ''}
                      </span>
                    )}
                    {((activeQuery?.daxPlan?.dimensions && activeQuery.daxPlan.dimensions.length > 0) ||
                      (activeQuery?.queryUnderstanding?.dimensions && activeQuery.queryUnderstanding.dimensions.length > 0)) && (
                      <span className="provenance-pill live" style={{ fontSize: '0.67rem' }}>
                        Dimensions: {(activeQuery?.daxPlan?.dimensions && activeQuery.daxPlan.dimensions.length > 0
                          ? activeQuery.daxPlan.dimensions
                          : activeQuery?.queryUnderstanding?.dimensions || []
                        ).join(', ')}
                      </span>
                    )}
                    {((activeQuery?.daxPlan?.filters && activeQuery.daxPlan.filters.length > 0) ||
                      (activeQuery?.queryUnderstanding?.filters && activeQuery.queryUnderstanding.filters.length > 0)) && (
                      <span className="provenance-pill live" style={{ fontSize: '0.67rem' }}>
                        Filters: {(activeQuery?.daxPlan?.filters && activeQuery.daxPlan.filters.length > 0
                          ? activeQuery.daxPlan.filters
                          : activeQuery?.queryUnderstanding?.filters || []
                        ).join('; ')}
                      </span>
                    )}
                    {(activeQuery?.daxPlan?.dateContext || activeQuery?.queryUnderstanding?.dateContext) &&
                      ((activeQuery?.daxPlan?.dateContext?.dateRole || activeQuery?.daxPlan?.dateContext?.granularity) ||
                        (activeQuery?.queryUnderstanding?.dateContext?.dateRole || activeQuery?.queryUnderstanding?.dateContext?.granularity)) && (
                        <span className="provenance-pill live" style={{ fontSize: '0.67rem' }}>
                          Date: {[
                            activeQuery?.daxPlan?.dateContext?.dateRole || activeQuery?.queryUnderstanding?.dateContext?.dateRole,
                            activeQuery?.daxPlan?.dateContext?.granularity || activeQuery?.queryUnderstanding?.dateContext?.granularity,
                            activeQuery?.daxPlan?.dateContext?.relativePeriod || activeQuery?.queryUnderstanding?.dateContext?.relativePeriod
                          ].filter(Boolean).join(' · ')}
                        </span>
                      )}
                    {(activeQuery?.daxPlan?.comparisonBaseline || activeQuery?.queryUnderstanding?.comparisonBaseline) && (
                      <span className="provenance-pill live" style={{ fontSize: '0.67rem' }}>
                        Baseline: {activeQuery?.daxPlan?.comparisonBaseline || activeQuery?.queryUnderstanding?.comparisonBaseline}
                      </span>
                    )}
                  </div>
                )}
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', marginLeft: 'auto' }}>
                {viewTab === 'table' && (
                  <div
                    className="input-container"
                    style={{
                      padding: '0.25rem 0.6rem',
                      height: '30px',
                      border: '1px solid var(--glass-border)',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.35rem',
                      background: 'var(--bg-primary)',
                      borderRadius: '6px',
                      width: gridSearch ? '160px' : '125px'
                    }}
                  >
                    <Search size={12} style={{ color: 'var(--text-muted)' }} />
                    <input
                      type="text"
                      placeholder="Search grid..."
                      value={gridSearch}
                      onChange={(e) => setGridSearch(e.target.value)}
                      style={{ background: 'transparent', border: 'none', color: 'var(--text-primary)', fontSize: '0.72rem', outline: 'none', width: '100%' }}
                    />
                    {gridSearch && (
                      <X size={12} style={{ color: 'var(--text-muted)', cursor: 'pointer' }} onClick={() => setGridSearch('')} />
                    )}
                  </div>
                )}

                <div style={{ display: 'flex', background: 'var(--bg-primary)', padding: '0.2rem', borderRadius: '6px', border: '1px solid var(--glass-border)' }}>
                  <button
                    type="button"
                    className={`btn ${viewTab === 'visual' ? 'btn-primary' : 'btn-secondary'}`}
                    onClick={() => setViewTab('visual')}
                    style={{ padding: '0.25rem 0.65rem', fontSize: '0.74rem', borderRadius: '4px' }}
                  >
                    <BarChart2 size={12} />
                    <span>{isScalarResult ? 'KPI' : 'Visual'}</span>
                  </button>
                  <button
                    type="button"
                    className={`btn ${viewTab === 'table' ? 'btn-primary' : 'btn-secondary'}`}
                    onClick={() => setViewTab('table')}
                    style={{ padding: '0.25rem 0.65rem', fontSize: '0.74rem', borderRadius: '4px', marginLeft: '0.2rem' }}
                  >
                    <TableIcon size={12} />
                    <span>Data Grid</span>
                  </button>
                </div>

                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setIsVisualizerFullScreen(true)}
                  style={{ padding: '0.25rem', width: '30px', height: '30px', borderRadius: '6px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                  title="Expand to Full Screen"
                >
                  <Maximize2 size={14} />
                </button>
              </div>
            </div>

            {latestClarification && (
              <div
                className="clarification-card"
                style={
                  clarificationOutcome === 'UNSUPPORTED'
                    ? { background: 'var(--danger-glow)', borderColor: 'rgba(220, 38, 38, 0.28)' }
                    : undefined
                }
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.5rem',
                      color: clarificationOutcome === 'UNSUPPORTED' ? 'var(--danger)' : 'var(--warning)',
                      fontWeight: 700,
                      fontSize: '0.88rem'
                    }}
                  >
                    <AlertTriangle size={16} />
                    <span>
                      {clarificationOutcome === 'UNSUPPORTED'
                        ? (
                            latestClarification.failureType === 'DAX_VALIDATION_ERROR'
                              ? 'DAX Validation Failed'
                              : latestClarification.failureType === 'GENERATION_ERROR'
                                ? 'DAX Generation Failed'
                                : latestClarification.failureType === 'PLANNING_ERROR'
                                  ? 'DAX Planning Failed'
                                  : latestClarification.failureType === 'MODEL_IDENTITY_ERROR'
                                    ? 'Model Identity Mismatch'
                                    : 'Request Unsupported by Semantic Model'
                          )
                        : `Clarification Required${latestClarification.pendingSlot ? ` · ${latestClarification.pendingSlot}` : ''}`}
                    </span>
                  </div>
                  {onCancelClarification && (
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={onCancelClarification}
                      style={{ fontSize: '0.7rem', padding: '0.2rem 0.55rem' }}
                    >
                      Dismiss
                    </button>
                  )}
                </div>
                {latestClarification.originalQuestion && clarificationOutcome === 'CLARIFICATION_REQUIRED' && (
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                    Original request: <strong>{latestClarification.originalQuestion}</strong>
                  </div>
                )}
                {latestClarification.resolvedSlots && Object.keys(latestClarification.resolvedSlots).length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem', alignItems: 'center' }}>
                    <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>Resolved:</span>
                    {Object.entries(latestClarification.resolvedSlots).map(([slot, val]) => (
                      <span
                        key={slot}
                        className="provenance-pill live"
                        style={{ fontSize: '0.68rem' }}
                      >
                        {slot}: {val}
                      </span>
                    ))}
                  </div>
                )}
                <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-primary)', lineHeight: 1.5 }}>
                  {latestClarification.message}
                </p>
                {latestClarification.unsupportedConcepts && latestClarification.unsupportedConcepts.length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem', alignItems: 'center' }}>
                    <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>Missing / ambiguous concepts:</span>
                    {latestClarification.unsupportedConcepts.map((c) => (
                      <span key={c} className="clarification-chip">{c}</span>
                    ))}
                  </div>
                )}
                {clarificationOutcome === 'CLARIFICATION_REQUIRED' && (
                  <>
                    {latestClarification.options && latestClarification.options.length > 0 ? (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem' }}>
                        {latestClarification.options.map((opt) => (
                          <button
                            key={`${opt.kind || 'opt'}-${opt.value}`}
                            type="button"
                            className="btn btn-primary"
                            disabled={isExecuting}
                            onClick={() => onSelectSuggestion(opt.value)}
                            style={{ fontSize: '0.74rem', padding: '0.32rem 0.72rem' }}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    ) : (
                      <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>
                        No selectable metadata options were returned for this slot. Enter a value below or rephrase your request.
                      </div>
                    )}
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const trimmed = typedAnswer.trim();
                        if (!trimmed || isExecuting) return;
                        setTypedAnswer('');
                        onSelectSuggestion(trimmed);
                      }}
                      style={{ display: 'flex', gap: '0.45rem', alignItems: 'center', marginTop: '0.15rem' }}
                    >
                      <input
                        type="text"
                        value={typedAnswer}
                        onChange={(e) => setTypedAnswer(e.target.value)}
                        placeholder={isExecuting ? 'Validating selection...' : 'Or type a specific value / rephrase...'}
                        disabled={isExecuting}
                        style={{
                          flex: 1,
                          padding: '0.36rem 0.65rem',
                          borderRadius: '6px',
                          border: '1px solid var(--glass-border)',
                          background: 'var(--bg-primary)',
                          color: 'var(--text-primary)',
                          fontSize: '0.76rem'
                        }}
                      />
                      <button
                        type="submit"
                        className="btn btn-secondary"
                        disabled={!typedAnswer.trim() || isExecuting}
                        style={{ fontSize: '0.74rem', padding: '0.36rem 0.75rem' }}
                      >
                        {isExecuting ? 'Validating...' : 'Continue'}
                      </button>
                    </form>
                    {clarificationError && (
                      <div style={{ fontSize: '0.75rem', color: 'var(--danger)', fontWeight: 600 }}>
                        {clarificationError}
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '360px' }}>
              {isExecuting ? (
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.75rem', color: 'var(--text-secondary)' }}>
                  <Loader2 size={28} className="spin" style={{ color: 'var(--primary)' }} />
                  <span style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                    Executing grounded DAX query...
                  </span>
                </div>
              ) : filteredDaxResult?.error ? (
                <div style={{ background: 'rgba(244, 63, 94, 0.08)', border: '1px solid rgba(244, 63, 94, 0.3)', padding: '1.5rem', borderRadius: '10px', textAlign: 'center', maxWidth: '480px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.65rem' }}>
                  <AlertCircle size={28} style={{ color: 'var(--danger)' }} />
                  <h4 style={{ fontSize: '0.95rem', color: 'var(--text-primary)', margin: 0 }}>DAX Execution Error</h4>
                  <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', margin: 0, lineHeight: 1.45 }}>
                    {filteredDaxResult.error}
                  </p>
                </div>
              ) : filteredDaxResult && filteredDaxResult.rows && filteredDaxResult.rows.length > 0 ? (
                viewTab === 'visual' ? (
                  filteredDaxResult.rows.length === 1 && filteredDaxResult.rows[0].Error ? (
                    <div style={{ background: 'rgba(244, 63, 94, 0.08)', border: '1px solid rgba(244, 63, 94, 0.3)', padding: '1.5rem', borderRadius: '10px', textAlign: 'center', maxWidth: '440px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.65rem' }}>
                      <AlertCircle size={28} style={{ color: 'var(--danger)' }} />
                      <h4 style={{ fontSize: '0.95rem', color: 'var(--text-primary)', margin: 0 }}>DAX Execution Syntax Error</h4>
                      <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', margin: 0, lineHeight: 1.45 }}>
                        {String(filteredDaxResult.rows[0].Error)}
                      </p>
                    </div>
                  ) : isScalarResult ? (
                    renderScalarKpiView(filteredDaxResult, analysis)
                  ) : effectiveChartType === 'table' ? (
                    renderDataGrid(filteredDaxResult, '420px', analysis, sortConfig, handleToggleSort)
                  ) : (
                    <div style={{ width: '100%', height: '420px', display: 'flex', flexDirection: 'column' }}>
                      {renderChartSwitcher()}
                      <div style={{ flex: 1, minHeight: 0, width: '100%' }}>
                        <ChartRenderer
                          daxResult={filteredDaxResult}
                          analysis={analysis}
                          chartType={effectiveChartType === 'kpi' ? 'column' : effectiveChartType}
                          stacked={stacked}
                          onSwitchToTable={() => setViewTab('table')}
                        />
                      </div>
                    </div>
                  )
                ) : (
                  renderDataGrid(filteredDaxResult, '420px', analysis, sortConfig, handleToggleSort)
                )
              ) : (
                <div style={{ color: 'var(--text-secondary)', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.6rem', textAlign: 'center', maxWidth: '420px' }}>
                  <Activity size={30} style={{ color: 'var(--text-muted)' }} />
                  <span style={{ fontSize: '0.88rem', color: 'var(--text-primary)', fontWeight: 600 }}>
                    Ready for Semantic Analysis
                  </span>
                  <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                    Ask a question in the Copilot drawer to generate schema-grounded DAX and visualize Power BI results.
                  </span>
                </div>
              )}
            </div>
          </div>
        </ErrorBoundary>

        <div className="glass-panel insight-card" style={{ minHeight: '220px', display: 'flex', flexDirection: 'column', padding: '1.25rem', gap: '0.85rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', borderBottom: '1px solid var(--glass-border)', paddingBottom: '0.7rem' }}>
            {bridgeStatus.isConnected ? <Brain size={16} style={{ color: 'var(--secondary)' }} /> : <Sparkles size={16} style={{ color: 'var(--primary)' }} />}
            <h3 style={{ fontSize: '0.95rem', color: 'var(--text-primary)', margin: 0 }}>
              {bridgeStatus.isConnected ? 'AI Analyst Narrative' : 'Analytical Summary'}
            </h3>
            {bridgeStatus.isConnected && (
              <span className="provenance-pill manual" style={{ marginLeft: 'auto' }}>
                Gemini Grounded
              </span>
            )}
          </div>

          {latestInsights ? (
            <div>
              <div className="insight-summary">{latestInsights.summary}</div>
              <ul className="insight-bullets">
                {latestInsights.bullets.map((b, i) => (
                  <li key={i}>{b}</li>
                ))}
              </ul>
              <div className="insight-actions">
                <h4>Recommended Business Actions</h4>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', marginTop: '0.5rem' }}>
                  {latestInsights.recommendations.map((r, i) => (
                    <div key={i} className="action-item">
                      {r}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div style={{ color: 'var(--text-secondary)', fontSize: '0.82rem', display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '1.5rem 0', gap: '0.45rem' }}>
              <HelpCircle size={22} style={{ color: 'var(--text-muted)' }} />
              <span>Awaiting query execution to synthesize summary insights.</span>
            </div>
          )}
        </div>
      </div>

      {isVisualizerFullScreen && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 9999,
            background: 'rgba(8, 11, 20, 0.94)',
            backdropFilter: 'blur(16px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '1.5rem'
          }}
        >
          <div
            style={{
              width: '92vw',
              height: '88vh',
              maxWidth: '1440px',
              background: 'var(--bg-secondary)',
              border: '1px solid var(--glass-border)',
              borderRadius: '14px',
              display: 'flex',
              flexDirection: 'column',
              padding: '1.75rem',
              gap: '1.25rem',
              boxShadow: '0 25px 50px -12px rgba(0,0,0,0.85)'
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '1rem' }}>
              <div>
                <h2 style={{ fontSize: '1.3rem', color: 'var(--text-primary)', fontWeight: 700, margin: '0 0 0.25rem 0' }}>
                  {activeQuery ? activeQuery.question : 'Analytics Result Workspace'}
                </h2>
                <span style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
                  {activeQuery ? activeQuery.description : 'Interactive data analysis from your connected Power BI semantic model.'}
                </span>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                {viewTab === 'table' && (
                  <div className="input-container" style={{ padding: '0.35rem 0.75rem', height: '34px', border: '1px solid var(--glass-border)', display: 'flex', alignItems: 'center', gap: '0.45rem', background: 'var(--bg-primary)', borderRadius: '8px', width: '220px' }}>
                    <Search size={14} style={{ color: 'var(--text-muted)' }} />
                    <input
                      type="text"
                      placeholder="Search active dataset..."
                      value={gridSearch}
                      onChange={(e) => setGridSearch(e.target.value)}
                      style={{ background: 'transparent', border: 'none', color: 'var(--text-primary)', fontSize: '0.82rem', outline: 'none', width: '100%' }}
                    />
                    {gridSearch && <X size={14} style={{ color: 'var(--text-muted)', cursor: 'pointer' }} onClick={() => setGridSearch('')} />}
                  </div>
                )}

                <div style={{ display: 'flex', background: 'var(--bg-primary)', padding: '0.25rem', borderRadius: '8px', border: '1px solid var(--glass-border)' }}>
                  <button type="button" className={`btn ${viewTab === 'visual' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setViewTab('visual')} style={{ padding: '0.35rem 0.85rem', fontSize: '0.8rem', borderRadius: '6px' }}>
                    <BarChart2 size={14} />
                    <span>{isScalarResult ? 'KPI' : 'Visual'}</span>
                  </button>
                  <button type="button" className={`btn ${viewTab === 'table' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setViewTab('table')} style={{ padding: '0.35rem 0.85rem', fontSize: '0.8rem', borderRadius: '6px', marginLeft: '0.3rem' }}>
                    <TableIcon size={14} />
                    <span>Data Grid</span>
                  </button>
                </div>

                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setIsVisualizerFullScreen(false)}
                  style={{ padding: '0.4rem', width: '34px', height: '34px', borderRadius: '8px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                  title="Close Full Screen"
                >
                  <Minimize2 size={16} />
                </button>
              </div>
            </div>

            <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: 0, width: '100%' }}>
              {filteredDaxResult && filteredDaxResult.rows && filteredDaxResult.rows.length > 0 ? (
                viewTab === 'visual' ? (
                  isScalarResult ? (
                    renderScalarKpiView(filteredDaxResult, analysis)
                  ) : effectiveChartType === 'table' ? (
                    renderDataGrid(filteredDaxResult, '65vh', analysis, sortConfig, handleToggleSort)
                  ) : (
                    <div style={{ width: '100%', height: '85%', display: 'flex', flexDirection: 'column' }}>
                      {renderChartSwitcher()}
                      <div style={{ flex: 1, minHeight: 0, width: '100%' }}>
                        <ChartRenderer
                          daxResult={filteredDaxResult}
                          analysis={analysis}
                          chartType={effectiveChartType === 'kpi' ? 'column' : effectiveChartType}
                          stacked={stacked}
                          onSwitchToTable={() => setViewTab('table')}
                        />
                      </div>
                    </div>
                  )
                ) : (
                  renderDataGrid(filteredDaxResult, '65vh', analysis, sortConfig, handleToggleSort)
                )
              ) : (
                <div style={{ color: 'var(--text-secondary)' }}>No data available.</div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
};
