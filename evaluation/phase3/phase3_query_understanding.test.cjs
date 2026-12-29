const assert = require('assert');
const { understandQuery, formatNormalizedSpecForPrompt, summarizeQueryUnderstandingForUi } = require('../../queryUnderstanding.cjs');
const { executeGroundedAsk } = require('../../schemaGrounding.cjs');
const { buildSystemPrompt } = require('../../schemaPrompt.cjs');

// Unfamiliar synthetic schema A (Telemetry / IoT domain - zero Sales/Orders/Revenue names)
const SCHEMA_TELEMETRY = {
  tables: [
    {
      name: 'TelemetryEvents',
      columns: [
        { name: 'RecordedAt', dataType: 'DateTime' },
        { name: 'IngestedAt', dataType: 'DateTime' },
        { name: 'ClusterZone', dataType: 'String', distinctValues: ['us-east', 'eu-west', 'ap-south'] },
        { name: 'NodeTier', dataType: 'String', distinctValues: ['standard', 'gpu'] },
        { name: 'LatencyMs', dataType: 'Double' },
        { name: 'PacketCount', dataType: 'Int64' }
      ]
    },
    {
      name: 'TimeDim',
      columns: [
        { name: 'CalDate', dataType: 'DateTime' },
        { name: 'CalMonth', dataType: 'String' }
      ]
    },
    {
      name: 'IsolatedAuditLog',
      columns: [
        { name: 'AuditDate', dataType: 'DateTime' },
        { name: 'Severity', dataType: 'String', distinctValues: ['WARN', 'ERROR'] }
      ]
    }
  ],
  measures: [
    { name: 'Avg Latency', tableName: 'TelemetryEvents', expression: "AVERAGE('TelemetryEvents'[LatencyMs])" },
    { name: 'Total Packets', tableName: 'TelemetryEvents', expression: "SUM('TelemetryEvents'[PacketCount])" }
  ],
  relationships: [
    { fromTable: 'TelemetryEvents', fromColumn: 'RecordedAt', toTable: 'TimeDim', toColumn: 'CalDate', cardinality: 'Many-to-One', isActive: true, crossFilterDirection: 'Single' },
    { fromTable: 'TelemetryEvents', fromColumn: 'IngestedAt', toTable: 'TimeDim', toColumn: 'CalDate', cardinality: 'Many-to-One', isActive: false, crossFilterDirection: 'Single' }
  ],
  disconnectedTables: ['IsolatedAuditLog'],
  relationshipDiscoveryStatus: 'complete',
  dateIntelligence: {
    status: 'complete',
    calendarTables: [
      { tableName: 'TimeDim', dateColumn: 'CalDate', isMarkedDateTable: true, isConnected: true, activeRelationships: 1, inactiveRelationships: 1 }
    ],
    candidateDateColumns: [
      { tableName: 'TimeDim', columnName: 'CalDate', dataType: 'DateTime', role: 'dedicated_calendar' },
      { tableName: 'TelemetryEvents', columnName: 'RecordedAt', dataType: 'DateTime', role: 'transaction_date' },
      { tableName: 'TelemetryEvents', columnName: 'IngestedAt', dataType: 'DateTime', role: 'event_or_lifecycle_date' }
    ],
    dateRelationships: [
      { fromTable: 'TelemetryEvents', fromColumn: 'RecordedAt', toTable: 'TimeDim', toColumn: 'CalDate', isActive: true },
      { fromTable: 'TelemetryEvents', fromColumn: 'IngestedAt', toTable: 'TimeDim', toColumn: 'CalDate', isActive: false }
    ],
    ambiguousDatePaths: []
  }
};

