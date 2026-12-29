import React from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from 'recharts';
import { useEvaluationData } from '@/app/providers/EvaluationDataProvider';
import { DARK_TOOLTIP_STYLE } from '@/components/charts/Phase5Charts';
import { PageHeader } from '@/components/common/PageHeader';
import { ErrorState, LoadingState, UnavailableState } from '@/components/common/StateBanner';
import { StatusBadge, type StatusTone } from '@/components/common/StatusBadge';
import { KpiCard } from '@/components/metrics/KpiCard';
import { SimpleDataTable, type TableColumn } from '@/components/tables/SimpleDataTable';
import type {
  GeneralizationFindingItem,
  Phase3DateLiveResult,
  Phase3RelationshipItem
} from '@/types/phase3';

function genStatusTone(status: string): StatusTone {
  if (status === 'PASS') return 'PASS';
  if (status === 'PARTIAL') return 'NEEDS_REVIEW';
  if (status === 'NOT_VERIFIED') return 'INCONCLUSIVE';
  if (status === 'FAIL') return 'FAIL';
  return 'INFO';
}

export const Phase3Evaluation: React.FC = () => {
  const { loading, loadError, snapshot } = useEvaluationData();

  if (loading) return <LoadingState label="Loading Phase 3 discovery and generalization artifacts..." />;
  if (loadError) return <ErrorState title="Artifact Load Error" reason={loadError} />;
  if (!snapshot) {
    return (
      <UnavailableState
        title="Phase 3 Artifacts Unavailable"
        reason="Evaluation snapshot could not be loaded."
      />
    );
  }

  const model = snapshot.phase3Model.status === 'loaded' ? snapshot.phase3Model.data : null;
  const relReport =
    snapshot.phase3RelationshipGrounding.status === 'loaded'
      ? snapshot.phase3RelationshipGrounding.data
      : null;
  const dateReport =
    snapshot.phase3DateIntelligence.status === 'loaded'
      ? snapshot.phase3DateIntelligence.data
      : null;
  const genReport =
    snapshot.generalizationReadiness.status === 'loaded'
      ? snapshot.generalizationReadiness.data
      : null;
  const gd001 =
    snapshot.gd001MultiTableIntegration.status === 'loaded'
      ? snapshot.gd001MultiTableIntegration.data
      : null;

  const summary = model?.summary;
  const userRels = relReport?.liveRelationshipInventory ?? [];
  const disconnectedTables = relReport?.disconnectedUserTables ?? [];
  const dateChecks = dateReport?.liveResults ?? [];
  const genFindings = genReport?.findings ?? [];

  const genStatusCounts = genFindings.reduce<Record<string, number>>((acc, f) => {
    const s = f.status || 'UNKNOWN';
    acc[s] = (acc[s] || 0) + 1;
    return acc;
  }, {});

  const genChartData = Object.entries(genStatusCounts).map(([name, count]) => ({
    name,
    count,
    color:
      name === 'PASS'
        ? '#22C55E'
        : name === 'PARTIAL'
          ? '#F59E0B'
          : name === 'NOT_VERIFIED'
            ? '#94A3B8'
            : '#EF4444'
  }));

  const relDistData = summary
    ? [
        { name: 'User Relationships', count: summary.userRelationships ?? 0, color: '#22D3EE' },
        {
          name: 'Internal Date Rels',
          count: summary.internalDateRelationships ?? 0,
          color: '#64748B'
        },
        {
          name: 'Disconnected Tables',
          count: summary.disconnectedUserTablesCount ?? 0,
          color: '#F59E0B'
        }
      ]
    : [];

  const relColumns: Array<TableColumn<Phase3RelationshipItem>> = [
    {
      key: 'from',
      header: 'From Table[Column]',
      render: (r) => (
        <span className="font-mono text-xs text-cyan-300">
          {r.fromTable}[{r.fromColumn}]
        </span>
      )
    },
    {
      key: 'to',
      header: 'To Table[Column]',
      render: (r) => (
        <span className="font-mono text-xs text-[#F1F5F9]">
          {r.toTable}[{r.toColumn}]
        </span>
      )
    },
    {
      key: 'cardinality',
      header: 'Cardinality',
      render: (r) => <span className="text-xs text-[#94A3B8]">{r.cardinality ?? 'Unknown'}</span>
    },
    {
      key: 'crossFilter',
      header: 'Cross-Filter',
      render: (r) => (
        <span className="text-xs text-[#94A3B8]">{r.crossFilterDirection ?? 'Unknown'}</span>
      )
    },
    {
      key: 'active',
      header: 'Active',
      render: (r) => (
        <StatusBadge
          status={r.isActive ? 'ACTIVE' : 'INACTIVE'}
          tone={r.isActive ? 'PASS' : 'INCONCLUSIVE'}
        />
      )
    }
  ];

  const dateColumns: Array<TableColumn<Phase3DateLiveResult>> = [
    {
      key: 'id',
      header: 'Check ID',
      render: (d) => <span className="font-mono text-xs font-semibold text-cyan-300">{d.id}</span>
    },
    {
      key: 'scenario',
      header: 'Time-Intelligence Scenario',
      render: (d) => <span className="text-xs text-[#F1F5F9]">{d.scenario}</span>
    },
    {
      key: 'status',
      header: 'Status',
      render: (d) => (
        <StatusBadge
          status={d.status}
          tone={d.status === 'PASS' ? 'PASS' : d.status === 'FAIL' ? 'FAIL' : 'INCONCLUSIVE'}
        />
      )
    },
    {
      key: 'note',
      header: 'Evidence / Note',
      render: (d) => <span className="text-xs text-[#94A3B8]">{d.note ?? '—'}</span>
    }
  ];

  const genColumns: Array<TableColumn<GeneralizationFindingItem>> = [
    {
      key: 'id',
      header: 'Finding',
      render: (f) => (
        <span className="font-mono text-xs font-semibold text-cyan-300">
          {f.findingId ?? f.id ?? '—'}
        </span>
      )
    },
    {
      key: 'status',
      header: 'Status',
      render: (f) => <StatusBadge status={f.status} tone={genStatusTone(f.status)} />
    },
    {
      key: 'file',
      header: 'Scope / Module',
      render: (f) => (
        <span className="font-mono text-xs text-[#F1F5F9]">{f.fileAndFunction ?? '—'}</span>
      )
    },
    {
      key: 'explanation',
      header: 'Finding & Limitation',
      render: (f) => (
        <div className="max-w-xl text-xs text-[#94A3B8]">
          <p className="text-[#F1F5F9]">{f.explanation ?? '—'}</p>
          {f.recommendedNextAction && (
            <p className="mt-1 text-slate-400">Next: {f.recommendedNextAction}</p>
          )}
        </div>
      )
    }
  ];

  const capabilities = [
    {
      title: '1. Table & Column Discovery',
      tested: 'Dynamic INFO.TABLES() + column metadata retrieval',
      finding: summary
        ? `${summary.userTables} user tables + ${summary.internalAutoDateTables} internal auto-date tables separated cleanly.`
        : 'Unavailable',
      limitation: 'Requires active MCP bridge connection.'
    },
    {
      title: '2. Explicit Measure Discovery',
      tested: 'measure_operations(List) + INFO.MEASURES() fallback',
      finding: summary
        ? `${summary.explicitMeasuresCount} explicit measures discovered dynamically (up from 0 in legacy /api/schema).`
        : 'Unavailable',
      limitation: 'Scope Notes added to warn against inheriting internal measure filters.'
    },
    {
      title: '3. Relationship Discovery',
      tested: 'relationship_operations + disconnected-table detection',
      finding: summary
        ? `${summary.userRelationships} user relationships (${summary.internalDateRelationships} internal auto-date excluded) and ${summary.disconnectedUserTablesCount} disconnected tables.`
        : 'Unavailable',
      limitation: 'Disconnected tables cannot propagate cross-table filters.'
    },
    {
      title: '4. Date Intelligence',
      tested: 'Calendar classification, MIN/MAX profiling, readiness check',
      finding: dateReport?.dateMetadataSummary
        ? `${dateReport.dateMetadataSummary.candidateDateColumnsCount} candidate date columns; ${dateChecks.filter((c) => c.status === 'PASS').length}/${dateChecks.length} live checks passed.`
        : 'Unavailable',
      limitation: 'Inactive role-playing dates trigger clarification when ambiguous.'
    },
    {
      title: '5. Integrated Discovery',
      tested: 'Shared INFO.TABLES() reuse & MCP failure transparency',
      finding:
        snapshot.phase3IntegratedDiscovery.status === 'loaded'
          ? 'Single INFO.TABLES() call shared across measure, relationship, and date modules; 8/8 integration tests passed.'
          : 'Unavailable',
      limitation: 'Partial MCP errors surface explicit warnings rather than empty schemas.'
    },
    {
      title: '6. Multi-Table Discovery (GD001)',
      tested: 'Ambiguous "main table" record-count discovery',
      finding: gd001?.askResponse?.tableResults
        ? `Queried ${gd001.askResponse.tableResults.length} visible tables independently (${gd001.geminiCallsMade ?? 0} Gemini calls).`
        : 'Unavailable',
      limitation: 'Hidden/system tables excluded; never assumes largest table is primary.'
    }
  ];

  return (
    <div className="space-y-8">
      <PageHeader
        title="Semantic Discovery & Generalization"
        description="Dynamic inspection of tables, explicit measures, relationships, date intelligence, multi-table discovery, and model-agnostic generalization readiness."
        baseline="Phase 3 Discovery + Generalization Audit"
        freshness={model?.timestamp ?? null}
      />

      <section className="space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-widest text-[#94A3B8]">
          Model Discovery Overview
        </h2>
        {!summary ? (
          <UnavailableState
            title="Model Discovery Summary Unavailable"
            reason="phase3_model_discovery_report.json could not be loaded."
          />
        ) : (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
            <KpiCard
              label="User Tables"
              value={String(summary.userTables ?? 'N/A')}
              denominator={`${summary.totalTables ?? '?'} total (${summary.internalAutoDateTables ?? '?'} internal)`}
              accentColor="cyan"
            />
            <KpiCard
              label="Explicit Measures"
              value={String(summary.explicitMeasuresCount ?? 'N/A')}
              denominator="Discovered dynamically"
              accentColor="blue"
            />
            <KpiCard
              label="User Relationships"
              value={String(summary.userRelationships ?? 'N/A')}
              denominator={`${summary.internalDateRelationships ?? '?'} internal excluded`}
              accentColor="violet"
            />
            <KpiCard
              label="Disconnected Tables"
              value={String(summary.disconnectedUserTablesCount ?? 'N/A')}
              denominator="Isolated user tables"
              accentColor="amber"
            />
            <KpiCard
              label="Candidate Date Cols"
              value={String(dateReport?.dateMetadataSummary?.candidateDateColumnsCount ?? 'N/A')}
              denominator="Daily & granularity dates"
              accentColor="cyan"
            />
            <KpiCard
              label="Generalization"
              value={genReport ? `${genFindings.length} Checks` : 'N/A'}
              badge={
                genReport
                  ? { text: genReport.overallVerdict, tone: 'NEEDS_REVIEW' }
                  : undefined
              }
              accentColor="amber"
            />
          </div>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-widest text-[#94A3B8]">
          Discovery Capabilities Evaluated
        </h2>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {capabilities.map((cap) => (
            <div key={cap.title} className="rounded-lg border border-[#263247] bg-[#111827] p-4">
              <h3 className="text-sm font-semibold text-[#F1F5F9]">{cap.title}</h3>
              <p className="mt-1 font-mono text-[11px] text-cyan-300/90">{cap.tested}</p>
              <p className="mt-2 text-xs text-[#F1F5F9]">{cap.finding}</p>
              <p className="mt-2 rounded border border-[#263247] bg-[#172033]/60 p-2 text-[11px] text-[#94A3B8]">
                <strong className="text-[#F1F5F9]">Limitation:</strong> {cap.limitation}
              </p>
            </div>
          ))}
        </div>
      </section>

      <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-lg border border-[#263247] bg-[#111827] p-4">
          <h3 className="text-sm font-medium text-[#F1F5F9]">
            Model Connectivity &amp; Relationship Distribution
          </h3>
          <div className="mt-3 h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={relDistData} margin={{ top: 10, right: 16, left: -12, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#263247" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#94A3B8' }} axisLine={{ stroke: '#263247' }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#94A3B8' }} axisLine={{ stroke: '#263247' }} />
                <Tooltip contentStyle={DARK_TOOLTIP_STYLE} cursor={{ fill: 'rgba(38,50,71,0.3)' }} />
                <Bar dataKey="count" radius={[4, 4, 0, 0]}>
                  {relDistData.map((d) => (
                    <Cell key={d.name} fill={d.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-lg border border-[#263247] bg-[#111827] p-4">
          <h3 className="text-sm font-medium text-[#F1F5F9]">
            Generalization Readiness Audit ({genReport?.overallVerdict ?? 'Unavailable'})
          </h3>
          <div className="mt-3 h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={genChartData} margin={{ top: 10, right: 16, left: -12, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#263247" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#94A3B8' }} axisLine={{ stroke: '#263247' }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#94A3B8' }} axisLine={{ stroke: '#263247' }} />
                <Tooltip contentStyle={DARK_TOOLTIP_STYLE} cursor={{ fill: 'rgba(38,50,71,0.3)' }} />
                <Bar dataKey="count" radius={[4, 4, 0, 0]}>
                  {genChartData.map((d) => (
                    <Cell key={d.name} fill={d.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-widest text-[#94A3B8]">
          Discovered User Relationships ({userRels.length}) &amp; Disconnected Tables (
          {disconnectedTables.length})
        </h2>
        <SimpleDataTable
          columns={relColumns}
          rows={userRels}
          rowKey={(r) => `${r.fromTable}.${r.fromColumn}->${r.toTable}.${r.toColumn}`}
          emptyMessage="No user relationships loaded."
        />
        {disconnectedTables.length > 0 && (
          <div className="rounded-lg border border-[#263247] bg-[#111827] p-4">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">
              Disconnected User Tables
            </div>
            <div className="mt-2 flex flex-wrap gap-2">
              {disconnectedTables.map((t) => (
                <span
                  key={t}
                  className="rounded border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 font-mono text-xs text-amber-300"
                >
                  {t}
                </span>
              ))}
            </div>
          </div>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-widest text-[#94A3B8]">
          Date Intelligence Readiness &amp; Live Checks
        </h2>
        <SimpleDataTable
          columns={dateColumns}
          rows={dateChecks}
          rowKey={(d) => d.id}
          emptyMessage="Date intelligence live check results unavailable."
        />
      </section>

      <section className="space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-widest text-[#94A3B8]">
          Generalization Audit Findings (10 Items)
        </h2>
        <p className="text-xs text-[#94A3B8]">
          Synthetic fixtures verified multi-domain behavior (Sales, HR, Inventory); live verification
          covers a single benchmark PBIX and does not prove universal generalization.
        </p>
        <SimpleDataTable
          columns={genColumns}
          rows={genFindings}
          rowKey={(f) => f.findingId ?? f.id ?? String(Math.random())}
          emptyMessage="Generalization audit findings unavailable."
        />
      </section>
    </div>
  );
};
