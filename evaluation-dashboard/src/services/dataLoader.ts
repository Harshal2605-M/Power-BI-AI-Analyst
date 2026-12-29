import type { ArtifactLoadResult } from '@/types/common';
import type { GoldenDatasetRecord } from '@/types/goldenDataset';
import type { Phase4BatchSummary, Phase4CaseResult } from '@/types/phase4';
import type {
  Phase5BatchReport,
  Phase5ComparatorStatus,
  Phase5ComparisonDetail,
  Phase5NormalizedCaseResult
} from '@/types/phase5';

const VALID_COMPARATOR_STATUSES = new Set<Phase5ComparatorStatus>([
  'PASS',
  'FAIL',
  'NEEDS_REVIEW',
  'INCONCLUSIVE',
  'NOT_COMPARED'
]);

export function parseGoldenDatasetJsonl(
  rawText: string,
  sourcePath = '/evaluation/golden_dataset/golden_dataset_v2.jsonl'
): ArtifactLoadResult<GoldenDatasetRecord[]> {
  if (!rawText || typeof rawText !== 'string' || rawText.trim().length === 0) {
    return {
      status: 'unavailable',
      sourcePath,
      reason: 'Golden Dataset JSONL content is empty or unavailable.'
    };
  }

  const lines = rawText.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const records: GoldenDatasetRecord[] = [];
  const warnings: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    try {
      const parsed = JSON.parse(lines[i]) as Partial<GoldenDatasetRecord>;
      if (!parsed || typeof parsed.id !== 'string' || typeof parsed.question !== 'string') {
        return {
          status: 'error',
          sourcePath,
          reason: `Malformed Golden Dataset record at line ${i + 1}: missing required "id" or "question".`
        };
      }
      records.push({
        id: parsed.id,
        category: String(parsed.category ?? 'unknown'),
        difficulty: String(parsed.difficulty ?? 'unknown'),
        question: parsed.question,
        expected_intent: String(parsed.expected_intent ?? ''),
        target_model: String(parsed.target_model ?? ''),
        required_schema: Array.isArray(parsed.required_schema) ? parsed.required_schema : [],
        reference_dax: typeof parsed.reference_dax === 'string' ? parsed.reference_dax : null,
        expected_result: parsed.expected_result ?? null,
        validation:
          parsed.validation && typeof parsed.validation === 'object'
            ? parsed.validation
            : { type: 'exact_match' },
        ground_truth_source: String(parsed.ground_truth_source ?? ''),
        verification_status: String(parsed.verification_status ?? ''),
        eligible_for_initial_score: Boolean(parsed.eligible_for_initial_score),
        notes: String(parsed.notes ?? '')
      });
    } catch (err) {
      return {
        status: 'error',
        sourcePath,
        reason: `Invalid JSON at line ${i + 1}: ${err instanceof Error ? err.message : String(err)}`
      };
    }
  }

  return {
    status: 'loaded',
    data: records,
    sourcePath,
    loadedAt: new Date().toISOString(),
    warnings
  };
}

export function normalizePhase4Batch(
  rawJson: unknown,
  meta: { batchId: string; label: string; sourceFile: string }
): ArtifactLoadResult<Phase4BatchSummary> {
  if (!rawJson || typeof rawJson !== 'object') {
    return {
      status: 'error',
      sourcePath: meta.sourceFile,
      reason: 'Malformed Phase 4 batch payload: expected JSON object.'
    };
  }

  const obj = rawJson as Record<string, unknown>;
  const rawCases: unknown[] = Array.isArray(obj.cases)
    ? obj.cases
    : Array.isArray(obj.results)
      ? obj.results
      : obj.caseResult && typeof obj.caseResult === 'object'
        ? [obj.caseResult]
        : [];

  if (rawCases.length === 0) {
    return {
      status: 'unavailable',
      sourcePath: meta.sourceFile,
      reason: 'No case records found in Phase 4 batch artifact.'
    };
  }

  const seenIds = new Set<string>();
  const cases: Phase4CaseResult[] = [];
  const warnings: string[] = [];

  for (const item of rawCases) {
    if (!item || typeof item !== 'object') continue;
    const c = item as Record<string, unknown>;
    if (typeof c.id !== 'string') continue;
    if (seenIds.has(c.id)) {
      warnings.push(`Duplicate Phase 4 case ID "${c.id}" ignored in ${meta.sourceFile}.`);
      continue;
    }
    seenIds.add(c.id);
    cases.push({
      id: c.id,
      subBatch: typeof c.subBatch === 'string' ? c.subBatch : undefined,
      category: String(c.category ?? 'unknown'),
      question: String(c.question ?? ''),
      status: String(c.status ?? 'UNKNOWN'),
      fromCache: typeof c.fromCache === 'boolean' ? c.fromCache : undefined,
      geminiCalled: typeof c.geminiCalled === 'boolean' ? c.geminiCalled : undefined,
      mcpExecuted: typeof c.mcpExecuted === 'boolean' ? c.mcpExecuted : undefined,
      generatedDax: typeof c.generatedDax === 'string' ? c.generatedDax : null,
      referenceDax: typeof c.referenceDax === 'string' ? c.referenceDax : null,
      daxGenerationSuccess: Boolean(c.daxGenerationSuccess),
      objectValidity: typeof c.objectValidity === 'boolean' ? c.objectValidity : null,
      intentToSchemaGrounding:
        typeof c.intentToSchemaGrounding === 'string' ? c.intentToSchemaGrounding : null,
      preExecutionGate:
        c.preExecutionGate && typeof c.preExecutionGate === 'object'
          ? (c.preExecutionGate as Phase4CaseResult['preExecutionGate'])
          : null,
      referenceDaxComparison:
        c.referenceDaxComparison && typeof c.referenceDaxComparison === 'object'
          ? (c.referenceDaxComparison as Phase4CaseResult['referenceDaxComparison'])
          : null,
      failureCategory: typeof c.failureCategory === 'string' ? c.failureCategory : null,
      blockingReason: typeof c.blockingReason === 'string' ? c.blockingReason : null,
      errorCategory: typeof c.errorCategory === 'string' ? c.errorCategory : null,
      sourceBatchFile: meta.sourceFile
    });
  }

  return {
    status: 'loaded',
    data: {
      batchId: meta.batchId,
      label: meta.label,
      sourceFile: meta.sourceFile,
      model: String(obj.model ?? 'unknown'),
      promptVersion: String(obj.promptVersion ?? 'unknown'),
      timestampUtc: typeof obj.timestampUtc === 'string' ? obj.timestampUtc : null,
      totalCasesInFile: cases.length,
      cases
    },
    sourcePath: meta.sourceFile,
    loadedAt: new Date().toISOString(),
    warnings
  };
}

