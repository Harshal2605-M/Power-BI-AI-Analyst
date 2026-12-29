import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, CheckCircle2, Info, ShieldAlert } from 'lucide-react';
import { useEvaluationData } from '@/app/providers/EvaluationDataProvider';
import {
  Phase5BatchComparisonChart,
  Phase5StatusDistributionChart
} from '@/components/charts/Phase5Charts';
import { ErrorState, LoadingState, UnavailableState } from '@/components/common/StateBanner';
import { StatusBadge } from '@/components/common/StatusBadge';
import { KpiCard } from '@/components/metrics/KpiCard';
import { SimpleDataTable, type TableColumn } from '@/components/tables/SimpleDataTable';
import {
  calculatePhase4Metrics,
  calculatePhase5Metrics,
  formatRatioPct
} from '@/services/metricCalculator';
import type { Phase5BatchReport } from '@/types/phase5';

const PIPELINE_NODES = [
  { label: 'Golden Dataset', sub: '95 cases', to: '/golden-dataset' },
  { label: 'Semantic Discovery', sub: 'Phase 3', to: '/phase-3' },
  { label: 'DAX Generation', sub: 'Phase 4 (v5)', to: '/phase-4' },
  { label: 'Validation', sub: 'Pre-Exec Gate', to: '/methodology' },
  { label: 'Live Execution', sub: 'Phase 5 MCP', to: '/phase-5' },
  { label: 'Semantic Comparison', sub: '82.3% Pass', to: '/ambiguity-analysis' }
];

function pct(num: number, den: number): number | null {
  return den > 0 ? Number(((num / den) * 100).toFixed(1)) : null;
}

