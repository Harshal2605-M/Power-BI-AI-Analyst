import React from 'react';
import { useEvaluationData } from '@/app/providers/EvaluationDataProvider';
import { ErrorState, LoadingState, UnavailableState } from './StateBanner';

export const PhasePlaceholder: React.FC<{
  title: string;
  description: string;
}> = ({ title, description }) => {
  const { loading, loadError, snapshot } = useEvaluationData();

  if (loading) return <LoadingState />;
  if (loadError) return <ErrorState title="Artifact Load Error" reason={loadError} />;
  if (!snapshot) {
    return (
      <UnavailableState
        title="No Evaluation Snapshot"
        reason="Evaluation artifacts have not been loaded."
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-slate-200 bg-white p-6">
        <h1 className="text-xl font-semibold text-slate-900">{title}</h1>
        <p className="mt-1 text-sm text-slate-600">{description}</p>
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3 text-xs">
          <div className="rounded border border-slate-200 bg-slate-50 p-3">
            <div className="font-medium text-slate-700">Golden Dataset v2</div>
            <div className="mt-1 text-slate-600">
              {snapshot.goldenDataset.status === 'loaded'
                ? `Loaded (${snapshot.goldenDataset.data.length} records)`
                : snapshot.goldenDataset.reason}
            </div>
          </div>
          <div className="rounded border border-slate-200 bg-slate-50 p-3">
            <div className="font-medium text-slate-700">Phase 4 Batches</div>
            <div className="mt-1 text-slate-600">
              {snapshot.phase4Batches.filter((b) => b.status === 'loaded').length}/
              {snapshot.phase4Batches.length} artifacts loaded
            </div>
          </div>
          <div className="rounded border border-slate-200 bg-slate-50 p-3">
            <div className="font-medium text-slate-700">Phase 5 Batches</div>
            <div className="mt-1 text-slate-600">
              {snapshot.phase5Batches.filter((b) => b.status === 'loaded').length}/
              {snapshot.phase5Batches.length} artifacts loaded
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
