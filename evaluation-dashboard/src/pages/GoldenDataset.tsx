import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  createColumnHelper,
  flexRender,
  getCoreRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  type SortingState,
  useReactTable
} from '@tanstack/react-table';
import { ArrowUpDown, RotateCcw } from 'lucide-react';
import { useEvaluationData } from '@/app/providers/EvaluationDataProvider';
import { PageHeader } from '@/components/common/PageHeader';
import { ErrorState, LoadingState, UnavailableState } from '@/components/common/StateBanner';
import { StatusBadge, type StatusTone } from '@/components/common/StatusBadge';
import { FilterBar } from '@/components/filters/FilterBar';
import { KpiCard } from '@/components/metrics/KpiCard';
import {
  filterJoinedGoldenCases,
  joinGoldenDatasetWithEvaluations,
  type JoinedGoldenCase
} from '@/services/datasetJoiner';

const columnHelper = createColumnHelper<JoinedGoldenCase>();

function mapStatusTone(label: string): StatusTone {
  if (label === 'PASS') return 'PASS';
  if (label === 'FAIL' || label === 'BLOCKED' || label === 'ERROR') return 'FAIL';
  if (label === 'NEEDS_REVIEW') return 'NEEDS_REVIEW';
  if (label === 'DETERMINISTIC_REFUSAL') return 'INFO';
  return 'INCONCLUSIVE';
}