// Unfamiliar synthetic schema B (Healthcare / Lab domain)
const SCHEMA_LAB = {
  tables: [
    {
      name: 'LabSamples',
      columns: [
        { name: 'SampledOn', dataType: 'DateTime' },
        { name: 'AssayType', dataType: 'String', distinctValues: ['PCR', 'ELISA'] },
        { name: 'ViralLoad', dataType: 'Double' }
      ]
    }
  ],
  measures: [
    { name: 'Median Viral Load', tableName: 'LabSamples', expression: "MEDIAN('LabSamples'[ViralLoad])" }
  ],
  relationships: [],
  relationshipDiscoveryStatus: 'complete',
  dateIntelligence: {
    status: 'complete',
    calendarTables: [],
    candidateDateColumns: [
      { tableName: 'LabSamples', columnName: 'SampledOn', dataType: 'DateTime', role: 'transaction_date' }
    ],
    dateRelationships: []
  }
};

async function runTests() {
  // 1. Aggregation intent
  const t1 = understandQuery({ question: 'Show total PacketCount', schema: SCHEMA_TELEMETRY });
  assert.ok(t1.intent.categories.includes('aggregation'));
  assert.strictEqual(t1.metric.name, 'PacketCount');
  assert.strictEqual(t1.metric.aggregation, 'sum');
  assert.strictEqual(t1.status, 'READY');

  // 2. Trend intent
  const t2 = understandQuery({ question: 'Monthly trend of Total Packets by RecordedAt', schema: SCHEMA_TELEMETRY });
  assert.strictEqual(t2.intent.primary, 'trend');
  assert.strictEqual(t2.dateContext.granularity, 'month');
  assert.strictEqual(t2.dateContext.dateRole, 'RecordedAt');
  assert.strictEqual(t2.status, 'READY');

  // 3. Comparison intent
  const t3 = understandQuery({ question: 'Compare Avg Latency across ClusterZone', schema: SCHEMA_TELEMETRY });
  assert.ok(t3.intent.categories.includes('comparison'));
  assert.strictEqual(t3.metric.name, 'Avg Latency');
  assert.strictEqual(t3.dimensions[0].columnName, 'ClusterZone');
  assert.strictEqual(t3.status, 'READY');

  // 4. Breakdown intent
  const t4 = understandQuery({ question: 'Total Packets by NodeTier', schema: SCHEMA_TELEMETRY });
  assert.strictEqual(t4.intent.primary, 'breakdown');
  assert.strictEqual(t4.dimensions.length, 1);
  assert.strictEqual(t4.dimensions[0].columnName, 'NodeTier');

  // 5 & 19 & 20. Ranking intent + explicit numeric limit + sorting
  const t5 = understandQuery({ question: 'Top 5 ClusterZone by Total Packets descending', schema: SCHEMA_TELEMETRY });
  assert.strictEqual(t5.intent.primary, 'ranking');
  assert.strictEqual(t5.limit, 5);
  assert.strictEqual(t5.sorting.direction, 'descending');
  assert.strictEqual(t5.sorting.by, 'Total Packets');
  assert.strictEqual(t5.status, 'READY');

  // 6. Distribution intent
  const t6 = understandQuery({ question: 'Distribution of Avg Latency by ClusterZone', schema: SCHEMA_TELEMETRY });
  assert.ok(t6.intent.categories.includes('distribution'));

  // 7 & 21. Filtered analysis + explicit filter extraction (categorical & numeric)
  const t7 = understandQuery({ question: 'Total Packets for us-east where LatencyMs > 100', schema: SCHEMA_TELEMETRY });
  assert.ok(t7.intent.categories.includes('filtered_analysis'));
  assert.ok(t7.filters.some((f) => f.columnName === 'ClusterZone' && f.value === 'us-east' && f.grounded));
  assert.ok(t7.filters.some((f) => f.columnName === 'LatencyMs' && f.operator === 'gt' && f.value === 100));

  // 8 & 18. Period comparison + missing comparison baseline
  const t8 = understandQuery({ question: 'YoY growth of Total Packets by RecordedAt', schema: SCHEMA_TELEMETRY });
  assert.strictEqual(t8.intent.primary, 'period_comparison');
  assert.strictEqual(t8.comparison.baseline, 'previous_year');
  assert.strictEqual(t8.status, 'READY');

  // 9. Multi-dimensional analysis
  const t9 = understandQuery({ question: 'Total Packets by ClusterZone and NodeTier', schema: SCHEMA_TELEMETRY });
  assert.ok(t9.intent.categories.includes('multi_dimensional'));
  assert.strictEqual(t9.dimensions.length, 2);

  // 10. Detail retrieval
  const t10 = understandQuery({ question: 'List detailed rows from TelemetryEvents', schema: SCHEMA_TELEMETRY });
  assert.strictEqual(t10.intent.primary, 'detail_retrieval');
  assert.strictEqual(t10.status, 'READY');

  // 11. Scalar analysis
  const t11 = understandQuery({ question: 'Median Viral Load', schema: SCHEMA_LAB });
  assert.strictEqual(t11.intent.primary, 'scalar');
  assert.strictEqual(t11.status, 'READY');

  // 12. Unknown intent
  const t12 = understandQuery({ question: 'asdfghjkl', schema: SCHEMA_TELEMETRY });
  assert.strictEqual(t12.intent.primary, 'unknown');
  assert.strictEqual(t12.status, 'CLARIFICATION_REQUIRED');

  // 13. Multiple intents combined (ranking + filtered_analysis + breakdown)
  const t13 = understandQuery({ question: 'Top 3 NodeTier by Avg Latency for eu-west', schema: SCHEMA_TELEMETRY });
  assert.ok(t13.intent.categories.includes('ranking'));
  assert.ok(t13.intent.categories.includes('filtered_analysis'));

  // 14 & 15. Missing metric & ambiguous metric
  const t14 = understandQuery({ question: 'Show monthly performance', schema: SCHEMA_TELEMETRY });
  assert.strictEqual(t14.status, 'CLARIFICATION_REQUIRED');
  assert.ok(t14.unresolvedSlots.includes('metric'));

  const t15 = understandQuery({ question: 'Show Avg Latency and Total Packets', schema: SCHEMA_TELEMETRY });
  assert.strictEqual(t15.status, 'CLARIFICATION_REQUIRED');
  assert.ok(t15.metadataEvidence.ambiguousMetrics.length === 2);

  // 16 & 17. Ambiguous / missing date role when no calendar or date role resolved
  const noCalSchema = { ...SCHEMA_TELEMETRY, dateIntelligence: { status: 'complete', calendarTables: [], candidateDateColumns: SCHEMA_TELEMETRY.dateIntelligence.candidateDateColumns.slice(1) } };
  const t17 = understandQuery({ question: 'Monthly trend of Total Packets', schema: noCalSchema });
  assert.strictEqual(t17.status, 'CLARIFICATION_REQUIRED');
  assert.ok(t17.unresolvedSlots.includes('dateRole'));

  // 22. Invalid metadata reference via resolvedSlot -> UNSUPPORTED
  const t22 = understandQuery({
    question: 'Show monthly performance',
    schema: SCHEMA_TELEMETRY,
    resolvedSlots: { metric: 'NonExistentMeasure' }
  });
  assert.strictEqual(t22.status, 'UNSUPPORTED');

  // 23. Disconnected required tables -> UNSUPPORTED
  const t23 = understandQuery({
    question: 'Total Packets by Severity',
    schema: SCHEMA_TELEMETRY
  });
  assert.strictEqual(t23.status, 'UNSUPPORTED');
  assert.ok(t23.metadataEvidence.disconnectedPairs.length > 0);

  // 25 & 26. Active clarification context & resolved slot preservation
  const t25 = understandQuery({
    question: 'RecordedAt',
    schema: SCHEMA_TELEMETRY,
    clarificationContext: {
      originalQuestion: 'Show monthly performance',
      pendingSlot: 'dateRole',
      resolvedSlots: { metric: 'Total Packets', dateRole: 'RecordedAt' }
    }
  });
  assert.strictEqual(t25.originalQuestion, 'Show monthly performance');
  assert.strictEqual(t25.metric.name, 'Total Packets');
  assert.strictEqual(t25.dateContext.dateRole, 'RecordedAt');
  assert.strictEqual(t25.status, 'READY');

  // 28 & 29. Unfamiliar semantic model (Lab domain) with zero hardcoded assumptions
  const t28 = understandQuery({ question: 'Median Viral Load by AssayType for PCR', schema: SCHEMA_LAB });
  assert.strictEqual(t28.metric.name, 'Median Viral Load');
  assert.strictEqual(t28.dimensions[0].columnName, 'AssayType');
  assert.strictEqual(t28.filters[0].value, 'PCR');
  assert.strictEqual(t28.status, 'READY');

  // Prompt & UI summary formatting
  const promptBlock = formatNormalizedSpecForPrompt(t28);
  assert.ok(promptBlock.includes('NORMALIZED ANALYTICAL SPECIFICATION'));
  assert.ok(promptBlock.includes('Median Viral Load'));
  const sysPrompt = buildSystemPrompt('Median Viral Load by AssayType', SCHEMA_LAB, t28);
  assert.ok(sysPrompt.includes('NORMALIZED ANALYTICAL SPECIFICATION'));
  const uiSummary = summarizeQueryUnderstandingForUi(t28);
  assert.strictEqual(uiSummary.metric, 'Median Viral Load');
  assert.deepStrictEqual(uiSummary.dimensions, ['LabSamples[AssayType]']);

  // Integration: executeGroundedAsk -> CLARIFICATION_REQUIRED (0 Gemini, 0 MCP), then READY -> Gemini + MCP
  let geminiCalls = 0;
  let mcpCalls = 0;
  const clarOut = await executeGroundedAsk({
    question: 'Show monthly performance',
    schema: SCHEMA_TELEMETRY,
    generateDaxFn: async () => { geminiCalls++; return { status: 'supported', dax: '' }; },
    executeDaxFn: async () => { mcpCalls++; return { columns: [], rows: [] }; }
  });
  assert.strictEqual(clarOut.blocked, true);
  assert.strictEqual(clarOut.response.outcome, 'CLARIFICATION_REQUIRED');
  assert.strictEqual(geminiCalls, 0);
  assert.strictEqual(mcpCalls, 0);

  const readyOut = await executeGroundedAsk({
    question: 'Total Packets by ClusterZone',
    schema: SCHEMA_TELEMETRY,
    generateDaxFn: async (_q, _s, spec) => {
      geminiCalls++;
      assert.ok(spec && spec.metric && spec.metric.name === 'Total Packets');
      return {
        status: 'supported',
        dax: "EVALUATE SUMMARIZECOLUMNS('TelemetryEvents'[ClusterZone], \"Packets\", [Total Packets])"
      };
    },
    executeDaxFn: async () => {
      mcpCalls++;
      return { columns: ['ClusterZone', 'Packets'], rows: [{ ClusterZone: 'us-east', Packets: 100 }] };
    }
  });
  assert.strictEqual(readyOut.blocked, false);
  assert.strictEqual(geminiCalls, 1);
  assert.strictEqual(mcpCalls, 1);
  assert.strictEqual(readyOut.queryUnderstanding.metric, 'Total Packets');

  // Disconnected tables blocked before Gemini
  const discOut = await executeGroundedAsk({
    question: 'Total Packets by Severity',
    schema: SCHEMA_TELEMETRY,
    generateDaxFn: async () => { geminiCalls++; return { status: 'supported', dax: '' }; },
    executeDaxFn: async () => { mcpCalls++; return { columns: [], rows: [] }; }
  });
  assert.strictEqual(discOut.blocked, true);
  assert.strictEqual(discOut.response.outcome, 'UNSUPPORTED');
  assert.strictEqual(geminiCalls, 1);
  assert.strictEqual(mcpCalls, 1);

  console.log('ALL PHASE 3 STEP 5C QUERY UNDERSTANDING TESTS PASSED.');
}

runTests().catch((err) => {
  console.error('TEST FAILURE:', err);
  process.exit(1);
});