export function normalizePhase5Batch(
  rawJson: unknown,
  meta: { batchId: 'pilot_1' | 'batch_2' | 'batch_3'; label: string; sourceFile: string }
): ArtifactLoadResult<Phase5BatchReport> {
  if (!rawJson || typeof rawJson !== 'object') {
    return {
      status: 'error',
      sourcePath: meta.sourceFile,
      reason: 'Malformed Phase 5 batch payload: expected JSON object.'
    };
  }

  const obj = rawJson as Record<string, unknown>;
  if (!Array.isArray(obj.cases)) {
    return {
      status: 'error',
      sourcePath: meta.sourceFile,
      reason: 'Malformed Phase 5 batch payload: missing "cases" array.'
    };
  }

  const preflight = (obj.preflight && typeof obj.preflight === 'object'
    ? obj.preflight
    : {}) as Record<string, unknown>;
  const summary = (obj.summary && typeof obj.summary === 'object'
    ? obj.summary
    : {}) as Record<string, unknown>;

  const isPilot1 = meta.batchId === 'pilot_1';
  const seenIds = new Set<string>();
  const cases: Phase5NormalizedCaseResult[] = [];
  const warnings: string[] = [];

  for (const item of obj.cases) {
    if (!item || typeof item !== 'object') continue;
    const c = item as Record<string, unknown>;
    if (typeof c.id !== 'string') continue;
    if (seenIds.has(c.id)) {
      warnings.push(`Duplicate Phase 5 case ID "${c.id}" ignored in ${meta.sourceFile}.`);
      continue;
    }
    seenIds.add(c.id);

    const rawCmpStatus = String(c.comparatorStatus ?? 'NOT_COMPARED') as Phase5ComparatorStatus;
    const isKnownStatus = VALID_COMPARATOR_STATUSES.has(rawCmpStatus);
    if (!isKnownStatus) {
      warnings.push(`Unknown comparatorStatus "${rawCmpStatus}" on ${c.id}; classified as INCONCLUSIVE.`);
    }
    const comparatorStatus: Phase5ComparatorStatus = isKnownStatus
      ? rawCmpStatus
      : 'INCONCLUSIVE';

    const detail = (c.comparisonDetails || c.comparisonDetail || null) as Phase5ComparisonDetail | null;
    const actualRows = Array.isArray(c.actualResult)
      ? c.actualResult
      : Array.isArray(c.actualRows)
        ? c.actualRows
        : [];
    const actualColumns = Array.isArray(c.actualColumns)
      ? (c.actualColumns as string[])
      : [];

    const mappedActualSet = new Set(
      (detail?.columnMappings ?? []).map((m) => m.actual)
    );
    const ignoredExtraColumns = Array.isArray(c.ignoredExtraColumns)
      ? (c.ignoredExtraColumns as string[])
      : actualColumns.filter((col) => !mappedActualSet.has(col));

    const rawWallMs =
      typeof c.wallClockMs === 'number' && c.wallClockMs > 0
        ? c.wallClockMs
        : !isPilot1 && typeof c.executionDurationMs === 'number' && c.executionDurationMs > 0
          ? c.executionDurationMs
          : null;

    cases.push({
      id: c.id,
      batchId: meta.batchId,
      category: String(c.category ?? 'unknown'),
      question: String(c.question ?? ''),
      frozenDax: String(c.frozenDax ?? ''),
      executionStatus: String(c.executionStatus ?? 'UNKNOWN'),
      actualRows,
      actualColumns,
      expectedResult: c.expectedResult ?? null,
      expectedResultProvenance:
        typeof c.expectedResultProvenance === 'string' ? c.expectedResultProvenance : null,
      comparatorStatus,
      comparisonDetails: detail,
      ignoredExtraColumns,
      unmappedColumns: Array.isArray(c.unmappedColumns) ? (c.unmappedColumns as string[]) : [],
      dispatchStartUtc: typeof c.dispatchStartUtc === 'string' ? c.dispatchStartUtc : null,
      completionUtc: typeof c.completionUtc === 'string' ? c.completionUtc : null,
      wallClockMs: rawWallMs,
      mcpReportedMs: typeof c.mcpReportedMs === 'number' ? c.mcpReportedMs : null,
      timingSource: isPilot1
        ? 'unavailable'
        : rawWallMs !== null
          ? 'wall_clock'
          : 'unavailable',
      timingUnavailableReason: isPilot1
        ? 'Pilot 1 timing instrumentation was defective (recorded 0ms); historical latency is unrecoverable.'
        : rawWallMs === null
          ? 'Wall-clock duration unavailable.'
          : null,
      error: typeof c.error === 'string' ? c.error : null
    });
  }

  const pass = cases.filter((c) => c.comparatorStatus === 'PASS').length;
  const fail = cases.filter((c) => c.comparatorStatus === 'FAIL').length;
  const needsReview = cases.filter((c) => c.comparatorStatus === 'NEEDS_REVIEW').length;
  const inconclusive = cases.filter((c) => c.comparatorStatus === 'INCONCLUSIVE').length;
  const completed = cases.filter((c) => c.executionStatus === 'SUCCESS').length;

  const measuredDurations = cases
    .map((c) => c.wallClockMs)
    .filter((v): v is number => typeof v === 'number' && v > 0);
  const avgDurationMs =
    !isPilot1 && measuredDurations.length > 0
      ? Number(
          (measuredDurations.reduce((a, b) => a + b, 0) / measuredDurations.length).toFixed(1)
        )
      : null;

  return {
    status: 'loaded',
    data: {
      batchId: meta.batchId,
      label: meta.label,
      sourceFile: meta.sourceFile,
      timestampUtc: String(obj.timestampUtc ?? ''),
      connectedModel:
        typeof preflight.connectedModel === 'string' ? preflight.connectedModel : null,
      connectedDataSource:
        typeof preflight.connectedDataSource === 'string'
          ? preflight.connectedDataSource
          : null,
      identityStatus:
        typeof preflight.identityStatus === 'string' ? preflight.identityStatus : null,
      attempted: cases.length,
      completed,
      pass,
      fail,
      needsReview,
      inconclusive,
      mcpErrors: typeof summary.mcpErrors === 'number' ? summary.mcpErrors : 0,
      geminiCalls:
        typeof summary.geminiApiCalls === 'number'
          ? summary.geminiApiCalls
          : typeof summary.geminiCalls === 'number'
            ? summary.geminiCalls
            : 0,
      automaticRetries:
        typeof summary.automaticRetries === 'number' ? summary.automaticRetries : 0,
      avgDurationMs,
      timingNote: isPilot1
        ? 'Pilot 1 timing defective (0ms recorded; historical latency unrecoverable).'
        : null,
      cases
    },
    sourcePath: meta.sourceFile,
    loadedAt: new Date().toISOString(),
    warnings
  };
}

