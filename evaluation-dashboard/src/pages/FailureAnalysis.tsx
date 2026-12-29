import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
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
import { FilterBar } from '@/components/filters/FilterBar';
import { SimpleDataTable, type TableColumn } from '@/components/tables/SimpleDataTable';

export interface FailureFindingRow {
  id: string;
  question: string;
  failureGroup:
    | 'Incorrect semantic results'
    | 'DAX runtime errors'
    | 'Structural mismatches'
    | 'Intent grounding failures'
    | 'Provider errors'
    | 'Generation / clarification failures'
    | 'False refusals';
  batch: string;
  recordedOutcome: string;
  tone: StatusTone;
  reason: string;
}

export const FailureAnalysis: React.FC = () => {
  const { loading, loadError, snapshot } = useEvaluationData();
  const [search, setSearch] = useState('');
  const [groupFilter, setGroupFilter] = useState('ALL');

  const findings = useMemo<FailureFindingRow[]>(() => {
    if (!snapshot) return [];
    const rows: FailureFindingRow[] = [];

    for (const b of snapshot.phase5Batches) {
      if (b.status !== 'loaded') continue;
      for (const c of b.data.cases) {
        if (c.comparatorStatus === 'FAIL') {
          rows.push({
            id: c.id,
            question: c.question,
            failureGroup: 'Incorrect semantic results',
            batch: `Phase 5 (${b.data.label})`,
            recordedOutcome: 'FAIL',
            tone: 'FAIL',
            reason: c.comparisonDetails?.reason || 'Semantic result mismatch'
          });
        } else if (c.comparatorStatus === 'INCONCLUSIVE') {
          rows.push({
            id: c.id,
            question: c.question,
            failureGroup: 'DAX runtime errors',
            batch: `Phase 5 (${b.data.label})`,
            recordedOutcome: 'INCONCLUSIVE',
            tone: 'INCONCLUSIVE',
            reason: c.error || c.comparisonDetails?.reason || 'Runtime error'
          });
        }
      }
    }

    for (const c of snapshot.phase4CasesById.values()) {
      if (c.status === 'GENERATION_ERROR') {
        rows.push({
          id: c.id,
          question: c.question,
          failureGroup: 'Provider errors',
          batch: 'Phase 4 (v5)',
          recordedOutcome: c.status,
          tone: 'FAIL',
          reason: c.blockingReason || c.errorCategory || 'Provider error'
        });
      } else if (c.status === 'BLOCKED_BY_GATE' && c.daxGenerationSuccess) {
        rows.push({
          id: c.id,
          question: c.question,
          failureGroup: 'Intent grounding failures',
          batch: 'Phase 4 (v5)',
          recordedOutcome: c.status,
          tone: 'FAIL',
          reason: c.blockingReason || c.failureCategory || 'Intent grounding blocked'
        });
      } else if (c.status === 'BLOCKED_BY_GATE' && !c.daxGenerationSuccess) {
        rows.push({
          id: c.id,
          question: c.question,
          failureGroup: 'Generation / clarification failures',
          batch: 'Phase 4 (v5)',
          recordedOutcome: 'NO_DAX_CLARIFICATION',
          tone: 'NEEDS_REVIEW',
          reason: c.blockingReason || c.failureCategory || 'No DAX generated'
        });
      } else if (
        c.referenceDaxComparison &&
        !c.referenceDaxComparison.equivalentOrCompatible &&
        c.status === 'GENERATED_AND_VALIDATED'
      ) {
        rows.push({
          id: c.id,
          question: c.question,
          failureGroup: 'Structural mismatches',
          batch: 'Phase 4 (v5)',
          recordedOutcome: 'STRUCTURAL_MISMATCH',
          tone: 'NEEDS_REVIEW',
          reason: `Match type: ${c.referenceDaxComparison.matchType ?? 'mismatch'}`
        });
      }
    }

    return rows.sort((a, b) => a.id.localeCompare(b.id));
  }, [snapshot]);

  const groupCounts = useMemo(() => {
    const groups: Array<FailureFindingRow['failureGroup']> = [
      'Incorrect semantic results',
      'DAX runtime errors',
      'Structural mismatches',
      'Intent grounding failures',
      'Provider errors',
      'Generation / clarification failures',
      'False refusals'
    ];
    return groups.map((g) => ({
      group: g,
      count: findings.filter((f) => f.failureGroup === g).length
    }));
  }, [findings]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return findings.filter((f) => {
      if (q && !f.id.toLowerCase().includes(q) && !f.question.toLowerCase().includes(q)) {
        return false;
      }
      if (groupFilter !== 'ALL' && f.failureGroup !== groupFilter) return false;
      return true;
    });
  }, [findings, search, groupFilter]);

  if (loading) return <LoadingState label="Aggregating Phase 4 and Phase 5 failure findings..." />;
  if (loadError) return <ErrorState title="Artifact Load Error" reason={loadError} />;
  if (!snapshot) {
    return (
      <UnavailableState title="Snapshot Unavailable" reason="Could not load evaluation data." />
    );
  }

  const columns: Array<TableColumn<FailureFindingRow>> = [
    {
      key: 'id',
      header: 'Test ID',
      render: (f) => (
        <Link
          to={`/golden-dataset/${f.id}`}
          className="font-mono text-xs font-semibold text-cyan-300 underline"
        >
          {f.id}
        </Link>
      )
    },
    {
      key: 'group',
      header: 'Category',
      render: (f) => <span className="text-xs font-medium text-[#F1F5F9]">{f.failureGroup}</span>
    },
    { key: 'batch', header: 'Batch', render: (f) => <span className="font-mono text-xs text-[#94A3B8]">{f.batch}</span> },
    {
      key: 'outcome',
      header: 'Outcome',
      render: (f) => <StatusBadge status={f.recordedOutcome} tone={f.tone} />
    },
    {
      key: 'question',
      header: 'Question',
      render: (f) => <span className="line-clamp-2 max-w-xs text-xs text-[#F1F5F9]">{f.question}</span>
    },
    {
      key: 'reason',
      header: 'Recorded Reason',
      render: (f) => <span className="max-w-md text-xs text-[#94A3B8]">{f.reason}</span>
    }
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Failure Analysis"
        description="Categorized breakdown of recorded Phase 4 generation/grounding failures and Phase 5 live semantic/runtime failures. NEEDS_REVIEW ambiguities are analyzed separately."
        baseline="Phase 4 v5 + Phase 5 Live"
      />

      <div className="rounded-lg border border-[#263247] bg-[#111827] p-4">
        <h3 className="text-sm font-medium text-[#F1F5F9]">Recorded Findings by Category</h3>
        <div className="mt-3 h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={groupCounts} margin={{ top: 10, right: 16, left: -12, bottom: 4 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#263247" vertical={false} />
              <XAxis dataKey="group" tick={{ fontSize: 10, fill: '#94A3B8' }} axisLine={{ stroke: '#263247' }} />
              <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#94A3B8' }} axisLine={{ stroke: '#263247' }} />
              <Tooltip contentStyle={DARK_TOOLTIP_STYLE} cursor={{ fill: 'rgba(38,50,71,0.3)' }} />
              <Bar dataKey="count" fill="#EF4444" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      <FilterBar
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Search failure ID or question..."
        selects={[
          {
            label: 'Category',
            value: groupFilter,
            onChange: setGroupFilter,
            options: [
              { label: 'All Categories', value: 'ALL' },
              ...groupCounts.map((g) => ({ label: `${g.group} (${g.count})`, value: g.group }))
            ]
          }
        ]}
      />

      <SimpleDataTable
        columns={columns}
        rows={filtered}
        rowKey={(f) => `${f.batch}-${f.id}-${f.failureGroup}`}
      />
    </div>
  );
};
