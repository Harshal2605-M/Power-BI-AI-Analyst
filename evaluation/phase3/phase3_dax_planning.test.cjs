const assert = require('assert');
const { understandQuery } = require('../../queryUnderstanding.cjs');
const { buildDaxPlan, validateDaxPlan, validateDaxAgainstPlan, buildBoundedPlanContext, formatDaxPlanForPrompt } = require('../../daxPlanning.cjs');
const { executeGroundedAsk } = require('../../schemaGrounding.cjs');
const { buildSystemPrompt } = require('../../schemaPrompt.cjs');

// Synthetic semantic model (Logistics / Fleet domain - zero hardcoded business terms)
const SCHEMA_FLEET = {
  tables: [
    {
      name: 'Shipments',
      columns: [
        { name: 'DispatchedOn', dataType: 'DateTime' },
        { name: 'DeliveredOn', dataType: 'DateTime' },
        { name: 'HubCode', dataType: 'String', distinctValues: ['HUB-A', 'HUB-B', 'HUB-C'], valueDiscoveryStatus: 'complete' },
        { name: 'CarrierMode', dataType: 'String', distinctValues: ['Air', 'Sea', 'Rail'], valueDiscoveryStatus: 'complete' },
        { name: 'WeightKg', dataType: 'Double' },
        { name: 'FreightCost', dataType: 'Decimal' }
      ]
    },
    {
      name: 'CalendarDim',
      columns: [
        { name: 'CalDate', dataType: 'DateTime' },
        { name: 'MonthLabel', dataType: 'String' }
      ]
    },
    {
      name: 'UnlinkedNotes',
      columns: [
        { name: 'NoteCategory', dataType: 'String', distinctValues: ['Delay', 'Damage'], valueDiscoveryStatus: 'complete' }
      ]
    }
  ],
  measures: [
    { name: 'Total Freight', tableName: 'Shipments', expression: "SUM('Shipments'[FreightCost])" },
    { name: 'Avg Weight', tableName: 'Shipments', expression: "AVERAGE('Shipments'[WeightKg])" }
  ],
  relationships: [
    { fromTable: 'Shipments', fromColumn: 'DispatchedOn', toTable: 'CalendarDim', toColumn: 'CalDate', cardinality: 'Many-to-One', isActive: true, crossFilterDirection: 'Single' },
    { fromTable: 'Shipments', fromColumn: 'DeliveredOn', toTable: 'CalendarDim', toColumn: 'CalDate', cardinality: 'Many-to-One', isActive: false, crossFilterDirection: 'Single' }
  ],
  disconnectedTables: ['UnlinkedNotes'],
  relationshipDiscoveryStatus: 'complete',
  dateIntelligence: {
    status: 'complete',
    calendarTables: [
      { tableName: 'CalendarDim', dateColumn: 'CalDate', isMarkedDateTable: true, isConnected: true, activeRelationships: 1, inactiveRelationships: 1 }
    ],
    candidateDateColumns: [
      { tableName: 'CalendarDim', columnName: 'CalDate', dataType: 'DateTime', role: 'dedicated_calendar' },
      { tableName: 'Shipments', columnName: 'DispatchedOn', dataType: 'DateTime', role: 'transaction_date' },
      { tableName: 'Shipments', columnName: 'DeliveredOn', dataType: 'DateTime', role: 'event_or_lifecycle_date' }
    ],
    dateRelationships: [
      { fromTable: 'Shipments', fromColumn: 'DispatchedOn', toTable: 'CalendarDim', toColumn: 'CalDate', isActive: true },
      { fromTable: 'Shipments', fromColumn: 'DeliveredOn', toTable: 'CalendarDim', toColumn: 'CalDate', isActive: false }
    ],
    ambiguousDatePaths: []
  }
};

