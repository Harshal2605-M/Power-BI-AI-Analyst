import React, { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useEvaluationData } from '@/app/providers/EvaluationDataProvider';
import { PageHeader } from '@/components/common/PageHeader';
import { ErrorState, LoadingState, UnavailableState } from '@/components/common/StateBanner';
import { StatusBadge } from '@/components/common/StatusBadge';
import { KpiCard } from '@/components/metrics/KpiCard';
import { SimpleDataTable, type TableColumn } from '@/components/tables/SimpleDataTable';
import type { Phase5NormalizedCaseResult } from '@/types/phase5';

export const AmbiguityAnalysis: React.FC = () => {
  const { loading, loadError, snapshot } = useEvaluationData();

  const needsReviewCases = useMemo<Phase5NormalizedCaseResult[]>(() => {
    if (!snapshot) return [];
    const seen = new Set<string>();
    const out: Phase5NormalizedCaseResult[] = [];
    for (const b of snapshot.phase5Batches) {
      if (b.status !== 'loaded') continue;
      for (const c of b.data.cases) {
        if (c.comparatorStatus === 'NEEDS_REVIEW' && !seen.has(c.id)) {
          seen.add(c.id);
          out.push(c);
        }
      }
    }
    return out.sort((a, b) => a.id.localeCompare(b.id));
  }, [snapshot]);

  if (loading) return <LoadingState label="Loading NEEDS_REVIEW ambiguity cases..." />;
  if (loadError) return <ErrorState title="Artifact Load Error" reason={loadError} />;
  if (!snapshot) {
    return (
      <UnavailableState title="Snapshot Unavailable" reason="Could not load evaluation data." />
    );
  }

  const columns: Array<TableColumn<Phase5NormalizedCaseResult>> = [
    {
      key: 'id',
      header: 'Test ID',
      render: (c) => (
        <Link
          to={`/golden-dataset/${c.id}`}
          className="font-mono text-xs font-semibold text-cyan-300 underline"
        >
          {c.id}
        </Link>
      )
    },
    { key: 'batch', header: 'Batch', render: (c) => <span className="font-mono text-xs text-[#94A3B8]">{c.batchId}</span> },
    {
      key: 'status',
      header: 'Status',
      render: (c) => <StatusBadge status={c.comparatorStatus} tone="NEEDS_REVIEW" />
    },
    {
      key: 'expectedCols',
      header: 'Expected Columns',
      render: (c) => {
        const expArr = Array.isArray(c.expectedResult)
          ? c.expectedResult
          : c.expectedResult
            ? [c.expectedResult]
            : [];
        const cols =
          expArr.length > 0 && expArr[0] && typeof expArr[0] === 'object'
            ? Object.keys(expArr[0] as Record<string, unknown>)
            : [];
        return <span className="font-mono text-xs text-[#F1F5F9]">{cols.join(', ') || '—'}</span>;
      }
    },
    {
      key: 'actualCols',
      header: 'Actual Columns',
      render: (c) => (
        <span className="font-mono text-xs text-amber-300">
          {c.actualColumns.join(', ') || '—'}
        </span>
      )
    },
    {
      key: 'reason',
      header: 'Mapping Ambiguity Diagnostic',
      render: (c) => (
        <span className="max-w-md text-xs text-[#94A3B8]">
          {c.comparisonDetails?.reason ?? 'Ambiguous column mapping'}
        </span>
      )
    }
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Ambiguity & NEEDS_REVIEW Analysis"
        description="Dedicated audit of Phase 5 queries whose live Power BI output contained multiple unmapped columns of identical data types. NEEDS_REVIEW is neither PASS nor FAIL."
        baseline="Phase 5 Semantic Comparator"
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <KpiCard
          label="NEEDS_REVIEW Cases"
          value={String(needsReviewCases.length)}
          denominator="Across Batch 2 (5) and Batch 3 (4)"
          badge={{ text: 'NEEDS_REVIEW', tone: 'NEEDS_REVIEW' }}
          accentColor="amber"
        />
        <KpiCard
          label="Root Cause"
          value="Type Collision"
          note="Two or more unmapped output columns share the same type (e.g., number or date) with differing aliases."
          accentColor="cyan"
        />
        <KpiCard
          label="Comparator Policy"
          value="No Positional Guessing"
          note="Refuses arbitrary positional column matching to prevent false-positive PASS results."
          accentColor="violet"
        />
      </div>

      <SimpleDataTable
        columns={columns}
        rows={needsReviewCases}
        rowKey={(c) => c.id}
        emptyMessage="No NEEDS_REVIEW cases found."
      />
    </div>
  );
};