export async function fetchArtifactText(
  sourcePath: string
): Promise<ArtifactLoadResult<string>> {
  try {
    const res = await fetch(sourcePath);
    if (res.status === 404) {
      return {
        status: 'unavailable',
        sourcePath,
        reason: `Artifact not found at ${sourcePath} (HTTP 404).`
      };
    }
    if (!res.ok) {
      return {
        status: 'error',
        sourcePath,
        reason: `Failed to fetch ${sourcePath} (HTTP ${res.status}).`
      };
    }
    const text = await res.text();
    return {
      status: 'loaded',
      data: text,
      sourcePath,
      loadedAt: new Date().toISOString(),
      warnings: []
    };
  } catch (err) {
    return {
      status: 'error',
      sourcePath,
      reason: `Network or read error loading ${sourcePath}: ${err instanceof Error ? err.message : String(err)}`
    };
  }
}

export async function fetchArtifactJson<T>(
  sourcePath: string
): Promise<ArtifactLoadResult<T>> {
  const txt = await fetchArtifactText(sourcePath);
  if (txt.status !== 'loaded') return txt;
  try {
    const parsed = JSON.parse(txt.data) as T;
    return {
      status: 'loaded',
      data: parsed,
      sourcePath,
      loadedAt: txt.loadedAt,
      warnings: []
    };
  } catch (err) {
    return {
      status: 'error',
      sourcePath,
      reason: `Malformed JSON in ${sourcePath}: ${err instanceof Error ? err.message : String(err)}`
    };
  }
}
