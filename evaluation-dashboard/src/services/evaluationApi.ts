import type { ArtifactDescriptor, ArtifactLoadResult } from '@/types/common';
import type { GoldenDatasetRecord, SourceValidationSummary } from '@/types/goldenDataset';
import type {
  Gd001MultiTableIntegrationReport,
  GeneralizationReadinessReport,
  Phase3DateIntelligenceReport,
  Phase3DiscoverySupplement,
  Phase3IntegratedDiscoveryReport,
  Phase3MeasureDiscoveryReport,
  Phase3ModelDiscoveryReport,
  Phase3RelationshipGroundingReport
} from '@/types/phase3';
import type { Phase4BatchSummary, Phase4BudgetState, Phase4CaseResult } from '@/types/phase4';
import type { Phase5BatchReport } from '@/types/phase5';
import {
  fetchArtifactJson,
  fetchArtifactText,
  normalizePhase4Batch,
  normalizePhase5Batch,
  parseGoldenDatasetJsonl
} from './dataLoader';

export interface EvaluationSnapshot {
  goldenDataset: ArtifactLoadResult<GoldenDatasetRecord[]>;
  sourceValidation: ArtifactLoadResult<SourceValidationSummary>;
  phase3Model: ArtifactLoadResult<Phase3ModelDiscoveryReport>;
  phase3Supplement: ArtifactLoadResult<Phase3DiscoverySupplement>;
  phase3MeasureDiscovery: ArtifactLoadResult<Phase3MeasureDiscoveryReport>;
  phase3RelationshipGrounding: ArtifactLoadResult<Phase3RelationshipGroundingReport>;
  phase3DateIntelligence: ArtifactLoadResult<Phase3DateIntelligenceReport>;
  phase3IntegratedDiscovery: ArtifactLoadResult<Phase3IntegratedDiscoveryReport>;
  gd001MultiTableIntegration: ArtifactLoadResult<Gd001MultiTableIntegrationReport>;
  generalizationReadiness: ArtifactLoadResult<GeneralizationReadinessReport>;
  phase4Batches: Array<ArtifactLoadResult<Phase4BatchSummary>>;
  phase4CasesById: Map<string, Phase4CaseResult>;
  phase4Budget: ArtifactLoadResult<Phase4BudgetState>;
  phase5Batches: Array<ArtifactLoadResult<Phase5BatchReport>>;
  reportCatalog: ArtifactDescriptor[];
}

const PHASE4_BATCH_SPECS = [
  {
    batchId: 'batch1',
    label: 'Batch 1 (GD001–GD020)',
    sourceFile: '/evaluation/phase4/batch1_generation_execution_results.json'
  },
  {
    batchId: 'batch2',
    label: 'Batch 2 (GD021–GD035)',
    sourceFile: '/evaluation/phase4/batch2_generation_execution_results.json'
  },
  {
    batchId: 'batch3',
    label: 'Batch 3 (GD046–GD065)',
    sourceFile: '/evaluation/phase4/batch3_generation_execution_results.json'
  },
  {
    batchId: 'gd057_canary',
    label: 'GD057 Canary Recovery',
    sourceFile: '/evaluation/phase4/gd057_canary_results.json'
  },
  {
    batchId: 'batch3_completion',
    label: 'Batch 3 Completion (GD058–GD065)',
    sourceFile: '/evaluation/phase4/batch3_completion_results.json'
  },
  {
    batchId: 'batch4',
    label: 'Batch 4 (GD066–GD083, GD091–GD092)',
    sourceFile: '/evaluation/phase4/batch4_generation_execution_results.json'
  },
  {
    batchId: 'batch5',
    label: 'Batch 5 (GD084, GD088, GD090, GD093–GD095)',
    sourceFile: '/evaluation/phase4/batch5_generation_execution_results.json'
  }
];

const PHASE5_BATCH_SPECS: Array<{
  batchId: 'pilot_1' | 'batch_2' | 'batch_3';
  label: string;
  sourceFile: string;
}> = [
  {
    batchId: 'pilot_1',
    label: 'Pilot 1 (10 Cases)',
    sourceFile: '/evaluation/phase5/phase5_live_pilot_results.json'
  },
  {
    batchId: 'batch_2',
    label: 'Batch 2 (30 Cases)',
    sourceFile: '/evaluation/phase5/phase5_batch2_live_results.json'
  },
  {
    batchId: 'batch_3',
    label: 'Batch 3 (23 Cases)',
    sourceFile: '/evaluation/phase5/phase5_batch3_live_results.json'
  }
];

