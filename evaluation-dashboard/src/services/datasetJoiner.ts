import type { EvaluationSnapshot } from '@/services/evaluationApi';
import type { GoldenDatasetRecord } from '@/types/goldenDataset';
import type { Phase4CaseResult } from '@/types/phase4';
import type { Phase5NormalizedCaseResult } from '@/types/phase5';

export interface JoinedGoldenCase {
  record: GoldenDatasetRecord;
  phase4: Phase4CaseResult | null;
  phase5: Phase5NormalizedCaseResult | null;
  phase4StatusLabel: string;
  phase5StatusLabel: string;
}

export function derivePhase4StatusLabel(
  record: GoldenDatasetRecord,
  p4: Phase4CaseResult | null
): string {
  if (record.category === 'conversational_context') return 'NOT_EVALUATED';
  if (!p4) {
    return record.category === 'unsupported_or_ambiguous' ? 'DETERMINISTIC_REFUSAL' : 'UNAVAILABLE';
  }
  if (p4.status === 'GENERATED_AND_VALIDATED') return 'PASS';
  if (p4.status === 'REFUSED_OR_CLARIFIED') return 'PASS';
  if (p4.status === 'BLOCKED_BY_GATE') return 'BLOCKED';
  if (p4.status === 'GENERATION_ERROR') return 'ERROR';
  return p4.status || 'UNAVAILABLE';
}

export function derivePhase5StatusLabel(
  record: GoldenDatasetRecord,
  p5: Phase5NormalizedCaseResult | null
): string {
  if (record.category === 'conversational_context') return 'NOT_EVALUATED';
  if (!p5) return 'NOT_ATTEMPTED';
  return p5.comparatorStatus;
}

export function joinGoldenDatasetWithEvaluations(
  snapshot: EvaluationSnapshot
): JoinedGoldenCase[] {
  if (snapshot.goldenDataset.status !== 'loaded') return [];

  const p5ById = new Map<string, Phase5NormalizedCaseResult>();
  for (const b of snapshot.phase5Batches) {
    if (b.status !== 'loaded') continue;
    for (const c of b.data.cases) {
      if (!p5ById.has(c.id)) p5ById.set(c.id, c);
    }
  }

  return snapshot.goldenDataset.data.map((record) => {
    const phase4 = snapshot.phase4CasesById.get(record.id) ?? null;
    const phase5 = p5ById.get(record.id) ?? null;
    return {
      record,
      phase4,
      phase5,
      phase4StatusLabel: derivePhase4StatusLabel(record, phase4),
      phase5StatusLabel: derivePhase5StatusLabel(record, phase5)
    };
  });
}

export function filterJoinedGoldenCases(
  rows: JoinedGoldenCase[],
  filters: {
    search?: string;
    category?: string;
    difficulty?: string;
    phase4Status?: string;
    phase5Status?: string;
  }
): JoinedGoldenCase[] {
  const q = (filters.search ?? '').trim().toLowerCase();
  return rows.filter((row) => {
    if (q) {
      const hitId = row.record.id.toLowerCase().includes(q);
      const hitQ = row.record.question.toLowerCase().includes(q);
      if (!hitId && !hitQ) return false;
    }
    if (filters.category && filters.category !== 'ALL' && row.record.category !== filters.category) {
      return false;
    }
    if (
      filters.difficulty &&
      filters.difficulty !== 'ALL' &&
      row.record.difficulty !== filters.difficulty
    ) {
      return false;
    }
    if (
      filters.phase4Status &&
      filters.phase4Status !== 'ALL' &&
      row.phase4StatusLabel !== filters.phase4Status
    ) {
      return false;
    }
    if (
      filters.phase5Status &&
      filters.phase5Status !== 'ALL' &&
      row.phase5StatusLabel !== filters.phase5Status
    ) {
      return false;
    }
    return true;
  });
}
