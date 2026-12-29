import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useEvaluationData } from '@/app/providers/EvaluationDataProvider';
import {
  Phase5BatchComparisonChart,
  Phase5StatusDistributionChart
} from '@/components/charts/Phase5Charts';
import { DaxCodeViewer } from '@/components/common/DaxCodeViewer';
import { PageHeader } from '@/components/common/PageHeader';
import { ErrorState, LoadingState, UnavailableState } from '@/components/common/StateBanner';
import { StatusBadge } from '@/components/common/StatusBadge';
import { FilterBar } from '@/components/filters/FilterBar';
import { KpiCard } from '@/components/metrics/KpiCard';
import { SimpleDataTable, type TableColumn } from '@/components/tables/SimpleDataTable';
import { calculatePhase5Metrics, formatRatioPct } from '@/services/metricCalculator';
import type { Phase5BatchReport, Phase5NormalizedCaseResult } from '@/types/phase5';

export const Phase5Evaluation: React.FC = () => {
  const { loading, loadError, snapshot } = useEvaluationData();
  const [search, setSearch] = useState('');
  const [batchFilter, setBatchFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [selected, setSelected] = useState<Phase5NormalizedCaseResult | null>(null);

  const batches = useMemo(
    () =>
      (snapshot?.phase5Batches ?? [])
        .filter((b): b is Extract<typeof b, { status: 'loaded' }> => b.status === 'loaded')
        .map((b) => b.data),
    [snapshot]
  );

  const metrics = useMemo(
    () => (batches.length > 0 ? calculatePhase5Metrics(batches) : null),
    [batches]
  );

  const allCases = useMemo(() => {
    const seen = new Set<string>();
    const out: Phase5NormalizedCaseResult[] = [];
    for (const b of batches) {
      for (const c of b.cases) {
        if (seen.has(c.id)) continue;
        seen.add(c.id);
        out.push(c);
      }
    }
    return out;
  }, [batches]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allCases.filter((c) => {
      if (q && !c.id.toLowerCase().includes(q) && !c.question.toLowerCase().includes(q)) {
        return false;
      }
      if (batchFilter !== 'ALL' && c.batchId !== batchFilter) return false;
      if (statusFilter !== 'ALL' && c.comparatorStatus !== statusFilter) return false;
      return true;
    });
  }, [allCases, search, batchFilter, statusFilter]);

  if (loading) return <LoadingState label="Loading Phase 5 live execution results..." />;
  if (loadError) return <ErrorState title="Artifact Load Error" reason={loadError} />;
  if (!metrics || batches.length === 0) {
    return (
      <UnavailableState
        title="Phase 5 Artifacts Unavailable"
        reason="No Phase 5 batch JSONs could be loaded."
      />
    );
  }

  const batchColumns: Array<TableColumn<Phase5BatchReport>> = [
    { key: 'label', header: 'Batch', render: (b) => <span className="font-medium text-[#F1F5F9]">{b.label}</span> },
    { key: 'attempted', header: 'Attempted', align: 'right', render: (b) => b.attempted },
    { key: 'completed', header: 'Completed', align: 'right', render: (b) => b.completed },
    {
      key: 'pass',
      header: 'PASS',
      align: 'right',
      render: (b) => <StatusBadge status={String(b.pass)} tone="PASS" />
    },
    {
      key: 'needsReview',
      header: 'NEEDS_REVIEW',
      align: 'right',
      render: (b) => <StatusBadge status={String(b.needsReview)} tone="NEEDS_REVIEW" />
    },
    {
      key: 'fail',
      header: 'FAIL',
      align: 'right',
      render: (b) => <StatusBadge status={String(b.fail)} tone="FAIL" />
    },
    {
      key: 'inconclusive',
      header: 'INCONCLUSIVE',
      align: 'right',
      render: (b) => <StatusBadge status={String(b.inconclusive)} tone="INCONCLUSIVE" />
    },
    { key: 'mcpErrors', header: 'MCP Err', align: 'right', render: (b) => b.mcpErrors },
    {
      key: 'avgDuration',
      header: 'Avg Wall-Clock',
      align: 'right',
      render: (b) =>
        b.avgDurationMs !== null ? (
          <span className="font-mono text-xs">{b.avgDurationMs} ms</span>
        ) : (
          <span className="font-mono text-xs text-[#94A3B8]">Unavailable (0ms defect)</span>
        )
    }
  ];

  const caseColumns: Array<TableColumn<Phase5NormalizedCaseResult>> = [
    {
      key: 'id',
      header: 'Test ID',
      render: (c) => (
        <button
          type="button"
          onClick={() => setSelected(c)}
          className="font-mono text-xs font-semibold text-cyan-300 underline hover:text-cyan-200"
        >
          {c.id}
        </button>
      )
    },
    {
      key: 'batchId',
      header: 'Batch',
      render: (c) => <span className="font-mono text-xs text-[#94A3B8]">{c.batchId}</span>
    },
    {
      key: 'question',
      header: 'Question',
      render: (c) => <span className="line-clamp-2 max-w-md text-xs text-[#F1F5F9]">{c.question}</span>
    },
    {
      key: 'execStatus',
      header: 'Exec Status',
      render: (c) => (
        <StatusBadge
          status={c.executionStatus}
          tone={c.executionStatus === 'SUCCESS' ? 'INFO' : 'FAIL'}
        />
      )
    },
    {
      key: 'cmpStatus',
      header: 'Comparator',
      render: (c) => <StatusBadge status={c.comparatorStatus} />
    },
    {
      key: 'duration',
      header: 'Duration',
      align: 'right',
      render: (c) =>
        c.wallClockMs !== null ? (
          <span className="font-mono text-xs">{c.wallClockMs} ms</span>
        ) : (
          <span className="font-mono text-xs text-slate-500">Unavailable</span>
        )
    },
    {
      key: 'extra',
      header: 'Extra Ignored Cols',
      render: (c) =>
        c.ignoredExtraColumns.length > 0 ? (
          <span className="font-mono text-xs text-amber-300">{c.ignoredExtraColumns.join(', ')}</span>
        ) : (
          <span className="text-xs text-slate-500">None</span>
        )
    }
  ];

  return (
    <div className="space-y-8">
      <PageHeader
        title="Live Execution Observability (Phase 5)"
        description="Live Power BI Desktop MCP execution of 63 eligible frozen Prompt v5 DAX queries across Pilot 1 (10), Batch 2 (30), and Batch 3 (23). Zero Gemini calls and zero automatic retries."
        baseline="Frozen v5 DAX • Live MCP Execution"
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard
          label="Comparison Pass Rate"
          value={formatRatioPct(metrics.pass, metrics.completedComparisons)}
          denominator={`${metrics.pass} PASS / ${metrics.completedComparisons} completed`}
          badge={{ text: 'PASS', tone: 'PASS' }}
          progressPct={metrics.passRateOverCompletedPct}
          accentColor="emerald"
        />
        <KpiCard
          label="Human Review Required"
          value={formatRatioPct(metrics.needsReview, metrics.attempted)}
          denominator={`${metrics.needsReview} NEEDS_REVIEW / ${metrics.attempted} attempted`}
          badge={{ text: 'NEEDS_REVIEW', tone: 'NEEDS_REVIEW' }}
          note="Separate from FAIL and PASS."
          accentColor="amber"
        />
        <KpiCard
          label="Confirmed Failures"
          value={formatRatioPct(metrics.fail, metrics.completedComparisons)}
          denominator={`${metrics.fail} FAIL / ${metrics.completedComparisons} completed`}
          badge={{ text: 'FAIL', tone: 'FAIL' }}
          accentColor="red"
        />
        <KpiCard
          label="Runtime Error / Inconclusive"
          value={`${metrics.inconclusive} / ${metrics.attempted}`}
          denominator={`Gemini calls: ${metrics.geminiCalls} • Retries: ${metrics.automaticRetries}`}
          badge={{ text: 'INCONCLUSIVE', tone: 'INCONCLUSIVE' }}
          accentColor="slate"
        />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-lg border border-[#263247] bg-[#111827] p-4">
          <h3 className="text-sm font-medium text-[#F1F5F9]">
            Consolidated Outcome Distribution ({metrics.attempted} Attempted)
          </h3>
          <Phase5StatusDistributionChart metrics={metrics} />
        </div>
        <div className="rounded-lg border border-[#263247] bg-[#111827] p-4">
          <h3 className="text-sm font-medium text-[#F1F5F9]">
            Pilot 1 vs. Batch 2 vs. Batch 3
          </h3>
          <Phase5BatchComparisonChart batches={batches} />
        </div>
      </div>

      <SimpleDataTable columns={batchColumns} rows={batches} rowKey={(b) => b.batchId} />

      <section className="space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-widest text-[#94A3B8]">
          Executed Case Outcomes ({filtered.length})
        </h2>
        <FilterBar
          searchValue={search}
          onSearchChange={setSearch}
          searchPlaceholder="Search by Test ID or question..."
          selects={[
            {
              label: 'Batch',
              value: batchFilter,
              onChange: setBatchFilter,
              options: [
                { label: 'All Batches', value: 'ALL' },
                { label: 'Pilot 1 (10)', value: 'pilot_1' },
                { label: 'Batch 2 (30)', value: 'batch_2' },
                { label: 'Batch 3 (23)', value: 'batch_3' }
              ]
            },
            {
              label: 'Status',
              value: statusFilter,
              onChange: setStatusFilter,
              options: [
                { label: 'All', value: 'ALL' },
                { label: 'PASS', value: 'PASS' },
                { label: 'FAIL', value: 'FAIL' },
                { label: 'NEEDS_REVIEW', value: 'NEEDS_REVIEW' },
                { label: 'INCONCLUSIVE', value: 'INCONCLUSIVE' }
              ]
            }
          ]}
        />

        {selected && (
          <div className="space-y-3 rounded-lg border border-cyan-500/30 bg-[#172033] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-semibold text-[#F1F5F9]">
                {selected.id} ({selected.batchId}): {selected.question}
              </div>
              <div className="flex items-center gap-3 text-xs">
                <Link
                  to={`/golden-dataset/${selected.id}`}
                  className="font-medium text-cyan-300 underline"
                >
                  Open Test Case Trace →
                </Link>
                <button
                  type="button"
                  onClick={() => setSelected(null)}
                  className="rounded border border-[#263247] bg-[#111827] px-2.5 py-0.5 text-[#94A3B8] hover:text-[#F1F5F9]"
                >
                  Close
                </button>
              </div>
            </div>
            <DaxCodeViewer title="Frozen v5 DAX Executed" code={selected.frozenDax} />
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div>
                <div className="mb-1 text-xs text-[#94A3B8]">Actual Power BI Result</div>
                <pre className="max-h-44 overflow-auto rounded border border-[#263247] bg-[#080B14] p-2.5 font-mono text-xs text-[#F1F5F9]">
                  {JSON.stringify(selected.actualRows, null, 2)}
                </pre>
              </div>
              <div>
                <div className="mb-1 text-xs text-[#94A3B8]">Expected Result</div>
                <pre className="max-h-44 overflow-auto rounded border border-[#263247] bg-[#080B14] p-2.5 font-mono text-xs text-[#F1F5F9]">
                  {JSON.stringify(selected.expectedResult, null, 2)}
                </pre>
              </div>
            </div>
            {(selected.error || selected.comparisonDetails?.reason) && (
              <div className="rounded border border-[#263247] bg-[#111827] p-2.5 text-xs text-[#94A3B8]">
                <strong className="text-[#F1F5F9]">Diagnostics:</strong>{' '}
                {selected.error || selected.comparisonDetails?.reason}
              </div>
            )}
          </div>
        )}

        <SimpleDataTable columns={caseColumns} rows={filtered} rowKey={(c) => c.id} />
      </section>
    </div>
  );
};