function runTests() {
  // 1. Existing measure (scalar)
  {
    const spec = understandQuery({ question: 'Total Freight', schema: SCHEMA_FLEET });
    const plan = buildDaxPlan({ querySpec: spec, schema: SCHEMA_FLEET });
    assert.strictEqual(plan.status, 'READY');
    assert.strictEqual(plan.metric.name, 'Total Freight');
    assert.strictEqual(plan.metric.sourceType, 'measure');
    assert.strictEqual(plan.outputShape.kind, 'scalar');
    assert.strictEqual(plan.validation.passed, true);
  }

  // 2. Numeric column aggregation
  {
    const spec = understandQuery({ question: 'Show average WeightKg', schema: SCHEMA_FLEET });
    const plan = buildDaxPlan({ querySpec: spec, schema: SCHEMA_FLEET });
    assert.strictEqual(plan.status, 'READY');
    assert.strictEqual(plan.metric.name, 'WeightKg');
    assert.strictEqual(plan.metric.sourceType, 'numeric_column');
    assert.strictEqual(plan.metric.aggregation, 'average');
  }

  // 3. Record count
  {
    const spec = understandQuery({ question: 'How many records in Shipments', schema: SCHEMA_FLEET });
    const plan = buildDaxPlan({ querySpec: spec, schema: SCHEMA_FLEET });
    assert.strictEqual(plan.status, 'READY');
    assert.strictEqual(plan.metric.sourceType, 'record_count');
    assert.strictEqual(plan.metric.aggregation, 'count');
  }

  // 4. Single and multiple dimensions
  {
    const spec1 = understandQuery({ question: 'Total Freight by HubCode', schema: SCHEMA_FLEET });
    const plan1 = buildDaxPlan({ querySpec: spec1, schema: SCHEMA_FLEET });
    assert.strictEqual(plan1.status, 'READY');
    assert.strictEqual(plan1.dimensions.length, 1);
    assert.strictEqual(plan1.outputShape.kind, 'grouped_table');

    const spec2 = understandQuery({ question: 'Total Freight by HubCode and CarrierMode', schema: SCHEMA_FLEET });
    const plan2 = buildDaxPlan({ querySpec: spec2, schema: SCHEMA_FLEET });
    assert.strictEqual(plan2.status, 'READY');
    assert.strictEqual(plan2.dimensions.length, 2);
  }

  // 5. Trend and ranking + sorting and limits
  {
    const trendSpec = understandQuery({ question: 'Monthly trend of Total Freight by DispatchedOn', schema: SCHEMA_FLEET });
    const trendPlan = buildDaxPlan({ querySpec: trendSpec, schema: SCHEMA_FLEET });
    assert.strictEqual(trendPlan.status, 'READY');
    assert.strictEqual(trendPlan.outputShape.kind, 'series');
    assert.strictEqual(trendPlan.dateContext.dateRole, 'DispatchedOn');

    const rankSpec = understandQuery({ question: 'Top 5 HubCode by Total Freight descending', schema: SCHEMA_FLEET });
    const rankPlan = buildDaxPlan({ querySpec: rankSpec, schema: SCHEMA_FLEET });
    assert.strictEqual(rankPlan.status, 'READY');
    assert.strictEqual(rankPlan.resultLimit, 5);
    assert.strictEqual(rankPlan.sorting.direction, 'descending');
    assert.strictEqual(rankPlan.outputShape.isBounded, true);
  }

  // 6. Filters (categorical & numeric)
  {
    const spec = understandQuery({ question: 'Total Freight for Air where WeightKg > 50', schema: SCHEMA_FLEET });
    const plan = buildDaxPlan({ querySpec: spec, schema: SCHEMA_FLEET });
    assert.strictEqual(plan.status, 'READY');
    assert.strictEqual(plan.filters.length, 2);
  }

  // 7. Period comparison & multi-table plan
  {
    const spec = understandQuery({ question: 'YoY growth of Total Freight by DispatchedOn', schema: SCHEMA_FLEET });
    const plan = buildDaxPlan({ querySpec: spec, schema: SCHEMA_FLEET });
    assert.strictEqual(plan.status, 'READY');
    assert.strictEqual(plan.comparison.baseline, 'previous_year');
    assert.ok(plan.requiredTables.includes('Shipments'));
    assert.ok(plan.requiredTables.includes('CalendarDim'));
    assert.ok(plan.requiredRelationships.length >= 1);
  }

  // 8. Grounding failures: unknown table, column, measure, wrong table-column pairing
  {
    const badTable = validateDaxPlan({
      plan: { intent: 'scalar', metric: { name: 'Total Freight', table: 'Shipments', sourceType: 'measure' }, requiredTables: ['FakeTable'] },
      schema: SCHEMA_FLEET
    });
    assert.strictEqual(badTable.passed, false);
    assert.strictEqual(badTable.status, 'UNSUPPORTED');
    assert.ok(badTable.errors.some((e) => e.code === 'unknown_table'));

    const badCol = validateDaxPlan({
      plan: { intent: 'breakdown', metric: { name: 'Total Freight', table: 'Shipments', sourceType: 'measure' }, dimensions: [{ tableName: 'Shipments', columnName: 'MissingCol' }] },
      schema: SCHEMA_FLEET
    });
    assert.strictEqual(badCol.passed, false);
    assert.ok(badCol.errors.some((e) => e.code === 'unknown_dimension_column'));

    const badMeasure = validateDaxPlan({
      plan: { intent: 'scalar', metric: { name: 'MissingMeasure', sourceType: 'measure' } },
      schema: SCHEMA_FLEET
    });
    assert.strictEqual(badMeasure.passed, false);
    assert.ok(badMeasure.errors.some((e) => e.code === 'unknown_measure'));

    const wrongPairing = validateDaxPlan({
      plan: { intent: 'breakdown', metric: { name: 'Total Freight', table: 'Shipments', sourceType: 'measure' }, dimensions: [{ tableName: 'CalendarDim', columnName: 'HubCode' }] },
      schema: SCHEMA_FLEET
    });
    assert.strictEqual(wrongPairing.passed, false);
    assert.ok(wrongPairing.errors.some((e) => e.code === 'unknown_dimension_column'));
  }

  // 9. Invalid filters (categorical value not in complete distinctValues; non-finite numeric)
  {
    const badCatFilter = validateDaxPlan({
      plan: {
        intent: 'filtered_analysis',
        metric: { name: 'Total Freight', table: 'Shipments', sourceType: 'measure' },
        filters: [{ tableName: 'Shipments', columnName: 'CarrierMode', operator: 'eq', value: 'Teleport' }]
      },
      schema: SCHEMA_FLEET
    });
    assert.strictEqual(badCatFilter.passed, false);
    assert.ok(badCatFilter.errors.some((e) => e.code === 'invalid_categorical_filter_value'));

    const badNumFilter = validateDaxPlan({
      plan: {
        intent: 'filtered_analysis',
        metric: { name: 'Total Freight', table: 'Shipments', sourceType: 'measure' },
        filters: [{ tableName: 'Shipments', columnName: 'WeightKg', operator: 'gt', value: 'not-a-number' }]
      },
      schema: SCHEMA_FLEET
    });
    assert.strictEqual(badNumFilter.passed, false);
    assert.ok(badNumFilter.errors.some((e) => e.code === 'invalid_numeric_filter_value'));
  }

  // 10. Missing or ambiguous date roles
  {
    const noCalSchema = {
      ...SCHEMA_FLEET,
      dateIntelligence: {
        status: 'complete',
        calendarTables: [],
        candidateDateColumns: SCHEMA_FLEET.dateIntelligence.candidateDateColumns.slice(1),
        dateRelationships: []
      }
    };
    const spec = understandQuery({ question: 'Monthly trend of Total Freight', schema: noCalSchema });
    const plan = buildDaxPlan({ querySpec: spec, schema: noCalSchema });
    assert.strictEqual(plan.status, 'CLARIFICATION_REQUIRED');
    assert.ok(plan.unresolvedRequirements.includes('dateRole'));
  }

  // 11. Disconnected & ambiguous relationship paths
  {
    const discSpec = understandQuery({ question: 'Total Freight by NoteCategory', schema: SCHEMA_FLEET });
    const discPlan = buildDaxPlan({ querySpec: discSpec, schema: SCHEMA_FLEET });
    assert.strictEqual(discPlan.status, 'UNSUPPORTED');
    assert.ok(discPlan.validation.errors.some((e) => e.code === 'disconnected_tables'));

    const ambigSchema = {
      ...SCHEMA_FLEET,
      relationships: [
        { fromTable: 'Shipments', fromColumn: 'DispatchedOn', toTable: 'CalendarDim', toColumn: 'CalDate', isActive: true },
        { fromTable: 'Shipments', fromColumn: 'DeliveredOn', toTable: 'CalendarDim', toColumn: 'CalDate', isActive: true }
      ]
    };
    const ambigPlan = validateDaxPlan({
      plan: {
        intent: 'trend',
        metric: { name: 'Total Freight', table: 'Shipments', sourceType: 'measure' },
        dateContext: { dateRole: 'DispatchedOn', dateTable: 'CalendarDim' },
        requiredTables: ['Shipments', 'CalendarDim'],
        requiredRelationships: []
      },
      schema: ambigSchema
    });
    assert.strictEqual(ambigPlan.status, 'CLARIFICATION_REQUIRED');
    assert.ok(ambigPlan.unresolvedRequirements.includes('relationshipPath'));
  }

  // 12. Unsupported aggregations & contradictory requirements
  {
    const badAgg = validateDaxPlan({
      plan: {
        intent: 'aggregation',
        metric: { name: 'WeightKg', table: 'Shipments', sourceType: 'numeric_column', aggregation: 'median' }
      },
      schema: SCHEMA_FLEET
    });
    assert.strictEqual(badAgg.passed, false);
    assert.ok(badAgg.errors.some((e) => e.code === 'unsupported_aggregation'));

    const nonNumAgg = validateDaxPlan({
      plan: {
        intent: 'aggregation',
        metric: { name: 'CarrierMode', table: 'Shipments', sourceType: 'numeric_column', aggregation: 'sum' }
      },
      schema: SCHEMA_FLEET
    });
    assert.strictEqual(nonNumAgg.passed, false);
    assert.ok(nonNumAgg.errors.some((e) => e.code === 'non_numeric_metric_column'));

    const badSort = validateDaxPlan({
      plan: {
        intent: 'ranking',
        metric: { name: 'Total Freight', table: 'Shipments', sourceType: 'measure' },
        sorting: { direction: 'descending', by: 'NonExistentField' },
        resultLimit: 0
      },
      schema: SCHEMA_FLEET
    });
    assert.strictEqual(badSort.passed, false);
    assert.ok(badSort.errors.some((e) => e.code === 'invalid_sort_field'));
    assert.ok(badSort.errors.some((e) => e.code === 'invalid_result_limit'));
  }

  // 13. Unresolved, unsupported, missing/partial metadata, malformed specifications
  {
    const unresSpec = understandQuery({ question: 'Show monthly performance', schema: SCHEMA_FLEET });
    const unresPlan = buildDaxPlan({ querySpec: unresSpec, schema: SCHEMA_FLEET });
    assert.strictEqual(unresPlan.status, 'CLARIFICATION_REQUIRED');

    const malformed = buildDaxPlan({ querySpec: null, schema: SCHEMA_FLEET });
    assert.strictEqual(malformed.status, 'UNSUPPORTED');
    assert.strictEqual(malformed.validation.errors[0].code, 'malformed_query_spec');

    const partialRelSchema = { ...SCHEMA_FLEET, relationshipDiscoveryStatus: 'partial' };
    const partialRelPlan = validateDaxPlan({
      plan: {
        intent: 'breakdown',
        metric: { name: 'Total Freight', table: 'Shipments', sourceType: 'measure' },
        dimensions: [{ tableName: 'CalendarDim', columnName: 'MonthLabel' }],
        requiredTables: ['Shipments', 'CalendarDim']
      },
      schema: partialRelSchema
    });
    assert.strictEqual(partialRelPlan.status, 'CLARIFICATION_REQUIRED');
    assert.ok(partialRelPlan.warnings.some((w) => w.code === 'incomplete_relationship_metadata'));

    const missingSchema = validateDaxPlan({
      plan: { intent: 'scalar', metric: { name: 'Total Freight', sourceType: 'measure' } },
      schema: { tables: [] }
    });
    assert.strictEqual(missingSchema.status, 'CLARIFICATION_REQUIRED');
  }

  // 14. Determinism & Input immutability
  {
    const spec = understandQuery({ question: 'Top 5 HubCode by Total Freight descending', schema: SCHEMA_FLEET });
    const frozenSpec = JSON.parse(JSON.stringify(spec));
    Object.freeze(frozenSpec);
    Object.freeze(frozenSpec.intent);
    Object.freeze(frozenSpec.dimensions);
    const p1 = buildDaxPlan({ querySpec: frozenSpec, schema: SCHEMA_FLEET });
    const p2 = buildDaxPlan({ querySpec: frozenSpec, schema: SCHEMA_FLEET });
    assert.deepStrictEqual(p1, p2);
  }

  // 15. Multi-hop relationship path completeness (A through H)
  {
    const MULTI_HOP_SCHEMA = {
      tables: [
        { name: 'FactA', columns: [{ name: 'KeyB', dataType: 'Int64' }, { name: 'AltKeyC', dataType: 'Int64' }, { name: 'MetricVal', dataType: 'Double' }] },
        { name: 'BridgeB', columns: [{ name: 'KeyB', dataType: 'Int64' }, { name: 'KeyC', dataType: 'Int64' }] },
        { name: 'DimC', columns: [{ name: 'KeyC', dataType: 'Int64' }, { name: 'KeyD', dataType: 'Int64' }, { name: 'LabelC', dataType: 'String' }] },
        { name: 'DimD', columns: [{ name: 'KeyD', dataType: 'Int64' }, { name: 'LabelD', dataType: 'String' }] },
        { name: 'IsolatedE', columns: [{ name: 'LabelE', dataType: 'String' }] }
      ],
      measures: [{ name: 'Sum Metric', tableName: 'FactA', expression: "SUM('FactA'[MetricVal])" }],
      relationships: [
        { fromTable: 'FactA', fromColumn: 'KeyB', toTable: 'BridgeB', toColumn: 'KeyB', isActive: true, cardinality: 'Many-to-One', crossFilterDirection: 'Single' },
        { fromTable: 'BridgeB', fromColumn: 'KeyC', toTable: 'DimC', toColumn: 'KeyC', isActive: true, cardinality: 'Many-to-One', crossFilterDirection: 'Single' },
        { fromTable: 'DimC', fromColumn: 'KeyD', toTable: 'DimD', toColumn: 'KeyD', isActive: true, cardinality: 'Many-to-One', crossFilterDirection: 'Single' },
        { fromTable: 'FactA', fromColumn: 'AltKeyC', toTable: 'DimC', toColumn: 'KeyC', isActive: false, cardinality: 'Many-to-One', crossFilterDirection: 'Single' }
      ],
      relationshipDiscoveryStatus: 'complete'
    };

    // A. Two tables with one direct active relationship
    const planA = buildDaxPlan({
      querySpec: { status: 'READY', intent: { primary: 'breakdown' }, metric: { name: 'Sum Metric', tableName: 'FactA', kind: 'measure' }, dimensions: [], requiredTables: ['FactA', 'BridgeB'] },
      schema: MULTI_HOP_SCHEMA
    });
    assert.strictEqual(planA.status, 'READY');
    assert.strictEqual(planA.requiredRelationships.length, 1);
    assert.strictEqual(planA.intermediateTables.length, 0);

    // B & H. Three tables connected by two active relationships; intermediate table (BridgeB) not explicitly requested
    const planBH = buildDaxPlan({
      querySpec: { status: 'READY', intent: { primary: 'breakdown' }, metric: { name: 'Sum Metric', tableName: 'FactA', kind: 'measure' }, dimensions: [{ tableName: 'DimC', columnName: 'LabelC' }], requiredTables: ['FactA', 'DimC'] },
      schema: MULTI_HOP_SCHEMA
    });
    assert.strictEqual(planBH.status, 'READY');
    assert.strictEqual(planBH.requiredRelationships.length, 2);
    assert.deepStrictEqual(planBH.intermediateTables, ['BridgeB']);
    assert.deepStrictEqual(planBH.relationshipPaths[0].tables, ['FactA', 'BridgeB', 'DimC']);

    // C. Four tables with multiple intermediate nodes (FactA -> BridgeB -> DimC -> DimD)
    const planC = buildDaxPlan({
      querySpec: { status: 'READY', intent: { primary: 'breakdown' }, metric: { name: 'Sum Metric', tableName: 'FactA', kind: 'measure' }, dimensions: [{ tableName: 'DimD', columnName: 'LabelD' }], requiredTables: ['FactA', 'DimD'] },
      schema: MULTI_HOP_SCHEMA
    });
    assert.strictEqual(planC.status, 'READY');
    assert.strictEqual(planC.requiredRelationships.length, 3);
    assert.deepStrictEqual(planC.intermediateTables, ['BridgeB', 'DimC']);
    assert.deepStrictEqual(planC.relationshipPaths[0].tables, ['FactA', 'BridgeB', 'DimC', 'DimD']);

    // D. Disconnected required tables
    const planD = buildDaxPlan({
      querySpec: { status: 'READY', intent: { primary: 'breakdown' }, metric: { name: 'Sum Metric', tableName: 'FactA', kind: 'measure' }, dimensions: [{ tableName: 'IsolatedE', columnName: 'LabelE' }], requiredTables: ['FactA', 'IsolatedE'] },
      schema: MULTI_HOP_SCHEMA
    });
    assert.strictEqual(planD.status, 'UNSUPPORTED');
    assert.ok(planD.validation.errors.some((e) => e.code === 'disconnected_tables'));

    // E. Multiple valid active paths requiring ambiguity handling (no arbitrary selection)
    const AMBIG_SCHEMA = {
      ...MULTI_HOP_SCHEMA,
      relationships: [
        ...MULTI_HOP_SCHEMA.relationships.slice(0, 3),
        { fromTable: 'FactA', fromColumn: 'AltKeyC', toTable: 'DimC', toColumn: 'KeyC', isActive: true, cardinality: 'Many-to-One', crossFilterDirection: 'Single' }
      ]
    };
    const planE = buildDaxPlan({
      querySpec: { status: 'READY', intent: { primary: 'breakdown' }, metric: { name: 'Sum Metric', tableName: 'FactA', kind: 'measure' }, dimensions: [{ tableName: 'DimC', columnName: 'LabelC' }], requiredTables: ['FactA', 'DimC'] },
      schema: AMBIG_SCHEMA
    });
    assert.strictEqual(planE.status, 'CLARIFICATION_REQUIRED');
    assert.ok(planE.unresolvedRequirements.includes('relationshipPath'));
    assert.strictEqual(planE.requiredRelationships.length, 0);

    // F. Inactive-only relationship path (requires USERELATIONSHIP unless explicitly authorized)
    const INACTIVE_ONLY_SCHEMA = {
      ...MULTI_HOP_SCHEMA,
      relationships: [
        { fromTable: 'FactA', fromColumn: 'AltKeyC', toTable: 'DimC', toColumn: 'KeyC', isActive: false, cardinality: 'Many-to-One', crossFilterDirection: 'Single' },
        { fromTable: 'DimC', fromColumn: 'KeyD', toTable: 'DimD', toColumn: 'KeyD', isActive: true, cardinality: 'Many-to-One', crossFilterDirection: 'Single' }
      ]
    };
    const planF_blocked = buildDaxPlan({
      querySpec: { status: 'READY', intent: { primary: 'breakdown' }, metric: { name: 'Sum Metric', tableName: 'FactA', kind: 'measure' }, dimensions: [{ tableName: 'DimC', columnName: 'LabelC' }], requiredTables: ['FactA', 'DimC'] },
      schema: INACTIVE_ONLY_SCHEMA
    });
    assert.strictEqual(planF_blocked.status, 'CLARIFICATION_REQUIRED');
    assert.ok(planF_blocked.unresolvedRequirements.includes('relationshipPath'));

    const planF_explicit = buildDaxPlan({
      querySpec: {
        status: 'READY',
        intent: { primary: 'breakdown' },
        metric: { name: 'Sum Metric', tableName: 'FactA', kind: 'measure' },
        dimensions: [{ tableName: 'DimC', columnName: 'LabelC' }],
        requiredTables: ['FactA', 'DimC'],
        explicitUseRelationships: [{ fromTable: 'FactA', fromColumn: 'AltKeyC', toTable: 'DimC', toColumn: 'KeyC' }]
      },
      schema: INACTIVE_ONLY_SCHEMA
    });
    assert.strictEqual(planF_explicit.status, 'READY');
    assert.strictEqual(planF_explicit.requiredRelationships.length, 1);
    assert.strictEqual(planF_explicit.requiredRelationships[0].requiresUseRelationship, true);

    // G. Path with mixed active and inactive edges (FactA -> DimC [inactive] -> DimD [active])
    const planG_blocked = buildDaxPlan({
      querySpec: { status: 'READY', intent: { primary: 'breakdown' }, metric: { name: 'Sum Metric', tableName: 'FactA', kind: 'measure' }, dimensions: [{ tableName: 'DimD', columnName: 'LabelD' }], requiredTables: ['FactA', 'DimD'] },
      schema: INACTIVE_ONLY_SCHEMA
    });
    assert.strictEqual(planG_blocked.status, 'CLARIFICATION_REQUIRED');
    assert.ok(planG_blocked.unresolvedRequirements.includes('relationshipPath'));

    const planG_explicit = buildDaxPlan({
      querySpec: {
        status: 'READY',
        intent: { primary: 'breakdown' },
        metric: { name: 'Sum Metric', tableName: 'FactA', kind: 'measure' },
        dimensions: [{ tableName: 'DimD', columnName: 'LabelD' }],
        requiredTables: ['FactA', 'DimD'],
        explicitUseRelationships: [{ fromTable: 'FactA', fromColumn: 'AltKeyC', toTable: 'DimC', toColumn: 'KeyC' }]
      },
      schema: INACTIVE_ONLY_SCHEMA
    });
    assert.strictEqual(planG_explicit.status, 'READY');
    assert.strictEqual(planG_explicit.requiredRelationships.length, 2);
    assert.deepStrictEqual(planG_explicit.intermediateTables, ['DimC']);
    assert.strictEqual(planG_explicit.relationshipPaths[0].usesInactive, true);
  }

  // 16. Stage D & E & Grounded Execution Integration
  {
    // Bounded context excludes unrelated tables/measures
    const spec = understandQuery({ question: 'Total Freight by HubCode', schema: SCHEMA_FLEET });
    const plan = buildDaxPlan({ querySpec: spec, schema: SCHEMA_FLEET });
    const bounded = buildBoundedPlanContext({ plan, schema: SCHEMA_FLEET });
    assert.ok(bounded.tables.some((t) => t.name === 'Shipments'));
    assert.ok(!bounded.tables.some((t) => t.name === 'UnlinkedNotes'));
    const prompt = buildSystemPrompt('Total Freight by HubCode', SCHEMA_FLEET, spec, plan);
    assert.ok(prompt.includes('VALIDATED DETERMINISTIC DAX PLAN'));
    assert.ok(!prompt.includes("Table: 'UnlinkedNotes'"));

    // Post-generation validateDaxAgainstPlan catches misalignment & passes valid DAX
    const validCheck = validateDaxAgainstPlan({
      dax: "EVALUATE SUMMARIZECOLUMNS('Shipments'[HubCode], \"Freight\", [Total Freight])",
      plan
    });
    assert.strictEqual(validCheck.valid, true);

    const missingDimCheck = validateDaxAgainstPlan({
      dax: "EVALUATE ROW(\"Freight\", [Total Freight])",
      plan
    });
    assert.strictEqual(missingDimCheck.valid, false);
    assert.ok(missingDimCheck.issues.some((i) => i.code === 'missing_planned_dimension'));

    // executeGroundedAsk integration: invalid/disconnected plan never calls Gemini; misaligned DAX never calls MCP
    async function testIntegration() {
      let geminiCalls = 0;
      let mcpCalls = 0;

      const blockedPlan = await executeGroundedAsk({
        question: 'Total Freight by NoteCategory',
        schema: SCHEMA_FLEET,
        generateDaxFn: async () => { geminiCalls++; return { status: 'supported', dax: '' }; },
        executeDaxFn: async () => { mcpCalls++; return { columns: [], rows: [] }; }
      });
      assert.strictEqual(blockedPlan.blocked, true);
      assert.strictEqual(geminiCalls, 0);
      assert.strictEqual(mcpCalls, 0);

      const misalignedExec = await executeGroundedAsk({
        question: 'Total Freight by HubCode',
        schema: SCHEMA_FLEET,
        generateDaxFn: async () => {
          geminiCalls++;
          return { status: 'supported', dax: "EVALUATE ROW(\"Freight\", [Total Freight])" };
        },
        executeDaxFn: async () => { mcpCalls++; return { columns: [], rows: [] }; }
      });
      assert.strictEqual(misalignedExec.blocked, true);
      assert.strictEqual(misalignedExec.failureType, 'DAX_VALIDATION_ERROR');
      assert.strictEqual(geminiCalls, 1);
      assert.strictEqual(mcpCalls, 0);

      const genErr = await executeGroundedAsk({
        question: 'Total Freight by HubCode',
        schema: SCHEMA_FLEET,
        generateDaxFn: async () => { geminiCalls++; throw new Error('Simulated 503'); },
        executeDaxFn: async () => { mcpCalls++; return { columns: [], rows: [] }; }
      });
      assert.strictEqual(genErr.blocked, true);
      assert.strictEqual(genErr.failureType, 'GENERATION_ERROR');
      assert.strictEqual(mcpCalls, 0);

      const validExec = await executeGroundedAsk({
        question: 'Total Freight by HubCode',
        schema: SCHEMA_FLEET,
        generateDaxFn: async (_q, _s, _qs, receivedPlan) => {
          geminiCalls++;
          assert.ok(receivedPlan && receivedPlan.status === 'READY');
          return {
            status: 'supported',
            dax: "EVALUATE SUMMARIZECOLUMNS('Shipments'[HubCode], \"Freight\", [Total Freight])"
          };
        },
        executeDaxFn: async () => {
          mcpCalls++;
          return { columns: ['HubCode', 'Freight'], rows: [{ HubCode: 'HUB-A', Freight: 500 }] };
        }
      });
      assert.strictEqual(validExec.blocked, false);
      assert.strictEqual(mcpCalls, 1);
      assert.ok(validExec.daxPlan && validExec.daxPlan.operation);
      assert.strictEqual(validExec.daxPlan.metric, 'Total Freight');
    }
    return testIntegration();
  }
}

Promise.resolve(runTests())
  .then(() => console.log('ALL PHASE 3 STEP 5D DAX PLANNING & INTEGRATION TESTS PASSED (23/23).'))
  .catch((err) => {
    console.error('TEST FAILURE:', err);
    process.exit(1);
  });
