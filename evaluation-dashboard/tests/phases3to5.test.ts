import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DaxCodeViewer } from '@/components/common/DaxCodeViewer';
import {
  normalizePhase4Batch,
  normalizePhase5Batch,
  parseGoldenDatasetJsonl
} from '@/services/dataLoader';
import {
  filterJoinedGoldenCases,
  joinGoldenDatasetWithEvaluations
} from '@/services/datasetJoiner';
import type { EvaluationSnapshot } from '@/services/evaluationApi';
import { calculatePhase4Metrics } from '@/services/metricCalculator';
import type {
  GeneralizationReadinessReport,
  Phase3DateIntelligenceReport,
  Phase3ModelDiscoveryReport,
  Phase3RelationshipGroundingReport
} from '@/types/phase3';

const EVAL_ROOT = path.resolve(__dirname, '../../evaluation');

function readEvalJson<T>(rel: string): T {
  return JSON.parse(fs.readFileSync(path.join(EVAL_ROOT, rel), 'utf8')) as T;
}

describe('Dashboard Phases 3, 4, and 5 Tests', () => {
  it('joins all 95 Golden Dataset cases with Phase 4 and Phase 5 outcomes and filters accurately', () => {
    const gdRaw = fs.readFileSync(
      path.join(EVAL_ROOT, 'golden_dataset/golden_dataset_v2.jsonl'),
      'utf8'
    );
    const gd = parseGoldenDatasetJsonl(gdRaw);
    expect(gd.status).toBe('loaded');
    if (gd.status !== 'loaded') return;

    const p4Specs = [
      { batchId: 'batch1', label: 'B1', sourceFile: 'phase4/batch1_generation_execution_results.json' },
      { batchId: 'batch2', label: 'B2', sourceFile: 'phase4/batch2_generation_execution_results.json' },
      { batchId: 'batch3', label: 'B3', sourceFile: 'phase4/batch3_generation_execution_results.json' },
      { batchId: 'gd057_canary', label: 'Canary', sourceFile: 'phase4/gd057_canary_results.json' },
      { batchId: 'batch3_completion', label: 'B3C', sourceFile: 'phase4/batch3_completion_results.json' },
      { batchId: 'batch4', label: 'B4', sourceFile: 'phase4/batch4_generation_execution_results.json' },
      { batchId: 'batch5', label: 'B5', sourceFile: 'phase4/batch5_generation_execution_results.json' }
    ];
    const phase4Batches = p4Specs.map((s) => normalizePhase4Batch(readEvalJson(s.sourceFile), s));
    const phase4CasesById = new Map();
    for (const b of phase4Batches) {
      if (b.status !== 'loaded') continue;
      for (const c of b.data.cases) {
        const prev = phase4CasesById.get(c.id);
        if (!prev || b.data.batchId === 'gd057_canary' || b.data.batchId === 'batch3_completion') {
          phase4CasesById.set(c.id, c);
        }
      }
    }

    const p5Batches = (
      [
        { batchId: 'pilot_1', label: 'P1', sourceFile: 'phase5/phase5_live_pilot_results.json' },
        { batchId: 'batch_2', label: 'B2', sourceFile: 'phase5/phase5_batch2_live_results.json' },
        { batchId: 'batch_3', label: 'B3', sourceFile: 'phase5/phase5_batch3_live_results.json' }
      ] as const
    ).map((s) => normalizePhase5Batch(readEvalJson(s.sourceFile), { ...s }));

    const mockSnapshot = {
      goldenDataset: gd,
      phase4Batches,
      phase4CasesById,
      phase5Batches: p5Batches
    } as unknown as EvaluationSnapshot;

    const joined = joinGoldenDatasetWithEvaluations(mockSnapshot);
    expect(joined.length).toBe(95);

    const gd057 = joined.find((j) => j.record.id === 'GD057');
    expect(gd057?.phase4StatusLabel).toBe('PASS');
    expect(gd057?.phase5StatusLabel).toBe('PASS');

    const gd010 = joined.find((j) => j.record.id === 'GD010');
    expect(gd010?.phase5StatusLabel).toBe('NEEDS_REVIEW');

    const onlyNeedsReview = filterJoinedGoldenCases(joined, { phase5Status: 'NEEDS_REVIEW' });
    expect(onlyNeedsReview.length).toBe(9);

    const searchGD022 = filterJoinedGoldenCases(joined, { search: 'GD022' });
    expect(searchGD022.length).toBe(1);
    expect(searchGD022[0].record.id).toBe('GD022');

    // Verify Phase 4 consolidated metrics & Batch 5 missing summary handling
    const p4Metrics = calculatePhase4Metrics(gd.data, phase4CasesById);
    expect(p4Metrics.daxGenerated).toBe(70);
    expect(p4Metrics.daxBearingTotal).toBe(78);
    expect(p4Metrics.intentGroundedAmongGenerated).toBe(64);
    expect(p4Metrics.preExecutionGateAllowed).toBe(64);
  });

  it('validates Phase 3 discovery and generalization artifacts', () => {
    const model = readEvalJson<Phase3ModelDiscoveryReport>(
      'reports/phase3_model_discovery_report.json'
    );
    expect(model.summary?.userTables).toBe(14);
    expect(model.summary?.explicitMeasuresCount).toBe(73);
    expect(model.summary?.userRelationships).toBe(4);
    expect(model.summary?.disconnectedUserTablesCount).toBe(8);

    const rel = readEvalJson<Phase3RelationshipGroundingReport>(
      'reports/phase3_relationship_grounding_report.json'
    );
    expect(rel.liveRelationshipInventory?.length).toBe(4);
    expect(rel.disconnectedUserTables?.length).toBe(8);

    const dt = readEvalJson<Phase3DateIntelligenceReport>(
      'reports/phase3_date_intelligence_report.json'
    );
    expect(dt.liveResults?.length).toBe(4);
    expect(dt.liveResults?.filter((r) => r.status === 'PASS').length).toBe(3);
    expect(dt.liveResults?.find((r) => r.id === 'DI_04')?.status).toBe('NOT_EVALUATED');

    const gen = readEvalJson<GeneralizationReadinessReport>(
      'generalization/generalization_readiness_findings.json'
    );
    expect(gen.overallVerdict).toBe('READY WITH LIMITATIONS');
    expect(gen.findings.length).toBe(10);
  });

  it('DaxCodeViewer renders explicit empty state when generated DAX is missing', () => {
    const html = renderToStaticMarkup(
      React.createElement(DaxCodeViewer, {
        title: 'Gemini v5 Generated DAX',
        code: null,
        emptyText: 'No DAX generated (do not substitute reference DAX).'
      })
    );
    expect(html).toContain('No DAX generated (do not substitute reference DAX).');
  });
});
