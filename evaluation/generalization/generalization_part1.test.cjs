const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { buildSystemPrompt } = require('../../schemaPrompt.cjs');
const {
  detectUnsupportedConcepts,
  validateDaxAgainstSchema,
  validateIntentToSchemaGrounding,
  evaluatePreExecutionGate,
  validateAskGrounding
} = require('../../schemaGrounding.cjs');

const AZURE_FORBIDDEN = [
  'Gold_final',
  'Storage_Gold',
  'Compute_Gold',
  'usage_units',
  'peak_usage_units',
  'East US',
  'Compute',
  'Winter',
  'Total Storage Downtime'
];

const SALES_SCHEMA = {
  tables: [
    {
      name: 'SalesFact',
      columns: [
        { name: 'OrderID', dataType: 'Int64' },
        { name: 'OrderDate', dataType: 'DateTime' },
        { name: 'Revenue', dataType: 'Double' },
        { name: 'CustomerID', dataType: 'Int64' }
      ]
    },
    {
      name: 'Customer',
      columns: [
        { name: 'CustomerID', dataType: 'Int64' },
        { name: 'Segment', dataType: 'String', distinctValues: ['Enterprise', 'SMB'] },
        { name: 'Country', dataType: 'String' }
      ]
    },
    {
      name: 'Calendar',
      columns: [{ name: 'Date', dataType: 'DateTime' }]
    }
  ],
  measures: [
    { name: 'Total Revenue', tableName: 'SalesFact', expression: "SUM('SalesFact'[Revenue])", isHidden: false },
    {
      name: 'Enterprise Revenue',
      tableName: 'SalesFact',
      expression: "CALCULATE(SUM('SalesFact'[Revenue]), 'Customer'[Segment] = \"Enterprise\")",
      isHidden: false
    }
  ],
  relationships: [
    {
      fromTable: 'SalesFact',
      fromColumn: 'CustomerID',
      toTable: 'Customer',
      toColumn: 'CustomerID',
      cardinality: 'Many-to-One',
      isActive: true,
      crossFilterDirection: 'Single',
      isInternalDateRel: false
    },
    {
      fromTable: 'SalesFact',
      fromColumn: 'OrderDate',
      toTable: 'Calendar',
      toColumn: 'Date',
      cardinality: 'Many-to-One',
      isActive: true,
      crossFilterDirection: 'Single',
      isInternalDateRel: false
    }
  ],
  disconnectedTables: []
};

const FINANCE_SCHEMA = {
  tables: [
    {
      name: 'Transactions',
      columns: [
        { name: 'TxnID', dataType: 'Int64' },
        { name: 'PostingDate', dataType: 'DateTime' },
        { name: 'ExpenseAmount', dataType: 'Double' },
        { name: 'CostCenterID', dataType: 'Int64' }
      ]
    },
    {
      name: 'CostCenter',
      columns: [
        { name: 'CostCenterID', dataType: 'Int64' },
        { name: 'Department', dataType: 'String', distinctValues: ['IT', 'Finance'] }
      ]
    },
    {
      name: 'FiscalCalendar',
      columns: [{ name: 'Date', dataType: 'DateTime' }]
    }
  ],
  measures: [
    { name: 'Total Expense', tableName: 'Transactions', expression: "SUM('Transactions'[ExpenseAmount])", isHidden: false },
    {
      name: 'IT Expense',
      tableName: 'Transactions',
      expression: "CALCULATE(SUM('Transactions'[ExpenseAmount]), 'CostCenter'[Department] = \"IT\")",
      isHidden: false
    }
  ],
  relationships: [
    {
      fromTable: 'Transactions',
      fromColumn: 'CostCenterID',
      toTable: 'CostCenter',
      toColumn: 'CostCenterID',
      cardinality: 'Many-to-One',
      isActive: true,
      crossFilterDirection: 'Single',
      isInternalDateRel: false
    },
    {
      fromTable: 'Transactions',
      fromColumn: 'PostingDate',
      toTable: 'FiscalCalendar',
      toColumn: 'Date',
      cardinality: 'Many-to-One',
      isActive: true,
      crossFilterDirection: 'Single',
      isInternalDateRel: false
    }
  ],
  disconnectedTables: []
};

