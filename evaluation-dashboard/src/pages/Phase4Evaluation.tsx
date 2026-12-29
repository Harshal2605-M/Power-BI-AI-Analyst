import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from 'recharts';
import { useEvaluationData } from '@/app/providers/EvaluationDataProvider';
import { DARK_TOOLTIP_STYLE } from '@/components/charts/Phase5Charts';
import { DaxCodeViewer } from '@/components/common/DaxCodeViewer';
import { PageHeader } from '@/components/common/PageHeader';
import { ErrorState, LoadingState, UnavailableState } from '@/components/common/StateBanner';
import { StatusBadge, type StatusTone } from '@/components/common/StatusBadge';
import { FilterBar } from '@/components/filters/FilterBar';
import { KpiCard } from '@/components/metrics/KpiCard';
import { SimpleDataTable, type TableColumn } from '@/components/tables/SimpleDataTable';
import { calculatePhase4Metrics, formatRatioPct } from '@/services/metricCalculator';
import type { Phase4CaseResult } from '@/types/phase4';

interface Phase4LogicalBatchRow {
  batchName: string;
  caseRange: string;
  attempted: number;
  generated: number;
  genFailures: number;
  objectValid: number;
  intentGrounded: number;
  gateAllowed: number;
  structCompat: number;
  providerErrors: number;
  model: string;
  promptVersion: string;
  timestampUtc: string | null;
}

function p4StatusTone(status: string): StatusTone {
  if (status === 'GENERATED_AND_VALIDATED' || status === 'REFUSED_OR_CLARIFIED') return 'PASS';
  if (status === 'BLOCKED_BY_GATE' || status === 'GENERATION_ERROR') return 'FAIL';
  return 'INCONCLUSIVE';
}

