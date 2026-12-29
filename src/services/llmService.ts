import type { DaxResult } from '../db/daxEngine';
import { getApiBaseUrl, getBridgeHeaders } from '../config';
import type { ClarificationContextPayload, ClarificationHistoryItem, ClarificationOption } from '../types/powerbi';

export type ExecutionMode = 'live' | 'simulated';
export type ConnectionType = 'local-desktop' | 'pbix-desktop' | 'fabric-xmla';

export type FailureType =
  | 'PLANNING_ERROR'
  | 'CLARIFICATION_REQUIRED'
  | 'UNSUPPORTED_REQUEST'
  | 'GENERATION_ERROR'
  | 'DAX_VALIDATION_ERROR'
  | 'EXECUTION_ERROR'
  | 'MODEL_IDENTITY_ERROR';

export interface DaxPlanSummary {
  operation: string | null;
  metric: string | null;
  aggregation: string | null;
  dimensions: string[];
  filters: string[];
  dateContext: {
    dateRole: string | null;
    granularity: string | null;
    relativePeriod: string | null;
  } | null;
  comparisonBaseline: string | null;
  outputShape: string | null;
  explanation: string | null;
}

export interface QueryUnderstandingSummary {
  intent: string | null;
  metric: string | null;
  dimensions: string[];
  filters: string[];
  dateContext: {
    dateRole: string | null;
    granularity: string | null;
    relativePeriod: string | null;
  } | null;
  comparisonBaseline: string | null;
}

export interface AskResponse {
  requestId?: string;
  connectionType?: ConnectionType;
  executionMode: ExecutionMode;
  modelIdentity?: string;
  dataSource?: string;
  dax: string;
  explanation: string;
  columns: string[];
  rows: Record<string, unknown>[];
  rowCount?: number;
  executionTimeMs: number;
  error?: string;
  executionFailed?: boolean;
  offline?: boolean;
  suggestions?: string[];
  isPbixAnalysis?: boolean;
  status?: 'supported' | 'unsupported' | 'clarification_needed' | 'cancelled';
  outcome?: 'READY' | 'CLARIFICATION_REQUIRED' | 'UNSUPPORTED' | 'CANCELLED';
  failureType?: FailureType;
  reason?: string;
  unsupportedConcepts?: string[];
  clarificationNeeded?: boolean;
  clarificationCancelled?: boolean;
  queryUnderstanding?: QueryUnderstandingSummary | null;
  daxPlan?: DaxPlanSummary | null;
  clarification?: {
    pendingSlot?: string | null;
    question?: string;
    options?: ClarificationOption[];
    resolvedSlots?: Record<string, string>;
    originalQuestion?: string;
    effectiveQuestion?: string;
    clarificationHistory?: ClarificationHistoryItem[];
    sessionInvalidated?: boolean;
    metadataEvidence?: Record<string, unknown>;
  } | null;
  message?: string;
}

export interface AskLLMOptions {
  question: string;
  requireLive?: boolean;
  connectionType?: ConnectionType;
  expectedDataSource?: string;
  clarificationContext?: ClarificationContextPayload | null;
  customSchema?: {
    tables: { name: string; columns: { name: string; dataType: string }[] }[];
    measures: { name: string; description?: string; expression?: string }[];
    fileName?: string;
  };
}

export async function askLLM(optionsOrQuestion: string | AskLLMOptions): Promise<AskResponse> {
  const baseUrl = getApiBaseUrl();
  const body = typeof optionsOrQuestion === 'string'
    ? { question: optionsOrQuestion, requireLive: true }
    : {
        question: optionsOrQuestion.question,
        requireLive: optionsOrQuestion.requireLive,
        connectionType: optionsOrQuestion.connectionType,
        expectedDataSource: optionsOrQuestion.expectedDataSource,
        customSchema: optionsOrQuestion.customSchema,
        clarificationContext: optionsOrQuestion.clarificationContext || undefined
      };

  let response: Response;
  try {
    response = await fetch(`${baseUrl}/api/ask`, {
      method: 'POST',
      headers: getBridgeHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(body)
    });
  } catch (netErr: unknown) {
    const msg = netErr instanceof Error ? netErr.message : 'Failed to fetch';
    throw new Error(
      `Backend gateway unreachable at ${baseUrl} (${msg}). Ensure "node server.cjs" is running.`,
      { cause: netErr }
    );
  }

  let payload: Record<string, unknown>;
  try {
    payload = (await response.json()) as Record<string, unknown>;
  } catch (parseErr: unknown) {
    throw new Error(`Backend returned non-JSON response (HTTP ${response.status}).`, { cause: parseErr });
  }

  if (!response.ok) {
    const errMsg = typeof payload?.error === 'string' ? payload.error : `Backend request failed with HTTP ${response.status}.`;
    throw new Error(errMsg);
  }

  return {
    requestId: typeof payload.requestId === 'string' ? payload.requestId : undefined,
    connectionType: (payload.connectionType as ConnectionType) || undefined,
    executionMode: (payload.executionMode === 'simulated' || payload.isPbixAnalysis) ? 'simulated' : 'live',
    modelIdentity: typeof payload.modelIdentity === 'string' ? payload.modelIdentity : undefined,
    dataSource: typeof payload.dataSource === 'string' ? payload.dataSource : undefined,
    dax: typeof payload.dax === 'string' ? payload.dax : '',
    explanation: typeof payload.explanation === 'string' ? payload.explanation : '',
    columns: Array.isArray(payload.columns) ? (payload.columns as string[]) : [],
    rows: Array.isArray(payload.rows) ? (payload.rows as Record<string, unknown>[]) : [],
    rowCount: typeof payload.rowCount === 'number' ? payload.rowCount : undefined,
    executionTimeMs: typeof payload.executionTimeMs === 'number' ? payload.executionTimeMs : 0,
    error: typeof payload.error === 'string' ? payload.error : undefined,
    executionFailed: Boolean(payload.executionFailed),
    offline: Boolean(payload.offline),
    suggestions: Array.isArray(payload.suggestions) ? (payload.suggestions as string[]) : [],
    isPbixAnalysis: Boolean(payload.isPbixAnalysis),
    status: (payload.status as AskResponse['status']) || undefined,
    reason: typeof payload.reason === 'string' ? payload.reason : undefined,
    unsupportedConcepts: Array.isArray(payload.unsupportedConcepts) ? (payload.unsupportedConcepts as string[]) : undefined,
    clarificationNeeded: Boolean(payload.clarificationNeeded),
    outcome: (payload.outcome as AskResponse['outcome']) || undefined,
    clarification: (payload.clarification as AskResponse['clarification']) || null,
    message: typeof payload.message === 'string' ? payload.message : undefined
  };
}

export function toDaxResult(askResponse: AskResponse): DaxResult {
  return {
    columns: askResponse.columns || [],
    rows: askResponse.rows || [],
    executionTimeMs: askResponse.executionTimeMs || 0,
    executionMode: askResponse.executionMode,
    error: askResponse.error
  };
}
