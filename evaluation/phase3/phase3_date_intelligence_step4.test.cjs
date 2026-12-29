const assert = require('assert');
const {
  discoverDateIntelligenceMetadata,
  assessDateIntelligenceReadiness,
  buildDateIntelligencePromptSection
} = require('../../dateIntelligence.cjs');
const {
  isDateIntelligenceQuestion,
  validateIntentToSchemaGrounding
} = require('../../schemaGrounding.cjs');

async function runTests() {
  // 1. Confirmed marked date table + hierarchy + multi-year coverage
  {
    const tables = [
      { name: 'Sales', columns: [{ name: 'SaleDate', dataType: 'DateTime' }, { name: 'Amount', dataType: 'Double' }] },
      { name: 'FiscalCal', columns: [{ name: 'Date', dataType: 'DateTime' }, { name: 'Year', dataType: 'Int64' }, { name: 'Quarter', dataType: 'String' }, { name: 'Month', dataType: 'String' }] }
    ];
    const rels = [
      { fromTable: 'Sales', fromColumn: 'SaleDate', toTable: 'FiscalCal', toColumn: 'Date', toCardinality: 'One', fromCardinality: 'Many', cardinality: 'Many-to-One', isActive: true, crossFilterDirection: 'Single' }
    ];
    const dateMeta = await discoverDateIntelligenceMetadata({
      tables,
      relationships: rels,
      measures: [{ name: 'Total Amount', expression: "SUM('Sales'[Amount])" }],
      executeDaxFn: async (dax) => {
        if (dax.includes('INFO.TABLES')) {
          return { rows: [{ ID: 1, Name: 'Sales', DataCategory: null }, { ID: 2, Name: 'FiscalCal', DataCategory: 'Time' }] };
        }
        if (dax.includes('INFO.HIERARCHIES')) {
          return { rows: [{ TableID: 2, Name: 'Calendar Hierarchy' }] };
        }
        return { rows: [{ MinDate: '2022-01-01T00:00:00', MaxDate: '2024-12-31T00:00:00', DistinctDays: 1096, DistinctTimestamps: 1096, RowCount: 1096 }] };
      }
    });

    assert.strictEqual(dateMeta.calendarTables.length, 1);
    assert.strictEqual(dateMeta.calendarTables[0].dateTableStatus, 'confirmed_marked');
    assert.strictEqual(dateMeta.calendarTables[0].yearCount, 3);
    assert.strictEqual(dateMeta.calendarTables[0].quarterCount, 12);
    assert.strictEqual(dateMeta.calendarTables[0].monthCount, 36);
    assert.deepStrictEqual(dateMeta.calendarTables[0].hierarchies, ['Calendar Hierarchy']);

    const prompt = buildDateIntelligencePromptSection(dateMeta);
    assert.ok(prompt.includes('Confirmed Date Table (DataCategory=Time)'));
    assert.ok(prompt.includes('Calendar Hierarchy'));
    console.log('PASS S4-1: Confirmed marked date table, multi-year coverage, and hierarchy metadata');
  }

  // 2. Multiple candidate calendar tables -> requires_clarification unless disambiguated
  {
    const tables = [
      { name: 'Ledger', columns: [{ name: 'PostDate', dataType: 'DateTime' }, { name: 'Value', dataType: 'Double' }] },
      { name: 'FiscalCalendar', columns: [{ name: 'Date', dataType: 'DateTime' }] },
      { name: 'GregorianCalendar', columns: [{ name: 'Date', dataType: 'DateTime' }] }
    ];
    const rels = [
      { fromTable: 'Ledger', fromColumn: 'PostDate', toTable: 'FiscalCalendar', toColumn: 'Date', toCardinality: 'One', cardinality: 'Many-to-One', isActive: true },
      { fromTable: 'Ledger', fromColumn: 'PostDate', toTable: 'GregorianCalendar', toColumn: 'Date', toCardinality: 'One', cardinality: 'Many-to-One', isActive: false }
    ];
    const dateMeta = await discoverDateIntelligenceMetadata({
      tables,
      relationships: rels,
      measures: [{ name: 'Total Value', expression: "SUM('Ledger'[Value])" }],
      executeDaxFn: async (dax) => {
        if (dax.includes('INFO.TABLES')) return { rows: [{ ID: 1, Name: 'Ledger' }, { ID: 2, Name: 'FiscalCalendar', DataCategory: 'Time' }, { ID: 3, Name: 'GregorianCalendar', DataCategory: null }] };
        return { rows: [{ MinDate: '2024-01-01', MaxDate: '2024-12-31', DistinctDays: 366, DistinctTimestamps: 366, RowCount: 366 }] };
      }
    });

    assert.strictEqual(dateMeta.calendarTables.length, 2);
    assert.strictEqual(dateMeta.calendarTables[0].dateTableStatus, 'confirmed_marked');
    assert.strictEqual(dateMeta.calendarTables[1].dateTableStatus, 'inferred_candidate');

    const ambig = assessDateIntelligenceReadiness({ question: 'Show YTD value', dateMetadata: dateMeta, tables });
    assert.strictEqual(ambig.readinessStatus, 'requires_clarification');
    assert.strictEqual(ambig.scenario, 'multiple_calendar_tables');

    const disambig = assessDateIntelligenceReadiness({ question: 'Show YTD value using FiscalCalendar', dateMetadata: dateMeta, tables });
    assert.notStrictEqual(disambig.scenario, 'multiple_calendar_tables');
    console.log('PASS S4-2: Multiple candidate date tables require clarification unless specified');
  }

  // 3. Empty date column -> isEmpty: true & empty_date_column unsupported
  {
    const tables = [
      { name: 'Events', columns: [{ name: 'EventDate', dataType: 'DateTime' }, { name: 'Count', dataType: 'Int64' }] }
    ];
    const dateMeta = await discoverDateIntelligenceMetadata({
      tables,
      relationships: [],
      measures: [],
      executeDaxFn: async (dax) => {
        if (dax.includes('INFO.TABLES')) return { rows: [] };
        return { rows: [{ MinDate: null, MaxDate: null, DistinctDays: 0, DistinctTimestamps: 0, RowCount: 0 }] };
      }
    });
    assert.strictEqual(dateMeta.candidateDateColumns[0].isEmpty, true);
    assert.strictEqual(dateMeta.candidateDateColumns[0].granularity, 'empty');

    const assess = assessDateIntelligenceReadiness({ question: 'Show monthly event trend', dateMetadata: dateMeta, tables });
    assert.strictEqual(assess.readinessStatus, 'unsupported');
    assert.strictEqual(assess.scenario, 'empty_date_column');
    console.log('PASS S4-3: Empty date column detected and marked unsupported');
  }

  // 4. Ambiguous date path detected via relationship graph
  {
    const tables = [
      { name: 'Shipments', columns: [{ name: 'ShipDate', dataType: 'DateTime' }, { name: 'HubID', dataType: 'Int64' }] },
      { name: 'Hubs', columns: [{ name: 'HubID', dataType: 'Int64' }, { name: 'OpenDate', dataType: 'DateTime' }] },
      { name: 'CalDim', columns: [{ name: 'Date', dataType: 'DateTime' }] }
    ];
    const rels = [
      { fromTable: 'Shipments', fromColumn: 'ShipDate', toTable: 'CalDim', toColumn: 'Date', toCardinality: 'One', cardinality: 'Many-to-One', isActive: true },
      { fromTable: 'Shipments', fromColumn: 'HubID', toTable: 'Hubs', toColumn: 'HubID', toCardinality: 'One', cardinality: 'Many-to-One', isActive: true },
      { fromTable: 'Hubs', fromColumn: 'OpenDate', toTable: 'CalDim', toColumn: 'Date', toCardinality: 'One', cardinality: 'Many-to-One', isActive: true }
    ];
    const dateMeta = await discoverDateIntelligenceMetadata({ tables, relationships: rels, measures: [] });
    assert.ok(dateMeta.ambiguousDatePaths.length >= 1);
    const prompt = buildDateIntelligencePromptSection(dateMeta);
    assert.ok(prompt.includes('Ambiguous Date Paths:'));
    console.log('PASS S4-4: Ambiguous date paths surfaced via relationship graph');
  }

  // 5. Rolling-period recognition & date-context grounding
  {
    assert.strictEqual(isDateIntelligenceQuestion('Show rolling 3 months revenue'), true);
    assert.strictEqual(isDateIntelligenceQuestion('Show last 30 days orders'), true);
    const schema = {
      tables: [
        { name: 'Sales', columns: [{ name: 'Amount', dataType: 'Double' }] },
        { name: 'Cal', columns: [{ name: 'Date', dataType: 'DateTime' }] }
      ],
      measures: [{ name: 'Total Sales', expression: "SUM('Sales'[Amount])" }],
      relationships: [
        { fromTable: 'Sales', fromColumn: 'Date', toTable: 'Cal', toColumn: 'Date', cardinality: 'Many-to-One', isActive: true }
      ]
    };
    const validDax = "EVALUATE ROW(\"Rolling\", CALCULATE([Total Sales], DATESINPERIOD('Cal'[Date], MAX('Cal'[Date]), -30, DAY)))";
    const intent = validateIntentToSchemaGrounding({ question: 'Show last 30 days sales', dax: validDax, schema });
    assert.strictEqual(intent.valid, true);
    console.log('PASS S4-5: Rolling-period queries recognized and grounded');
  }

  console.log('\nALL STEP 4 MODEL-AGNOSTIC DATE INTELLIGENCE TESTS PASSED.');
}

runTests().catch((err) => {
  console.error('TEST FAILURE:', err);
  process.exit(1);
});
