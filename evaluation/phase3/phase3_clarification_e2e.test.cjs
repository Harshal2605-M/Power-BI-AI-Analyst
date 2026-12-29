const assert = require('assert');
const { executeGroundedAsk } = require('../../schemaGrounding.cjs');

const E2E_SCHEMA = {
  tables: [
    {
      name: 'Orders',
      columns: [
        { name: 'OrderID', dataType: 'Int64' },
        { name: 'OrderDate', dataType: 'DateTime' },
        { name: 'ShipDate', dataType: 'DateTime' },
        { name: 'Amount', dataType: 'Double' }
      ]
    },
    {
      name: 'Calendar',
      columns: [
        { name: 'Date', dataType: 'DateTime' },
        { name: 'MonthYear', dataType: 'String' }
      ]
    }
  ],
  measures: [
    { name: 'Total Revenue', tableName: 'Orders', expression: "SUM('Orders'[Amount])" },
    { name: 'Order Count', tableName: 'Orders', expression: "COUNTROWS('Orders')" }
  ],
  relationships: [
    { fromTable: 'Orders', fromColumn: 'OrderDate', toTable: 'Calendar', toColumn: 'Date', cardinality: 'Many-to-One', isActive: true, crossFilterDirection: 'Single' },
    { fromTable: 'Orders', fromColumn: 'ShipDate', toTable: 'Calendar', toColumn: 'Date', cardinality: 'Many-to-One', isActive: false, crossFilterDirection: 'Single' }
  ],
  disconnectedTables: [],
  relationshipDiscoveryStatus: 'complete',
  dateIntelligence: {
    status: 'complete',
    calendarTables: [
      { tableName: 'Calendar', dateColumn: 'Date', isMarkedDateTable: true, isConnected: true, activeRelationships: 1, inactiveRelationships: 1, minDate: '2024-01-01', maxDate: '2024-12-31' }
    ],
    candidateDateColumns: [
      { tableName: 'Calendar', columnName: 'Date', dataType: 'DateTime', role: 'dedicated_calendar', minDate: '2024-01-01', maxDate: '2024-12-31' },
      { tableName: 'Orders', columnName: 'OrderDate', dataType: 'DateTime', role: 'transaction_date', minDate: '2024-01-01', maxDate: '2024-12-31' },
      { tableName: 'Orders', columnName: 'ShipDate', dataType: 'DateTime', role: 'event_or_lifecycle_date', minDate: '2024-01-02', maxDate: '2024-12-31' }
    ],
    dateRelationships: [
      { fromTable: 'Orders', fromColumn: 'OrderDate', toTable: 'Calendar', toColumn: 'Date', cardinality: 'Many-to-One', isActive: true, crossFilterDirection: 'Single' },
      { fromTable: 'Orders', fromColumn: 'ShipDate', toTable: 'Calendar', toColumn: 'Date', cardinality: 'Many-to-One', isActive: false, crossFilterDirection: 'Single' }
    ],
    ambiguousDatePaths: []
  }
};

