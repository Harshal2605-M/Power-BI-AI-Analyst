import React from 'react';
import { Download } from 'lucide-react';
import { useEvaluationData } from '@/app/providers/EvaluationDataProvider';
import { PageHeader } from '@/components/common/PageHeader';
import { ErrorState, LoadingState, UnavailableState } from '@/components/common/StateBanner';
import { StatusBadge } from '@/components/common/StatusBadge';
import { SimpleDataTable, type TableColumn } from '@/components/tables/SimpleDataTable';
import type { ArtifactDescriptor } from '@/types/common';

export const Reports: React.FC = () => {
  const { loading, loadError, snapshot } = useEvaluationData();

  if (loading) return <LoadingState label="Loading evaluation report catalog..." />;
  if (loadError) return <ErrorState title="Artifact Load Error" reason={loadError} />;
  if (!snapshot) {
    return (
      <UnavailableState title="Report Catalog Unavailable" reason="Could not load snapshot." />
    );
  }

  const columns: Array<TableColumn<ArtifactDescriptor>> = [
    {
      key: 'label',
      header: 'Report / Artifact',
      render: (r) => (
        <div>
          <div className="font-medium text-[#F1F5F9]">{r.label}</div>
          {r.note && <div className="mt-0.5 text-xs text-[#94A3B8]">{r.note}</div>}
        </div>
      )
    },
    {
      key: 'phase',
      header: 'Phase',
      render: (r) => <span className="font-mono text-xs text-[#94A3B8]">{r.phase}</span>
    },
    {
      key: 'format',
      header: 'Format',
      render: (r) => (
        <span className="rounded border border-[#263247] bg-[#172033] px-2 py-0.5 font-mono text-xs text-cyan-300">
          {r.format}
        </span>
      )
    },
    {
      key: 'status',
      header: 'Availability',
      render: (r) => (
        <StatusBadge
          status={r.available ? 'AVAILABLE' : 'UNAVAILABLE'}
          tone={r.available ? 'PASS' : 'UNAVAILABLE'}
        />
      )
    },
    {
      key: 'action',
      header: 'Download',
      align: 'right',
      render: (r) =>
        r.available ? (
          <a
            href={r.path}
            download
            className="inline-flex items-center gap-1 rounded border border-[#263247] bg-[#172033] px-2.5 py-1 text-xs font-medium text-[#F1F5F9] transition-colors hover:border-cyan-500/40"
          >
            <Download className="h-3.5 w-3.5 text-cyan-400" />
            Download
          </a>
        ) : (
          <span className="text-xs italic text-slate-500">Not generated</span>
        )
    }
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Evaluation Reports & Artifacts"
        description="Read-only catalog of verified source artifacts and Markdown/JSONL reports. Missing consolidated files are explicitly labeled Unavailable rather than fabricated."
        baseline="Read-Only Source Artifacts"
      />

      <SimpleDataTable
        columns={columns}
        rows={snapshot.reportCatalog}
        rowKey={(r) => r.id}
      />
    </div>
  );
};
