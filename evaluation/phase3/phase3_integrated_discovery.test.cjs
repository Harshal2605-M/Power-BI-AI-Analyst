const assert = require('assert');
const {
  discoverMeasuresFromModel,
  parseMcpToolJson,
  extractTableListItems,
  extractColumnListItems,
  extractMeasureListItems
} = require('../../measureDiscovery.cjs');
const { discoverRelationshipsFromModel, extractRelationshipListItems } = require('../../relationshipDiscovery.cjs');
const {
  discoverDateIntelligenceMetadata,
  assessDateIntelligenceReadiness,
  buildDateIntelligencePromptSection
} = require('../../dateIntelligence.cjs');
const { buildSystemPrompt } = require('../../schemaPrompt.cjs');
const { executeGroundedAsk } = require('../../schemaGrounding.cjs');

/**
 * Simulates the integrated fetchFullSchema() orchestration using shared INFO.TABLES() state.
 */
async function runIntegratedDiscovery({ callToolFn, executeDaxFn, dataSource = 'localhost:50001' }) {
  const schema = {
    tables: [],
    measures: [],
    relationships: [],
    disconnectedTables: [],
    columnDiscoveryWarnings: [],
    dataSource
  };

  let tablesArray = [];
  try {
    const tblRes = await callToolFn('table_operations', { request: { operation: 'List' } });
    const tblPayload = parseMcpToolJson(tblRes, 'table_operations(List)');
    tablesArray = extractTableListItems(tblPayload, 'table_operations(List)');
  } catch (err) {
    schema.tableDiscoveryError = err.message;
    return schema;
  }

  for (const tbl of tablesArray) {
    try {
      const colRes = await callToolFn('column_operations', { request: { operation: 'List', tableName: tbl.name } });
      const colPayload = parseMcpToolJson(colRes, `column_operations(List, ${tbl.name})`);
      const rawCols = extractColumnListItems(colPayload, `column_operations(List, ${tbl.name})`);
      schema.tables.push({
        name: tbl.name,
        columns: rawCols.map((c) => ({ name: c.name, dataType: c.dataType || 'Text' }))
      });
    } catch (colErr) {
      schema.columnDiscoveryWarnings.push({ tableName: tbl.name, error: colErr.message });
      schema.tables.push({ name: tbl.name, columns: [] });
    }
  }

  let sharedInfoTablesState = { status: 'not_supplied' };
  try {
    const infoRes = await executeDaxFn('EVALUATE INFO.TABLES()');
    if (infoRes && Array.isArray(infoRes.rows)) {
      sharedInfoTablesState = { status: 'success', rows: infoRes.rows };
    } else {
      sharedInfoTablesState = { status: 'failed', error: 'INFO.TABLES() returned invalid rows' };
      schema.infoTablesError = 'INFO.TABLES() returned invalid rows';
    }
  } catch (infoErr) {
    sharedInfoTablesState = { status: 'failed', error: infoErr.message };
    schema.infoTablesError = infoErr.message;
  }

  try {
    const measOut = await discoverMeasuresFromModel({
      callToolFn,
      executeDaxFn,
      infoTablesRows: sharedInfoTablesState.status === 'success' ? sharedInfoTablesState.rows : null,
      infoTablesState: sharedInfoTablesState
    });
    schema.measures = measOut.measures;
  } catch (measErr) {
    schema.measureDiscoveryError = measErr.message;
  }

  try {
    const relOut = await discoverRelationshipsFromModel({
      callToolFn,
      executeDaxFn,
      tables: schema.tables,
      infoTablesRows: sharedInfoTablesState.status === 'success' ? sharedInfoTablesState.rows : null,
      infoTablesState: sharedInfoTablesState
    });
    schema.relationships = relOut.relationships;
    schema.disconnectedTables = relOut.disconnectedTablesKnown ? relOut.disconnectedUserTables : [];
    schema.relationshipDiscoveryStatus = relOut.status;
    if (relOut.warnings.length > 0) {
      schema.relationshipDiscoveryWarnings = relOut.warnings;
    }
  } catch (relErr) {
    schema.relationshipDiscoveryStatus = 'failed';
    schema.relationshipDiscoveryError = relErr.message;
  }

  try {
    schema.dateIntelligence = await discoverDateIntelligenceMetadata({
      tables: schema.tables,
      relationships: schema.relationships,
      measures: schema.measures,
      executeDaxFn,
      infoTablesRows: sharedInfoTablesState.status === 'success' ? sharedInfoTablesState.rows : null,
      infoTablesState: sharedInfoTablesState
    });
    if (schema.columnDiscoveryWarnings.length > 0 && schema.dateIntelligence.status === 'complete') {
      schema.dateIntelligence.status = 'partial';
      schema.dateIntelligence.warnings.push('Column discovery had partial warnings; date column list may be incomplete.');
    }
  } catch (dateErr) {
    schema.dateIntelligence = {
      status: 'failed',
      error: dateErr.message,
      candidateDateColumns: [],
      calendarTables: [],
      dateRelationships: [],
      dateRelevantMeasures: [],
      warnings: [dateErr.message]
    };
    schema.dateDiscoveryError = dateErr.message;
  }

  return schema;
}

