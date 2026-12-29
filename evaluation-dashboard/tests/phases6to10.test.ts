import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Methodology } from '@/pages/Methodology';
import { normalizePhase5Batch } from '@/services/dataLoader';
import { REPORT_CATALOG } from '@/services/evaluationApi';
import { calculatePhase5Metrics } from '@/services/metricCalculator';

const EVAL_ROOT = path.resolve(__dirname, '../../evaluation');

describe('Dashboard Phases 6–10 Verification', () => {
  it('verifies exact 9 NEEDS_REVIEW cases and consolidated Phase 5 metrics', () => {
    const specs = [
      { batchId: 'pilot_1', label: 'Pilot 1', sourceFile: 'phase5/phase5_live_pilot_results.json' },
      { batchId: 'batch_2', label: 'Batch 2', sourceFile: 'phase5/phase5_batch2_live_results.json' },
      { batchId: 'batch_3', label: 'Batch 3', sourceFile: 'phase5/phase5_batch3_live_results.json' }
    ] as const;

    const batches = specs.map((s) => {
      const json = JSON.parse(fs.readFileSync(path.join(EVAL_ROOT, s.sourceFile), 'utf8'));
      const res = normalizePhase5Batch(json, { ...s });
      expect(res.status).toBe('loaded');
      if (res.status !== 'loaded') throw new Error('Expected loaded');
      return res.data;
    });

    const metrics = calculatePhase5Metrics(batches);
    expect(metrics.attempted).toBe(63);
    expect(metrics.pass).toBe(51);
    expect(metrics.fail).toBe(2);
    expect(metrics.needsReview).toBe(9);
    expect(metrics.inconclusive).toBe(1);
    expect(metrics.completedComparisons).toBe(62);
    expect(metrics.passRateOverCompletedPct).toBe(82.3);

    const needsReviewIds = batches
      .flatMap((b) => b.cases)
      .filter((c) => c.comparatorStatus === 'NEEDS_REVIEW')
      .map((c) => c.id)
      .sort();

    expect(needsReviewIds).toEqual([
      'GD010',
      'GD013',
      'GD028',
      'GD048',
      'GD049',
      'GD050',
      'GD051',
      'GD055',
      'GD058'
    ]);
  });

  it('verifies every available entry in REPORT_CATALOG exists on disk and consolidated reports remain marked unavailable', () => {
    for (const item of REPORT_CATALOG) {
      const rel = item.path.replace(/^\/evaluation\//, '');
      const full = path.join(EVAL_ROOT, rel);
      if (item.available) {
        expect(fs.existsSync(full), `Missing catalog artifact: ${rel}`).toBe(true);
      } else {
        expect(fs.existsSync(full)).toBe(false);
      }
    }
  });

  it('renders Methodology page pipeline stages cleanly', () => {
    const html = renderToStaticMarkup(React.createElement(Methodology));
    expect(html).toContain('8-Stage Evaluation Pipeline');
    expect(html).toContain('BLANK vs. Zero');
  });
});
