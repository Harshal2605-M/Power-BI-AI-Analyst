export interface Phase3ModelDiscoveryReport {
  phase: string;
  timestamp: string;
  connectionInformation?: Record<string, unknown>;
  modelMetadata?: Record<string, unknown>;
  summary?: {
    totalTables?: number;
    userTables?: number;
    internalAutoDateTables?: number;
    explicitMeasuresCount?: number;
    appSchemaMeasuresReturned?: number;
    totalRelationships?: number;
    userRelationships?: number;
    internalDateRelationships?: number;
    disconnectedUserTablesCount?: number;
    [key: string]: unknown;
  };
  tablesInventory?: Array<{
    name: string;
    isHidden?: boolean;
    isDateTable?: boolean;
    isInternalAutoDate?: boolean;
    columnCount?: number;
    columns?: Array<{ name: string; dataType?: string }>;
  }>;
  measuresInventory?: Array<Record<string, unknown>>;
  relationshipsInventory?: Array<Record<string, unknown>>;
}

export interface Phase3DiscoverySupplement {
  phase: string;
  timestamp: string;
  completeMeasureInventory?: {
    totalMeasures?: number;
    measures?: Array<{
      name: string;
      homeTable?: string;
      tableName?: string;
      expression?: string;
      isHidden?: boolean;
    }>;
  };
  completeRelationshipInventory?: {
    userRelationships?: Array<Record<string, unknown>>;
    disconnectedUserTables?: string[];
  };
}

export interface Phase3MeasureDiscoveryReport {
  phase: string;
  timestamp: string;
  apiSchemaComparison?: Record<string, unknown>;
  liveMeasureReferenceResults?: Array<Record<string, unknown>>;
  unknownMeasureRejectionResults?: Array<Record<string, unknown>>;
}

export interface Phase3RelationshipItem {
  name?: string;
  fromTable: string;
  fromColumn: string;
  toTable: string;
  toColumn: string;
  cardinality?: string;
  isActive?: boolean;
  crossFilterDirection?: string;
  isInternalDateRel?: boolean;
}

export interface Phase3RelationshipGroundingReport {
  phase: string;
  timestamp: string;
  liveRelationshipInventory?: Phase3RelationshipItem[];
  disconnectedUserTables?: string[];
  liveDaxResults?: Array<Record<string, unknown>>;
}

export interface Phase3DateLiveResult {
  id: string;
  scenario: string;
  dax?: string;
  expected?: unknown;
  actual?: unknown;
  status: string;
  note?: string;
}

export interface Phase3DateIntelligenceReport {
  phase: string;
  timestamp: string;
  dateMetadataSummary?: {
    candidateDateColumnsCount?: number;
    calendarTables?: Array<{
      tableName: string;
      dateColumn: string;
      isMarkedDateTable?: boolean;
      isConnected?: boolean;
      activeRelationships?: number;
      inactiveRelationships?: number;
      connectedFactTables?: string[];
      minDate?: string;
      maxDate?: string;
      isContinuous?: boolean;
      gapCount?: number;
    }>;
    sampleAssessment?: Record<string, unknown>;
    disconnectedTargetAssessment?: Record<string, unknown>;
  };
  liveResults?: Phase3DateLiveResult[];
}

export interface Phase3IntegratedDiscoveryReport {
  phase: string;
  timestamp: string;
  integratedSchemaCounts?: {
    totalTables?: number;
    measures?: number;
    userRelationships?: number;
    disconnectedUserTables?: number;
    candidateDateColumns?: number;
  };
  liveChecks?: Array<Record<string, unknown>>;
}

export interface Gd001MultiTableIntegrationReport {
  timestampUtc: string;
  connection?: Record<string, unknown>;
  schemaSummary?: Record<string, unknown>;
  askHttpStatus?: number;
  askResponse?: {
    status?: string;
    multiTableDiscovery?: boolean;
    message?: string;
    tableResults?: Array<Record<string, unknown>>;
    excludedTables?: Array<Record<string, unknown>>;
    [key: string]: unknown;
  };
  geminiCallsMade?: number;
}

export interface GeneralizationFindingItem {
  findingId?: string;
  id?: string;
  fileAndFunction?: string;
  evidence?: string;
  status: string;
  explanation?: string;
  recommendedNextAction?: string;
  [key: string]: unknown;
}

export interface GeneralizationReadinessReport {
  auditMetadata?: Record<string, unknown>;
  overallVerdict: string;
  findings: GeneralizationFindingItem[];
}