export const Overview: React.FC = () => {
  const { loading, loadError, snapshot } = useEvaluationData();

  if (loading) return <LoadingState label="Loading Golden Dataset and Phase 3–5 artifacts..." />;
  if (loadError) return <ErrorState title="Failed to Load Evaluation Snapshot" reason={loadError} />;
  if (!snapshot) {
    return (
      <UnavailableState
        title="Evaluation Snapshot Unavailable"
        reason="No evaluation artifacts were loaded."
      />
    );
  }

  const gdLoaded = snapshot.goldenDataset.status === 'loaded' ? snapshot.goldenDataset.data : null;
  const p4Metrics = gdLoaded
    ? calculatePhase4Metrics(gdLoaded, snapshot.phase4CasesById)
    : null;

  const loadedP5Batches = snapshot.phase5Batches
    .filter((b): b is Extract<typeof b, { status: 'loaded' }> => b.status === 'loaded')
    .map((b) => b.data);
  const p5Metrics = loadedP5Batches.length > 0 ? calculatePhase5Metrics(loadedP5Batches) : null;

  const batchColumns: Array<TableColumn<Phase5BatchReport>> = [
    {
      key: 'label',
      header: 'Batch',
      render: (b) => <span className="font-medium text-[#F1F5F9]">{b.label}</span>
    },
    { key: 'attempted', header: 'Attempted', align: 'right', render: (b) => b.attempted },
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
    {
      key: 'avgDuration',
      header: 'Avg Wall-Clock',
      align: 'right',
      render: (b) =>
        b.avgDurationMs !== null ? (
          <span className="font-mono text-xs text-[#F1F5F9]">{b.avgDurationMs} ms</span>
        ) : (
          <span className="font-mono text-xs text-[#94A3B8]">Unavailable (0ms defect)</span>
        )
    }
  ];

  return (
    <div className="space-y-7">
      {/* A. Hero Section */}
      <section className="bg-ai-grid relative overflow-hidden rounded-lg border border-[#263247] bg-[#0C1120] p-6">
        <div className="flex flex-wrap items-start justify-between gap-6">
          <div className="max-w-2xl">
            <div className="text-[11px] font-semibold uppercase tracking-widest text-cyan-400">
              LLM Evaluation &amp; Semantic Reliability Platform
            </div>
            <h1 className="mt-1.5 text-2xl font-semibold tracking-tight text-[#F1F5F9]">
              Power BI MCP AI Analyst
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-[#94A3B8]">
              Benchmarking natural-language-to-DAX generation, semantic grounding and live Power BI
              execution.
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <Link
                to="/golden-dataset"
                className="inline-flex items-center gap-1.5 rounded-md border border-[#263247] bg-[#172033] px-3 py-1.5 text-xs font-medium text-[#F1F5F9] transition-colors hover:border-cyan-500/40"
              >
                Explore Dataset <ArrowRight className="h-3.5 w-3.5 text-cyan-400" />
              </Link>
              <Link
                to="/phase-5"
                className="inline-flex items-center gap-1.5 rounded-md border border-cyan-500/40 bg-cyan-500/15 px-3 py-1.5 text-xs font-medium text-cyan-200 transition-colors hover:bg-cyan-500/25"
              >
                Live Execution Trace <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-2">
            {[
              { k: 'MODEL', v: p4Metrics?.model ?? 'gemini-3.5-flash-lite' },
              { k: 'PROMPT', v: 'v5 – Frozen' },
              { k: 'DATASET', v: 'Golden Dataset v2' },
              { k: 'EVALUATION', v: 'Phase 3–5' }
            ].map((meta) => (
              <div
                key={meta.k}
                className="rounded-md border border-[#263247] bg-[#111827]/90 px-3 py-2"
              >
                <div className="text-[10px] font-semibold uppercase tracking-widest text-slate-500">
                  {meta.k}
                </div>
                <div className="mt-0.5 font-mono text-xs font-medium text-[#F1F5F9]">
                  {meta.v}
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* B. Golden Dataset Summary */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-semibold uppercase tracking-widest text-[#94A3B8]">
            Golden Dataset v2 Coverage
          </h2>
          <Link to="/golden-dataset" className="text-xs font-medium text-cyan-400 hover:text-cyan-300">
            Browse 95 cases →
          </Link>
        </div>
        {snapshot.goldenDataset.status !== 'loaded' || !p4Metrics ? (
          <UnavailableState
            title="Golden Dataset Unavailable"
            reason={
              snapshot.goldenDataset.status !== 'loaded'
                ? snapshot.goldenDataset.reason
                : 'Metrics unavailable.'
            }
          />
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <KpiCard
              label="Total test cases"
              value={String(gdLoaded!.length)}
              denominator="golden_dataset_v2.jsonl"
              accentColor="cyan"
            />
            <KpiCard
              label="DAX-bearing"
              value={String(p4Metrics.daxBearingTotal)}
              denominator={`${p4Metrics.daxBearingTotal}/${gdLoaded!.length} with reference DAX`}
              accentColor="blue"
            />
            <KpiCard
              label="Unsupported / ambiguous"
              value={String(p4Metrics.refusalTotal)}
              denominator={`${p4Metrics.refusalTotal}/${gdLoaded!.length} refusal specs`}
              accentColor="amber"
            />
            <KpiCard
              label="Conversational context"
              value={String(p4Metrics.conversationalExcluded)}
              denominator="Deferred (multi-turn)"
              badge={{ text: 'EXCLUDED', tone: 'INCONCLUSIVE' }}
              accentColor="slate"
            />
          </div>
        )}
      </section>

      {/* C. Phase 4 Generation Metrics */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-xs font-semibold uppercase tracking-widest text-[#94A3B8]">
              Phase 4 — DAX Generation Metrics (Generation-Only, Frozen v5)
            </h2>
          </div>
          <Link to="/phase-4" className="text-xs font-medium text-cyan-400 hover:text-cyan-300">
            Batch 1–5 breakdown →
          </Link>
        </div>
        {!p4Metrics ? (
          <UnavailableState
            title="Phase 4 Metrics Unavailable"
            reason="Phase 4 artifacts could not be loaded."
          />
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <KpiCard
              label="Generation success"
              value={formatRatioPct(p4Metrics.daxGenerated, p4Metrics.daxBearingTotal)}
              denominator={`${p4Metrics.daxGenerated} generated / ${p4Metrics.daxBearingTotal} DAX-bearing`}
              progressPct={pct(p4Metrics.daxGenerated, p4Metrics.daxBearingTotal)}
              accentColor="cyan"
            />
            <KpiCard
              label="Object validity"
              value={formatRatioPct(p4Metrics.objectValidAmongGenerated, p4Metrics.daxGenerated)}
              denominator={`${p4Metrics.objectValidAmongGenerated} valid / ${p4Metrics.daxGenerated} generated`}
              progressPct={pct(p4Metrics.objectValidAmongGenerated, p4Metrics.daxGenerated)}
              accentColor="emerald"
            />
            <KpiCard
              label="Intent grounding"
              value={formatRatioPct(p4Metrics.intentGroundedAmongGenerated, p4Metrics.daxGenerated)}
              denominator={`${p4Metrics.intentGroundedAmongGenerated} grounded / ${p4Metrics.daxGenerated} generated`}
              progressPct={pct(p4Metrics.intentGroundedAmongGenerated, p4Metrics.daxGenerated)}
              accentColor="blue"
            />
            <KpiCard
              label="Gate acceptance"
              value={formatRatioPct(p4Metrics.preExecutionGateAllowed, p4Metrics.daxBearingTotal)}
              denominator={`${p4Metrics.preExecutionGateAllowed} allowed / ${p4Metrics.daxBearingTotal} DAX-bearing`}
              progressPct={pct(p4Metrics.preExecutionGateAllowed, p4Metrics.daxBearingTotal)}
              accentColor="violet"
            />
            <KpiCard
              label="Structural compatibility"
              value={formatRatioPct(p4Metrics.structurallyCompatible, p4Metrics.daxBearingTotal)}
              denominator={`${p4Metrics.structurallyCompatible} compatible / ${p4Metrics.daxBearingTotal} DAX-bearing`}
              progressPct={pct(p4Metrics.structurallyCompatible, p4Metrics.daxBearingTotal)}
              accentColor="cyan"
            />
            <KpiCard
              label="Refusal checks"
              value={formatRatioPct(p4Metrics.refusalPassed, p4Metrics.refusalTotal)}
              denominator={`${p4Metrics.refusalPassed} refused / ${p4Metrics.refusalTotal} unsupported`}
              progressPct={pct(p4Metrics.refusalPassed, p4Metrics.refusalTotal)}
              accentColor="emerald"
            />
          </div>
        )}
      </section>

      {/* D. Phase 5 Live Execution Results */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-semibold uppercase tracking-widest text-[#94A3B8]">
            Phase 5 — Live Semantic Execution Results (Power BI Desktop MCP)
          </h2>
          <Link to="/phase-5" className="text-xs font-medium text-cyan-400 hover:text-cyan-300">
            Execution telemetry →
          </Link>
        </div>

        {!p5Metrics ? (
          <UnavailableState
            title="Phase 5 Metrics Unavailable"
            reason="Phase 5 execution artifacts failed to load."
          />
        ) : (
          <>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <KpiCard
                label="Comparison pass rate"
                value={formatRatioPct(p5Metrics.pass, p5Metrics.completedComparisons)}
                denominator={`${p5Metrics.pass} PASS / ${p5Metrics.completedComparisons} completed comparisons`}
                badge={{ text: 'PASS', tone: 'PASS' }}
                progressPct={p5Metrics.passRateOverCompletedPct}
                accentColor="emerald"
              />
              <KpiCard
                label="Human review required"
                value={formatRatioPct(p5Metrics.needsReview, p5Metrics.attempted)}
                denominator={`${p5Metrics.needsReview} NEEDS_REVIEW / ${p5Metrics.attempted} attempted`}
                badge={{ text: 'NEEDS_REVIEW', tone: 'NEEDS_REVIEW' }}
                note="Separate from FAIL; unresolved aliases."
                accentColor="amber"
              />
              <KpiCard
                label="Confirmed failure rate"
                value={formatRatioPct(p5Metrics.fail, p5Metrics.completedComparisons)}
                denominator={`${p5Metrics.fail} FAIL / ${p5Metrics.completedComparisons} completed`}
                badge={{ text: 'FAIL', tone: 'FAIL' }}
                accentColor="red"
              />
              <KpiCard
                label="Inconclusive / runtime error"
                value={`${p5Metrics.inconclusive} / ${p5Metrics.attempted}`}
                denominator={`${p5Metrics.mcpErrors} MCP error • ${p5Metrics.geminiCalls} Gemini calls`}
                badge={{ text: 'INCONCLUSIVE', tone: 'INCONCLUSIVE' }}
                accentColor="slate"
              />
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="rounded-lg border border-[#263247] bg-[#111827] p-4">
                <h3 className="text-sm font-medium text-[#F1F5F9]">
                  Status Distribution ({p5Metrics.attempted} Attempted)
                </h3>
                <p className="mb-2 text-xs text-[#94A3B8]">
                  PASS, NEEDS_REVIEW, FAIL, and INCONCLUSIVE tracked independently.
                </p>
                <Phase5StatusDistributionChart metrics={p5Metrics} />
              </div>

              <div className="rounded-lg border border-[#263247] bg-[#111827] p-4">
                <h3 className="text-sm font-medium text-[#F1F5F9]">
                  Batch-Level Execution Comparison
                </h3>
                <p className="mb-2 text-xs text-[#94A3B8]">
                  Pilot 1 (10), Batch 2 (30), and Batch 3 (23) outcomes.
                </p>
                <Phase5BatchComparisonChart batches={loadedP5Batches} />
              </div>
            </div>

            <SimpleDataTable
              columns={batchColumns}
              rows={loadedP5Batches}
              rowKey={(b) => b.batchId}
            />
          </>
        )}
      </section>

      {/* E. Visual Evaluation Pipeline */}
      <section className="rounded-lg border border-[#263247] bg-[#111827] p-5">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-xs font-semibold uppercase tracking-widest text-[#94A3B8]">
            Evaluation Pipeline Architecture
          </h2>
          <Link to="/methodology" className="text-xs font-medium text-cyan-400 hover:text-cyan-300">
            Pipeline details →
          </Link>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {PIPELINE_NODES.map((node, idx) => (
            <Link
              key={node.label}
              to={node.to}
              className="group relative flex flex-col justify-between rounded-md border border-[#263247] bg-[#172033]/70 p-3 transition-colors hover:border-cyan-500/40"
            >
              <div className="flex items-center justify-between text-[10px] font-mono text-cyan-400">
                <span>0{idx + 1}</span>
                {idx < PIPELINE_NODES.length - 1 && (
                  <ArrowRight className="h-3 w-3 text-slate-500 group-hover:text-cyan-400" />
                )}
              </div>
              <div className="mt-2 text-xs font-semibold text-[#F1F5F9]">{node.label}</div>
              <div className="mt-0.5 font-mono text-[11px] text-[#94A3B8]">{node.sub}</div>
            </Link>
          ))}
        </div>
      </section>

      {/* Methodology & Known Limitations */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-lg border border-[#263247] bg-[#111827] p-5">
          <div className="flex items-center gap-2 text-sm font-medium text-[#F1F5F9]">
            <CheckCircle2 className="h-4 w-4 text-emerald-400" />
            <span>Verification Guarantees</span>
          </div>
          <ul className="mt-3 space-y-2 text-xs text-[#94A3B8]">
            <li>
              • Phase 4 and Phase 5 metrics are never combined into a single synthetic score.
            </li>
            <li>
              • Phase 5 executed frozen v5 DAX directly via Power BI MCP (0 Gemini calls, 0
              auto-retries).
            </li>
            <li>
              • Multi-column alias ambiguities remain <code className="text-amber-300">NEEDS_REVIEW</code> rather than positional guesses.
            </li>
          </ul>
        </div>

        <div className="rounded-lg border border-[#263247] bg-[#111827] p-5">
          <div className="flex items-center gap-2 text-sm font-medium text-[#F1F5F9]">
            <ShieldAlert className="h-4 w-4 text-amber-400" />
            <span>Recorded Limitations</span>
          </div>
          <ul className="mt-3 space-y-2 text-xs text-[#94A3B8]">
            <li className="flex items-start gap-2">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500" />
              <span>Pilot 1 timing recorded 0ms due to early instrumentation (unrecoverable).</span>
            </li>
            <li className="flex items-start gap-2">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500" />
              <span>
                Generalization audit verdict is <em className="text-slate-200">READY WITH LIMITATIONS</em>; 5 conversational cases excluded.
              </span>
            </li>
          </ul>
        </div>
      </section>
    </div>
  );
};
