import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  normalizePhase4Batch,
  normalizePhase5Batch,
  parseGoldenDatasetJsonl
} from '@/services/dataLoader';
import { calculatePhase4Metrics, calculatePhase5Metrics } from '@/services/metricCalculator';
import { resolveSafeEvaluationPath } from '@/utils/artifactSecurity';

const EVAL_ROOT = path.resolve(__dirname, '../../evaluation');

describe('Evaluation Dashboard Phase 1 Data Layer', () => {
  it('parses actual Golden Dataset v2 (95 records) without mutation', () => {
    const raw = fs.readFileSync(
      path.join(EVAL_ROOT, 'golden_dataset/golden_dataset_v2.jsonl'),
      'utf8'
    );
    const res = parseGoldenDatasetJsonl(raw);
    expect(res.status).toBe('loaded');
    if (res.status === 'loaded') {
      expect(res.data.length).toBe(95);
    }
  });

  it('returns explicit unavailable and error states for empty/malformed artifacts', () => {
    const empty = parseGoldenDatasetJsonl('');
    expect(empty.status).toBe('unavailable');

    const malformed = parseGoldenDatasetJsonl('{bad json');
    expect(malformed.status).toBe('error');

    const badP5 = normalizePhase5Batch({ invalid: true }, {
      batchId: 'pilot_1',
      label: 'Pilot 1',
      sourceFile: 'bad.json'
    });
    expect(badP5.status).toBe('error');
  });

  it('computes exact Phase 4 v5 metrics dynamically from batch files', () => {
    const gdRaw = fs.readFileSync(
      path.join(EVAL_ROOT, 'golden_dataset/golden_dataset_v2.jsonl'),
      'utf8'
    );
    const gd = parseGoldenDatasetJsonl(gdRaw);
    expect(gd.status).toBe('loaded');
    if (gd.status !== 'loaded') return;

    const batchSpecs = [
      { batchId: 'batch1', label: 'B1', sourceFile: 'phase4/batch1_generation_execution_results.json' },
      { batchId: 'batch2', label: 'B2', sourceFile: 'phase4/batch2_generation_execution_results.json' },
      { batchId: 'batch3', label: 'B3', sourceFile: 'phase4/batch3_generation_execution_results.json' },
      { batchId: 'gd057_canary', label: 'Canary', sourceFile: 'phase4/gd057_canary_results.json' },
      { batchId: 'batch3_completion', label: 'B3C', sourceFile: 'phase4/batch3_completion_results.json' },
      { batchId: 'batch4', label: 'B4', sourceFile: 'phase4/batch4_generation_execution_results.json' },
      { batchId: 'batch5', label: 'B5', sourceFile: 'phase4/batch5_generation_execution_results.json' }
    ];

    const byId = new Map();
    for (const spec of batchSpecs) {
      const json = JSON.parse(fs.readFileSync(path.join(EVAL_ROOT, spec.sourceFile), 'utf8'));
      const norm = normalizePhase4Batch(json, spec);
      expect(norm.status).toBe('loaded');
      if (norm.status !== 'loaded') continue;
      for (const c of norm.data.cases) {
        const prev = byId.get(c.id);
        if (!prev || spec.batchId === 'gd057_canary' || spec.batchId === 'batch3_completion') {
          byId.set(c.id, c);
        }
      }
    }

    const metrics = calculatePhase4Metrics(gd.data, byId);
    expect(metrics.daxBearingTotal).toBe(78);
    expect(metrics.daxGenerated).toBe(70);
    expect(metrics.objectValidAmongGenerated).toBe(70);
    expect(metrics.intentGroundedAmongGenerated).toBe(64);
    expect(metrics.preExecutionGateAllowed).toBe(64);
    expect(metrics.structurallyCompatible).toBe(66);
    expect(metrics.refusalTotal).toBe(12);
    expect(metrics.refusalPassed).toBe(12);
  });

  it('computes exact Phase 5 metrics and keeps NEEDS_REVIEW separate from FAIL', () => {
    const specs: Array<{ batchId: 'pilot_1' | 'batch_2' | 'batch_3'; label: string; sourceFile: string }> = [
      { batchId: 'pilot_1', label: 'Pilot 1', sourceFile: 'phase5/phase5_live_pilot_results.json' },
      { batchId: 'batch_2', label: 'Batch 2', sourceFile: 'phase5/phase5_batch2_live_results.json' },
      { batchId: 'batch_3', label: 'Batch 3', sourceFile: 'phase5/phase5_batch3_live_results.json' }
    ];

    const batches = specs.map((s) => {
      const json = JSON.parse(fs.readFileSync(path.join(EVAL_ROOT, s.sourceFile), 'utf8'));
      const norm = normalizePhase5Batch(json, s);
      expect(norm.status).toBe('loaded');
      if (norm.status !== 'loaded') throw new Error('Expected loaded');
      return norm.data;
    });

    // Pilot 1 timing must be marked unavailable, never 0ms
    expect(batches[0].avgDurationMs).toBeNull();
    expect(batches[0].cases[0].timingSource).toBe('unavailable');

    const m = calculatePhase5Metrics(batches);
    expect(m.attempted).toBe(63);
    expect(m.completedComparisons).toBe(62);
    expect(m.pass).toBe(51);
    expect(m.fail).toBe(2);
    expect(m.needsReview).toBe(9);
    expect(m.inconclusive).toBe(1);
    expect(m.passRateOverCompletedPct).toBe(82.3);
    expect(m.geminiCalls).toBe(0);
    expect(m.automaticRetries).toBe(0);
  });

  it('deduplicates duplicate case IDs within and across Phase 5 batches', () => {
    const b1 = normalizePhase5Batch(
      {
        cases: [
          { id: 'GD004', executionStatus: 'SUCCESS', comparatorStatus: 'PASS' },
          { id: 'GD004', executionStatus: 'SUCCESS', comparatorStatus: 'PASS' }
        ]
      },
      { batchId: 'pilot_1', label: 'P1', sourceFile: 'p1.json' }
    );
    const b2 = normalizePhase5Batch(
      {
        cases: [
          { id: 'GD004', executionStatus: 'SUCCESS', comparatorStatus: 'PASS' },
          { id: 'GD016', executionStatus: 'SUCCESS', comparatorStatus: 'NEEDS_REVIEW' }
        ]
      },
      { batchId: 'batch_2', label: 'B2', sourceFile: 'b2.json' }
    );
    expect(b1.status).toBe('loaded');
    expect(b2.status).toBe('loaded');
    if (b1.status !== 'loaded' || b2.status !== 'loaded') return;

    expect(b1.data.cases.length).toBe(1);
    expect(b1.warnings.length).toBe(1);

    const m = calculatePhase5Metrics([b1.data, b2.data]);
    expect(m.attempted).toBe(2);
    expect(m.pass).toBe(1);
    expect(m.needsReview).toBe(1);
    expect(m.fail).toBe(0);
  });

  it('handles GD057 singular caseResult, missing summary objects, and unknown statuses', () => {
    const canary = normalizePhase4Batch(
      {
        model: 'gemini-3.5-flash-lite',
        promptVersion: 'v5',
        caseResult: { id: 'GD057', category: 'multi_dimensional_grouping', question: 'Q', daxGenerationSuccess: true }
      },
      { batchId: 'gd057_canary', label: 'Canary', sourceFile: 'canary.json' }
    );
    expect(canary.status).toBe('loaded');
    if (canary.status === 'loaded') {
      expect(canary.data.cases.length).toBe(1);
      expect(canary.data.cases[0].id).toBe('GD057');
    }

    const unknownStatus = normalizePhase5Batch(
      {
        cases: [{ id: 'GD999', executionStatus: 'SUCCESS', comparatorStatus: 'BOGUS_STATUS', wallClockMs: null }]
      },
      { batchId: 'batch_2', label: 'B2', sourceFile: 'b2.json' }
    );
    expect(unknownStatus.status).toBe('loaded');
    if (unknownStatus.status === 'loaded') {
      expect(unknownStatus.data.cases[0].comparatorStatus).toBe('INCONCLUSIVE');
      expect(unknownStatus.data.cases[0].timingSource).toBe('unavailable');
      expect(unknownStatus.warnings.some((w) => w.includes('BOGUS_STATUS'))).toBe(true);
    }
  });

  it('enforces artifact path security (traversal, encoded traversal, non-GET, directories, disallowed extensions)', () => {
    expect(resolveSafeEvaluationPath('/evaluation/golden_dataset/golden_dataset_v2.jsonl', 'GET', EVAL_ROOT).ok).toBe(true);
    expect(resolveSafeEvaluationPath('/evaluation/../package.json', 'GET', EVAL_ROOT).ok).toBe(false);
    expect(resolveSafeEvaluationPath('/evaluation/%2e%2e/package.json', 'GET', EVAL_ROOT).ok).toBe(false);
    expect(resolveSafeEvaluationPath('/evaluation/%ZZ', 'GET', EVAL_ROOT).ok).toBe(false);
    expect(resolveSafeEvaluationPath('/evaluation/phase5/phase5_runner.cjs', 'GET', EVAL_ROOT).ok).toBe(false);
    expect(resolveSafeEvaluationPath('/evaluation/phase5', 'GET', EVAL_ROOT).ok).toBe(false);
    expect(resolveSafeEvaluationPath('/evaluation/golden_dataset/golden_dataset_v2.jsonl', 'POST', EVAL_ROOT).ok).toBe(false);
  });
});