export const Phase4Evaluation: React.FC = () => {
  const { loading, loadError, snapshot } = useEvaluationData();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [selectedCase, setSelectedCase] = useState<Phase4CaseResult | null>(null);

  const gdLoaded =
    snapshot?.goldenDataset.status === 'loaded' ? snapshot.goldenDataset.data : [];

  const metrics = useMemo(
    () =>
      snapshot && gdLoaded.length > 0
        ? calculatePhase4Metrics(gdLoaded, snapshot.phase4CasesById)
        : null,
    [snapshot, gdLoaded]
  );

  const logicalBatches: Phase4LogicalBatchRow[] = useMemo(() => {
    if (!snapshot) return [];
    const loadedMap = new Map<
      string,
      { cases: Phase4CaseResult[]; model: string; promptVersion: string; timestampUtc: string | null }
    >();
    for (const b of snapshot.phase4Batches) {
      if (b.status === 'loaded') loadedMap.set(b.data.batchId, b.data);
    }

    const buildRow = (
      batchName: string,
      caseRange: string,
      ids: string[],
      sourceKey: string
    ): Phase4LogicalBatchRow => {
      const src = loadedMap.get(sourceKey);
      const cases = ids
        .map((id) => snapshot.phase4CasesById.get(id))
        .filter((c): c is Phase4CaseResult => Boolean(c));
      return {
        batchName,
        caseRange,
        attempted: cases.length,
        generated: cases.filter((c) => c.daxGenerationSuccess).length,
        genFailures: cases.filter((c) => !c.daxGenerationSuccess).length,
        objectValid: cases.filter((c) => c.objectValidity === true).length,
        intentGrounded: cases.filter((c) => c.intentToSchemaGrounding === 'valid').length,
        gateAllowed: cases.filter((c) => c.preExecutionGate?.allowed === true).length,
        structCompat: cases.filter(
          (c) => c.referenceDaxComparison?.equivalentOrCompatible === true
        ).length,
        providerErrors: cases.filter((c) => c.status === 'GENERATION_ERROR').length,
        model: src?.model ?? 'gemini-3.5-flash-lite',
        promptVersion: src?.promptVersion ?? 'v5',
        timestampUtc: src?.timestampUtc ?? null
      };
    };

    const range = (start: number, end: number) =>
      Array.from({ length: end - start + 1 }, (_, i) => `GD${String(start + i).padStart(3, '0')}`);

    return [
      buildRow('Batch 1', 'GD001–GD020', range(1, 20), 'batch1'),
      buildRow('Batch 2', 'GD021–GD035', range(21, 35), 'batch2'),
      buildRow('Batch 3 (+ Canary)', 'GD046–GD065', range(46, 65), 'batch3_completion'),
      buildRow('Batch 4', 'GD066–GD083, GD091–GD092', [...range(66, 83), 'GD091', 'GD092'], 'batch4'),
      buildRow(
        'Batch 5 (Derived)',
        'GD084, GD088, GD090, GD093–GD095',
        ['GD084', 'GD088', 'GD090', 'GD093', 'GD094', 'GD095'],
        'batch5'
      )
    ];
  }, [snapshot]);

  const allCases = useMemo(() => {
    if (!snapshot) return [];
    return Array.from(snapshot.phase4CasesById.values()).sort((a, b) =>
      a.id.localeCompare(b.id)
    );
  }, [snapshot]);

  const filteredCases = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allCases.filter((c) => {
      if (q && !c.id.toLowerCase().includes(q) && !c.question.toLowerCase().includes(q)) {
        return false;
      }
      if (statusFilter !== 'ALL' && c.status !== statusFilter) return false;
      return true;
    });
  }, [allCases, search, statusFilter]);

  const failureExamples = useMemo(
    () =>
      allCases.filter(
        (c) =>
          c.status === 'BLOCKED_BY_GATE' ||
          c.status === 'GENERATION_ERROR' ||
          (c.referenceDaxComparison && !c.referenceDaxComparison.equivalentOrCompatible)
      ),
    [allCases]
  );

  if (loading) return <LoadingState label="Loading Phase 4 frozen v5 generation artifacts..." />;
  if (loadError) return <ErrorState title="Artifact Load Error" reason={loadError} />;
  if (!snapshot || !metrics) {
    return (
      <UnavailableState
        title="Phase 4 Artifacts Unavailable"
        reason="Golden Dataset or Phase 4 batch JSONs failed to load."
      />
    );
  }

  const batchColumns: Array<TableColumn<Phase4LogicalBatchRow>> = [
    {
      key: 'batchName',
      header: 'Batch',
      render: (r) => (
        <div>
          <div className="font-medium text-[#F1F5F9]">{r.batchName}</div>
          <div className="font-mono text-[11px] text-[#94A3B8]">{r.caseRange}</div>
        </div>
      )
    },
    { key: 'attempted', header: 'Attempted', align: 'right', render: (r) => r.attempted },
    { key: 'generated', header: 'Generated', align: 'right', render: (r) => r.generated },
    { key: 'objectValid', header: 'Obj Valid', align: 'right', render: (r) => r.objectValid },
    { key: 'intentGrounded', header: 'Intent Valid', align: 'right', render: (r) => r.intentGrounded },
    { key: 'gateAllowed', header: 'Gate Allowed', align: 'right', render: (r) => r.gateAllowed },
    { key: 'structCompat', header: 'Struct Compat', align: 'right', render: (r) => r.structCompat },
    { key: 'providerErrors', header: 'Provider Err', align: 'right', render: (r) => r.providerErrors }
  ];

  const caseColumns: Array<TableColumn<Phase4CaseResult>> = [
    {
      key: 'id',
      header: 'Test ID',
      render: (c) => (
        <button
          type="button"
          onClick={() => setSelectedCase(c)}
          className="font-mono text-xs font-semibold text-cyan-300 underline hover:text-cyan-200"
        >
          {c.id}
        </button>
      )
    },
    {
      key: 'question',
      header: 'Question',
      render: (c) => <span className="line-clamp-2 max-w-md text-xs text-[#F1F5F9]">{c.question}</span>
    },
    {
      key: 'status',
      header: 'Outcome',
      render: (c) => <StatusBadge status={c.status} tone={p4StatusTone(c.status)} />
    },
    {
      key: 'obj',
      header: 'Obj Valid',
      render: (c) => (
        <span className="font-mono text-xs text-[#94A3B8]">
          {c.objectValidity === null ? 'N/A' : String(c.objectValidity)}
        </span>
      )
    },
    {
      key: 'intent',
      header: 'Intent Grounding',
      render: (c) => (
        <span className="font-mono text-xs text-[#94A3B8]">
          {c.intentToSchemaGrounding ?? 'N/A'}
        </span>
      )
    },
    {
      key: 'gate',
      header: 'Gate',
      render: (c) => (
        <StatusBadge
          status={c.preExecutionGate?.allowed ? 'ALLOWED' : 'BLOCKED'}
          tone={c.preExecutionGate?.allowed ? 'PASS' : 'FAIL'}
        />
      )
    },
    {
      key: 'struct',
      header: 'Structural',
      render: (c) => (
        <span className="font-mono text-xs text-[#94A3B8]">
          {c.referenceDaxComparison?.matchType ?? 'N/A'}
        </span>
      )
    }
  ];

  return (
    <div className="space-y-8">
      <PageHeader
        title="DAX Generation Evaluation (Phase 4)"
        description="Generation-only evaluation of Gemini (gemini-3.5-flash-lite) using frozen Prompt v5. Measures DAX generation, schema grounding, and pre-execution safety — not live semantic execution."
        baseline="Prompt v5 (Frozen) • Generation-Only"
      />

      <section className="space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-widest text-[#94A3B8]">
          Frozen v5 Baseline Metrics (78 DAX-Bearing + 12 Refusal Cases)
        </h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <KpiCard
            label="DAX Generation Success"
            value={formatRatioPct(metrics.daxGenerated, metrics.daxBearingTotal)}
            denominator={`${metrics.daxGenerated} / ${metrics.daxBearingTotal} DAX-bearing`}
            progressPct={(metrics.daxGenerated / metrics.daxBearingTotal) * 100}
            accentColor="cyan"
          />
          <KpiCard
            label="Object Validity (Generated)"
            value={formatRatioPct(metrics.objectValidAmongGenerated, metrics.daxGenerated)}
            denominator={`${metrics.objectValidAmongGenerated} / ${metrics.daxGenerated} generated`}
            progressPct={(metrics.objectValidAmongGenerated / metrics.daxGenerated) * 100}
            accentColor="emerald"
          />
          <KpiCard
            label="Intent-to-Schema Grounding"
            value={formatRatioPct(metrics.intentGroundedAmongGenerated, metrics.daxGenerated)}
            denominator={`${metrics.intentGroundedAmongGenerated} / ${metrics.daxGenerated} generated`}
            progressPct={(metrics.intentGroundedAmongGenerated / metrics.daxGenerated) * 100}
            accentColor="blue"
          />
          <KpiCard
            label="Pre-Execution Gate Acceptance"
            value={formatRatioPct(metrics.preExecutionGateAllowed, metrics.daxBearingTotal)}
            denominator={`${metrics.preExecutionGateAllowed} / ${metrics.daxBearingTotal} DAX-bearing`}
            progressPct={(metrics.preExecutionGateAllowed / metrics.daxBearingTotal) * 100}
            accentColor="violet"
          />
          <KpiCard
            label="Structural Compatibility"
            value={formatRatioPct(metrics.structurallyCompatible, metrics.daxBearingTotal)}
            denominator={`${metrics.structurallyCompatible} / ${metrics.daxBearingTotal} DAX-bearing`}
            progressPct={(metrics.structurallyCompatible / metrics.daxBearingTotal) * 100}
            accentColor="cyan"
          />
          <KpiCard
            label="Combined Refusal Checks"
            value={formatRatioPct(metrics.refusalPassed, metrics.refusalTotal)}
            denominator="9 deterministic pre-LLM + 3 Gemini refusals"
            progressPct={(metrics.refusalPassed / metrics.refusalTotal) * 100}
            accentColor="emerald"
          />
        </div>
      </section>

      <section className="space-y-4">
        <h2 className="text-xs font-semibold uppercase tracking-widest text-[#94A3B8]">
          Batch 1–5 Breakdown (GD057 Canary Merged, Batch 5 Derived)
        </h2>
        <div className="rounded-lg border border-[#263247] bg-[#111827] p-4">
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={logicalBatches} margin={{ top: 10, right: 16, left: -12, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#263247" vertical={false} />
                <XAxis dataKey="batchName" tick={{ fontSize: 11, fill: '#94A3B8' }} axisLine={{ stroke: '#263247' }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#94A3B8' }} axisLine={{ stroke: '#263247' }} />
                <Tooltip contentStyle={DARK_TOOLTIP_STYLE} cursor={{ fill: 'rgba(38,50,71,0.3)' }} />
                <Legend wrapperStyle={{ fontSize: '11px', color: '#94A3B8' }} />
                <Bar dataKey="generated" name="Generated" fill="#3B82F6" />
                <Bar dataKey="gateAllowed" name="Gate Allowed" fill="#22C55E" />
                <Bar dataKey="genFailures" name="Blocked / No DAX" fill="#F59E0B" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
        <SimpleDataTable
          columns={batchColumns}
          rows={logicalBatches}
          rowKey={(b) => b.batchName}
        />
      </section>

      <section className="space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-widest text-[#94A3B8]">
          Case-Level Generation Results ({filteredCases.length} Logged)
        </h2>
        <FilterBar
          searchValue={search}
          onSearchChange={setSearch}
          searchPlaceholder="Search by Test ID or question..."
          selects={[
            {
              label: 'Outcome',
              value: statusFilter,
              onChange: setStatusFilter,
              options: [
                { label: 'All', value: 'ALL' },
                { label: 'GENERATED_AND_VALIDATED', value: 'GENERATED_AND_VALIDATED' },
                { label: 'BLOCKED_BY_GATE', value: 'BLOCKED_BY_GATE' },
                { label: 'REFUSED_OR_CLARIFIED', value: 'REFUSED_OR_CLARIFIED' },
                { label: 'GENERATION_ERROR', value: 'GENERATION_ERROR' }
              ]
            }
          ]}
        />

        {selectedCase && (
          <div className="space-y-3 rounded-lg border border-cyan-500/30 bg-[#172033] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-semibold text-[#F1F5F9]">
                Inspecting {selectedCase.id}: {selectedCase.question}
              </div>
              <div className="flex items-center gap-3 text-xs">
                <Link
                  to={`/golden-dataset/${selectedCase.id}`}
                  className="font-medium text-cyan-300 underline"
                >
                  Open Test Case Trace →
                </Link>
                <button
                  type="button"
                  onClick={() => setSelectedCase(null)}
                  className="rounded border border-[#263247] bg-[#111827] px-2.5 py-0.5 text-[#94A3B8] hover:text-[#F1F5F9]"
                >
                  Close
                </button>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              <DaxCodeViewer
                title={`Gemini v5 Generated DAX (${selectedCase.sourceBatchFile})`}
                code={selectedCase.generatedDax}
                emptyText="No DAX generated (do not substitute reference DAX)."
              />
              <DaxCodeViewer
                title="Human Reference DAX (Benchmark Comparison)"
                code={selectedCase.referenceDax}
                emptyText="No reference DAX for this case."
              />
            </div>
            {selectedCase.blockingReason && (
              <div className="rounded border border-amber-500/30 bg-amber-500/10 p-2.5 text-xs text-amber-200">
                <strong>Blocking / Clarification Reason:</strong> {selectedCase.blockingReason}
              </div>
            )}
          </div>
        )}

        <SimpleDataTable
          columns={caseColumns}
          rows={filteredCases}
          rowKey={(c) => c.id}
        />
      </section>

      <section className="space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-widest text-[#94A3B8]">
          Recorded Generation, Grounding &amp; Structural Failure Cases ({failureExamples.length})
        </h2>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {failureExamples.map((ex) => (
            <div key={ex.id} className="rounded-lg border border-[#263247] bg-[#111827] p-4 text-xs">
              <div className="flex items-center justify-between">
                <Link
                  to={`/golden-dataset/${ex.id}`}
                  className="font-mono font-semibold text-cyan-300 underline"
                >
                  {ex.id}
                </Link>
                <StatusBadge status={ex.status} tone={p4StatusTone(ex.status)} />
              </div>
              <p className="mt-1.5 font-medium text-[#F1F5F9]">{ex.question}</p>
              <p className="mt-1.5 text-[#94A3B8]">
                {ex.blockingReason ||
                  ex.failureCategory ||
                  `Structural match: ${ex.referenceDaxComparison?.matchType}`}
              </p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
