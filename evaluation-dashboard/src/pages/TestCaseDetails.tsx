import React from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { useEvaluationData } from '@/app/providers/EvaluationDataProvider';
import { DaxCodeViewer } from '@/components/common/DaxCodeViewer';
import { PageHeader } from '@/components/common/PageHeader';
import { ErrorState, LoadingState, UnavailableState } from '@/components/common/StateBanner';
import { StatusBadge } from '@/components/common/StatusBadge';
import { joinGoldenDatasetWithEvaluations } from '@/services/datasetJoiner';

export const TestCaseDetails: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const { loading, loadError, snapshot } = useEvaluationData();

  if (loading) return <LoadingState label={`Loading test case ${id ?? ''}...`} />;
  if (loadError) return <ErrorState title="Artifact Load Error" reason={loadError} />;
  if (!snapshot) {
    return (
      <UnavailableState
        title="Evaluation Snapshot Unavailable"
        reason="Evaluation artifacts could not be loaded."
      />
    );
  }

  const joined = joinGoldenDatasetWithEvaluations(snapshot);
  const entry = joined.find((j) => j.record.id === id);

  if (!entry) {
    return (
      <div className="space-y-4">
        <Link
          to="/golden-dataset"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-cyan-400 hover:text-cyan-300"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Back to Golden Dataset
        </Link>
        <UnavailableState
          title={`Test Case Not Found: ${id ?? 'unknown'}`}
          reason="No matching record exists in golden_dataset_v2.jsonl."
        />
      </div>
    );
  }

  const { record, phase4, phase5 } = entry;

  return (
    <div className="space-y-6">
      <Link
        to="/golden-dataset"
        className="inline-flex items-center gap-1.5 text-xs font-medium text-cyan-400 hover:text-cyan-300"
      >
        <ArrowLeft className="h-3.5 w-3.5" /> Back to Golden Dataset Explorer
      </Link>

      <PageHeader
        title={`${record.id}: ${record.question}`}
        description={`Category: ${record.category} • Difficulty: ${record.difficulty}`}
        baseline="Golden Dataset v2 / Prompt v5"
        actions={
          <div className="flex items-center gap-2">
            <StatusBadge status={`P4: ${entry.phase4StatusLabel}`} tone="INFO" />
            <StatusBadge
              status={`P5: ${entry.phase5StatusLabel}`}
              tone={
                entry.phase5StatusLabel === 'PASS' ||
                entry.phase5StatusLabel === 'FAIL' ||
                entry.phase5StatusLabel === 'NEEDS_REVIEW' ||
                entry.phase5StatusLabel === 'INCONCLUSIVE'
                  ? entry.phase5StatusLabel
                  : 'UNAVAILABLE'
              }
            />
          </div>
        }
      />

      {/* Section 1 */}
      <section className="rounded-lg border border-[#263247] bg-[#111827] p-5">
        <h2 className="text-xs font-semibold uppercase tracking-widest text-[#94A3B8]">
          1. Test Definition
        </h2>
        <dl className="mt-3 grid grid-cols-1 gap-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <dt className="text-xs text-[#94A3B8]">Test ID</dt>
            <dd className="mt-0.5 font-mono font-semibold text-cyan-300">{record.id}</dd>
          </div>
          <div>
            <dt className="text-xs text-[#94A3B8]">Category / Difficulty</dt>
            <dd className="mt-0.5 text-[#F1F5F9]">
              {record.category} ({record.difficulty})
            </dd>
          </div>
          <div>
            <dt className="text-xs text-[#94A3B8]">Target Model</dt>
            <dd className="mt-0.5 text-[#F1F5F9]">{record.target_model || 'Unavailable'}</dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-xs text-[#94A3B8]">Expected Intent</dt>
            <dd className="mt-0.5 text-[#F1F5F9]">{record.expected_intent || 'Unavailable'}</dd>
          </div>
          <div>
            <dt className="text-xs text-[#94A3B8]">Eligible for Initial Score</dt>
            <dd className="mt-0.5 text-[#F1F5F9]">
              {record.eligible_for_initial_score ? 'Yes' : 'No'}
            </dd>
          </div>
          {record.notes && (
            <div className="sm:col-span-3">
              <dt className="text-xs text-[#94A3B8]">Notes</dt>
              <dd className="mt-0.5 text-[#94A3B8]">{record.notes}</dd>
            </div>
          )}
        </dl>
      </section>

      {/* Section 2 */}
      <section className="rounded-lg border border-[#263247] bg-[#111827] p-5">
        <h2 className="text-xs font-semibold uppercase tracking-widest text-[#94A3B8]">
          2. Schema Requirements
        </h2>
        <div className="mt-3 flex flex-wrap gap-2">
          {record.required_schema.length > 0 ? (
            record.required_schema.map((s) => (
              <span
                key={s}
                className="rounded border border-[#263247] bg-[#172033] px-2.5 py-1 font-mono text-xs text-[#F1F5F9]"
              >
                {s}
              </span>
            ))
          ) : (
            <span className="text-xs text-[#94A3B8]">
              No required schema objects specified (unsupported/ambiguous or conversational case).
            </span>
          )}
        </div>
      </section>

      {/* Section 3 */}
      <section className="space-y-3 rounded-lg border border-[#263247] bg-[#111827] p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xs font-semibold uppercase tracking-widest text-[#94A3B8]">
            3. Expected Behavior (Human-Authored Reference, Not Gemini Output)
          </h2>
          <span className="font-mono text-xs text-[#94A3B8]">
            Validation: <code className="text-cyan-300">{record.validation?.type}</code>
          </span>
        </div>
        <DaxCodeViewer
          title="Reference DAX (Human Benchmark Query)"
          code={record.reference_dax}
          emptyText="No Reference DAX (non-DAX behavioral or conversational test case)."
        />
        <div>
          <div className="mb-1 text-xs text-[#94A3B8]">
            Expected Result (Ground Truth from {record.ground_truth_source})
          </div>
          <pre className="overflow-x-auto rounded-md border border-[#263247] bg-[#080B14] p-3 font-mono text-xs text-[#F1F5F9]">
            {JSON.stringify(record.expected_result, null, 2)}
          </pre>
        </div>
      </section>

      {/* Section 4 */}
      <section className="space-y-3 rounded-lg border border-[#263247] bg-[#111827] p-5">
        <h2 className="text-xs font-semibold uppercase tracking-widest text-[#94A3B8]">
          4. Phase 4 — Gemini DAX Generation Trace (Generation-Only)
        </h2>
        {!phase4 ? (
          <UnavailableState
            title="No Phase 4 Generation Record"
            reason={
              record.category === 'conversational_context'
                ? 'Excluded conversational-context case.'
                : 'Handled via deterministic pre-LLM refusal or not dispatched to Gemini.'
            }
          />
        ) : (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-5">
              <div className="rounded border border-[#263247] bg-[#172033]/70 p-2.5">
                <div className="text-[#94A3B8]">Generation Status</div>
                <div className="mt-1 font-mono font-semibold text-[#F1F5F9]">{phase4.status}</div>
              </div>
              <div className="rounded border border-[#263247] bg-[#172033]/70 p-2.5">
                <div className="text-[#94A3B8]">Object Validity</div>
                <div className="mt-1 font-mono font-semibold text-[#F1F5F9]">
                  {phase4.objectValidity === null ? 'N/A' : String(phase4.objectValidity)}
                </div>
              </div>
              <div className="rounded border border-[#263247] bg-[#172033]/70 p-2.5">
                <div className="text-[#94A3B8]">Intent Grounding</div>
                <div className="mt-1 font-mono font-semibold text-[#F1F5F9]">
                  {phase4.intentToSchemaGrounding ?? 'N/A'}
                </div>
              </div>
              <div className="rounded border border-[#263247] bg-[#172033]/70 p-2.5">
                <div className="text-[#94A3B8]">Gate Decision</div>
                <div className="mt-1 font-mono font-semibold text-[#F1F5F9]">
                  {phase4.preExecutionGate
                    ? phase4.preExecutionGate.allowed
                      ? 'ALLOWED'
                      : 'BLOCKED'
                    : 'N/A'}
                </div>
              </div>
              <div className="rounded border border-[#263247] bg-[#172033]/70 p-2.5">
                <div className="text-[#94A3B8]">Structural Match</div>
                <div className="mt-1 font-mono font-semibold text-[#F1F5F9]">
                  {phase4.referenceDaxComparison?.matchType ?? 'N/A'}
                </div>
              </div>
            </div>
            {(phase4.blockingReason || phase4.failureCategory) && (
              <div className="rounded border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
                <strong>Failure / Block Detail:</strong>{' '}
                {phase4.blockingReason || phase4.failureCategory}
              </div>
            )}
            <DaxCodeViewer
              title="Gemini v5 Generated DAX"
              code={phase4.generatedDax}
              emptyText="No DAX generated by Gemini (refusal, clarification, or provider error)."
            />
          </div>
        )}
      </section>

      {/* Section 5 */}
      <section className="space-y-3 rounded-lg border border-[#263247] bg-[#111827] p-5">
        <h2 className="text-xs font-semibold uppercase tracking-widest text-[#94A3B8]">
          5. Phase 5 — Live Power BI Execution Trace
        </h2>
        {!phase5 ? (
          <UnavailableState
            title="Not Executed in Phase 5 Live Batches"
            reason="This case was blocked by the pre-execution gate, lacked generated DAX, or was excluded from live execution."
          />
        ) : (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
              <div className="rounded border border-[#263247] bg-[#172033]/70 p-2.5">
                <div className="text-[#94A3B8]">Batch</div>
                <div className="mt-1 font-mono font-semibold text-[#F1F5F9]">{phase5.batchId}</div>
              </div>
              <div className="rounded border border-[#263247] bg-[#172033]/70 p-2.5">
                <div className="text-[#94A3B8]">Execution Status</div>
                <div className="mt-1 font-mono font-semibold text-[#F1F5F9]">
                  {phase5.executionStatus}
                </div>
              </div>
              <div className="rounded border border-[#263247] bg-[#172033]/70 p-2.5">
                <div className="text-[#94A3B8]">Comparator Status</div>
                <div className="mt-1">
                  <StatusBadge status={phase5.comparatorStatus} />
                </div>
              </div>
              <div className="rounded border border-[#263247] bg-[#172033]/70 p-2.5">
                <div className="text-[#94A3B8]">Wall-Clock Duration</div>
                <div className="mt-1 font-mono font-semibold text-[#F1F5F9]">
                  {phase5.wallClockMs !== null
                    ? `${phase5.wallClockMs} ms`
                    : phase5.timingUnavailableReason ?? 'Unavailable'}
                </div>
              </div>
            </div>
            <DaxCodeViewer
              title="Frozen v5 DAX Executed Against Power BI Desktop"
              code={phase5.frozenDax}
            />
            {phase5.error && (
              <div className="rounded border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-200">
                <strong>Execution Error:</strong> {phase5.error}
              </div>
            )}
            {phase5.comparisonDetails?.reason && (
              <div className="rounded border border-[#263247] bg-[#172033]/70 p-3 text-xs text-[#94A3B8]">
                <strong className="text-[#F1F5F9]">Comparator Reason:</strong>{' '}
                {phase5.comparisonDetails.reason}
              </div>
            )}
            {phase5.ignoredExtraColumns.length > 0 && (
              <div className="rounded border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
                <strong>Ignored / Unmapped Output Columns:</strong>{' '}
                {phase5.ignoredExtraColumns.join(', ')}
              </div>
            )}
            <div>
              <div className="mb-1 text-xs text-[#94A3B8]">Actual Power BI Result</div>
              <pre className="overflow-x-auto rounded-md border border-[#263247] bg-[#080B14] p-3 font-mono text-xs text-[#F1F5F9]">
                {JSON.stringify(phase5.actualRows, null, 2)}
              </pre>
            </div>
          </div>
        )}
      </section>

      {/* Section 6 */}
      <section className="rounded-lg border border-[#263247] bg-[#111827] p-5">
        <h2 className="text-xs font-semibold uppercase tracking-widest text-[#94A3B8]">
          6. Provenance &amp; Verification Metadata
        </h2>
        <dl className="mt-3 grid grid-cols-1 gap-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <dt className="text-[#94A3B8]">Ground-Truth Source</dt>
            <dd className="mt-0.5 font-medium text-[#F1F5F9]">
              {record.ground_truth_source || 'Unavailable'}
            </dd>
          </div>
          <div>
            <dt className="text-[#94A3B8]">Dataset Verification Status</dt>
            <dd className="mt-0.5 font-mono text-[#F1F5F9]">
              {record.verification_status || 'Unavailable'}
            </dd>
          </div>
          <div>
            <dt className="text-[#94A3B8]">Phase 4 Artifact</dt>
            <dd className="mt-0.5 font-mono text-[#94A3B8]">
              {phase4?.sourceBatchFile ?? 'N/A'}
            </dd>
          </div>
          <div>
            <dt className="text-[#94A3B8]">Phase 5 Provenance</dt>
            <dd className="mt-0.5 font-mono text-[#F1F5F9]">
              {phase5?.expectedResultProvenance ?? 'Not executed in Phase 5'}
            </dd>
          </div>
        </dl>
      </section>
    </div>
  );
};