export const REPORT_CATALOG: ArtifactDescriptor[] = [
  {
    id: 'golden_dataset_v2',
    label: 'Golden Dataset v2 (95 Cases)',
    phase: 'golden_dataset',
    path: '/evaluation/golden_dataset/golden_dataset_v2.jsonl',
    format: 'jsonl',
    available: true
  },
  {
    id: 'phase3_model_discovery',
    label: 'Phase 3 Model Discovery Report',
    phase: 'phase3',
    path: '/evaluation/reports/phase3_model_discovery_report.md',
    format: 'md',
    available: true
  },
  {
    id: 'phase3_generalization_readiness',
    label: 'Generalization Readiness Audit',
    phase: 'generalization',
    path: '/evaluation/generalization/generalization_readiness_audit.md',
    format: 'md',
    available: true
  },
  {
    id: 'phase4_batch1_report',
    label: 'Phase 4 Batch 1 Report (GD001–GD020)',
    phase: 'phase4',
    path: '/evaluation/phase4/batch1_generation_execution_report.md',
    format: 'md',
    available: true
  },
  {
    id: 'phase4_batch2_report',
    label: 'Phase 4 Batch 2 Report (GD021–GD035)',
    phase: 'phase4',
    path: '/evaluation/phase4/batch2_generation_execution_report.md',
    format: 'md',
    available: true
  },
  {
    id: 'phase4_batch3_report',
    label: 'Phase 4 Batch 3 Report (GD046–GD065)',
    phase: 'phase4',
    path: '/evaluation/phase4/phase4_batch3_generation_report.md',
    format: 'md',
    available: true
  },
  {
    id: 'phase4_batch4_report',
    label: 'Phase 4 Batch 4 Report (GD066–GD083, GD091–GD092)',
    phase: 'phase4',
    path: '/evaluation/phase4/phase4_batch4_generation_report.md',
    format: 'md',
    available: true
  },
  {
    id: 'phase4_batch5_report',
    label: 'Phase 4 Batch 5 Report (Final v5 Cases)',
    phase: 'phase4',
    path: '/evaluation/phase4/phase4_batch5_generation_report.md',
    format: 'md',
    available: true
  },
  {
    id: 'phase4_consolidated_report',
    label: 'Phase 4 Consolidated Report',
    phase: 'phase4',
    path: '/evaluation/phase4/phase4_consolidated_report.md',
    format: 'md',
    available: false,
    note: 'No single pre-built consolidated Phase 4 report file exists; dashboard aggregates Batch 1–5 JSONs directly.'
  },
  {
    id: 'phase5_pilot_report',
    label: 'Phase 5 Pilot 1 Report (10 Cases)',
    phase: 'phase5',
    path: '/evaluation/phase5/phase5_live_pilot_report.md',
    format: 'md',
    available: true
  },
  {
    id: 'phase5_batch2_report',
    label: 'Phase 5 Batch 2 Report (30 Cases)',
    phase: 'phase5',
    path: '/evaluation/phase5/phase5_batch2_live_report.md',
    format: 'md',
    available: true
  },
  {
    id: 'phase5_batch3_report',
    label: 'Phase 5 Batch 3 Report (23 Cases)',
    phase: 'phase5',
    path: '/evaluation/phase5/phase5_batch3_live_report.md',
    format: 'md',
    available: true
  },
  {
    id: 'phase5_post_pilot_audit',
    label: 'Phase 5 Post-Pilot Findings Audit',
    phase: 'methodology',
    path: '/evaluation/phase5/phase5_post_pilot_findings_audit.md',
    format: 'md',
    available: true
  },
  {
    id: 'phase4_scoring_methodology',
    label: 'Phase 4 Scoring Methodology',
    phase: 'methodology',
    path: '/evaluation/phase4/phase4_scoring_methodology.md',
    format: 'md',
    available: true
  },
  {
    id: 'phase5_consolidated_report',
    label: 'Phase 5 Consolidated Report',
    phase: 'phase5',
    path: '/evaluation/phase5/phase5_consolidated_report.md',
    format: 'md',
    available: false,
    note: 'No pre-built consolidated Phase 5 report file exists; dashboard aggregates Pilot 1, Batch 2, and Batch 3 JSONs directly.'
  }
];

