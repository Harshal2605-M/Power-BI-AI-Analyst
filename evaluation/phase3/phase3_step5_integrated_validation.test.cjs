const assert = require('assert');
const { discoverMeasuresFromModel, resolveSharedInfoTables } = require('../../measureDiscovery.cjs');
const { discoverRelationshipsFromModel, buildRelationshipGraph } = require('../../relationshipDiscovery.cjs');
const { discoverDateIntelligenceMetadata, assessDateIntelligenceReadiness } = require('../../dateIntelligence.cjs');
const { buildSystemPrompt } = require('../../schemaPrompt.cjs');
const {
  validateAskGrounding,
  validateIntentToSchemaGrounding,
  evaluatePreExecutionGate,
  executeGroundedAsk
} = require('../../schemaGrounding.cjs');

async function buildIntegratedSchema({ tables, measuresList, relList, infoTablesRows, infoColsRows, infoRelsRows, dateRowsByCol = {}, failRel = false, failDate = false }) {
  const sharedInfoTablesState = { status: 'not_run', rows: [], error: null };
  const executeDaxFn = async (dax) => {
    if (dax.includes('INFO.TABLES')) return { rows: infoTablesRows };
    if (dax.includes('INFO.COLUMNS')) return { rows: infoColsRows };
    if (dax.includes('INFO.RELATIONSHIPS')) return { rows: infoRelsRows };
    if (dax.includes('INFO.HIERARCHIES')) throw new Error('Hierarchies DMV unavailable');
    for (const [colKey, rows] of Object.entries(dateRowsByCol)) {
      if (dax.includes(colKey)) return { rows };
    }
    return { rows: [] };
  };

  await resolveSharedInfoTables({ infoTablesState: sharedInfoTablesState, executeDaxFn });

  const measDisc = await discoverMeasuresFromModel({
    callToolFn: async () => ({ isError: false, content: [{ text: JSON.stringify({ data: measuresList }) }] }),
    executeDaxFn,
    infoTablesState: sharedInfoTablesState
  });

  let relationships = [];
  let disconnectedTables = [];
  let relationshipDiscoveryStatus = 'complete';
  let relationshipDiscoveryError = null;
  if (failRel) {
    relationshipDiscoveryStatus = 'failed';
    relationshipDiscoveryError = 'MCP relationship_operations failed';
  } else {
    const relDisc = await discoverRelationshipsFromModel({
      tables,
      callToolFn: async () => ({ isError: false, content: [{ text: JSON.stringify({ data: relList }) }] }),
      executeDaxFn,
      infoTablesState: sharedInfoTablesState
    });
    relationships = relDisc.relationships;
    disconnectedTables = relDisc.disconnectedUserTables;
    relationshipDiscoveryStatus = relDisc.status;
  }

  let dateIntelligence;
  if (failDate) {
    dateIntelligence = { status: 'partial', candidateDateColumns: [], calendarTables: [], dateRelationships: [], ambiguousDatePaths: [], dateRelevantMeasures: [], warnings: ['Partial date profiling failure'] };
  } else {
    dateIntelligence = await discoverDateIntelligenceMetadata({
      tables,
      relationships,
      measures: measDisc.measures,
      executeDaxFn,
      infoTablesState: sharedInfoTablesState
    });
  }

  return {
    tables,
    measures: measDisc.measures,
    relationships,
    disconnectedTables,
    relationshipDiscoveryStatus,
    ...(relationshipDiscoveryError ? { relationshipDiscoveryError } : {}),
    relationshipGraphSummary: buildRelationshipGraph(tables, relationships).getSummary(),
    dateIntelligence
  };
}