function runTests() {
  const results = [];
  function test(name, fn) {
    fn();
    results.push({ name, passed: true });
  }

  test('1. Sales prompt contains zero Azure-specific identifiers and adapts to Sales schema', () => {
    const prompt = buildSystemPrompt('Show total revenue by segment', SALES_SCHEMA);
    for (const term of AZURE_FORBIDDEN) {
      assert(!prompt.includes(term), `Sales prompt leaked Azure identifier: ${term}`);
    }
    assert(prompt.includes("'Customer'[Segment]"), 'Sales prompt should use discovered categorical column');
    assert(prompt.includes('"Enterprise"'), 'Sales prompt should use discovered distinct value');
    assert(prompt.includes('DATA VALUES inside those columns, NOT missing schema objects'), 'Dynamic schema values treated as data');
    assert(prompt.includes('Known Values: ["Enterprise", "SMB"]'), 'Known Values section formatted from schema');
    assert(prompt.includes('Scope Note: Contains internal filter(s)'), 'Measure filter scope note preserved');
  });

  test('2. Finance prompt contains zero Azure-specific identifiers and adapts to Finance schema', () => {
    const prompt = buildSystemPrompt('Show total expense by department', FINANCE_SCHEMA);
    for (const term of AZURE_FORBIDDEN) {
      assert(!prompt.includes(term), `Finance prompt leaked Azure identifier: ${term}`);
    }
    assert(prompt.includes("'CostCenter'[Department]"), 'Finance prompt should use discovered categorical column');
    assert(prompt.includes('"IT"'), 'Finance prompt should use discovered distinct value');
    assert(prompt.includes('RELATIONSHIPS & FILTER PROPAGATION'), 'Relationship instructions preserved');
    assert(prompt.includes('DATE INTELLIGENCE, FACT-DATE RANGE & SNAPSHOTS'), 'Date intelligence instructions preserved');
  });

  test('3. Empty/missing schema falls back to abstract placeholders without domain leakage', () => {
    const prompt = buildSystemPrompt('List tables', { tables: [], measures: [], relationships: [] });
    for (const term of AZURE_FORBIDDEN) {
      assert(!prompt.includes(term), `Empty schema prompt leaked Azure identifier: ${term}`);
    }
    assert(prompt.includes("'FactTable'[CategoryColumn]"), 'Abstract category placeholder should be used');
    assert(prompt.includes("'FactTable'[MetricColumn]"), 'Abstract metric placeholder should be used');
    assert(prompt.includes('"ExampleValue"'), 'Abstract value placeholder should be used');
  });

  test('4. App.tsx removes fabricated Fabric customSchema and handles Fabric errors explicitly', () => {
    const appSrc = fs.readFileSync(path.join(__dirname, '../../src/App.tsx'), 'utf8');
    assert(!appSrc.includes('defaultFabricTables'), 'defaultFabricTables must be removed from App.tsx');
    assert(!appSrc.includes('_Fact'), 'Fabricated ${model}_Fact schema must be removed from App.tsx');
    assert(!appSrc.includes('Dim_Calendar'), 'Fabricated Dim_Calendar must be removed from App.tsx');
    assert(!appSrc.includes('customSchema:'), 'App.tsx must not pass fabricated customSchema to /api/ask');
    assert(appSrc.includes('Fabric XMLA Connection Failed'), 'App.tsx must surface explicit Fabric connection error');
    assert(appSrc.includes('requireLive: true'), 'App.tsx must enforce requireLive: true for /api/ask');
  });

  test('5. server.cjs /api/connect-fabric, /api/ask, and existing MCP routes enforce live discovery without fallback', () => {
    const serverSrc = fs.readFileSync(path.join(__dirname, '../../server.cjs'), 'utf8');
    const idx = serverSrc.indexOf("app.post('/api/connect-fabric'");
    assert(idx !== -1, '/api/connect-fabric route must exist');
    const endIdx = serverSrc.indexOf("app.get('/api/tables'", idx);
    const block = serverSrc.slice(idx, endIdx);
    assert(block.includes("parseMcpToolJson(result, 'connection_operations(Connect)')"), 'Must parse MCP Connect response');
    assert(block.includes('await fetchFullSchema(true)'), 'Must verify live schema discovery');
    assert(block.includes('bridge.activeConnection = null'), 'Must clear activeConnection on failure');
    assert(block.includes('bridge.connectedDataSource = null'), 'Must clear connectedDataSource on failure');
    assert(block.includes('res.status(502)'), 'Must return HTTP 502 when Fabric connection/discovery fails');
    assert(!block.includes('cloudRegistered: true'), 'Must not silently register failed Fabric connections');

    // Verify /api/ask forceLive cannot fall back to simulated/fabricated schema
    const askIdx = serverSrc.indexOf("app.post('/api/ask'");
    assert(askIdx !== -1, '/api/ask route must exist');
    const askBlock = serverSrc.slice(askIdx, askIdx + 2500);
    assert(askBlock.includes('const forceLive = requireLive === true || !customSchema;'), 'Must enforce forceLive');
    assert(askBlock.includes('res.status(503)'), 'Must reject disconnected or empty-schema live requests with 503');
    assert(askBlock.includes('res.status(409)'), 'Must reject expectedDataSource mismatch with 409');

    // Verify existing Power BI MCP routes remain intact
    assert(serverSrc.includes("app.post('/api/connect'"), 'Existing /api/connect route intact');
    assert(serverSrc.includes("app.post('/api/connect-local'"), 'Existing /api/connect-local route intact');
    assert(serverSrc.includes("app.post('/api/query'"), 'Existing /api/query route intact');
  });

  test('6. Existing schema grounding and pre-execution gate remain intact', () => {
    const unsupported = detectUnsupportedConcepts('What is customer churn?', SALES_SCHEMA);
    assert.strictEqual(unsupported.supported, false);
    assert(unsupported.unsupportedConcepts.includes('churn'));

    const badDax = "EVALUATE ROW(\"Rev\", [Enterprise Revenue])";
    const grounding = validateAskGrounding({
      question: 'What is total revenue?',
      llmResult: { status: 'supported', dax: badDax },
      schema: SALES_SCHEMA
    });
    const intent = validateIntentToSchemaGrounding({
      question: 'What is total revenue?',
      dax: badDax,
      schema: SALES_SCHEMA
    });
    const gate = evaluatePreExecutionGate({ grounding, intentGrounding: intent });
    assert.strictEqual(gate.allowed, false);
    assert.strictEqual(gate.failureCategory, 'intent_grounding_failure');

    const goodDax = "EVALUATE SUMMARIZECOLUMNS('Customer'[Segment], \"Revenue\", [Total Revenue])";
    const goodCheck = validateDaxAgainstSchema(goodDax, SALES_SCHEMA);
    assert.strictEqual(goodCheck.valid, true);
  });

  console.log(JSON.stringify({ total: results.length, passed: results.length, results }, null, 2));
}

runTests();