export async function loadEvaluationSnapshot(): Promise<EvaluationSnapshot> {
  const [
    gdText,
    sourceValidation,
    phase3Model,
    phase3Supplement,
    phase3MeasureDiscovery,
    phase3RelationshipGrounding,
    phase3DateIntelligence,
    phase3IntegratedDiscovery,
    gd001MultiTableIntegration,
    generalizationReadiness,
    phase4Budget,
    ...batchResponses
  ] = await Promise.all([
    fetchArtifactText('/evaluation/golden_dataset/golden_dataset_v2.jsonl'),
    fetchArtifactJson<SourceValidationSummary>('/evaluation/golden_dataset/source_validation.json'),
    fetchArtifactJson<Phase3ModelDiscoveryReport>(
      '/evaluation/reports/phase3_model_discovery_report.json'
    ),
    fetchArtifactJson<Phase3DiscoverySupplement>(
      '/evaluation/reports/phase3_discovery_supplement.json'
    ),
    fetchArtifactJson<Phase3MeasureDiscoveryReport>(
      '/evaluation/reports/phase3_measure_discovery_report.json'
    ),
    fetchArtifactJson<Phase3RelationshipGroundingReport>(
      '/evaluation/reports/phase3_relationship_grounding_report.json'
    ),
    fetchArtifactJson<Phase3DateIntelligenceReport>(
      '/evaluation/reports/phase3_date_intelligence_report.json'
    ),
    fetchArtifactJson<Phase3IntegratedDiscoveryReport>(
      '/evaluation/reports/phase3_integrated_discovery_report.json'
    ),
    fetchArtifactJson<Gd001MultiTableIntegrationReport>(
      '/evaluation/phase4/gd001_live_integration_results.json'
    ),
    fetchArtifactJson<GeneralizationReadinessReport>(
      '/evaluation/generalization/generalization_readiness_findings.json'
    ),
    fetchArtifactJson<Phase4BudgetState>('/evaluation/phase4/phase4_budget.json'),
    ...PHASE4_BATCH_SPECS.map((s) => fetchArtifactJson<unknown>(s.sourceFile)),
    ...PHASE5_BATCH_SPECS.map((s) => fetchArtifactJson<unknown>(s.sourceFile))
  ]);

  const goldenDataset =
    gdText.status === 'loaded' ? parseGoldenDatasetJsonl(gdText.data, gdText.sourcePath) : gdText;

  const p4Raw = batchResponses.slice(0, PHASE4_BATCH_SPECS.length);
  const p5Raw = batchResponses.slice(PHASE4_BATCH_SPECS.length);

  const phase4Batches = p4Raw.map((res, idx) => {
    const spec = PHASE4_BATCH_SPECS[idx];
    return res.status === 'loaded' ? normalizePhase4Batch(res.data, spec) : res;
  });

  const phase4CasesById = new Map<string, Phase4CaseResult>();
  for (const b of phase4Batches) {
    if (b.status !== 'loaded') continue;
    for (const c of b.data.cases) {
      const prev = phase4CasesById.get(c.id);
      if (
        !prev ||
        b.data.batchId === 'gd057_canary' ||
        b.data.batchId === 'batch3_completion'
      ) {
        phase4CasesById.set(c.id, c);
      }
    }
  }

  const phase5Batches = p5Raw.map((res, idx) => {
    const spec = PHASE5_BATCH_SPECS[idx];
    return res.status === 'loaded' ? normalizePhase5Batch(res.data, spec) : res;
  });

  return {
    goldenDataset,
    sourceValidation,
    phase3Model,
    phase3Supplement,
    phase3MeasureDiscovery,
    phase3RelationshipGrounding,
    phase3DateIntelligence,
    phase3IntegratedDiscovery,
    gd001MultiTableIntegration,
    generalizationReadiness,
    phase4Batches,
    phase4CasesById,
    phase4Budget,
    phase5Batches,
    reportCatalog: REPORT_CATALOG
  };
}