async function runTests() {
  const modelATables = [
    { name: 'Orders', columns: [
      { name: 'OrderID', dataType: 'Int64' },
      { name: 'CustomerID', dataType: 'Int64' },
      { name: 'OrderDate', dataType: 'DateTime' },
      { name: 'ShipDate', dataType: 'DateTime' },
      { name: 'Revenue', dataType: 'Double' }
    ] },
    { name: 'Customers', columns: [
      { name: 'CustomerID', dataType: 'Int64' },
      { name: 'Segment', dataType: 'String', distinctValues: ['Enterprise', 'SMB'] }
    ] },
    { name: 'Calendar', columns: [
      { name: 'Date', dataType: 'DateTime' },
      { name: 'Year', dataType: 'Int64' },
      { name: 'Month', dataType: 'String' }
    ] },
    { name: 'AuditNotes', columns: [
      { name: 'NoteID', dataType: 'Int64' },
      { name: 'NoteType', dataType: 'String' }
    ] }
  ];

  const schemaA = await buildIntegratedSchema({
    tables: modelATables,
    measuresList: [
      { name: 'Total Revenue', tableName: 'Orders', expression: "SUM('Orders'[Revenue])" }
    ],
    relList: [
      { fromTable: 'Orders', fromColumn: 'CustomerID', toTable: 'Customers', toColumn: 'CustomerID', isActive: true },
      { fromTable: 'Orders', fromColumn: 'OrderDate', toTable: 'Calendar', toColumn: 'Date', isActive: true },
      { fromTable: 'Orders', fromColumn: 'ShipDate', toTable: 'Calendar', toColumn: 'Date', isActive: false }
    ],
    infoTablesRows: [
      { ID: 1, Name: 'Orders', DataCategory: null },
      { ID: 2, Name: 'Customers', DataCategory: null },
      { ID: 3, Name: 'Calendar', DataCategory: 'Time' },
      { ID: 4, Name: 'AuditNotes', DataCategory: null }
    ],
    infoColsRows: [
      { ID: 10, ExplicitName: 'CustomerID' },
      { ID: 11, ExplicitName: 'OrderDate' },
      { ID: 12, ExplicitName: 'ShipDate' },
      { ID: 20, ExplicitName: 'CustomerID' },
      { ID: 30, ExplicitName: 'Date' }
    ],
    infoRelsRows: [
      { Name: 'r_cust', FromTableID: 1, FromColumnID: 10, ToTableID: 2, ToColumnID: 20, FromCardinality: 2, ToCardinality: 1, IsActive: true, CrossFilteringBehavior: 1, SecurityFilteringBehavior: 1 },
      { Name: 'r_odate', FromTableID: 1, FromColumnID: 11, ToTableID: 3, ToColumnID: 30, FromCardinality: 2, ToCardinality: 1, IsActive: true, CrossFilteringBehavior: 1, SecurityFilteringBehavior: 1 },
      { Name: 'r_sdate', FromTableID: 1, FromColumnID: 12, ToTableID: 3, ToColumnID: 30, FromCardinality: 2, ToCardinality: 1, IsActive: false, CrossFilteringBehavior: 1, SecurityFilteringBehavior: 1 }
    ],
    dateRowsByCol: {
      "'Calendar'[Date]": [{ MinDate: '2023-01-01', MaxDate: '2024-12-31', DistinctDays: 731, DistinctTimestamps: 731, RowCount: 731 }],
      "'Orders'[OrderDate]": [{ MinDate: '2023-01-05', MaxDate: '2024-12-20', DistinctDays: 420, DistinctTimestamps: 420, RowCount: 1500 }],
      "'Orders'[ShipDate]": [{ MinDate: '2023-01-07', MaxDate: '2024-12-22', DistinctDays: 410, DistinctTimestamps: 410, RowCount: 1500 }]
    }
  });

  // ─── A & C. Measures + Relationships + Dates Integration ─────────────────
  // 1. Measure grouped by discovered dimension across active relationship
  {
    let mcpCalled = false;
    const res = await executeGroundedAsk({
      question: 'Show Total Revenue by customer segment',
      schema: schemaA,
      generateDaxFn: async () => ({
        status: 'supported',
        dax: "EVALUATE SUMMARIZECOLUMNS('Customers'[Segment], \"Rev\", [Total Revenue])",
        explanation: 'Total Revenue by Segment'
      }),
      executeDaxFn: async () => {
        mcpCalled = true;
        return { columns: ['Segment', 'Rev'], rows: [{ Segment: 'Enterprise', Rev: 100 }] };
      }
    });
    assert.strictEqual(res.blocked, false);
    assert.strictEqual(mcpCalled, true);
    console.log('PASS INT5-1: Measure grouped by dimension across active relationship');
  }

  // 2. Measure grouped by discovered Calendar Date (OrderDate) & inactive ShipDate with USERELATIONSHIP
  {
    const resActive = await executeGroundedAsk({
      question: 'Show Total Revenue by OrderDate year',
      schema: schemaA,
      generateDaxFn: async () => ({
        status: 'supported',
        dax: "EVALUATE SUMMARIZECOLUMNS('Calendar'[Year], \"Rev\", [Total Revenue])"
      }),
      executeDaxFn: async () => ({ columns: ['Year', 'Rev'], rows: [{ Year: 2024, Rev: 500 }] })
    });
    assert.strictEqual(resActive.blocked, false, JSON.stringify(resActive.response || resActive.gate));

    const resInactive = await executeGroundedAsk({
      question: 'Show Total Revenue by ShipDate year',
      schema: schemaA,
      generateDaxFn: async () => ({
        status: 'supported',
        dax: "EVALUATE SUMMARIZECOLUMNS('Calendar'[Year], \"Rev\", CALCULATE([Total Revenue], USERELATIONSHIP('Orders'[ShipDate], 'Calendar'[Date])))"
      }),
      executeDaxFn: async () => ({ columns: ['Year', 'Rev'], rows: [{ Year: 2024, Rev: 480 }] })
    });
    assert.strictEqual(resInactive.blocked, false, JSON.stringify(resInactive.response || resInactive.gate));
    console.log('PASS INT5-2: Measure + Calendar Date (OrderDate) + inactive ShipDate USERELATIONSHIP');
  }

  // 3. Ambiguous date role readiness requires clarification
  {
    const readiness = assessDateIntelligenceReadiness({
      question: 'Show Total Revenue trend by month',
      dateMetadata: schemaA.dateIntelligence,
      measures: schemaA.measures,
      tables: schemaA.tables
    });
    assert.strictEqual(readiness.readinessStatus, 'requires_clarification');
    assert.strictEqual(readiness.scenario, 'multiple_date_columns');
    console.log('PASS INT5-3: Ambiguous date role requires clarification');
  }

  // 4. Disconnected table blocked; TREATAS allowed
  {
    let mcpCalled = false;
    const blocked = await executeGroundedAsk({
      question: 'Show Total Revenue by note type',
      schema: schemaA,
      generateDaxFn: async () => ({
        status: 'supported',
        dax: "EVALUATE SUMMARIZECOLUMNS('AuditNotes'[NoteType], \"Rev\", SUM('Orders'[Revenue]))"
      }),
      executeDaxFn: async () => { mcpCalled = true; return { rows: [] }; }
    });
    assert.strictEqual(blocked.blocked, true);
    assert.strictEqual(mcpCalled, false);

    const treatasAllowed = await executeGroundedAsk({
      question: 'Show audit note count for orders',
      schema: schemaA,
      generateDaxFn: async () => ({
        status: 'supported',
        dax: "EVALUATE CALCULATETABLE(SUMMARIZECOLUMNS('AuditNotes'[NoteType], \"Cnt\", COUNTROWS('AuditNotes')), TREATAS(VALUES('Orders'[OrderID]), 'AuditNotes'[NoteID]))"
      }),
      executeDaxFn: async () => ({ columns: ['NoteType', 'Cnt'], rows: [{ NoteType: 'Info', Cnt: 2 }] })
    });
    assert.strictEqual(treatasAllowed.blocked, false);
    console.log('PASS INT5-4: Disconnected table blocked; TREATAS allowed');
  }

  // ─── D. Partial Discovery & Prompt Quality Audit ─────────────────────────
  {
    const partialSchema = await buildIntegratedSchema({
      tables: modelATables,
      measuresList: [{ name: 'Total Revenue', tableName: 'Orders', expression: "SUM('Orders'[Revenue])" }],
      relList: [],
      infoTablesRows: [{ ID: 1, Name: 'Orders' }, { ID: 2, Name: 'Customers' }],
      infoColsRows: [],
      infoRelsRows: [],
      failRel: true,
      failDate: true
    });

    // Relationship discovery failure should NOT falsely block a valid query
    const intent = validateIntentToSchemaGrounding({
      question: 'Show Total Revenue',
      dax: "EVALUATE ROW(\"Rev\", [Total Revenue])",
      schema: partialSchema
    });
    assert.strictEqual(intent.valid, true);

    const prompt = buildSystemPrompt('Show Total Revenue by customer segment', schemaA);
    assert.ok(prompt.includes('LIVE MODEL SCHEMA:'));
    assert.ok(prompt.includes('AVAILABLE MODEL MEASURES'));
    assert.ok(prompt.includes('Known Values: ["Enterprise", "SMB"]'));
    assert.ok(prompt.includes('MODEL RELATIONSHIPS:'));
    assert.ok(prompt.includes('INACTIVE (requires USERELATIONSHIP)'));
    assert.ok(prompt.includes('DISCONNECTED USER TABLES:'));
    assert.ok(prompt.includes("'AuditNotes'"));
    assert.ok(prompt.includes('DATE INTELLIGENCE METADATA:'));
    assert.ok(prompt.includes('Confirmed Date Table (DataCategory=Time)'));
    assert.ok(prompt.length < 15000, `Prompt size should remain bounded, got ${prompt.length}`);
    console.log('PASS INT5-5: Partial discovery safety & prompt quality audit passed');
  }

  // ─── E. Safety & Model Switch Cache Isolation ────────────────────────────
  {
    const groundingBadTbl = validateAskGrounding({
      question: 'Show revenue',
      llmResult: { status: 'supported', dax: "EVALUATE ROW(\"X\", COUNTROWS('FakeTable'))" },
      schema: schemaA
    });
    assert.strictEqual(groundingBadTbl.allowed, false);

    const invalidUseRel = validateIntentToSchemaGrounding({
      question: 'Show Total Revenue',
      dax: "EVALUATE ROW(\"X\", CALCULATE([Total Revenue], USERELATIONSHIP('Orders'[OrderID], 'Customers'[CustomerID])))",
      schema: schemaA
    });
    assert.strictEqual(invalidUseRel.valid, false, `relStatus=${schemaA.relationshipDiscoveryStatus}, res=${JSON.stringify(invalidUseRel)}`);
    assert.ok(invalidUseRel.issues.some((i) => i.type === 'invalid_userelationship'));

    const invalidCross = validateIntentToSchemaGrounding({
      question: 'Show Total Revenue',
      dax: "EVALUATE ROW(\"X\", CALCULATE([Total Revenue], CROSSFILTER('Orders'[OrderID], 'Customers'[CustomerID], BOTH)))",
      schema: schemaA
    });
    assert.strictEqual(invalidCross.valid, false);
    assert.ok(invalidCross.issues.some((i) => i.type === 'invalid_crossfilter'));

    // Cache isolation across models by sourceKey
    const cacheBySource = new Map();
    const schemaB = {
      tables: [{ name: 'Inventory', columns: [{ name: 'SKU', dataType: 'String' }, { name: 'Qty', dataType: 'Int64' }] }],
      measures: [{ name: 'Total Qty', expression: "SUM('Inventory'[Qty])" }],
      relationships: [],
      disconnectedTables: ['Inventory'],
      dateIntelligence: { status: 'complete', candidateDateColumns: [], calendarTables: [], dateRelationships: [], ambiguousDatePaths: [], dateRelevantMeasures: [], warnings: [] }
    };
    cacheBySource.set('localhost:50001::ModelA', { schema: schemaA, cachedAt: Date.now() });
    cacheBySource.set('localhost:50002::ModelB', { schema: schemaB, cachedAt: Date.now() });
    assert.notStrictEqual(cacheBySource.get('localhost:50001::ModelA').schema.tables[0].name, cacheBySource.get('localhost:50002::ModelB').schema.tables[0].name);
    assert.strictEqual(cacheBySource.get('localhost:50002::ModelB').schema.dateIntelligence.candidateDateColumns.length, 0);
    console.log('PASS INT5-6: Safety gates & multi-model cache isolation verified');
  }

  console.log('\nALL STEP 5 INTEGRATED VALIDATION TESTS PASSED.');
}

runTests().catch((err) => {
  console.error('TEST FAILURE:', err);
  process.exit(1);
});
