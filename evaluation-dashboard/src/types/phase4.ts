export interface Phase4PreExecutionGate {
  allowed: boolean;
  blockStatus: string | null;
  failureCategory: string | null;
  reason: string | null;
}

export interface Phase4ReferenceComparison {
  equivalentOrCompatible: boolean;
  matchType: string | null;
  genRefs?: string[];
  refRefs?: string[];
}

export interface Phase4CaseResult {
  id: string;
  subBatch?: string;
  category: string;
  question: string;
  status: string;
  fromCache?: boolean;
  geminiCalled?: boolean;
  mcpExecuted?: boolean;
  generatedDax: string | null;
  referenceDax: string | null;
  daxGenerationSuccess: boolean;
  objectValidity: boolean | null;
  intentToSchemaGrounding: string | null;
  preExecutionGate: Phase4PreExecutionGate | null;
  referenceDaxComparison: Phase4ReferenceComparison | null;
  failureCategory: string | null;
  blockingReason: string | null;
  errorCategory?: string | null;
  sourceBatchFile: string;
}

export interface Phase4BatchSummary {
  batchId: string;
  label: string;
  sourceFile: string;
  model: string;
  promptVersion: string;
  timestampUtc: string | null;
  totalCasesInFile: number;
  cases: Phase4CaseResult[];
}

export interface Phase4BudgetState {
  callsDispatched: number;
  halted: boolean;
  haltedReason?: string | null;
  [key: string]: unknown;
}

export interface Phase4ConsolidatedMetrics {
  daxBearingTotal: number;
  daxGenerated: number;
  objectValidAmongGenerated: number;
  intentGroundedAmongGenerated: number;
  preExecutionGateAllowed: number;
  structurallyCompatible: number;
  refusalTotal: number;
  refusalPassed: number;
  conversationalExcluded: number;
  promptVersion: string;
  model: string;
}