export const GoldenDataset: React.FC = () => {
  const { loading, loadError, snapshot } = useEvaluationData();
  const navigate = useNavigate();

  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('ALL');
  const [difficulty, setDifficulty] = useState('ALL');
  const [phase4Status, setPhase4Status] = useState('ALL');
  const [phase5Status, setPhase5Status] = useState('ALL');
  const [sorting, setSorting] = useState<SortingState>([{ id: 'id', desc: false }]);

  const joined = useMemo(
    () => (snapshot ? joinGoldenDatasetWithEvaluations(snapshot) : []),
    [snapshot]
  );

  const filtered = useMemo(
    () =>
      filterJoinedGoldenCases(joined, {
        search,
        category,
        difficulty,
        phase4Status,
        phase5Status
      }),
    [joined, search, category, difficulty, phase4Status, phase5Status]
  );

  const categories = useMemo(
    () => Array.from(new Set(joined.map((r) => r.record.category))).sort(),
    [joined]
  );
  const difficulties = useMemo(
    () => Array.from(new Set(joined.map((r) => r.record.difficulty))).sort(),
    [joined]
  );
  const p4Statuses = useMemo(
    () => Array.from(new Set(joined.map((r) => r.phase4StatusLabel))).sort(),
    [joined]
  );
  const p5Statuses = useMemo(
    () => Array.from(new Set(joined.map((r) => r.phase5StatusLabel))).sort(),
    [joined]
  );

  const columns = useMemo(
    () => [
      columnHelper.accessor((r) => r.record.id, {
        id: 'id',
        header: 'Test ID',
        cell: (info) => (
          <span className="font-mono text-xs font-semibold text-cyan-300">
            {info.getValue()}
          </span>
        )
      }),
      columnHelper.accessor((r) => r.record.question, {
        id: 'question',
        header: 'Question',
        cell: (info) => (
          <span className="line-clamp-2 max-w-md text-xs text-[#F1F5F9]">
            {info.getValue()}
          </span>
        )
      }),
      columnHelper.accessor((r) => r.record.category, {
        id: 'category',
        header: 'Category',
        cell: (info) => (
          <span className="rounded border border-[#263247] bg-[#172033] px-2 py-0.5 font-mono text-[11px] text-[#94A3B8]">
            {info.getValue()}
          </span>
        )
      }),
      columnHelper.accessor((r) => r.record.difficulty, {
        id: 'difficulty',
        header: 'Difficulty',
        cell: (info) => <span className="text-xs text-[#94A3B8]">{info.getValue()}</span>
      }),
      columnHelper.accessor((r) => r.record.expected_intent, {
        id: 'expected_intent',
        header: 'Expected Intent',
        cell: (info) => (
          <span className="line-clamp-2 max-w-xs text-xs text-[#94A3B8]">
            {info.getValue()}
          </span>
        )
      }),
      columnHelper.accessor((r) => Boolean(r.record.reference_dax), {
        id: 'refDax',
        header: 'Ref DAX',
        cell: (info) =>
          info.getValue() ? (
            <StatusBadge status="YES" tone="INFO" />
          ) : (
            <StatusBadge status="NONE" tone="UNAVAILABLE" />
          )
      }),
      columnHelper.accessor((r) => r.phase4StatusLabel, {
        id: 'p4Status',
        header: 'Phase 4 (Gen)',
        cell: (info) => (
          <StatusBadge status={info.getValue()} tone={mapStatusTone(info.getValue())} />
        )
      }),
      columnHelper.accessor((r) => r.phase5StatusLabel, {
        id: 'p5Status',
        header: 'Phase 5 (Exec)',
        cell: (info) => (
          <StatusBadge status={info.getValue()} tone={mapStatusTone(info.getValue())} />
        )
      })
    ],
    []
  );

  const table = useReactTable({
    data: filtered,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    initialState: { pagination: { pageSize: 15 } }
  });

  if (loading) return <LoadingState label="Loading Golden Dataset v2..." />;
  if (loadError) return <ErrorState title="Artifact Load Error" reason={loadError} />;
  if (!snapshot || snapshot.goldenDataset.status !== 'loaded') {
    return (
      <UnavailableState
        title="Golden Dataset Unavailable"
        reason={
          snapshot?.goldenDataset.status === 'unavailable' ||
          snapshot?.goldenDataset.status === 'error'
            ? snapshot.goldenDataset.reason
            : 'Not loaded.'
        }
      />
    );
  }

  const totalCount = joined.length;
  const daxBearingCount = joined.filter((r) => Boolean(r.record.reference_dax)).length;
  const unsupportedCount = joined.filter(
    (r) => r.record.category === 'unsupported_or_ambiguous'
  ).length;
  const conversationalCount = joined.filter(
    (r) => r.record.category === 'conversational_context'
  ).length;
  const p4EvaluatedCount = joined.filter((r) => r.phase4 !== null).length;
  const p5AttemptedCount = joined.filter((r) => r.phase5 !== null).length;

  const clearFilters = () => {
    setSearch('');
    setCategory('ALL');
    setDifficulty('ALL');
    setPhase4Status('ALL');
    setPhase5Status('ALL');
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Golden Dataset v2 Explorer"
        description="Search, filter, and inspect all 95 evaluation cases alongside frozen Phase 4 generation and Phase 5 live execution traces."
        baseline="Golden Dataset v2 (Prompt v5)"
      />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-7">
        <KpiCard label="Total Cases" value={String(totalCount)} accentColor="cyan" />
        <KpiCard label="DAX-Bearing" value={String(daxBearingCount)} accentColor="blue" />
        <KpiCard label="Unsupported" value={String(unsupportedCount)} accentColor="amber" />
        <KpiCard label="Conversational" value={String(conversationalCount)} accentColor="slate" />
        <KpiCard label="With Ref DAX" value={String(daxBearingCount)} accentColor="violet" />
        <KpiCard label="Phase 4 Logged" value={String(p4EvaluatedCount)} accentColor="cyan" />
        <KpiCard label="Phase 5 Attempted" value={String(p5AttemptedCount)} accentColor="emerald" />
      </div>

      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex-1">
            <FilterBar
              searchValue={search}
              onSearchChange={setSearch}
              searchPlaceholder="Search by Test ID (e.g. GD022) or question text..."
              selects={[
                {
                  label: 'Category',
                  value: category,
                  onChange: setCategory,
                  options: [
                    { label: 'All', value: 'ALL' },
                    ...categories.map((c) => ({ label: c, value: c }))
                  ]
                },
                {
                  label: 'Difficulty',
                  value: difficulty,
                  onChange: setDifficulty,
                  options: [
                    { label: 'All', value: 'ALL' },
                    ...difficulties.map((d) => ({ label: d, value: d }))
                  ]
                },
                {
                  label: 'Phase 4',
                  value: phase4Status,
                  onChange: setPhase4Status,
                  options: [
                    { label: 'All', value: 'ALL' },
                    ...p4Statuses.map((s) => ({ label: s, value: s }))
                  ]
                },
                {
                  label: 'Phase 5',
                  value: phase5Status,
                  onChange: setPhase5Status,
                  options: [
                    { label: 'All', value: 'ALL' },
                    ...p5Statuses.map((s) => ({ label: s, value: s }))
                  ]
                }
              ]}
            />
          </div>
          <button
            type="button"
            onClick={clearFilters}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#263247] bg-[#111827] px-3 py-2 text-xs font-medium text-[#94A3B8] hover:border-cyan-500/40 hover:text-[#F1F5F9]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Clear Filters
          </button>
        </div>

        {filtered.length === 0 ? (
          <div className="rounded-lg border border-[#263247] bg-[#111827] p-8 text-center text-sm text-[#94A3B8]">
            No Golden Dataset cases match the active filters.
          </div>
        ) : (
          <div className="overflow-hidden rounded-lg border border-[#263247] bg-[#111827]">
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-[#263247] text-sm">
                <thead className="bg-[#172033]">
                  {table.getHeaderGroups().map((hg) => (
                    <tr key={hg.id}>
                      {hg.headers.map((header) => (
                        <th
                          key={header.id}
                          onClick={header.column.getToggleSortingHandler()}
                          className="cursor-pointer select-none px-4 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8] hover:text-[#F1F5F9]"
                        >
                          <div className="inline-flex items-center gap-1">
                            {flexRender(header.column.columnDef.header, header.getContext())}
                            <ArrowUpDown className="h-3 w-3 text-slate-500" />
                          </div>
                        </th>
                      ))}
                    </tr>
                  ))}
                </thead>
                <tbody className="divide-y divide-[#263247]/70">
                  {table.getRowModel().rows.map((row) => (
                    <tr
                      key={row.id}
                      onClick={() => navigate(`/golden-dataset/${row.original.record.id}`)}
                      className="cursor-pointer transition-colors hover:bg-[#172033]/70"
                    >
                      {row.getVisibleCells().map((cell) => (
                        <td key={cell.id} className="px-4 py-2.5 align-top">
                          {flexRender(cell.column.columnDef.cell, cell.getContext())}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex items-center justify-between border-t border-[#263247] bg-[#172033]/60 px-4 py-2.5 text-xs text-[#94A3B8]">
              <span>
                Showing {table.getRowModel().rows.length} of {filtered.length} matching cases (Page{' '}
                {table.getState().pagination.pageIndex + 1} of {table.getPageCount()})
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => table.previousPage()}
                  disabled={!table.getCanPreviousPage()}
                  className="rounded border border-[#263247] bg-[#111827] px-2.5 py-1 font-medium text-[#F1F5F9] disabled:opacity-40"
                >
                  Previous
                </button>
                <button
                  type="button"
                  onClick={() => table.nextPage()}
                  disabled={!table.getCanNextPage()}
                  className="rounded border border-[#263247] bg-[#111827] px-2.5 py-1 font-medium text-[#F1F5F9] disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
