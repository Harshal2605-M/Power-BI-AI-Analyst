const assert = require('assert');
const { evaluateClarification } = require('../../clarificationEngine.cjs');
const { executeGroundedAsk, classifyConceptGrounding } = require('../../schemaGrounding.cjs');

const BASE_SCHEMA = {
  tables: [
    {
      name: 'Orders',
      columns: [
        { name: 'OrderID', dataType: 'Int64' },
        { name: 'CustomerID', dataType: 'Int64' },
        { name: 'OrderDate', dataType: 'DateTime' },
        { name: 'ShipDate', dataType: 'DateTime' },
        { name: 'Amount', dataType: 'Double' }
      ]
    },
    {
      name: 'Customers',
      columns: [
        { name: 'CustomerID', dataType: 'Int64' },
        { name: 'Segment', dataType: 'String', distinctValues: ['Enterprise', 'SMB'] },
        { name: 'Region', dataType: 'String', distinctValues: ['North', 'South'] }
      ]
    },
    {
      name: 'Calendar',
      columns: [
        { name: 'Date', dataType: 'DateTime' },
        { name: 'Year', dataType: 'Int64' }
      ]
    },
    {
      name: 'AuditNotes',
      columns: [
        { name: 'NoteID', dataType: 'Int64' },
        { name: 'NoteType', dataType: 'String', distinctValues: ['Enterprise', 'Internal'] }
      ]
    }
  ],
  measures: [
    { name: 'Total Amount', tableName: 'Orders', expression: "SUM('Orders'[Amount])" },
    { name: 'Order Count', tableName: 'Orders', expression: "COUNTROWS('Orders')" }
  ],
  relationships: [
    { fromTable: 'Orders', fromColumn: 'CustomerID', toTable: 'Customers', toColumn: 'CustomerID', cardinality: 'Many-to-One', isActive: true, crossFilterDirection: 'Single' },
    { fromTable: 'Orders', fromColumn: 'OrderDate', toTable: 'Calendar', toColumn: 'Date', cardinality: 'Many-to-One', isActive: true, crossFilterDirection: 'Single' },
    { fromTable: 'Orders', fromColumn: 'ShipDate', toTable: 'Calendar', toColumn: 'Date', cardinality: 'Many-to-One', isActive: false, crossFilterDirection: 'Single' }
  ],
  disconnectedTables: ['AuditNotes'],
  relationshipDiscoveryStatus: 'complete',
  dateIntelligence: {
    status: 'complete',
    calendarTables: [
      { tableName: 'Calendar', dateColumn: 'Date', isMarkedDateTable: true, isConnected: true, activeRelationships: 1, inactiveRelationships: 1, minDate: '2023-01-01', maxDate: '2024-12-31' }
    ],
    candidateDateColumns: [
      { tableName: 'Calendar', columnName: 'Date', dataType: 'DateTime', role: 'dedicated_calendar', minDate: '2023-01-01', maxDate: '2024-12-31' },
      { tableName: 'Orders', columnName: 'OrderDate', dataType: 'DateTime', role: 'transaction_date', minDate: '2023-01-05', maxDate: '2024-12-20' },
      { tableName: 'Orders', columnName: 'ShipDate', dataType: 'DateTime', role: 'event_or_lifecycle_date', minDate: '2023-01-07', maxDate: '2024-12-22' }
    ],
    dateRelationships: [
      { fromTable: 'Orders', fromColumn: 'OrderDate', toTable: 'Calendar', toColumn: 'Date', cardinality: 'Many-to-One', isActive: true, crossFilterDirection: 'Single' },
      { fromTable: 'Orders', fromColumn: 'ShipDate', toTable: 'Calendar', toColumn: 'Date', cardinality: 'Many-to-One', isActive: false, crossFilterDirection: 'Single' }
    ],
    ambiguousDatePaths: []
  }
};