async function runTests() {
  let geminiCalls = 0;
  let mcpCalls = 0;
  let lastPromptQuestion = null;

  const generateDaxFn = async (q) => {
    geminiCalls++;
    lastPromptQuestion = q;
    return {
      status: 'supported',
      dax: "EVALUATE SUMMARIZECOLUMNS('Calendar'[MonthYear], \"Revenue\", [Total Revenue])",
      explanation: 'Monthly Total Revenue by OrderDate'
    };
  };

  const executeDaxFn = async () => {
    mcpCalls++;
    return {
      columns: ['MonthYear', 'Revenue'],
      rows: [{ MonthYear: 'Jan 2024', Revenue: 1000 }]
    };
  };

  // Turn 1: "Show monthly performance." -> CLARIFICATION_REQUIRED (metric)
  const turn1 = await executeGroundedAsk({
    question: 'Show monthly performance.',
    schema: E2E_SCHEMA,
    modelIdentity: 'Model_Live_A',
    generateDaxFn,
    executeDaxFn
  });
  assert.strictEqual(turn1.blocked, true);
  assert.strictEqual(turn1.response.outcome, 'CLARIFICATION_REQUIRED');
  assert.strictEqual(turn1.response.clarification.pendingSlot, 'metric');
  assert.strictEqual(geminiCalls, 0);
  assert.strictEqual(mcpCalls, 0);
  console.log('PASS E2E Turn 1: "Show monthly performance." -> metric clarification (0 Gemini, 0 MCP)');

  // Invalid option attempt -> rejected, stays on metric
  const invalidTurn = await executeGroundedAsk({
    question: 'InvalidMetric999',
    schema: E2E_SCHEMA,
    modelIdentity: 'Model_Live_A',
    clarificationContext: {
      sessionId: 'e2e_1',
      originalQuestion: turn1.response.clarification.originalQuestion,
      pendingSlot: turn1.response.clarification.pendingSlot,
      resolvedSlots: turn1.response.clarification.resolvedSlots,
      currentOptions: turn1.response.clarification.options,
      clarificationQuestion: turn1.response.clarification.question,
      clarificationHistory: turn1.response.clarification.clarificationHistory,
      modelIdentity: 'Model_Live_A'
    },
    generateDaxFn,
    executeDaxFn
  });
  assert.strictEqual(invalidTurn.blocked, true);
  assert.strictEqual(invalidTurn.response.reason, 'invalid_clarification_selection');
  assert.strictEqual(invalidTurn.response.clarification.pendingSlot, 'metric');
  assert.strictEqual(geminiCalls, 0);
  assert.strictEqual(mcpCalls, 0);
  console.log('PASS E2E Invalid Option: Rejected without advancing (0 Gemini, 0 MCP)');

  // Turn 2: Select metadata-grounded metric "Total Revenue" -> CLARIFICATION_REQUIRED (dateRole)
  const turn2 = await executeGroundedAsk({
    question: 'Total Revenue',
    schema: E2E_SCHEMA,
    modelIdentity: 'Model_Live_A',
    clarificationContext: {
      sessionId: 'e2e_1',
      originalQuestion: turn1.response.clarification.originalQuestion,
      pendingSlot: turn1.response.clarification.pendingSlot,
      resolvedSlots: turn1.response.clarification.resolvedSlots,
      currentOptions: turn1.response.clarification.options,
      clarificationQuestion: turn1.response.clarification.question,
      clarificationHistory: turn1.response.clarification.clarificationHistory,
      modelIdentity: 'Model_Live_A'
    },
    generateDaxFn,
    executeDaxFn
  });
  assert.strictEqual(turn2.blocked, true);
  assert.strictEqual(turn2.response.outcome, 'CLARIFICATION_REQUIRED');
  assert.strictEqual(turn2.response.clarification.pendingSlot, 'dateRole');
  assert.strictEqual(turn2.response.clarification.resolvedSlots.metric, 'Total Revenue');
  assert.strictEqual(turn2.response.clarification.originalQuestion, 'Show monthly performance.');
  assert.strictEqual(geminiCalls, 0);
  assert.strictEqual(mcpCalls, 0);
  console.log('PASS E2E Turn 2: "Total Revenue" -> dateRole clarification (0 Gemini, 0 MCP)');

  // Turn 3: Select metadata-grounded date role "OrderDate" -> READY -> Grounded Pipeline -> MCP
  const turn3 = await executeGroundedAsk({
    question: 'OrderDate',
    schema: E2E_SCHEMA,
    modelIdentity: 'Model_Live_A',
    clarificationContext: {
      sessionId: 'e2e_1',
      originalQuestion: turn2.response.clarification.originalQuestion,
      pendingSlot: turn2.response.clarification.pendingSlot,
      resolvedSlots: turn2.response.clarification.resolvedSlots,
      currentOptions: turn2.response.clarification.options,
      clarificationQuestion: turn2.response.clarification.question,
      clarificationHistory: turn2.response.clarification.clarificationHistory,
      modelIdentity: 'Model_Live_A'
    },
    generateDaxFn,
    executeDaxFn
  });
  assert.strictEqual(turn3.blocked, false);
  assert.strictEqual(geminiCalls, 1);
  assert.strictEqual(mcpCalls, 1);
  assert.ok(lastPromptQuestion.includes('Show monthly performance.'));
  assert.ok(lastPromptQuestion.includes('[metric: Total Revenue]'));
  assert.ok(lastPromptQuestion.includes('[dateRole: OrderDate]'));
  assert.strictEqual(turn3.queryResult.rows[0].Revenue, 1000);
  console.log('PASS E2E Turn 3: "OrderDate" -> READY -> Grounded Gemini + MCP execution succeeded');

  // Follow-up Recognition Suite: table="gold_final" -> "Order Date", ordinals, NL phrases, rejection, cancellation, new intent
  {
    const { evaluateClarification } = require('../../clarificationEngine.cjs');
    const TABLE_SCHEMA = {
      ...E2E_SCHEMA,
      tables: [
        ...E2E_SCHEMA.tables,
        {
          name: 'gold_final',
          columns: [
            { name: 'OrderDate', dataType: 'DateTime' },
            { name: 'ShipDate', dataType: 'DateTime' },
            { name: 'Amount', dataType: 'Decimal' }
          ]
        },
        {
          name: 'storage_forecast',
          columns: [
            { name: 'ForecastDate', dataType: 'DateTime' },
            { name: 'ProjectedCost', dataType: 'Decimal' }
          ]
        }
      ],
      relationships: [
        ...E2E_SCHEMA.relationships,
        { fromTable: 'gold_final', fromColumn: 'OrderDate', toTable: 'Calendar', toColumn: 'Date', cardinality: 'Many-to-One', isActive: true, crossFilterDirection: 'Single' },
        { fromTable: 'gold_final', fromColumn: 'ShipDate', toTable: 'Calendar', toColumn: 'Date', cardinality: 'Many-to-One', isActive: false, crossFilterDirection: 'Single' }
      ],
      dateIntelligence: {
        ...E2E_SCHEMA.dateIntelligence,
        candidateDateColumns: [
          { tableName: 'Calendar', columnName: 'Date', dataType: 'DateTime', role: 'dedicated_calendar', minDate: '2024-01-01', maxDate: '2024-12-31' },
          { tableName: 'gold_final', columnName: 'OrderDate', dataType: 'DateTime', role: 'transaction_date', minDate: '2024-01-01', maxDate: '2024-12-31' },
          { tableName: 'gold_final', columnName: 'ShipDate', dataType: 'DateTime', role: 'event_or_lifecycle_date', minDate: '2024-01-02', maxDate: '2024-12-31' }
        ],
        dateRelationships: [
          { fromTable: 'gold_final', fromColumn: 'OrderDate', toTable: 'Calendar', toColumn: 'Date', cardinality: 'Many-to-One', isActive: true, crossFilterDirection: 'Single' },
          { fromTable: 'gold_final', fromColumn: 'ShipDate', toTable: 'Calendar', toColumn: 'Date', cardinality: 'Many-to-One', isActive: false, crossFilterDirection: 'Single' }
        ]
      }
    };

    const tableOpts = [
      { label: 'gold_final', value: 'gold_final', kind: 'table' },
      { label: 'storage_forecast', value: 'storage_forecast', kind: 'table' }
    ];

    // 1. "gold_final" resolves pending table slot -> next clarification (metric) with originalQuestion preserved
    const prevTableCtx = {
      sessionId: 'e2e_tbl',
      originalQuestion: 'Show monthly performance.',
      pendingSlot: 'table',
      resolvedSlots: {},
      currentOptions: tableOpts,
      clarificationQuestion: 'Which table should I use?',
      clarificationHistory: [],
      modelIdentity: 'Model_Live_A'
    };
    const rTable = evaluateClarification({
      question: 'gold_final',
      schema: TABLE_SCHEMA,
      previousContext: prevTableCtx,
      modelIdentity: 'Model_Live_A'
    });
    assert.strictEqual(rTable.outcome, 'CLARIFICATION_REQUIRED');
    assert.strictEqual(rTable.resolvedSlots.table, 'gold_final');
    assert.strictEqual(rTable.originalQuestion, 'Show monthly performance.');
    assert.strictEqual(rTable.pendingSlot, 'metric');
    console.log('PASS E2E Follow-Up 1: "gold_final" resolved pending table slot and preserved originalQuestion');

    // 2. Full sequence through executeGroundedAsk: table="gold_final" (already resolved metric="Total Revenue") -> "Order Date" -> READY
    geminiCalls = 0;
    mcpCalls = 0;
    const seqTableDone = await executeGroundedAsk({
      question: 'gold_final',
      schema: TABLE_SCHEMA,
      modelIdentity: 'Model_Live_A',
      clarificationContext: {
        ...prevTableCtx,
        resolvedSlots: { metric: 'Total Revenue' }
      },
      generateDaxFn,
      executeDaxFn
    });
    assert.strictEqual(seqTableDone.blocked, true);
    assert.strictEqual(seqTableDone.response.outcome, 'CLARIFICATION_REQUIRED');
    assert.strictEqual(seqTableDone.response.clarification.resolvedSlots.table, 'gold_final');
    assert.strictEqual(seqTableDone.response.clarification.pendingSlot, 'dateRole');
    assert.strictEqual(geminiCalls, 0);
    assert.strictEqual(mcpCalls, 0);

    const seqDateDone = await executeGroundedAsk({
      question: 'Order Date',
      schema: TABLE_SCHEMA,
      modelIdentity: 'Model_Live_A',
      clarificationContext: {
        sessionId: 'e2e_tbl',
        originalQuestion: seqTableDone.response.clarification.originalQuestion,
        pendingSlot: seqTableDone.response.clarification.pendingSlot,
        resolvedSlots: seqTableDone.response.clarification.resolvedSlots,
        currentOptions: seqTableDone.response.clarification.options,
        clarificationQuestion: seqTableDone.response.clarification.question,
        clarificationHistory: seqTableDone.response.clarification.clarificationHistory,
        modelIdentity: 'Model_Live_A'
      },
      generateDaxFn,
      executeDaxFn
    });
    assert.strictEqual(seqDateDone.blocked, false);
    assert.strictEqual(geminiCalls, 1);
    assert.strictEqual(mcpCalls, 1);
    assert.ok(lastPromptQuestion.includes('[table: gold_final]'));
    assert.ok(lastPromptQuestion.includes('[metric: Total Revenue]'));
    assert.ok(lastPromptQuestion.includes('[dateRole: OrderDate]'));
    console.log('PASS E2E Follow-Up 2: "gold_final" -> "Order Date" -> READY -> Grounded Gemini + MCP');

    // 3. Natural language & ordinal answers ("Option 2", "Use the first one", "The storage forecast table", "Use the order date")
    const rOpt2 = evaluateClarification({ question: 'Option 2', schema: TABLE_SCHEMA, previousContext: prevTableCtx, modelIdentity: 'Model_Live_A' });
    assert.strictEqual(rOpt2.resolvedSlots.table, 'storage_forecast');

    const rFirst = evaluateClarification({ question: 'Use the first one', schema: TABLE_SCHEMA, previousContext: prevTableCtx, modelIdentity: 'Model_Live_A' });
    assert.strictEqual(rFirst.resolvedSlots.table, 'gold_final');

    const rNlTable = evaluateClarification({ question: 'The storage forecast table', schema: TABLE_SCHEMA, previousContext: prevTableCtx, modelIdentity: 'Model_Live_A' });
    assert.strictEqual(rNlTable.resolvedSlots.table, 'storage_forecast');

    const rNlDate = evaluateClarification({
      question: 'Use the order date',
      schema: TABLE_SCHEMA,
      previousContext: {
        ...prevTableCtx,
        pendingSlot: 'dateRole',
        resolvedSlots: { table: 'gold_final', metric: 'Total Revenue' },
        currentOptions: [
          { label: 'Orders[OrderDate]', value: 'OrderDate', kind: 'dateRole' },
          { label: 'Orders[ShipDate]', value: 'ShipDate', kind: 'dateRole' }
        ]
      },
      modelIdentity: 'Model_Live_A'
    });
    assert.strictEqual(rNlDate.resolvedSlots.dateRole, 'OrderDate');
    assert.notStrictEqual(rNlDate.pendingSlot, 'dateRole');
    console.log('PASS E2E Follow-Up 3: Ordinals and natural-language answers resolved accurately');

    // 4. Invalid table, rejection ("None of these"), cancellation ("cancel"), explicit new question, dependent invalidation
    const rInvalidTable = evaluateClarification({ question: 'nonexistent_tbl', schema: TABLE_SCHEMA, previousContext: prevTableCtx, modelIdentity: 'Model_Live_A' });
    assert.strictEqual(rInvalidTable.outcome, 'CLARIFICATION_REQUIRED');
    assert.strictEqual(rInvalidTable.reason, 'invalid_clarification_selection');
    assert.strictEqual(rInvalidTable.pendingSlot, 'table');

    const rReject = evaluateClarification({ question: 'None of these', schema: TABLE_SCHEMA, previousContext: prevTableCtx, modelIdentity: 'Model_Live_A' });
    assert.strictEqual(rReject.outcome, 'CLARIFICATION_REQUIRED');
    assert.strictEqual(rReject.reason, 'clarification_option_rejected');
    assert.strictEqual(rReject.pendingSlot, 'table');

    const rCancel = evaluateClarification({ question: 'cancel', schema: TABLE_SCHEMA, previousContext: prevTableCtx, modelIdentity: 'Model_Live_A' });
    assert.strictEqual(rCancel.outcome, 'CANCELLED');
    assert.strictEqual(rCancel.clarificationCancelled, true);

    const rNewIntent = evaluateClarification({ question: 'Show Order Count by Category', schema: TABLE_SCHEMA, previousContext: prevTableCtx, modelIdentity: 'Model_Live_A' });
    assert.strictEqual(rNewIntent.originalQuestion, 'Show Order Count by Category');
    assert.strictEqual(rNewIntent.sessionInvalidated, true);
    assert.deepStrictEqual(rNewIntent.resolvedSlots, {});

    const rChangedSlot = evaluateClarification({
      question: 'Order Count',
      schema: TABLE_SCHEMA,
      previousContext: {
        ...prevTableCtx,
        pendingSlot: 'dateRole',
        resolvedSlots: { metric: 'Total Revenue', comparisonBaseline: 'Prior Year' },
        updatedSlot: 'metric',
        updatedValue: 'Order Count'
      },
      modelIdentity: 'Model_Live_A'
    });
    assert.strictEqual(rChangedSlot.resolvedSlots.metric, 'Order Count');
    assert.strictEqual(rChangedSlot.resolvedSlots.comparisonBaseline, undefined);
    console.log('PASS E2E Follow-Up 4: Invalid selection, rejection, cancellation, new intent, and dependent invalidation verified');

    // 5. Complete 4-turn sequence: "Monthly trend analysis" -> "use gold_final" -> "Total Revenue" -> "Order Date" -> READY
    const MULTI_TABLE_SCHEMA = {
      ...TABLE_SCHEMA,
      measures: [
        { name: 'Total Revenue', tableName: 'gold_final', expression: "SUM('gold_final'[Amount])" },
        { name: 'Average Amount', tableName: 'gold_final', expression: "AVERAGE('gold_final'[Amount])" },
        { name: 'Forecast Cost', tableName: 'storage_forecast', expression: "SUM('storage_forecast'[ProjectedCost])" }
      ]
    };
    geminiCalls = 0;
    mcpCalls = 0;
    const m1 = await executeGroundedAsk({
      question: 'Monthly trend analysis',
      schema: MULTI_TABLE_SCHEMA,
      modelIdentity: 'Model_Live_A',
      generateDaxFn,
      executeDaxFn
    });
    assert.strictEqual(m1.blocked, true);
    assert.strictEqual(m1.response.outcome, 'CLARIFICATION_REQUIRED');
    assert.strictEqual(m1.response.clarification.pendingSlot, 'table');
    assert.strictEqual(geminiCalls, 0);
    assert.strictEqual(mcpCalls, 0);

    const m2 = await executeGroundedAsk({
      question: 'use gold_final',
      schema: MULTI_TABLE_SCHEMA,
      modelIdentity: 'Model_Live_A',
      clarificationContext: {
        sessionId: 'e2e_4turn',
        originalQuestion: m1.response.clarification.originalQuestion,
        pendingSlot: m1.response.clarification.pendingSlot,
        resolvedSlots: m1.response.clarification.resolvedSlots,
        currentOptions: m1.response.clarification.options,
        clarificationQuestion: m1.response.clarification.question,
        clarificationHistory: m1.response.clarification.clarificationHistory,
        modelIdentity: 'Model_Live_A'
      },
      generateDaxFn,
      executeDaxFn
    });
    assert.strictEqual(m2.blocked, true);
    assert.strictEqual(m2.response.outcome, 'CLARIFICATION_REQUIRED');
    assert.strictEqual(m2.response.clarification.pendingSlot, 'metric');
    assert.strictEqual(m2.response.clarification.resolvedSlots.table, 'gold_final');
    assert.strictEqual(m2.response.clarification.originalQuestion, 'Monthly trend analysis');
    assert.ok(m2.response.clarification.options.some((o) => o.value === 'Total Revenue'));
    assert.ok(!m2.response.clarification.options.some((o) => o.value === 'Forecast Cost'));
    assert.strictEqual(geminiCalls, 0);
    assert.strictEqual(mcpCalls, 0);

    const m3 = await executeGroundedAsk({
      question: 'Total Revenue',
      schema: MULTI_TABLE_SCHEMA,
      modelIdentity: 'Model_Live_A',
      clarificationContext: {
        sessionId: 'e2e_4turn',
        originalQuestion: m2.response.clarification.originalQuestion,
        pendingSlot: m2.response.clarification.pendingSlot,
        resolvedSlots: m2.response.clarification.resolvedSlots,
        currentOptions: m2.response.clarification.options,
        clarificationQuestion: m2.response.clarification.question,
        clarificationHistory: m2.response.clarification.clarificationHistory,
        modelIdentity: 'Model_Live_A'
      },
      generateDaxFn,
      executeDaxFn
    });
    assert.strictEqual(m3.blocked, true);
    assert.strictEqual(m3.response.outcome, 'CLARIFICATION_REQUIRED');
    assert.strictEqual(m3.response.clarification.pendingSlot, 'dateRole');
    assert.strictEqual(m3.response.clarification.resolvedSlots.table, 'gold_final');
    assert.strictEqual(m3.response.clarification.resolvedSlots.metric, 'Total Revenue');
    assert.strictEqual(geminiCalls, 0);
    assert.strictEqual(mcpCalls, 0);

    const m4 = await executeGroundedAsk({
      question: 'Order Date',
      schema: MULTI_TABLE_SCHEMA,
      modelIdentity: 'Model_Live_A',
      clarificationContext: {
        sessionId: 'e2e_4turn',
        originalQuestion: m3.response.clarification.originalQuestion,
        pendingSlot: m3.response.clarification.pendingSlot,
        resolvedSlots: m3.response.clarification.resolvedSlots,
        currentOptions: m3.response.clarification.options,
        clarificationQuestion: m3.response.clarification.question,
        clarificationHistory: m3.response.clarification.clarificationHistory,
        modelIdentity: 'Model_Live_A'
      },
      generateDaxFn,
      executeDaxFn
    });
    assert.strictEqual(m4.blocked, false);
    assert.strictEqual(geminiCalls, 1);
    assert.strictEqual(mcpCalls, 1);
    assert.ok(lastPromptQuestion.includes('Monthly trend analysis'));
    assert.ok(lastPromptQuestion.includes('[table: gold_final]'));
    assert.ok(lastPromptQuestion.includes('[metric: Total Revenue]'));
    assert.ok(lastPromptQuestion.includes('[dateRole: OrderDate]'));
    console.log('PASS E2E 4-Turn: "Monthly trend analysis" -> "use gold_final" -> "Total Revenue" -> "Order Date" -> READY');
  }

  console.log('\nALL END-TO-END 3-TURN CLARIFICATION TESTS PASSED.');
}

runTests().catch((err) => {
  console.error('TEST FAILURE:', err);
  process.exit(1);
});
