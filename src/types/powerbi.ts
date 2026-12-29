export type ExecutionMode = 'live' | 'simulated';
export type ConnectionType = 'local-desktop' | 'pbix-desktop' | 'fabric-xmla';

export interface ModelIdentity {
  identityStatus: 'verified' | 'unverified' | 'mismatch';
  connected: boolean;
  connectedModel: string | null;
  connectedDataSource: string | null;
  expectedFileName?: string;
  windowTitleMatch?: boolean;
  tableOverlapRatio?: number;
  matchedTables?: string[];
  missingTables?: string[];
  reason?: string;
}

export interface ConnectionStatus {
  isConnected: boolean;
  connectionName: string;
  isOffline: boolean;
  connectedDataSource?: string | null;
  readinessStatus?: string;
  instanceCount?: number;
  lastError?: string | null;
}

export interface LocalInstance {
  port: number;
  name: string;
  parentWindowTitle?: string;
  database?: string;
}

export interface SchemaColumn {
  name: string;
  dataType: string;
  isHidden?: boolean;
  distinctValues?: string[];
  valueDiscoveryStatus?: string;
}

export interface SchemaTable {
  name: string;
  isHidden?: boolean;
  isDateTable?: boolean;
  columns: SchemaColumn[];
  fields?: Array<{ name: string; key: string }>;
}

export interface MeasureMetadata {
  name: string;
  tableName?: string;
  homeTable?: string;
  expression?: string;
  description?: string;
  formatString?: string;
  isHidden?: boolean;
}

export interface RelationshipMetadata {
  name?: string;
  fromTable: string;
  fromColumn: string;
  toTable: string;
  toColumn: string;
  fromCardinality?: string | null;
  toCardinality?: string | null;
  cardinality?: string;
  isActive?: boolean;
  crossFilterDirection?: string;
  securityFilteringBehavior?: string;
  isSelfReferencing?: boolean;
  isInternalDateRel?: boolean;
}

export interface DateColumnProfile {
  tableName: string;
  columnName: string;
  dataType?: string;
  role?: string;
  dateTableStatus?: 'confirmed_marked' | 'inferred_candidate' | 'not_date_table';
  minDate?: string | null;
  maxDate?: string | null;
  distinctDays?: number | null;
  gapCount?: number | null;
  isContinuous?: boolean | null;
  isEmpty?: boolean;
  yearCount?: number;
  quarterCount?: number;
  monthCount?: number;
  granularity?: string;
  hierarchies?: string[];
}

export interface DateIntelligenceMetadata {
  status?: string;
  candidateDateColumns?: DateColumnProfile[];
  calendarTables?: Array<{
    tableName: string;
    dateColumn: string;
    isMarkedDateTable?: boolean;
    dateTableStatus?: 'confirmed_marked' | 'inferred_candidate';
    isConnected?: boolean;
    connectedFactTables?: string[];
    minDate?: string | null;
    maxDate?: string | null;
    isEmpty?: boolean;
    yearCount?: number;
    quarterCount?: number;
    monthCount?: number;
    granularity?: string;
    isContinuous?: boolean | null;
    gapCount?: number | null;
    hierarchies?: string[];
  }>;
  ambiguousDatePaths?: Array<{
    calendarTable: string;
    targetTable: string;
    activePathCount: number;
    inactivePathCount: number;
  }>;
  warnings?: string[];
}

export interface SchemaMetadata {
  tables: SchemaTable[];
  measures: MeasureMetadata[];
  relationships: RelationshipMetadata[];
  disconnectedTables?: string[];
  relationshipDiscoveryStatus?: string;
  relationshipGraphSummary?: {
    tableCount: number;
    relationshipCount: number;
    activeRelationshipCount: number;
    inactiveRelationshipCount: number;
    connectedComponents: string[][];
    activeComponents: string[][];
    disconnectedTables: string[];
    ambiguousPairs: Array<{ tableA: string; tableB: string; activePathCount: number; inactivePathCount: number }>;
    inactiveOnlyPairs: Array<{ tableA: string; tableB: string; inactivePaths: string[][] }>;
  };
  dateIntelligence?: DateIntelligenceMetadata;
  discoveryWarnings?: string[];
  dataSource?: string;
}

export interface QueryResponse {
  columns: string[];
  rows: Record<string, unknown>[];
  executionTimeMs: number;
  executionMode?: ExecutionMode;
  error?: string;
}

export interface QueryExecutionTrace {
  requestId?: string;
  connectionType?: ConnectionType;
  executionMode: ExecutionMode;
  modelIdentity?: string;
  dataSource?: string;
  dax: string;
  executionTimeMs: number;
  rowCount: number;
  error?: string;
}

export interface CopilotStatusStep {
  name: string;
  status: 'pending' | 'running' | 'completed';
}

export interface CopilotInsightBlock {
  summary: string;
  bullets: string[];
  recommendations: string[];
}

export interface ClarificationOption {
  label: string;
  value: string;
  kind?: string;
}

export interface ClarificationHistoryItem {
  slot: string;
  question: string;
  answer: string;
}

export interface ClarificationContextPayload {
  sessionId: string;
  originalQuestion: string;
  pendingSlot: string | null;
  resolvedSlots: Record<string, string>;
  clarificationHistory: ClarificationHistoryItem[];
  currentOptions?: ClarificationOption[];
  clarificationQuestion?: string;
  modelIdentity?: string | null;
  updatedSlot?: string;
  updatedValue?: string;
}

export interface ClarificationSessionState {
  sessionId: string;
  originalQuestion: string;
  currentQuestion: string;
  pendingSlot: string | null;
  resolvedSlots: Record<string, string>;
  clarificationHistory: ClarificationHistoryItem[];
  currentOptions: ClarificationOption[];
  modelIdentity: string | null;
  status: 'CLARIFICATION_REQUIRED' | 'READY' | 'UNSUPPORTED';
}

export interface CopilotClarification {
  status: string;
  outcome?: 'READY' | 'CLARIFICATION_REQUIRED' | 'UNSUPPORTED';
  failureType?: string;
  message: string;
  unsupportedConcepts?: string[];
  suggestions?: string[];
  pendingSlot?: string | null;
  options?: ClarificationOption[];
  resolvedSlots?: Record<string, string>;
  originalQuestion?: string;
  clarificationHistory?: ClarificationHistoryItem[];
  sessionId?: string;
}

export interface ChatMessage {
  id: string;
  sender: 'user' | 'assistant';
  text: string;
  timestamp: Date;
  question?: string;
  dax?: string;
  executionMode?: ExecutionMode;
  isManual?: boolean;
  daxResult?: QueryResponse;
  insights?: CopilotInsightBlock;
  suggestions?: string[];
  clarification?: CopilotClarification;
  statusSteps?: CopilotStatusStep[];
}