async function runTests() {
  // ─── 5.1 Backend Unit Tests ──────────────────────────────────────────────
  // 1. Clear supported request -> READY
  {
    const res = evaluateClarification({ question: 'Show Total Amount by Segment', schema: BASE_SCHEMA });
    assert.strictEqual(res.outcome, 'READY');
    assert.strictEqual(res.clarificationNeeded, false);
    console.log('PASS U1: Clear supported request -> READY');
  }

  // 2. Missing metric ("Show monthly performance") -> CLARIFICATION_REQUIRED (metric)
  {
    const res = evaluateClarification({ question: 'Show monthly performance', schema: BASE_SCHEMA });
    assert.strictEqual(res.outcome, 'CLARIFICATION_REQUIRED');
    assert.strictEqual(res.pendingSlot, 'metric');
    assert.strictEqual(res.clarificationNeeded, true);
    assert.ok(res.options.length === 2);
    console.log('PASS U2: Missing metric -> CLARIFICATION_REQUIRED with metadata options');
  }

  // 3. Multiple plausible measures via conceptGrounding.ambiguousMatches
  {
    const cg = { status: 'supported', ambiguousMatches: [{ concept: 'amount', candidates: ['Total Amount', 'Net Amount'] }] };
    const res = evaluateClarification({ question: 'Show amount by Segment', schema: BASE_SCHEMA, conceptGrounding: cg });
    assert.strictEqual(res.outcome, 'CLARIFICATION_REQUIRED');
    assert.strictEqual(res.pendingSlot, 'metric');
    assert.strictEqual(res.options.length, 2);
    console.log('PASS U3: Multiple plausible measures -> CLARIFICATION_REQUIRED');
  }

  // 4. Ambiguous date role
  {
    const res = evaluateClarification({ question: 'Show Total Amount by month', schema: BASE_SCHEMA });
    assert.strictEqual(res.outcome, 'CLARIFICATION_REQUIRED');
    assert.strictEqual(res.pendingSlot, 'dateRole');
    assert.ok(res.options.some((o) => o.value === 'OrderDate'));
    assert.ok(res.options.some((o) => o.value === 'ShipDate'));
    console.log('PASS U4: Ambiguous date role -> CLARIFICATION_REQUIRED');
  }

  // 5. Multiple calendar candidates
  {
    const multiCalSchema = {
      ...BASE_SCHEMA,
      dateIntelligence: {
        ...BASE_SCHEMA.dateIntelligence,
        calendarTables: [
          { tableName: 'FiscalCal', dateColumn: 'Date', isMarkedDateTable: true },
          { tableName: 'GregorianCal', dateColumn: 'Date', isMarkedDateTable: false }
        ]
      }
    };
    const res = evaluateClarification({ question: 'Show Total Amount YTD', schema: multiCalSchema });
    assert.strictEqual(res.outcome, 'CLARIFICATION_REQUIRED');
    assert.strictEqual(res.pendingSlot, 'calendarTable');
    console.log('PASS U5: Multiple calendar candidates -> CLARIFICATION_REQUIRED');
  }

  // 6. Ambiguous relationship paths (diamond)
  {
    const diamondSchema = {
      ...BASE_SCHEMA,
      relationships: [
        { fromTable: 'Orders', fromColumn: 'CustomerID', toTable: 'Customers', toColumn: 'CustomerID', cardinality: 'Many-to-One', isActive: true, crossFilterDirection: 'Both' },
        { fromTable: 'Customers', fromColumn: 'CustomerID', toTable: 'AuditNotes', toColumn: 'NoteID', cardinality: 'Many-to-One', isActive: true, crossFilterDirection: 'Both' },
        { fromTable: 'Orders', fromColumn: 'OrderID', toTable: 'AuditNotes', toColumn: 'NoteID', cardinality: 'Many-to-One', isActive: true, crossFilterDirection: 'Both' }
      ]
    };
    const res = evaluateClarification({ question: 'Show Total Amount by NoteType', schema: diamondSchema });
    assert.strictEqual(res.outcome, 'CLARIFICATION_REQUIRED');
    assert.strictEqual(res.pendingSlot, 'relationshipPath');
    console.log('PASS U6: Ambiguous relationship paths -> CLARIFICATION_REQUIRED');
  }

  // 7. Disconnected tables -> UNSUPPORTED
  {
    const res = evaluateClarification({ question: 'Show Total Amount by NoteType', schema: BASE_SCHEMA });
    assert.strictEqual(res.outcome, 'UNSUPPORTED');
    assert.strictEqual(res.clarificationNeeded, false);
    assert.strictEqual(res.reason, 'disconnected_tables');
    console.log('PASS U7: Disconnected tables -> UNSUPPORTED (clarificationNeeded=false)');
  }

  // 8. Ambiguous filter values ("Enterprise" appears in Customers[Segment] and AuditNotes[NoteType])
  {
    const res = evaluateClarification({ question: 'Show Order Count for Enterprise', schema: BASE_SCHEMA });
    assert.strictEqual(res.outcome, 'CLARIFICATION_REQUIRED');
    assert.strictEqual(res.pendingSlot, 'filterValue');
    assert.strictEqual(res.options.length, 2);
    console.log('PASS U8: Ambiguous filter values -> CLARIFICATION_REQUIRED');
  }

  // 9. Missing dimension
  {
    const res = evaluateClarification({ question: 'Show Total Amount breakdown by dimension', schema: BASE_SCHEMA });
    assert.strictEqual(res.outcome, 'CLARIFICATION_REQUIRED');
    assert.strictEqual(res.pendingSlot, 'dimension');
    console.log('PASS U9: Missing dimension -> CLARIFICATION_REQUIRED');
  }

  // 10. Ambiguous aggregation
  {
    const res = evaluateClarification({ question: 'Summarize Amount by Segment', schema: BASE_SCHEMA });
    assert.strictEqual(res.outcome, 'CLARIFICATION_REQUIRED');
    assert.strictEqual(res.pendingSlot, 'aggregation');
    console.log('PASS U10: Ambiguous aggregation -> CLARIFICATION_REQUIRED');
  }

  // 11. Missing time period
  {
    const res = evaluateClarification({ question: 'Show Total Amount for the period', schema: BASE_SCHEMA });
    assert.strictEqual(res.outcome, 'CLARIFICATION_REQUIRED');
    assert.strictEqual(res.pendingSlot, 'timePeriod');
    console.log('PASS U11: Missing time period -> CLARIFICATION_REQUIRED');
  }

  // 12. Missing comparison baseline
  {
    const res = evaluateClarification({ question: 'Compare performance of Total Amount against baseline', schema: BASE_SCHEMA });
    assert.strictEqual(res.outcome, 'CLARIFICATION_REQUIRED');
    assert.strictEqual(res.pendingSlot, 'comparisonBaseline');
    console.log('PASS U12: Missing comparison baseline -> CLARIFICATION_REQUIRED');
  }

  // 13. Unsupported concept -> UNSUPPORTED
  {
    const cg = classifyConceptGrounding('Show churn rate by Segment', BASE_SCHEMA);
    const res = evaluateClarification({ question: 'Show churn rate by Segment', schema: BASE_SCHEMA, conceptGrounding: cg });
    assert.strictEqual(res.outcome, 'UNSUPPORTED');
    assert.strictEqual(res.clarificationNeeded, false);
    console.log('PASS U13: Unsupported concept -> UNSUPPORTED');
  }

  // 14 & 15. Failed metadata discovery -> incomplete_date_metadata (never misclassified as UNSUPPORTED)
  {
    const failedDateSchema = {
      ...BASE_SCHEMA,
      dateIntelligence: { status: 'failed', candidateDateColumns: [], calendarTables: [], dateRelationships: [], warnings: ['DMV error'] }
    };
    const res = evaluateClarification({ question: 'Show Total Amount YTD', schema: failedDateSchema });
    assert.strictEqual(res.outcome, 'CLARIFICATION_REQUIRED');
    assert.strictEqual(res.reason, 'incomplete_date_metadata');
    assert.deepStrictEqual(res.options, []);
    console.log('PASS U14-15: Failed metadata discovery -> CLARIFICATION_REQUIRED with empty options');
  }

  // 16 & 17. Invalid selection rejected; dependency-aware slot ordering & changed previous selection
  {
    const turn1 = evaluateClarification({ question: 'Show monthly performance', schema: BASE_SCHEMA });
    assert.strictEqual(turn1.pendingSlot, 'metric');

    const badTurn2 = evaluateClarification({
      question: 'NonexistentMetricXYZ',
      schema: BASE_SCHEMA,
      previousContext: {
        originalQuestion: turn1.originalQuestion,
        pendingSlot: turn1.pendingSlot,
        resolvedSlots: turn1.resolvedSlots,
        currentOptions: turn1.options,
        clarificationQuestion: turn1.clarificationQuestion
      }
    });
    assert.strictEqual(badTurn2.reason, 'invalid_clarification_selection');
    assert.strictEqual(badTurn2.pendingSlot, 'metric');

    // Valid Turn 2 -> advances to dateRole
    const goodTurn2 = evaluateClarification({
      question: 'Total Amount',
      schema: BASE_SCHEMA,
      previousContext: {
        originalQuestion: turn1.originalQuestion,
        pendingSlot: turn1.pendingSlot,
        resolvedSlots: turn1.resolvedSlots,
        currentOptions: turn1.options,
        clarificationQuestion: turn1.clarificationQuestion
      }
    });
    assert.strictEqual(goodTurn2.outcome, 'CLARIFICATION_REQUIRED');
    assert.strictEqual(goodTurn2.pendingSlot, 'dateRole');
    assert.strictEqual(goodTurn2.resolvedSlots.metric, 'Total Amount');

    // Valid Turn 3 -> READY!
    const turn3 = evaluateClarification({
      question: 'OrderDate',
      schema: BASE_SCHEMA,
      previousContext: {
        originalQuestion: goodTurn2.originalQuestion,
        pendingSlot: goodTurn2.pendingSlot,
        resolvedSlots: goodTurn2.resolvedSlots,
        currentOptions: goodTurn2.options,
        clarificationQuestion: goodTurn2.clarificationQuestion,
        clarificationHistory: goodTurn2.clarificationHistory
      }
    });
    assert.strictEqual(turn3.outcome, 'READY');
    assert.strictEqual(turn3.resolvedSlots.metric, 'Total Amount');
    assert.strictEqual(turn3.resolvedSlots.dateRole, 'OrderDate');
    assert.ok(turn3.effectiveQuestion.includes('Show monthly performance'));

    // Change previous slot -> invalidates dependent slots
    const changed = evaluateClarification({
      question: 'Update metric',
      schema: BASE_SCHEMA,
      previousContext: {
        originalQuestion: 'Compare performance of Total Amount against baseline',
        pendingSlot: null,
        resolvedSlots: { metric: 'Total Amount', comparisonBaseline: 'Previous Year' },
        updatedSlot: 'metric',
        updatedValue: 'Order Count'
      }
    });
    assert.strictEqual(changed.resolvedSlots.metric, 'Order Count');
    assert.strictEqual(changed.resolvedSlots.comparisonBaseline, undefined);
    console.log('PASS U16-22: 3-turn resolution, invalid selection rejection, and slot-change invalidation');
  }

  // ─── 5.2 Backend Integration Tests (executeGroundedAsk) ───────────────────
  {
    let geminiCalls = 0;
    let mcpCalls = 0;

    // CLARIFICATION_REQUIRED stops before Gemini and MCP
    const clarRes = await executeGroundedAsk({
      question: 'Show monthly performance',
      schema: BASE_SCHEMA,
      generateDaxFn: async () => { geminiCalls++; return { status: 'supported', dax: 'EVALUATE Orders' }; },
      executeDaxFn: async () => { mcpCalls++; return { columns: [], rows: [] }; }
    });
    assert.strictEqual(clarRes.blocked, true);
    assert.strictEqual(clarRes.response.outcome, 'CLARIFICATION_REQUIRED');
    assert.strictEqual(clarRes.response.clarificationNeeded, true);
    assert.strictEqual(geminiCalls, 0);
    assert.strictEqual(mcpCalls, 0);

    // UNSUPPORTED stops before Gemini and MCP with clarificationNeeded=false
    const unsupRes = await executeGroundedAsk({
      question: 'Show churn rate by Segment',
      schema: BASE_SCHEMA,
      generateDaxFn: async () => { geminiCalls++; return { status: 'supported', dax: 'EVALUATE Orders' }; },
      executeDaxFn: async () => { mcpCalls++; return { columns: [], rows: [] }; }
    });
    assert.strictEqual(unsupRes.blocked, true);
    assert.strictEqual(unsupRes.response.outcome, 'UNSUPPORTED');
    assert.strictEqual(unsupRes.response.clarificationNeeded, false);
    assert.strictEqual(geminiCalls, 0);
    assert.strictEqual(mcpCalls, 0);

    // Model identity change invalidates stale clarification session
    const staleRes = evaluateClarification({
      question: 'Total Amount',
      schema: BASE_SCHEMA,
      modelIdentity: 'Model_B',
      previousContext: {
        originalQuestion: 'Show monthly performance',
        pendingSlot: 'metric',
        resolvedSlots: {},
        currentOptions: [{ label: 'Total Amount', value: 'Total Amount' }],
        modelIdentity: 'Model_A'
      }
    });
    assert.strictEqual(staleRes.sessionInvalidated, true);
    assert.strictEqual(staleRes.originalQuestion, 'Total Amount');

    // READY executes Gemini + MCP
    const readyRes = await executeGroundedAsk({
      question: 'Show Total Amount by Segment',
      schema: BASE_SCHEMA,
      generateDaxFn: async () => {
        geminiCalls++;
        return { status: 'supported', dax: "EVALUATE SUMMARIZECOLUMNS('Customers'[Segment], \"Amt\", [Total Amount])" };
      },
      executeDaxFn: async () => {
        mcpCalls++;
        return { columns: ['Segment', 'Amt'], rows: [{ Segment: 'Enterprise', Amt: 500 }] };
      }
    });
    assert.strictEqual(readyRes.blocked, false);
    assert.strictEqual(geminiCalls, 1);
    assert.strictEqual(mcpCalls, 1);
    console.log('PASS I1-15: Backend integration, quota protection, outcome separation, and identity invalidation');

    // I16: validateAskGrounding preserves CLARIFICATION_REQUIRED when llmResult.status === 'clarification_needed' even with non-standard reason
    const { validateAskGrounding } = require('../../schemaGrounding.cjs');
    const clarPreserved = validateAskGrounding({
      question: 'Show monthly performance',
      schema: BASE_SCHEMA,
      llmResult: {
        status: 'clarification_needed',
        reason: 'ambiguous_metric',
        clarificationNeeded: true,
        message: 'Which metric should be used?',
        suggestions: ['Total Amount', 'Order Count']
      }
    });
    assert.strictEqual(clarPreserved.status, 'clarification_needed');
    assert.strictEqual(clarPreserved.outcome, 'CLARIFICATION_REQUIRED');
    assert.strictEqual(clarPreserved.clarificationNeeded, true);
    console.log('PASS I16: validateAskGrounding preserves CLARIFICATION_REQUIRED outcome');
  }

  console.log('\nALL PHASE 3 STEP 5B CLARIFICATION ENGINE TESTS PASSED.');
}

runTests().catch((err) => {
  console.error('TEST FAILURE:', err);
  process.exit(1);
});
