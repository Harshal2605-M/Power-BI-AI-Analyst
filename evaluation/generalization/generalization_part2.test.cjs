const assert = require('assert');
const {
  classifyDateRole,
  discoverDateIntelligenceMetadata,
  assessDateIntelligenceReadiness
} = require('../../dateIntelligence.cjs');

async function runTests() {
  const results = [];
  async function test(name, fn) {
    await fn();
    results.push({ name, passed: true });
  }

  await test('1. Disconnected FiscalCalendar/AccountingCalendar/ReportingCalendar without DataCategory=Time classified as dedicated_calendar', async () => {
    const tables = [
      {
        name: 'Transactions',
        columns: [
          { name: 'TxnID', dataType: 'Int64' },
          { name: 'PostingDate', dataType: 'DateTime' },
          { name: 'Amount', dataType: 'Double' }
        ]
      },
      {
        name: 'FiscalCalendar',
        columns: [
          { name: 'Date', dataType: 'DateTime' },
          { name: 'FiscalYear', dataType: 'Int64' },
          { name: 'FiscalQuarter', dataType: 'String' },
          { name: 'FiscalMonth', dataType: 'String' }
        ]
      },
      {
        name: 'AccountingCalendar',
        columns: [
          { name: 'Date', dataType: 'DateTime' },
          { name: 'Year', dataType: 'Int64' },
          { name: 'Month', dataType: 'String' }
        ]
      },
      {
        name: 'ReportingCalendar',
        columns: [
          { name: 'Date', dataType: 'DateTime' },
          { name: 'Year', dataType: 'Int64' },
          { name: 'Quarter', dataType: 'String' }
        ]
      }
    ];
    const meta = await discoverDateIntelligenceMetadata({
      tables,
      relationships: [],
      measures: [],
      infoTablesState: { status: 'success', rows: [] }
    });
    const calNames = meta.calendarTables.map((c) => c.tableName);
    assert(calNames.includes('FiscalCalendar'), 'FiscalCalendar should be classified as dedicated_calendar');
    assert(calNames.includes('AccountingCalendar'), 'AccountingCalendar should be classified as dedicated_calendar');
    assert(calNames.includes('ReportingCalendar'), 'ReportingCalendar should be classified as dedicated_calendar');
    assert.strictEqual(
      classifyDateRole('OrderUpdates', 'Date', { isMarkedDateTable: false, columnCount: 4, hasCalendarAttributes: false }, []),
      'transaction_date',
      'Arbitrary table containing Date without calendar evidence must not be dedicated_calendar'
    );
  });

  await test('2. Connected standard DateTable -> fully_supported', async () => {
    const tables = [
      { name: 'Sales', columns: [{ name: 'OrderDate', dataType: 'DateTime' }, { name: 'Amount', dataType: 'Double' }] },
      { name: 'DateTable', columns: [{ name: 'Date', dataType: 'DateTime' }, { name: 'Year', dataType: 'Int64' }, { name: 'Month', dataType: 'String' }] }
    ];
    const relationships = [
      { fromTable: 'Sales', fromColumn: 'OrderDate', toTable: 'DateTable', toColumn: 'Date', cardinality: 'Many-to-One', isActive: true, crossFilterDirection: 'Single', isInternalDateRel: false }
    ];
    const meta = await discoverDateIntelligenceMetadata({
      tables,
      relationships,
      measures: [],
      executeDaxFn: async () => ({ rows: [{ MinDate: '2024-01-01', MaxDate: '2024-01-10', DistinctTimestamps: 10, DistinctDays: 10, RowCount: 10 }] }),
      infoTablesState: { status: 'success', rows: [] }
    });
    const readiness = assessDateIntelligenceReadiness({ question: 'Show YTD sales', dateMetadata: meta, measures: [], tables });
    assert.strictEqual(readiness.readinessStatus, 'fully_supported');
    assert.strictEqual(readiness.selectedDateColumn.tableName, 'DateTable');
  });

  await test('3. Multiple calendar tables -> discovers both and prefers FiscalCalendar when fiscal requested', async () => {
    const tables = [
      { name: 'Ledger', columns: [{ name: 'PostDate', dataType: 'DateTime' }, { name: 'Amount', dataType: 'Double' }] },
      { name: 'Calendar', columns: [{ name: 'Date', dataType: 'DateTime' }, { name: 'Year', dataType: 'Int64' }, { name: 'Month', dataType: 'String' }] },
      { name: 'FiscalCalendar', columns: [{ name: 'Date', dataType: 'DateTime' }, { name: 'FiscalYear', dataType: 'Int64' }, { name: 'FiscalQuarter', dataType: 'String' }] }
    ];
    const relationships = [
      { fromTable: 'Ledger', fromColumn: 'PostDate', toTable: 'Calendar', toColumn: 'Date', cardinality: 'Many-to-One', isActive: true, crossFilterDirection: 'Single', isInternalDateRel: false },
      { fromTable: 'Ledger', fromColumn: 'PostDate', toTable: 'FiscalCalendar', toColumn: 'Date', cardinality: 'Many-to-One', isActive: true, crossFilterDirection: 'Single', isInternalDateRel: false }
    ];
    const meta = await discoverDateIntelligenceMetadata({
      tables,
      relationships,
      measures: [],
      executeDaxFn: async () => ({ rows: [{ MinDate: '2024-01-01', MaxDate: '2024-01-10', DistinctTimestamps: 10, DistinctDays: 10, RowCount: 10 }] }),
      infoTablesState: { status: 'success', rows: [] }
    });
    assert.strictEqual(meta.calendarTables.length, 2);
    const fiscalReadiness = assessDateIntelligenceReadiness({ question: 'Show fiscal YTD ledger amount', dateMetadata: meta, measures: [], tables });
    assert.strictEqual(fiscalReadiness.readinessStatus, 'fully_supported');
    assert.strictEqual(fiscalReadiness.selectedDateColumn.tableName, 'FiscalCalendar');
  });

  await test('4. Model with no calendar table -> supported_with_alternative using fact date column', async () => {
    const tables = [
      { name: 'Events', columns: [{ name: 'EventDate', dataType: 'DateTime' }, { name: 'Count', dataType: 'Int64' }] }
    ];
    const meta = await discoverDateIntelligenceMetadata({
      tables,
      relationships: [],
      measures: [],
      infoTablesState: { status: 'success', rows: [] }
    });
    assert.strictEqual(meta.calendarTables.length, 0);
    const readiness = assessDateIntelligenceReadiness({ question: 'Show YTD events', dateMetadata: meta, measures: [], tables });
    assert.strictEqual(readiness.readinessStatus, 'supported_with_alternative');
    assert.strictEqual(readiness.selectedDateColumn.columnName, 'EventDate');
  });

  await test('5 & 6. OrderDate vs generic order question ("Show monthly order amount" vs "Show orders by order date")', async () => {
    const tables = [
      {
        name: 'Orders',
        columns: [
          { name: 'OrderID', dataType: 'Int64' },
          { name: 'OrderDate', dataType: 'DateTime' },
          { name: 'ShipDate', dataType: 'DateTime' },
          { name: 'Amount', dataType: 'Double' }
        ]
      }
    ];
    const meta = await discoverDateIntelligenceMetadata({
      tables,
      relationships: [],
      measures: [],
      infoTablesState: { status: 'success', rows: [] }
    });

    const genericOrder = assessDateIntelligenceReadiness({ question: 'Show monthly order amount', dateMetadata: meta, measures: [], tables });
    assert.strictEqual(genericOrder.readinessStatus, 'requires_clarification', 'Generic "order amount" must not auto-select OrderDate');
    assert.strictEqual(genericOrder.scenario, 'multiple_date_columns');

    const explicitOrderDate = assessDateIntelligenceReadiness({ question: 'Show orders by order date', dateMetadata: meta, measures: [], tables });
    assert.strictEqual(explicitOrderDate.readinessStatus, 'supported_with_alternative');
    assert.strictEqual(explicitOrderDate.selectedDateColumn.columnName, 'OrderDate');
  });

  await test('7. InvoiceDate vs OrderDate ("Show revenue by invoice date" prefers InvoiceDate)', async () => {
    const tables = [
      {
        name: 'Sales',
        columns: [
          { name: 'OrderDate', dataType: 'DateTime' },
          { name: 'InvoiceDate', dataType: 'DateTime' },
          { name: 'Revenue', dataType: 'Double' }
        ]
      },
      { name: 'Calendar', columns: [{ name: 'Date', dataType: 'DateTime' }, { name: 'Year', dataType: 'Int64' }, { name: 'Month', dataType: 'String' }] }
    ];
    const relationships = [
      { fromTable: 'Sales', fromColumn: 'OrderDate', toTable: 'Calendar', toColumn: 'Date', cardinality: 'Many-to-One', isActive: true, crossFilterDirection: 'Single', isInternalDateRel: false },
      { fromTable: 'Sales', fromColumn: 'InvoiceDate', toTable: 'Calendar', toColumn: 'Date', cardinality: 'Many-to-One', isActive: false, crossFilterDirection: 'Single', isInternalDateRel: false }
    ];
    const meta = await discoverDateIntelligenceMetadata({ tables, relationships, measures: [], infoTablesState: { status: 'success', rows: [] } });
    const readiness = assessDateIntelligenceReadiness({ question: 'Show revenue by invoice date', dateMetadata: meta, measures: [], tables });
    assert.strictEqual(readiness.readinessStatus, 'supported_with_alternative');
    assert.strictEqual(readiness.selectedDateColumn.columnName, 'InvoiceDate');
    assert(readiness.recommendedApproach.includes('USERELATIONSHIP'));
  });

  await test('8. DeliveryDate vs ShipmentDate ("Compare shipment volume by delivery date" prefers DeliveryDate)', async () => {
    const tables = [
      {
        name: 'Shipments',
        columns: [
          { name: 'ShipmentDate', dataType: 'DateTime' },
          { name: 'DeliveryDate', dataType: 'DateTime' },
          { name: 'Volume', dataType: 'Int64' }
        ]
      },
      { name: 'Calendar', columns: [{ name: 'Date', dataType: 'DateTime' }, { name: 'Year', dataType: 'Int64' }, { name: 'Month', dataType: 'String' }] }
    ];
    const relationships = [
      { fromTable: 'Shipments', fromColumn: 'ShipmentDate', toTable: 'Calendar', toColumn: 'Date', cardinality: 'Many-to-One', isActive: true, crossFilterDirection: 'Single', isInternalDateRel: false },
      { fromTable: 'Shipments', fromColumn: 'DeliveryDate', toTable: 'Calendar', toColumn: 'Date', cardinality: 'Many-to-One', isActive: false, crossFilterDirection: 'Single', isInternalDateRel: false }
    ];
    const meta = await discoverDateIntelligenceMetadata({ tables, relationships, measures: [], infoTablesState: { status: 'success', rows: [] } });
    const readiness = assessDateIntelligenceReadiness({ question: 'Compare shipment volume by delivery date', dateMetadata: meta, measures: [], tables });
    assert.strictEqual(readiness.readinessStatus, 'supported_with_alternative');
    assert.strictEqual(readiness.selectedDateColumn.columnName, 'DeliveryDate');
  });

  await test('9. Ambiguous multiple-date-role question returns requires_clarification', async () => {
    const tables = [
      { name: 'Sales', columns: [{ name: 'OrderDate', dataType: 'DateTime' }, { name: 'ShipDate', dataType: 'DateTime' }, { name: 'Revenue', dataType: 'Double' }] },
      { name: 'Calendar', columns: [{ name: 'Date', dataType: 'DateTime' }, { name: 'Year', dataType: 'Int64' }, { name: 'Month', dataType: 'String' }] }
    ];
    const relationships = [
      { fromTable: 'Sales', fromColumn: 'OrderDate', toTable: 'Calendar', toColumn: 'Date', cardinality: 'Many-to-One', isActive: true, crossFilterDirection: 'Single', isInternalDateRel: false },
      { fromTable: 'Sales', fromColumn: 'ShipDate', toTable: 'Calendar', toColumn: 'Date', cardinality: 'Many-to-One', isActive: false, crossFilterDirection: 'Single', isInternalDateRel: false }
    ];
    const meta = await discoverDateIntelligenceMetadata({ tables, relationships, measures: [], infoTablesState: { status: 'success', rows: [] } });
    const readiness = assessDateIntelligenceReadiness({ question: 'Show revenue by OrderDate or ShipDate', dateMetadata: meta, measures: [], tables });
    assert.strictEqual(readiness.readinessStatus, 'requires_clarification');
    assert.strictEqual(readiness.scenario, 'multiple_date_roles_ambiguous');
  });

  console.log(JSON.stringify({ total: results.length, passed: results.length, results }, null, 2));
}

runTests();
