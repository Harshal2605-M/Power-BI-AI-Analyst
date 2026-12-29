export type Phase5ComparatorStatus =
  | 'PASS'
  | 'FAIL'
  | 'NEEDS_REVIEW'
  | 'INCONCLUSIVE'
  | 'NOT_COMPARED';

export interface Phase5ComparisonDetail {
  status: Phase5ComparatorStatus;
  comparisonType?: string;
  expectedRowCount?: number;
  actualRowCount?: number;
  matchedRows?: number;
  missingGroups?: string[];
  unexpectedGroups?: string[];
  duplicateGroupKeys?: Array<{ side: string; key: string }>;
  columnMappings?: Array<{ expected: string; actual: string; strategy: string }>;
  valueMismatches?: Array<Record<string, unknown>>;
  blankZeroMismatches?: Array<Record<string, unknown>>;
  warnings?: string[];
  reason?: string;
}

export interface Phase5NormalizedCaseResult {
  id: string;
  batchId: 'pilot_1' | 'batch_2' | 'batch_3';
  category: string;
  question: string;
  frozenDax: string;
  executionStatus: string;
  actualRows: unknown[];
  actualColumns: string[];
  expectedResult: unknown;
  expectedResultProvenance: string | null;
  comparatorStatus: Phase5ComparatorStatus;
  comparisonDetails: Phase5ComparisonDetail | null;
  ignoredExtraColumns: string[];
  unmappedColumns: string[];
  dispatchStartUtc: string | null;
  completionUtc: string | null;
  wallClockMs: number | null;
  mcpReportedMs: number | null;
  timingSource: 'wall_clock' | 'mcp_reported' | 'unavailable';
  timingUnavailableReason: string | null;
  error: string | null;
}

export interface Phase5BatchReport {
  batchId: 'pilot_1' | 'batch_2' | 'batch_3';
  label: string;
  sourceFile: string;
  timestampUtc: string;
  connectedModel: string | null;
  connectedDataSource: string | null;
  identityStatus: string | null;
  attempted: number;
  completed: number;
  pass: number;
  fail: number;
  needsReview: number;
  inconclusive: number;
  mcpErrors: number;
  geminiCalls: number;
  automaticRetries: number;
  avgDurationMs: number | null;
  timingNote: string | null;
  cases: Phase5NormalizedCaseResult[];
}

export interface Phase5SelectionManifest {
  timestampUtc: string;
  targetCount: number;
  selectedCount: number;
  selectedIds: string[];
}

export interface Phase5ConsolidatedMetrics {
  attempted: number;
  completedComparisons: number;
  pass: number;
  fail: number;
  needsReview: number;
  inconclusive: number;
  passRateOverCompletedPct: number | null;
  confirmedFailureRateOverCompletedPct: number | null;
  humanReviewRateOverAttemptedPct: number | null;
  mcpErrors: number;
  geminiCalls: number;
  automaticRetries: number;
}