async function runTests() {
  // INT_01: Full Sales model discovery + shared INFO.TABLES() once + prompt + executeGroundedAsk
  {
    let infoTablesCallCount = 0;
    const callToolFn = async (tool, args) => {
      if (tool === 'table_operations') {
        return { isError: false, content: [{ text: JSON.stringify({ success: true, data: [{ name: 'Sales' }, { name: 'Calendar' }] }) }] };
      }
      if (tool === 'column_operations') {
        if (args.request.tableName === 'Sales') {
          return { isError: false, content: [{ text: JSON.stringify({ success: true, data: [{ columns: [{ name: 'OrderDate', dataType: 'DateTime' }, { name: 'ShipDate', dataType: 'DateTime' }, { name: 'Amount', dataType: 'Double' }, { name: 'Channel', dataType: 'String' }] }] }) }] };
        }
        return { isError: false, content: [{ text: JSON.stringify({ success: true, data: [{ columns: [{ name: 'Date', dataType: 'DateTime' }] }] }) }] };
      }
      if (tool === 'measure_operations') {
        return { isError: false, content: [{ text: JSON.stringify({ success: true, data: [{ name: 'Total Sales' }] }) }] };
      }
      if (tool === 'relationship_operations') {
        return {
          isError: false,
          content: [{
            text: JSON.stringify({
              success: true,
              data: [
                { fromTable: 'Sales', fromColumn: 'OrderDate', toTable: 'Calendar', toColumn: 'Date', isActive: true },
                { fromTable: 'Sales', fromColumn: 'ShipDate', toTable: 'Calendar', toColumn: 'Date', isActive: false }
              ]
            })
          }]
        };
      }
      throw new Error(`Unexpected tool: ${tool}`);
    };

    const executeDaxFn = async (dax) => {
      if (dax.includes('INFO.TABLES()')) {
        infoTablesCallCount++;
        return { rows: [{ ID: 1, Name: 'Sales', DataCategory: null, IsHidden: false }, { ID: 2, Name: 'Calendar', DataCategory: 'Time', IsHidden: false }] };
      }
      if (dax.includes('INFO.MEASURES()')) {
        return { rows: [{ Name: 'Total Sales', TableID: 1, Expression: "SUM('Sales'[Amount])", FormatString: '$#,##0', IsHidden: false }] };
      }
      if (dax.includes('INFO.COLUMNS()')) {
        return { rows: [{ ID: 10, ExplicitName: 'OrderDate' }, { ID: 11, ExplicitName: 'ShipDate' }, { ID: 20, ExplicitName: 'Date' }] };
      }
      if (dax.includes('INFO.RELATIONSHIPS()')) {
        return {
          rows: [
            { Name: 'r1', FromTableID: 1, FromColumnID: 10, ToTableID: 2, ToColumnID: 20, FromCardinality: 2, ToCardinality: 1, IsActive: true, CrossFilteringBehavior: 1, SecurityFilteringBehavior: 1 },
            { Name: 'r2', FromTableID: 1, FromColumnID: 11, ToTableID: 2, ToColumnID: 20, FromCardinality: 2, ToCardinality: 1, IsActive: false, CrossFilteringBehavior: 1, SecurityFilteringBehavior: 1 }
          ]
        };
      }
      return { rows: [{ MinDate: '2024-01-01T00:00:00', MaxDate: '2024-12-31T00:00:00', DistinctTimestamps: 366, DistinctDays: 366, RowCount: 366 }] };
    };

    const schema = await runIntegratedDiscovery({ callToolFn, executeDaxFn });
    schema.tables[0].columns[3].distinctValues = ['Online', 'Direct'];

    assert.strictEqual(infoTablesCallCount, 1, 'INFO.TABLES() must be called only ONCE during integrated discovery');
    assert.strictEqual(schema.tables.length, 2);
    assert.strictEqual(schema.measures.length, 1);
    assert.strictEqual(schema.relationships.length, 2);
    assert.strictEqual(schema.dateIntelligence.candidateDateColumns.length, 3);

    const prompt = buildSystemPrompt('Show Total Sales by ShipDate', schema);
    assert.ok(prompt.includes('[Total Sales]'));
    assert.ok(prompt.includes('Known Values: ["Online", "Direct"]'));
    assert.ok(prompt.includes('INACTIVE (requires USERELATIONSHIP)'));
    assert.ok(prompt.includes('DATE INTELLIGENCE METADATA:'));

    // Deterministic clarification when ambiguous multi-date time-intel question is asked
    let mcpCalled = 0;
    const ambigAsk = await executeGroundedAsk({
      question: 'Show Total Sales YTD',
      schema,
      generateDaxFn: async () => { throw new Error('LLM should not be called when deterministic date readiness requires clarification'); },
      executeDaxFn: async () => { mcpCalled++; return { columns: [], rows: [] }; }
    });
    assert.strictEqual(ambigAsk.blocked, true);
    assert.strictEqual(ambigAsk.response.clarificationNeeded, true);
    assert.strictEqual(mcpCalled, 0);

    // Supported non-ambiguous measure query proceeds and executes
    const okAsk = await executeGroundedAsk({
      question: 'What is Total Sales by Channel?',
      schema,
      generateDaxFn: async () => ({ status: 'supported', dax: "EVALUATE SUMMARIZECOLUMNS('Sales'[Channel], \"Val\", [Total Sales])" }),
      executeDaxFn: async () => ({ columns: ['Channel', 'Val'], rows: [{ Channel: 'Online', Val: 100 }], executionTimeMs: 4 })
    });
    assert.strictEqual(okAsk.blocked, false);
    assert.strictEqual(okAsk.queryResult.rows[0].Val, 100);
    console.log('PASS INT_01: Full Sales integrated discovery, shared INFO.TABLES() (1x), prompt, and executeGroundedAsk');
  }

  // INT_02: Zero-measure, zero-relationship, no-date model (confirmed empty, NOT failure)
  {
    const schema = await runIntegratedDiscovery({
      callToolFn: async (tool) => {
        if (tool === 'table_operations') return { isError: false, content: [{ text: JSON.stringify({ success: true, data: [{ name: 'Customers' }] }) }] };
        if (tool === 'column_operations') return { isError: false, content: [{ text: JSON.stringify({ success: true, data: [{ columns: [{ name: 'CustomerID', dataType: 'Int64' }, { name: 'Segment', dataType: 'String' }] }] }) }] };
        return { isError: false, content: [{ text: JSON.stringify({ success: true, data: [] }) }] };
      },
      executeDaxFn: async () => ({ rows: [] })
    });

    assert.strictEqual(schema.measures.length, 0);
    assert.strictEqual(schema.relationships.length, 0);
    assert.strictEqual(schema.measureDiscoveryError, undefined);
    assert.strictEqual(schema.relationshipDiscoveryError, undefined);

    const prompt = buildSystemPrompt('Count customers by segment', schema);
    assert.ok(prompt.includes('No pre-built measures found'));
    assert.ok(prompt.includes('No user relationships defined'));
    assert.ok(!prompt.includes('SCHEMA DISCOVERY WARNINGS:'));

    // Non-date question must NOT be blocked when date metadata is missing
    const nonDateOut = await executeGroundedAsk({
      question: 'Count customers by segment',
      schema,
      generateDaxFn: async () => ({ status: 'supported', dax: "EVALUATE SUMMARIZECOLUMNS('Customers'[Segment], \"Cnt\", COUNTROWS('Customers'))" }),
      executeDaxFn: async () => ({ columns: ['Segment', 'Cnt'], rows: [{ Segment: 'SMB', Cnt: 42 }], executionTimeMs: 2 })
    });
    assert.strictEqual(nonDateOut.blocked, false);

    // Date-intelligence question on no-date model MUST be blocked deterministically
    let llmCalls = 0;
    const dateOut = await executeGroundedAsk({
      question: 'Show YTD customer growth',
      schema,
      generateDaxFn: async () => { llmCalls++; return { status: 'supported', dax: 'EVALUATE ROW("X", 1)' }; },
      executeDaxFn: async () => ({ columns: [], rows: [] })
    });
    assert.strictEqual(dateOut.blocked, true);
    assert.strictEqual(dateOut.response.status, 'unsupported');
    assert.strictEqual(llmCalls, 0);
    console.log('PASS INT_02: Zero-measure/zero-rel/no-date model confirmed empty; non-date allowed, YTD blocked');
  }

  // INT_03: Partial & total MCP failures (transparent warnings/errors, preserved partial outputs)
  {
    const partialSchema = await runIntegratedDiscovery({
      callToolFn: async (tool, args) => {
        if (tool === 'table_operations') return { isError: false, content: [{ text: JSON.stringify({ success: true, data: [{ name: 'Orders' }, { name: 'BrokenTbl' }] }) }] };
        if (tool === 'column_operations') {
          if (args.request.tableName === 'BrokenTbl') {
            return { isError: true, content: [{ text: JSON.stringify({ success: false, errorMessage: 'Access denied on BrokenTbl' }) }] };
          }
          return { isError: false, content: [{ text: JSON.stringify({ success: true, data: [{ columns: [{ name: 'OrderID', dataType: 'Int64' }] }] }) }] };
        }
        if (tool === 'measure_operations') {
          return { isError: true, content: [{ text: JSON.stringify({ success: false, errorMessage: 'Measure service unavailable' }) }] };
        }
        if (tool === 'relationship_operations') {
          return { isError: false, content: [{ text: JSON.stringify({ success: true, data: [] }) }] };
        }
        return { isError: false, content: [{ text: '{}' }] };
      },
      executeDaxFn: async (dax) => {
        if (dax.includes('INFO.MEASURES()')) throw new Error('INFO.MEASURES failed');
        return { rows: [] };
      }
    });

    assert.strictEqual(partialSchema.tables.length, 2);
    assert.strictEqual(partialSchema.tables[0].columns.length, 1);
    assert.strictEqual(partialSchema.columnDiscoveryWarnings.length, 1);
    assert.ok(partialSchema.measureDiscoveryError.includes('Measure service unavailable'));

    const prompt = buildSystemPrompt('Show orders', partialSchema);
    assert.ok(prompt.includes('Measure discovery FAILED:'));
    assert.ok(!prompt.includes('No pre-built measures found'));
    assert.ok(prompt.includes('SCHEMA DISCOVERY WARNINGS:'));
    assert.ok(prompt.includes('BrokenTbl (Access denied on BrokenTbl)'));

    // Total table_operations failure
    const totalFailSchema = await runIntegratedDiscovery({
      callToolFn: async () => ({ isError: true, content: [{ text: JSON.stringify({ success: false, errorMessage: 'Model unloaded' }) }] }),
      executeDaxFn: async () => ({ rows: [] })
    });
    assert.ok(totalFailSchema.tableDiscoveryError.includes('Model unloaded'));
    const failPrompt = buildSystemPrompt('Show anything', totalFailSchema);
    assert.ok(failPrompt.includes('Table discovery error: Model unloaded'));
    console.log('PASS INT_03: Partial and total MCP failures surfaced transparently without masking');
  }

  // INT_04: Multi-model cache isolation (per dataSource key)
  {
    const cacheBySource = new Map();
    const s1 = await runIntegratedDiscovery({
      dataSource: 'localhost:50001',
      callToolFn: async (tool) => {
        if (tool === 'table_operations') return { isError: false, content: [{ text: JSON.stringify({ success: true, data: [{ name: 'ModelAlphaFact' }] }) }] };
        if (tool === 'column_operations') return { isError: false, content: [{ text: JSON.stringify({ success: true, data: [{ columns: [{ name: 'AlphaMetric', dataType: 'Int64' }] }] }) }] };
        return { isError: false, content: [{ text: JSON.stringify({ success: true, data: [] }) }] };
      },
      executeDaxFn: async () => ({ rows: [{ ID: 1, Name: 'ModelAlphaFact' }] })
    });
    cacheBySource.set('localhost:50001', s1);

    const s2 = await runIntegratedDiscovery({
      dataSource: 'localhost:50002',
      callToolFn: async (tool) => {
        if (tool === 'table_operations') return { isError: false, content: [{ text: JSON.stringify({ success: true, data: [{ name: 'ModelBetaFact' }] }) }] };
        if (tool === 'column_operations') return { isError: false, content: [{ text: JSON.stringify({ success: true, data: [{ columns: [{ name: 'BetaMetric', dataType: 'Int64' }] }] }) }] };
        return { isError: false, content: [{ text: JSON.stringify({ success: true, data: [] }) }] };
      },
      executeDaxFn: async () => ({ rows: [{ ID: 1, Name: 'ModelBetaFact' }] })
    });
    cacheBySource.set('localhost:50002', s2);

    assert.strictEqual(cacheBySource.get('localhost:50001').tables[0].name, 'ModelAlphaFact');
    assert.strictEqual(cacheBySource.get('localhost:50002').tables[0].name, 'ModelBetaFact');
    assert.notStrictEqual(cacheBySource.get('localhost:50001').dataSource, cacheBySource.get('localhost:50002').dataSource);
    console.log('PASS INT_04: Multi-model schemaCacheBySource isolation verified');
  }

  // INT_06 (Defect 1): Relationship discovery failure transparency & no false disconnected tables
  {
    const sampleTables = [{ name: 'Orders' }, { name: 'Calendar' }, { name: 'Notes' }];
    const okRelList = async () => ({
      isError: false,
      content: [{ text: JSON.stringify({ success: true, data: [{ fromTable: 'Orders', fromColumn: 'OrderDate', toTable: 'Calendar', toColumn: 'Date', isActive: true }] }) }]
    });
    const okInfoRels = [{ Name: 'r1', FromTableID: 1, FromColumnID: 10, ToTableID: 2, ToColumnID: 20, FromCardinality: 2, ToCardinality: 1, IsActive: true, CrossFilteringBehavior: 1, SecurityFilteringBehavior: 1 }];
    const okInfoTables = [{ ID: 1, Name: 'Orders' }, { ID: 2, Name: 'Calendar' }];
    const okInfoCols = [{ ID: 10, ExplicitName: 'OrderDate' }, { ID: 20, ExplicitName: 'Date' }];

    // 1. INFO.TABLES failure alone
    const rInfoTblFail = await discoverRelationshipsFromModel({
      callToolFn: okRelList,
      tables: sampleTables,
      executeDaxFn: async (dax) => {
        if (dax.includes('INFO.TABLES()')) throw new Error('INFO.TABLES denied');
        if (dax.includes('INFO.COLUMNS()')) return { rows: okInfoCols };
        return { rows: okInfoRels };
      }
    });
    assert.strictEqual(rInfoTblFail.status, 'partial');
    assert.strictEqual(rInfoTblFail.disconnectedTablesKnown, false);
    assert.strictEqual(rInfoTblFail.disconnectedUserTables.length, 0, 'Must NOT classify tables as disconnected when INFO.TABLES fails');
    assert.strictEqual(rInfoTblFail.userRelationships.length, 1, 'Preserves relationship_operations(List) relationship');
    assert.ok(rInfoTblFail.warnings.some((w) => w.includes('INFO.TABLES()')));

    // 2. INFO.COLUMNS failure alone
    const rInfoColFail = await discoverRelationshipsFromModel({
      callToolFn: okRelList,
      tables: sampleTables,
      executeDaxFn: async (dax) => {
        if (dax.includes('INFO.COLUMNS()')) throw new Error('INFO.COLUMNS denied');
        if (dax.includes('INFO.TABLES()')) return { rows: okInfoTables };
        return { rows: okInfoRels };
      }
    });
    assert.strictEqual(rInfoColFail.status, 'partial');
    assert.strictEqual(rInfoColFail.disconnectedTablesKnown, false);
    assert.strictEqual(rInfoColFail.disconnectedUserTables.length, 0);
    assert.ok(rInfoColFail.warnings.some((w) => w.includes('INFO.COLUMNS()')));

    // 3. INFO.RELATIONSHIPS failure alone
    const rInfoRelFail = await discoverRelationshipsFromModel({
      callToolFn: okRelList,
      tables: sampleTables,
      executeDaxFn: async (dax) => {
        if (dax.includes('INFO.RELATIONSHIPS()')) throw new Error('INFO.RELATIONSHIPS denied');
        if (dax.includes('INFO.TABLES()')) return { rows: okInfoTables };
        return { rows: okInfoCols };
      }
    });
    assert.strictEqual(rInfoRelFail.status, 'partial');
    assert.strictEqual(rInfoRelFail.disconnectedTablesKnown, false);
    assert.strictEqual(rInfoRelFail.userRelationships.length, 1);

    // 4. relationship_operations failure alone (INFO.* succeeds)
    const rOpFail = await discoverRelationshipsFromModel({
      callToolFn: async () => ({ isError: true, content: [{ text: JSON.stringify({ success: false, errorMessage: 'rel op failed' }) }] }),
      tables: sampleTables,
      executeDaxFn: async (dax) => {
        if (dax.includes('INFO.TABLES()')) return { rows: okInfoTables };
        if (dax.includes('INFO.COLUMNS()')) return { rows: okInfoCols };
        return { rows: okInfoRels };
      }
    });
    assert.strictEqual(rOpFail.status, 'partial');
    assert.strictEqual(rOpFail.disconnectedTablesKnown, false);
    assert.strictEqual(rOpFail.userRelationships.length, 1);

    // 5. Multiple simultaneous failures -> throws total error
    await assert.rejects(
      () => discoverRelationshipsFromModel({
        callToolFn: async () => ({ isError: true, content: [{ text: JSON.stringify({ success: false, errorMessage: 'rel op failed' }) }] }),
        tables: sampleTables,
        executeDaxFn: async () => { throw new Error('DAX DMV unavailable'); }
      }),
      /rel op failed/
    );

    // 6. Confirmed genuinely empty relationships
    const rEmpty = await discoverRelationshipsFromModel({
      callToolFn: async () => ({ isError: false, content: [{ text: JSON.stringify({ success: true, data: [] }) }] }),
      tables: sampleTables,
      executeDaxFn: async () => ({ rows: [] })
    });
    assert.strictEqual(rEmpty.status, 'complete');
    assert.strictEqual(rEmpty.disconnectedTablesKnown, true);
    assert.deepStrictEqual(rEmpty.disconnectedUserTables, ['Orders', 'Calendar', 'Notes']);

    // Verify schemaPrompt communicates incomplete relationship discovery instead of claiming "(None)"
    const partialRelPrompt = buildSystemPrompt('Show Orders', {
      tables: sampleTables.map((t) => ({ name: t.name, columns: [{ name: 'ID', dataType: 'Int64' }] })),
      measures: [],
      relationships: rInfoTblFail.relationships,
      disconnectedTables: [],
      relationshipDiscoveryStatus: rInfoTblFail.status,
      relationshipDiscoveryWarnings: rInfoTblFail.warnings
    });
    assert.ok(partialRelPrompt.includes('Unknown — relationship discovery was incomplete'));
    assert.ok(partialRelPrompt.includes('Relationship discovery warnings:'));
    console.log('PASS INT_06: Relationship discovery failure transparency & disconnected-table safety verified');
  }

  // INT_07 (Defect 2): Date discovery failure vs confirmed no-date model
  {
    const baseTables = [{ name: 'Sales', columns: [{ name: 'Amount', dataType: 'Double' }] }];
    const dateTables = [{ name: 'Sales', columns: [{ name: 'OrderDate', dataType: 'DateTime' }, { name: 'Amount', dataType: 'Double' }] }];

    // 1. Successful discovery with date columns
    const dOk = await discoverDateIntelligenceMetadata({
      tables: dateTables,
      relationships: [],
      measures: [],
      executeDaxFn: async (dax) => {
        if (dax.includes('INFO.TABLES()')) return { rows: [{ Name: 'Sales', DataCategory: null }] };
        return { rows: [{ MinDate: '2024-01-01', MaxDate: '2024-01-10', DistinctTimestamps: 10, DistinctDays: 10, RowCount: 10 }] };
      }
    });
    assert.strictEqual(dOk.status, 'complete');
    assert.strictEqual(dOk.candidateDateColumns.length, 1);

    // 2. Successful discovery with zero date columns
    const dEmpty = await discoverDateIntelligenceMetadata({
      tables: baseTables,
      relationships: [],
      measures: [],
      executeDaxFn: async () => ({ rows: [{ Name: 'Sales', DataCategory: null }] })
    });
    assert.strictEqual(dEmpty.status, 'complete');
    assert.strictEqual(dEmpty.candidateDateColumns.length, 0);
    assert.strictEqual(assessDateIntelligenceReadiness({ question: 'Show YTD sales', dateMetadata: dEmpty, tables: baseTables }).readinessStatus, 'unsupported');

    // 3. Complete date discovery failure -> requires_clarification, prompt says FAILED, LLM/DAX NOT called
    const failedDateSchema = {
      tables: baseTables,
      measures: [],
      relationships: [],
      dateIntelligence: { status: 'failed', error: 'VertiPaq timeout', candidateDateColumns: [], calendarTables: [], dateRelationships: [], dateRelevantMeasures: [], warnings: ['VertiPaq timeout'] },
      dateDiscoveryError: 'VertiPaq timeout'
    };
    const failedAssess = assessDateIntelligenceReadiness({ question: 'Show YTD sales', dateMetadata: failedDateSchema.dateIntelligence, tables: baseTables });
    assert.strictEqual(failedAssess.readinessStatus, 'requires_clarification');
    assert.strictEqual(failedAssess.scenario, 'date_discovery_failed');
    const failedPrompt = buildDateIntelligencePromptSection(failedDateSchema.dateIntelligence, failedAssess);
    assert.ok(failedPrompt.includes('Date discovery FAILED:'));
    assert.ok(!failedPrompt.includes('No Date/DateTime columns detected'));

    let llmCalls = 0;
    let daxCalls = 0;
    const blockedYtd = await executeGroundedAsk({
      question: 'Show YTD amount',
      schema: failedDateSchema,
      generateDaxFn: async () => { llmCalls++; return { status: 'supported', dax: 'EVALUATE ROW("X", 1)' }; },
      executeDaxFn: async () => { daxCalls++; return { columns: [], rows: [] }; }
    });
    assert.strictEqual(blockedYtd.blocked, true);
    assert.strictEqual(blockedYtd.response.clarificationNeeded, true);
    assert.strictEqual(llmCalls, 0);
    assert.strictEqual(daxCalls, 0);

    // Ordinary non-date question when date discovery failed -> allowed
    const okNonDate = await executeGroundedAsk({
      question: 'What is total amount?',
      schema: failedDateSchema,
      generateDaxFn: async () => ({ status: 'supported', dax: 'EVALUATE ROW("Amt", SUM(\'Sales\'[Amount]))' }),
      executeDaxFn: async () => ({ columns: ['Amt'], rows: [{ Amt: 500 }], executionTimeMs: 1 })
    });
    assert.strictEqual(okNonDate.blocked, false);
    assert.strictEqual(okNonDate.queryResult.rows[0].Amt, 500);

    // 4. Partial date discovery failure (profiling fails -> preserves candidateDateColumns & sets status=partial)
    const dPartial = await discoverDateIntelligenceMetadata({
      tables: dateTables,
      relationships: [],
      measures: [],
      executeDaxFn: async (dax) => {
        if (dax.includes('INFO.TABLES()')) return { rows: [{ Name: 'Sales', DataCategory: null }] };
        throw new Error('Column profiling timeout');
      }
    });
    assert.strictEqual(dPartial.status, 'partial');
    assert.strictEqual(dPartial.candidateDateColumns.length, 1);

    // Partial failure with 0 candidates -> cannot claim no_date_column
    const partialEmptyAssess = assessDateIntelligenceReadiness({
      question: 'Show YTD amount',
      dateMetadata: { status: 'partial', candidateDateColumns: [], calendarTables: [], dateRelationships: [], warnings: ['INFO.TABLES failed'] },
      tables: baseTables
    });
    assert.strictEqual(partialEmptyAssess.readinessStatus, 'requires_clarification');
    assert.strictEqual(partialEmptyAssess.scenario, 'date_discovery_incomplete');
    console.log('PASS INT_07: Date discovery failure vs confirmed no-date model verified');
  }

  // INT_08 (Defect 3): Strict MCP response-shape validation
  {
    // Valid populated & valid empty
    assert.strictEqual(extractTableListItems({ success: true, data: [{ name: 'T1' }] }).length, 1);
    assert.strictEqual(extractTableListItems({ success: true, data: [] }).length, 0);
    assert.strictEqual(extractColumnListItems({ success: true, data: [{ columns: [{ name: 'C1' }] }] }).length, 1);
    assert.strictEqual(extractColumnListItems({ success: true, data: [{ columns: [] }] }).length, 0);
    assert.strictEqual(extractMeasureListItems({ success: true, data: [] }).length, 0);
    assert.strictEqual(extractRelationshipListItems({ success: true, data: [] }).length, 0);

    // Missing fields & wrong types must throw
    assert.throws(() => extractTableListItems({ success: true }), /missing "data" or "tables"/);
    assert.throws(() => extractTableListItems({ success: true, data: 'bad' }), /"data" must be an array/);
    assert.throws(() => extractTableListItems({ success: true, tables: 'bad' }), /"tables" must be an array/);
    assert.throws(() => extractColumnListItems({ success: true }), /missing "data" or "columns"/);
    assert.throws(() => extractColumnListItems({ success: true, data: [{}] }), /missing "columns" array/);
    assert.throws(() => extractColumnListItems({ success: true, data: [{ columns: 'bad' }] }), /missing "columns" array/);
    assert.throws(() => extractMeasureListItems({ success: true }), /missing "data", "measures", or "items"/);
    assert.throws(() => extractMeasureListItems({ success: true, measures: 123 }), /"measures" must be an array/);
    assert.throws(() => extractRelationshipListItems({ success: true }), /missing "data" or "relationships"/);
    assert.throws(() => extractRelationshipListItems({ success: true, data: 'bad' }), /"data" must be an array/);

    // Malformed JSON, isError, success: false via parseMcpToolJson
    assert.throws(() => parseMcpToolJson({ isError: false, content: [{ text: '{bad json' }] }, 'table_operations'), /invalid JSON/);
    assert.throws(() => parseMcpToolJson({ isError: true, content: [{ text: '{"error":"boom"}' }] }, 'table_operations'), /boom/);
    assert.throws(() => parseMcpToolJson({ isError: false, content: [{ text: '{"success":false,"errorMessage":"denied"}' }] }, 'table_operations'), /denied/);

    // Partial malformed column response preserves other valid tables
    const sMalformedCol = await runIntegratedDiscovery({
      callToolFn: async (tool, args) => {
        if (tool === 'table_operations') return { isError: false, content: [{ text: JSON.stringify({ success: true, data: [{ name: 'GoodTbl' }, { name: 'BadShapeTbl' }] }) }] };
        if (tool === 'column_operations') {
          if (args.request.tableName === 'BadShapeTbl') {
            return { isError: false, content: [{ text: JSON.stringify({ success: true }) }] };
          }
          return { isError: false, content: [{ text: JSON.stringify({ success: true, data: [{ columns: [{ name: 'Id', dataType: 'Int64' }] }] }) }] };
        }
        return { isError: false, content: [{ text: JSON.stringify({ success: true, data: [] }) }] };
      },
      executeDaxFn: async () => ({ rows: [] })
    });
    assert.strictEqual(sMalformedCol.tables.length, 2);
    assert.strictEqual(sMalformedCol.tables[0].columns.length, 1);
    assert.strictEqual(sMalformedCol.columnDiscoveryWarnings.length, 1);
    assert.ok(sMalformedCol.columnDiscoveryWarnings[0].error.includes('unexpected response shape'));
    console.log('PASS INT_08: Strict MCP response-shape validation verified');
  }

  // INT_09 (Defect 4): Shared INFO.TABLES() explicit state & zero downstream retries on failure
  {
    // 1. Failed shared INFO.TABLES() -> called ONLY ONCE during cold integrated discovery (0 retries downstream)
    let infoCallsOnFail = 0;
    const sInfoFail = await runIntegratedDiscovery({
      callToolFn: async (tool) => {
        if (tool === 'table_operations') return { isError: false, content: [{ text: JSON.stringify({ success: true, data: [{ name: 'Sales' }] }) }] };
        if (tool === 'column_operations') return { isError: false, content: [{ text: JSON.stringify({ success: true, data: [{ columns: [{ name: 'OrderDate', dataType: 'DateTime' }] }] }) }] };
        if (tool === 'measure_operations') return { isError: false, content: [{ text: JSON.stringify({ success: true, data: [{ name: 'Total' }] }) }] };
        if (tool === 'relationship_operations') return { isError: false, content: [{ text: JSON.stringify({ success: true, data: [{ fromTable: 'Sales', fromColumn: 'OrderDate', toTable: 'Cal', toColumn: 'Date' }] }) }] };
        return { isError: false, content: [{ text: '{}' }] };
      },
      executeDaxFn: async (dax) => {
        if (dax.includes('INFO.TABLES()')) {
          infoCallsOnFail++;
          throw new Error('INFO.TABLES permission denied');
        }
        if (dax.includes('INFO.MEASURES()')) return { rows: [] };
        if (dax.includes('INFO.RELATIONSHIPS()')) return { rows: [] };
        if (dax.includes('INFO.COLUMNS()')) return { rows: [] };
        return { rows: [{ MinDate: '2024-01-01', MaxDate: '2024-01-02', DistinctTimestamps: 2, DistinctDays: 2, RowCount: 2 }] };
      }
    });
    assert.strictEqual(infoCallsOnFail, 1, 'Failed INFO.TABLES() must NOT be retried by downstream modules');
    assert.ok(sInfoFail.infoTablesError.includes('INFO.TABLES permission denied'));
    const failInfoPrompt = buildSystemPrompt('Show Total', sInfoFail);
    assert.ok(failInfoPrompt.includes('INFO.TABLES() metadata warning: INFO.TABLES permission denied'));

    // 2. Shared INFO.TABLES() supplied as empty (status=success, rows=[]) -> called ONLY ONCE
    let infoCallsOnEmpty = 0;
    await runIntegratedDiscovery({
      callToolFn: async (tool) => {
        if (tool === 'table_operations') return { isError: false, content: [{ text: JSON.stringify({ success: true, data: [{ name: 'Sales' }] }) }] };
        if (tool === 'column_operations') return { isError: false, content: [{ text: JSON.stringify({ success: true, data: [{ columns: [{ name: 'OrderDate', dataType: 'DateTime' }] }] }) }] };
        if (tool === 'measure_operations') return { isError: false, content: [{ text: JSON.stringify({ success: true, data: [{ name: 'Total' }] }) }] };
        if (tool === 'relationship_operations') return { isError: false, content: [{ text: JSON.stringify({ success: true, data: [{ fromTable: 'Sales', fromColumn: 'OrderDate', toTable: 'Cal', toColumn: 'Date' }] }) }] };
        return { isError: false, content: [{ text: '{}' }] };
      },
      executeDaxFn: async (dax) => {
        if (dax.includes('INFO.TABLES()')) {
          infoCallsOnEmpty++;
          return { rows: [] };
        }
        return { rows: [] };
      }
    });
    assert.strictEqual(infoCallsOnEmpty, 1, 'Empty INFO.TABLES() result must NOT be retried by downstream modules');

    // 3. Standalone modules with infoTablesState omitted still retrieve INFO.TABLES() independently
    let standaloneCalls = 0;
    await discoverMeasuresFromModel({
      callToolFn: async () => ({ isError: false, content: [{ text: JSON.stringify({ success: true, data: [{ name: 'M1' }] }) }] }),
      executeDaxFn: async (dax) => {
        if (dax.includes('INFO.TABLES()')) standaloneCalls++;
        return { rows: [] };
      }
    });
    assert.strictEqual(standaloneCalls, 1, 'Standalone discoverMeasuresFromModel must query INFO.TABLES() when omitted');
    console.log('PASS INT_09: Shared INFO.TABLES() state & zero downstream retry verified');
  }

  console.log('\nALL 8 PHASE 3 INTEGRATED DISCOVERY TESTS PASSED.');
}

runTests().catch((err) => {
  console.error('TEST FAILURE:', err);
  process.exit(1);
});
