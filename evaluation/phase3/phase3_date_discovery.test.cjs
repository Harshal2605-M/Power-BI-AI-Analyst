const assert = require('assert');
const {
  classifyDateRole,
  discoverDateIntelligenceMetadata,
  assessDateIntelligenceReadiness,
  buildDateIntelligencePromptSection
} = require('../../dateIntelligence.cjs');
const { discoverRelationshipsFromModel } = require('../../relationshipDiscovery.cjs');
const { buildSystemPrompt } = require('../../schemaPrompt.cjs');
const { validateDaxAgainstSchema } = require('../../schemaGrounding.cjs');

async function runTests() {
  // Model A – Sales (Dedicated Calendar + Active Relationship + Measure)
  {
    const tables = [
      { name: 'Orders', columns: [{ name: 'OrderID', dataType: 'Int64' }, { name: 'OrderDate', dataType: 'DateTime' }, { name: 'SalesAmount', dataType: 'Double' }] },
      { name: 'Products', columns: [{ name: 'ProductID', dataType: 'Int64' }] },
      { name: 'Calendar', columns: [{ name: 'Date', dataType: 'DateTime' }] }
    ];
    const rels = [{ fromTable: 'Orders', fromColumn: 'OrderDate', toTable: 'Calendar', toColumn: 'Date', toCardinality: 'One', cardinality: 'Many-to-One', isActive: true, crossFilterDirection: 'Single', isInternalDateRel: false }];
    const measures = [{ name: 'Total Sales', tableName: 'Orders', expression: 'SUM(Orders[SalesAmount])', isHidden: false }];

    const dateMeta = await discoverDateIntelligenceMetadata({
      tables,
      relationships: rels,
      measures,
      executeDaxFn: async (dax) => {
        if (dax.includes('INFO.TABLES')) return { rows: [{ Name: 'Calendar', DataCategory: 'Time', IsHidden: false }, { Name: 'Orders', DataCategory: null, IsHidden: false }] };
        return { rows: [{ MinDate: '2023-01-01T00:00:00', MaxDate: '2024-12-31T00:00:00', DistinctDates: 731, RowCount: 731 }] };
      }
    });
    const assess = assessDateIntelligenceReadiness({ question: 'Show Total Sales YTD', dateMetadata: dateMeta, measures });
    assert.strictEqual(assess.readinessStatus, 'fully_supported');
    assert.strictEqual(assess.scenario, 'dedicated_calendar_active');
    assert.strictEqual(dateMeta.calendarTables[0].isMarkedDateTable, true);
    assert.strictEqual(dateMeta.calendarTables[0].isContinuous, true);
    console.log('PASS Model A (Sales): Dedicated active calendar -> fully_supported');
  }

  // Model B – HR (Event/JoiningDate, no Calendar, no pre-existing count measure)
  {
    const tables = [
      { name: 'Employees', columns: [{ name: 'EmployeeID', dataType: 'Int64' }, { name: 'JoiningDate', dataType: 'DateTime' }, { name: 'Department', dataType: 'String' }] }
    ];
    const dateMeta = await discoverDateIntelligenceMetadata({
      tables,
      relationships: [],
      measures: [],
      executeDaxFn: async (dax) => {
        if (dax.includes('INFO.TABLES')) return { rows: [] };
        return { rows: [{ MinDate: '2020-01-05T00:00:00', MaxDate: '2024-11-20T00:00:00', DistinctDates: 180, RowCount: 250 }] };
      }
    });
    assert.strictEqual(dateMeta.candidateDateColumns[0].role, 'event_or_lifecycle_date');
    const assess = assessDateIntelligenceReadiness({ question: 'How many employees joined by year?', dateMetadata: dateMeta, measures: [] });
    assert.strictEqual(assess.readinessStatus, 'supported_with_alternative');
    assert.strictEqual(assess.scenario, 'date_column_and_no_measures');
    console.log('PASS Model B (HR): JoiningDate classified as event_or_lifecycle_date, supported_with_alternative');
  }

  // Model C – Inventory (SnapshotDate + Calendar relationship + non-additive snapshot prompt guidance)
  {
    const tables = [
      { name: 'InventorySnapshots', columns: [{ name: 'SnapshotDate', dataType: 'DateTime' }, { name: 'Quantity', dataType: 'Int64' }, { name: 'Warehouse', dataType: 'String' }] },
      { name: 'Calendar', columns: [{ name: 'Date', dataType: 'DateTime' }] }
    ];
    const rels = [{ fromTable: 'InventorySnapshots', fromColumn: 'SnapshotDate', toTable: 'Calendar', toColumn: 'Date', toCardinality: 'One', cardinality: 'Many-to-One', isActive: true, crossFilterDirection: 'Single', isInternalDateRel: false }];
    const dateMeta = await discoverDateIntelligenceMetadata({
      tables,
      relationships: rels,
      measures: [],
      executeDaxFn: async () => ({ rows: [] })
    });
    const snapCol = dateMeta.candidateDateColumns.find((c) => c.columnName === 'SnapshotDate');
    assert.strictEqual(snapCol.role, 'snapshot_date');
    const prompt = buildSystemPrompt('Compare inventory quantity last month', { tables, relationships: rels, measures: [], dateIntelligence: dateMeta });
    assert.ok(prompt.includes('snapshot/inventory tables'));
    console.log('PASS Model C (Inventory): SnapshotDate classified as snapshot_date with snapshot prompt guidance');
  }

  // Model D – Role-playing dates (Orders[OrderDate] active + Orders[ShipDate] inactive -> Calendar[Date])
  {
    const tables = [
      { name: 'Orders', columns: [{ name: 'OrderDate', dataType: 'DateTime' }, { name: 'ShipDate', dataType: 'DateTime' }, { name: 'Amount', dataType: 'Double' }] },
      { name: 'Calendar', columns: [{ name: 'Date', dataType: 'DateTime' }] }
    ];
    const relDisc = await discoverRelationshipsFromModel({
      tables,
      callToolFn: async () => ({
        isError: false,
        content: [{
          text: JSON.stringify({
            success: true,
            data: [
              { fromTable: 'Orders', fromColumn: 'OrderDate', toTable: 'Calendar', toColumn: 'Date', isActive: true, fromCardinality: 'Many', toCardinality: 'One', crossFilteringBehavior: 'Single' },
              { fromTable: 'Orders', fromColumn: 'ShipDate', toTable: 'Calendar', toColumn: 'Date', isActive: false, fromCardinality: 'Many', toCardinality: 'One', crossFilteringBehavior: 'Single' }
            ]
          })
        }]
      })
    });
    assert.strictEqual(relDisc.userRelationships.length, 2, 'Two relationships between same tables on different columns must not collapse');

    const dateMeta = await discoverDateIntelligenceMetadata({ tables, relationships: relDisc.relationships, measures: [] });
    const ambig = assessDateIntelligenceReadiness({ question: 'Show sales over time by year', dateMetadata: dateMeta, measures: [] });
    assert.strictEqual(ambig.readinessStatus, 'requires_clarification');
    assert.strictEqual(ambig.scenario, 'multiple_date_columns');

    const shipRole = assessDateIntelligenceReadiness({ question: 'Show sales by ShipDate', dateMetadata: dateMeta, measures: [] });
    assert.strictEqual(shipRole.readinessStatus, 'supported_with_alternative');
    assert.strictEqual(shipRole.scenario, 'inactive_date_relationship');
    assert.ok(shipRole.recommendedApproach.includes('USERELATIONSHIP'));

    const prompt = buildSystemPrompt('Show sales by ShipDate', { tables, relationships: relDisc.relationships, measures: [], dateIntelligence: dateMeta });
    assert.ok(prompt.includes("Orders'[OrderDate] -> 'Calendar'[Date]"));
    assert.ok(prompt.includes("Orders'[ShipDate] -> 'Calendar'[Date]"));
    assert.ok(prompt.includes('INACTIVE (requires USERELATIONSHIP)'));
    console.log('PASS Model D (Role-playing dates): Ambiguity -> clarification; ShipDate -> USERELATIONSHIP; prompt verified');
  }

  // Model E – Disconnected calendar
  {
    const tables = [
      { name: 'Transactions', columns: [{ name: 'TransactionDate', dataType: 'DateTime' }, { name: 'Amount', dataType: 'Double' }] },
      { name: 'Calendar', columns: [{ name: 'Date', dataType: 'DateTime' }] }
    ];
    const dateMeta = await discoverDateIntelligenceMetadata({ tables, relationships: [], measures: [] });
    const assess = assessDateIntelligenceReadiness({ question: 'Show transactions last year', dateMetadata: dateMeta, measures: [] });
    assert.strictEqual(assess.readinessStatus, 'supported_with_alternative');
    assert.strictEqual(assess.scenario, 'disconnected_calendar');
    assert.ok(assess.recommendedApproach.includes('disconnected'));
    console.log('PASS Model E (Disconnected calendar): Supported with direct fact-date alternative');
  }

  // Model F – No suitable date column
  {
    const tables = [
      { name: 'Customers', columns: [{ name: 'CustomerID', dataType: 'Int64' }, { name: 'Region', dataType: 'String' }] }
    ];
    const dateMeta = await discoverDateIntelligenceMetadata({ tables, relationships: [], measures: [] });
    const assess = assessDateIntelligenceReadiness({ question: 'Show YTD customer growth', dateMetadata: dateMeta, measures: [] });
    assert.strictEqual(assess.readinessStatus, 'unsupported');
    assert.strictEqual(assess.scenario, 'no_date_column');
    const section = buildDateIntelligencePromptSection(dateMeta, assess);
    assert.ok(section.includes('No Date/DateTime columns detected'));
    console.log('PASS Model F (No date columns): Unsupported');
  }

  // Model G – Incomplete date metadata / gaps + partial failure + regression checks
  {
    const tables = [
      { name: 'Orders', columns: [{ name: 'OrderDate', dataType: 'DateTime' }, { name: 'Amount', dataType: 'Double' }] },
      { name: 'Calendar', columns: [{ name: 'Date', dataType: 'DateTime' }] }
    ];
    const rels = [{ fromTable: 'Orders', fromColumn: 'OrderDate', toTable: 'Calendar', toColumn: 'Date', toCardinality: 'One', cardinality: 'Many-to-One', isActive: true, crossFilterDirection: 'Single', isInternalDateRel: false }];
    const dateMeta = await discoverDateIntelligenceMetadata({
      tables,
      relationships: rels,
      measures: [],
      executeDaxFn: async (dax) => {
        if (dax.includes('INFO.TABLES')) throw new Error('INFO.TABLES unavailable');
        return { rows: [{ MinDate: '2024-01-01T00:00:00', MaxDate: '2024-01-10T00:00:00', DistinctDates: 6, RowCount: 6 }] };
      }
    });
    assert.strictEqual(dateMeta.warnings.length, 1);
    const assess = assessDateIntelligenceReadiness({ question: 'Show YTD sales', dateMetadata: dateMeta, measures: [] });
    assert.strictEqual(assess.scenario, 'incomplete_coverage');
    assert.strictEqual(validateDaxAgainstSchema("EVALUATE ROW(\"X\", [UnknownMeasure])", { tables, measures: [] }).valid, false);
    assert.strictEqual(validateDaxAgainstSchema("EVALUATE TOPN(2, SUMMARIZECOLUMNS('Orders'[OrderDate], \"A\", SUM('Orders'[Amount]), \"B\", COUNTROWS('Orders')), [A], DESC, [B], DESC)", { tables, measures: [] }).valid, true);
    console.log('PASS Model G (Incomplete metadata & gaps) + grounding regressions');
  }

  // 8. Targeted Audit Fix Tests (Global multi-date, Target connectivity, DateTime intra-day, dateRelevantMeasures, Unknown role)
  {
    // 8a & 8b: Unrelated multi-date table (date + WeekStart) + connected vs disconnected target table in same model
    const multiFactTables = [
      { name: 'FactConnected', columns: [{ name: 'date', dataType: 'DateTime' }, { name: 'storage_val', dataType: 'Int64' }] },
      { name: 'FactDisconnected', columns: [{ name: 'date', dataType: 'DateTime' }, { name: 'usage_val', dataType: 'Int64' }] },
      { name: 'ForecastAux', columns: [{ name: 'date', dataType: 'DateTime' }, { name: 'WeekStart', dataType: 'DateTime' }, { name: 'forecast_val', dataType: 'Double' }] },
      { name: 'Calendar', columns: [{ name: 'Date', dataType: 'DateTime' }] }
    ];
    const multiRels = [
      { fromTable: 'FactConnected', fromColumn: 'date', toTable: 'Calendar', toColumn: 'Date', toCardinality: 'One', cardinality: 'Many-to-One', isActive: true, crossFilterDirection: 'Single', isInternalDateRel: false }
    ];
    const meta = await discoverDateIntelligenceMetadata({
      tables: multiFactTables,
      relationships: multiRels,
      measures: [],
      executeDaxFn: async (dax) => {
        if (dax.includes('INFO.TABLES')) return { rows: [] };
        return { rows: [{ MinDate: '2024-01-01T00:00:00', MaxDate: '2024-12-31T00:00:00', DistinctTimestamps: 366, DistinctDays: 366, RowCount: 366 }] };
      }
    });

    const connAssess = assessDateIntelligenceReadiness({ question: 'Show storage_val YTD for 2024', dateMetadata: meta, measures: [], tables: multiFactTables });
    assert.strictEqual(connAssess.readinessStatus, 'fully_supported', 'Connected FactConnected must be fully_supported despite unrelated ForecastAux(date, WeekStart)');

    const discAssess = assessDateIntelligenceReadiness({ question: 'Show usage_val YTD for 2024', dateMetadata: meta, measures: [], tables: multiFactTables });
    assert.strictEqual(discAssess.readinessStatus, 'supported_with_alternative', 'Disconnected FactDisconnected must NOT be fully_supported');
    assert.strictEqual(discAssess.scenario, 'target_disconnected_from_calendar');

    // ForecastAux has date + WeekStart (granularity bucket) -> must not trigger role ambiguity
    const granAssess = assessDateIntelligenceReadiness({ question: 'Show forecast_val YTD', dateMetadata: meta, measures: [], tables: multiFactTables });
    assert.notStrictEqual(granAssess.scenario, 'multiple_date_columns', 'date vs WeekStart must not trigger role ambiguity');
    console.log('PASS 8a & 8b: Scoped multi-date & target-table calendar connectivity');
  }

  {
    // 8c: DateTime intra-day timestamp profiling (no negative gapCount!) + missing day + empty + date-only
    const dtTables = [
      { name: 'Events', columns: [{ name: 'EventTime', dataType: 'DateTime' }] },
      { name: 'SparseEvents', columns: [{ name: 'EventTime', dataType: 'DateTime' }] },
      { name: 'EmptyTbl', columns: [{ name: 'EmptyDate', dataType: 'DateTime' }] },
      { name: 'Calendar', columns: [{ name: 'Date', dataType: 'DateTime' }] }
    ];
    const dtMeta = await discoverDateIntelligenceMetadata({
      tables: dtTables,
      relationships: [],
      measures: [],
      executeDaxFn: async (dax) => {
        if (dax.includes('INFO.TABLES')) return { rows: [] };
        if (dax.includes("'Events'")) {
          // 2024-01-01 09:00, 2024-01-01 14:00, 2024-01-02 10:00 -> 3 timestamps, 2 calendar days
          return { rows: [{ MinDate: '2024-01-01T09:00:00', MaxDate: '2024-01-02T10:00:00', DistinctTimestamps: 3, DistinctDays: 2, RowCount: 3 }] };
        }
        if (dax.includes("'SparseEvents'")) {
          // 2024-01-01, 2024-01-03 -> 1 missing day (2024-01-02)
          return { rows: [{ MinDate: '2024-01-01T08:00:00', MaxDate: '2024-01-03T18:00:00', DistinctTimestamps: 4, DistinctDays: 2, RowCount: 4 }] };
        }
        if (dax.includes("'EmptyTbl'")) {
          return { rows: [{ MinDate: null, MaxDate: null, DistinctTimestamps: 0, DistinctDays: 0, RowCount: 0 }] };
        }
        return { rows: [{ MinDate: '2024-01-01T00:00:00', MaxDate: '2024-01-10T00:00:00', DistinctTimestamps: 10, DistinctDays: 10, RowCount: 10 }] };
      }
    });

    const ev = dtMeta.candidateDateColumns.find((c) => c.tableName === 'Events');
    assert.strictEqual(ev.distinctTimestamps, 3);
    assert.strictEqual(ev.distinctDays, 2);
    assert.strictEqual(ev.calendarDaysSpan, 2);
    assert.strictEqual(ev.gapCount, 0);
    assert.strictEqual(ev.isContinuous, true);
    assert.strictEqual(ev.granularity, 'sub_daily_datetime');

    const sp = dtMeta.candidateDateColumns.find((c) => c.tableName === 'SparseEvents');
    assert.strictEqual(sp.gapCount, 1);
    assert.strictEqual(sp.isContinuous, false);

    const emp = dtMeta.candidateDateColumns.find((c) => c.tableName === 'EmptyTbl');
    assert.strictEqual(emp.minDate, null);
    assert.strictEqual(emp.gapCount, null);
    console.log('PASS 8c: DateTime intra-day profiling, missing day, and empty column');
  }

  {
    // 8d: dateRelevantMeasures classification
    const mTables = [{ name: 'Orders', columns: [{ name: 'OrderDate', dataType: 'DateTime' }, { name: 'Amount', dataType: 'Double' }] }];
    const mList = [
      { name: 'Total Amount', tableName: 'Orders', expression: 'SUM(Orders[Amount])', isHidden: false },
      { name: 'Amount YTD', tableName: 'Orders', expression: 'TOTALYTD(SUM(Orders[Amount]), Orders[OrderDate])', isHidden: false },
      { name: 'Amount PY', tableName: 'Orders', expression: 'CALCULATE([Total Amount], SAMEPERIODLASTYEAR(Orders[OrderDate]))', isHidden: false },
      { name: 'Amount 2024', tableName: 'Orders', expression: 'CALCULATE(SUM(Orders[Amount]), Orders[OrderDate] >= DATE(2024,1,1))', isHidden: false },
      { name: 'Hidden YTD', tableName: 'Orders', expression: 'TOTALYTD(SUM(Orders[Amount]), Orders[OrderDate])', isHidden: true },
      { name: 'NoExpr Measure', tableName: 'Orders', expression: '', isHidden: false }
    ];
    const mMeta = await discoverDateIntelligenceMetadata({ tables: mTables, relationships: [], measures: mList });
    const names = mMeta.dateRelevantMeasures.map((m) => m.name);
    assert.strictEqual(names.includes('Total Amount'), false, 'Simple SUM must NOT be date-relevant');
    assert.strictEqual(names.includes('Amount YTD'), true);
    assert.strictEqual(names.includes('Amount PY'), true);
    assert.strictEqual(names.includes('Amount 2024'), true);
    assert.strictEqual(names.includes('Hidden YTD'), false, 'Hidden measures must stay excluded');
    assert.strictEqual(names.includes('NoExpr Measure'), false, 'Missing expression must not be classified date-relevant');
    console.log('PASS 8d: dateRelevantMeasures excludes simple SUM, hidden, and empty expressions');
  }

  {
    // 8e: classifyDateRole unknown fallback for ambiguous/insufficient metadata
    assert.strictEqual(classifyDateRole('TblA', 'ColA', { isMarkedDateTable: false, columnCount: 4 }, []), 'unknown');
    assert.strictEqual(classifyDateRole('Log', 'D1', { isMarkedDateTable: false, columnCount: 2 }, []), 'unknown');
    assert.strictEqual(classifyDateRole('Sales', 'OrderDate', { isMarkedDateTable: false, columnCount: 5 }, []), 'transaction_date');
    assert.strictEqual(classifyDateRole('HR', 'JoiningDate', { isMarkedDateTable: false, columnCount: 5 }, []), 'event_or_lifecycle_date');
    assert.strictEqual(classifyDateRole('Stock', 'SnapshotDate', { isMarkedDateTable: false, columnCount: 4 }, []), 'snapshot_date');
    console.log('PASS 8e: classifyDateRole returns unknown when semantic role is uncertain');
  }

  // 9. Natural-language target resolution & safe unresolved-target handling
  {
    const nlTables = [
      { name: 'Storage_Gold', columns: [{ name: 'date', dataType: 'DateTime' }, { name: 'storage_tb', dataType: 'Int64' }, { name: 'usage_units', dataType: 'Int64' }] },
      { name: 'Employees', columns: [{ name: 'EmployeeID', dataType: 'Int64' }, { name: 'JoiningDate', dataType: 'DateTime' }] },
      { name: 'InventorySnapshots', columns: [{ name: 'SnapshotDate', dataType: 'DateTime' }, { name: 'Quantity', dataType: 'Int64' }] },
      { name: 'Orders', columns: [{ name: 'OrderDate', dataType: 'DateTime' }, { name: 'ShipDate', dataType: 'DateTime' }, { name: 'Revenue', dataType: 'Double' }] },
      { name: 'Calendar', columns: [{ name: 'Date', dataType: 'DateTime' }] }
    ];
    const nlRels = [
      { fromTable: 'Storage_Gold', fromColumn: 'date', toTable: 'Calendar', toColumn: 'Date', toCardinality: 'One', cardinality: 'Many-to-One', isActive: true, crossFilterDirection: 'Single', isInternalDateRel: false },
      { fromTable: 'Orders', fromColumn: 'OrderDate', toTable: 'Calendar', toColumn: 'Date', toCardinality: 'One', cardinality: 'Many-to-One', isActive: true, crossFilterDirection: 'Single', isInternalDateRel: false },
      { fromTable: 'Orders', fromColumn: 'ShipDate', toTable: 'Calendar', toColumn: 'Date', toCardinality: 'One', cardinality: 'Many-to-One', isActive: false, crossFilterDirection: 'Single', isInternalDateRel: false }
    ];
    const nlMeta = await discoverDateIntelligenceMetadata({
      tables: nlTables,
      relationships: nlRels,
      measures: [],
      executeDaxFn: async (dax) => {
        if (dax.includes('INFO.TABLES')) return { rows: [] };
        return { rows: [{ MinDate: '2024-01-01T00:00:00', MaxDate: '2024-12-31T00:00:00', DistinctTimestamps: 366, DistinctDays: 366, RowCount: 366 }] };
      }
    });

    // 9.1 Storage_Gold resolved from "storage usage"
    const sRes = assessDateIntelligenceReadiness({ question: 'Show year-to-date storage usage.', dateMetadata: nlMeta, measures: [], tables: nlTables });
    assert.strictEqual(sRes.readinessStatus, 'fully_supported');

    // 9.2 Employees resolved from "employee joining" -> disconnected from Calendar, so NOT fully_supported
    const eRes = assessDateIntelligenceReadiness({ question: 'Compare employee joining trends with last year.', dateMetadata: nlMeta, measures: [], tables: nlTables });
    assert.strictEqual(eRes.readinessStatus, 'supported_with_alternative');
    assert.strictEqual(eRes.scenario, 'target_disconnected_from_calendar');

    // 9.3 InventorySnapshots resolved from "inventory" -> disconnected from Calendar, so NOT fully_supported
    const iRes = assessDateIntelligenceReadiness({ question: 'Show previous-month inventory.', dateMetadata: nlMeta, measures: [], tables: nlTables });
    assert.strictEqual(iRes.readinessStatus, 'supported_with_alternative');
    assert.strictEqual(iRes.scenario, 'target_disconnected_from_calendar');

    // 9.4 Unresolved target in multi-table model -> requires_clarification, NEVER fully_supported
    const uRes = assessDateIntelligenceReadiness({ question: 'Show year-to-date performance.', dateMetadata: nlMeta, measures: [], tables: nlTables });
    assert.strictEqual(uRes.readinessStatus, 'requires_clarification');
    assert.strictEqual(uRes.scenario, 'unresolved_target_table');
    assert.strictEqual(uRes.clarificationNeeded, true);

    // 9.5 Multiple plausible targets with mixed calendar connectivity -> requires_clarification
    const ambTables = [
      { name: 'Storage_Gold', columns: [{ name: 'date', dataType: 'DateTime' }, { name: 'storage_tb', dataType: 'Int64' }] },
      { name: 'Storage_Archive', columns: [{ name: 'date', dataType: 'DateTime' }, { name: 'storage_tb', dataType: 'Int64' }] },
      { name: 'Calendar', columns: [{ name: 'Date', dataType: 'DateTime' }] }
    ];
    const ambRels = [
      { fromTable: 'Storage_Gold', fromColumn: 'date', toTable: 'Calendar', toColumn: 'Date', toCardinality: 'One', cardinality: 'Many-to-One', isActive: true, crossFilterDirection: 'Single', isInternalDateRel: false }
    ];
    const ambMeta = await discoverDateIntelligenceMetadata({ tables: ambTables, relationships: ambRels, measures: [] });
    const ambRes = assessDateIntelligenceReadiness({ question: 'Show storage_tb YTD.', dateMetadata: ambMeta, measures: [], tables: ambTables });
    assert.strictEqual(ambRes.readinessStatus, 'requires_clarification');
    assert.strictEqual(ambRes.scenario, 'ambiguous_target_table');

    // 9.6 Explicit target-table question
    const expRes = assessDateIntelligenceReadiness({ question: 'Show Storage_Gold storage_tb YTD for 2024.', dateMetadata: nlMeta, measures: [], tables: nlTables });
    assert.strictEqual(expRes.readinessStatus, 'fully_supported');
    console.log('PASS 9: Natural-language target resolution, unresolved-target safety, and multi-target clarification');
  }

  // 10. Multiple date-role & inactive relationship handling
  {
    const roleTables = [
      { name: 'Orders', columns: [{ name: 'OrderDate', dataType: 'DateTime' }, { name: 'ShipDate', dataType: 'DateTime' }, { name: 'BillDate', dataType: 'DateTime' }, { name: 'CustomDate', dataType: 'DateTime' }, { name: 'Revenue', dataType: 'Double' }] },
      { name: 'Calendar', columns: [{ name: 'Date', dataType: 'DateTime' }] }
    ];
    const roleRels = [
      { fromTable: 'Orders', fromColumn: 'OrderDate', toTable: 'Calendar', toColumn: 'Date', toCardinality: 'One', cardinality: 'Many-to-One', isActive: true, crossFilterDirection: 'Single', isInternalDateRel: false },
      { fromTable: 'Orders', fromColumn: 'ShipDate', toTable: 'Calendar', toColumn: 'Date', toCardinality: 'One', cardinality: 'Many-to-One', isActive: false, crossFilterDirection: 'Single', isInternalDateRel: false },
      { fromTable: 'Orders', fromColumn: 'BillDate', toTable: 'Calendar', toColumn: 'Date', toCardinality: 'One', cardinality: 'Many-to-One', isActive: false, crossFilterDirection: 'Single', isInternalDateRel: false }
    ];
    const roleMeta = await discoverDateIntelligenceMetadata({
      tables: roleTables,
      relationships: roleRels,
      measures: [],
      executeDaxFn: async (dax) => {
        if (dax.includes('INFO.TABLES')) return { rows: [] };
        return { rows: [{ MinDate: '2024-01-01T00:00:00', MaxDate: '2024-12-31T00:00:00', DistinctTimestamps: 366, DistinctDays: 366, RowCount: 366 }] };
      }
    });

    // 10.1 OrderDate alone -> active relationship (fully_supported)
    const od = assessDateIntelligenceReadiness({ question: 'Show revenue by OrderDate.', dateMetadata: roleMeta, measures: [], tables: roleTables });
    assert.strictEqual(od.readinessStatus, 'fully_supported');

    // 10.2 ShipDate alone -> inactive relationship (USERELATIONSHIP)
    const sd = assessDateIntelligenceReadiness({ question: 'Show revenue by ShipDate.', dateMetadata: roleMeta, measures: [], tables: roleTables });
    assert.strictEqual(sd.readinessStatus, 'supported_with_alternative');
    assert.strictEqual(sd.scenario, 'inactive_date_relationship');
    assert.ok(sd.recommendedApproach.includes('USERELATIONSHIP'));

    // 10.3 OrderDate and ShipDate comparison -> preserves BOTH active and inactive roles
    const both = assessDateIntelligenceReadiness({ question: 'Compare revenue by order date and shipping date.', dateMetadata: roleMeta, measures: [], tables: roleTables });
    assert.strictEqual(both.readinessStatus, 'supported_with_alternative');
    assert.strictEqual(both.scenario, 'multiple_date_roles_with_inactive');
    assert.strictEqual(both.roleDetails.length, 2);
    assert.strictEqual(both.roleDetails.find((r) => r.columnName === 'OrderDate').status, 'active');
    assert.strictEqual(both.roleDetails.find((r) => r.columnName === 'ShipDate').status, 'inactive');
    assert.ok(both.recommendedApproach.includes('USERELATIONSHIP'));

    // 10.4 Ambiguous multi-role without comparison intent -> requires_clarification
    const amb = assessDateIntelligenceReadiness({ question: 'Show revenue using order date, shipping date.', dateMetadata: roleMeta, measures: [], tables: roleTables });
    assert.strictEqual(amb.readinessStatus, 'requires_clarification');
    assert.strictEqual(amb.scenario, 'multiple_date_roles_ambiguous');

    // 10.5 Multiple inactive roles preserved
    const twoInact = assessDateIntelligenceReadiness({ question: 'Compare revenue by ShipDate and BillDate.', dateMetadata: roleMeta, measures: [], tables: roleTables });
    assert.strictEqual(twoInact.scenario, 'multiple_date_roles_with_inactive');
    assert.strictEqual(twoInact.roleDetails.filter((r) => r.status === 'inactive').length, 2);

    // 10.6 Unknown / missing relationship metadata for CustomDate
    const cust = assessDateIntelligenceReadiness({ question: 'Show revenue by CustomDate.', dateMetadata: roleMeta, measures: [], tables: roleTables });
    assert.notStrictEqual(cust.scenario, 'inactive_date_relationship');

    // 10.7 "and" between metrics + "or" between date roles must require clarification
    const orDates = assessDateIntelligenceReadiness({ question: 'Show revenue and margin by order date or shipping date.', dateMetadata: roleMeta, measures: [], tables: roleTables });
    assert.strictEqual(orDates.readinessStatus, 'requires_clarification');
    assert.strictEqual(orDates.scenario, 'multiple_date_roles_ambiguous');

    // 10.8 Explicit "Compare order date versus shipping date" -> comparison guidance
    const vsDates = assessDateIntelligenceReadiness({ question: 'Compare order date versus shipping date.', dateMetadata: roleMeta, measures: [], tables: roleTables });
    assert.strictEqual(vsDates.readinessStatus, 'supported_with_alternative');
    assert.strictEqual(vsDates.scenario, 'multiple_date_roles_with_inactive');
    console.log('PASS 10: Multiple date-role handling (OrderDate active, ShipDate inactive, comparison, "or" clarification)');
  }

  // 11. Similarly named tables (EmployeeSales, Employees, EmployeeHistory) & employee/employees stemming
  {
    const empTables = [
      { name: 'EmployeeSales', columns: [{ name: 'OrderDate', dataType: 'DateTime' }, { name: 'Sales', dataType: 'Double' }] },
      { name: 'Employees', columns: [{ name: 'EmployeeID', dataType: 'Int64' }, { name: 'JoiningDate', dataType: 'DateTime' }] },
      { name: 'EmployeeHistory', columns: [{ name: 'EventDate', dataType: 'DateTime' }, { name: 'Role', dataType: 'String' }] },
      { name: 'Calendar', columns: [{ name: 'Date', dataType: 'DateTime' }] }
    ];
    const empRels = [
      { fromTable: 'EmployeeSales', fromColumn: 'OrderDate', toTable: 'Calendar', toColumn: 'Date', toCardinality: 'One', cardinality: 'Many-to-One', isActive: true, crossFilterDirection: 'Single', isInternalDateRel: false }
    ];
    const empMeta = await discoverDateIntelligenceMetadata({
      tables: empTables,
      relationships: empRels,
      measures: [],
      executeDaxFn: async (dax) => {
        if (dax.includes('INFO.TABLES')) return { rows: [] };
        return { rows: [{ MinDate: '2024-01-01T00:00:00', MaxDate: '2024-12-31T00:00:00', DistinctTimestamps: 366, DistinctDays: 366, RowCount: 366 }] };
      }
    });

    const empJoin = assessDateIntelligenceReadiness({ question: 'Show employee joining trends with last year.', dateMetadata: empMeta, measures: [], tables: empTables });
    assert.strictEqual(empJoin.readinessStatus, 'supported_with_alternative');
    assert.strictEqual(empJoin.scenario, 'target_disconnected_from_calendar');
    assert.strictEqual(empJoin.selectedDateColumn.tableName, 'Employees');

    const empSales = assessDateIntelligenceReadiness({ question: 'Show EmployeeSales YTD.', dateMetadata: empMeta, measures: [], tables: empTables });
    assert.strictEqual(empSales.readinessStatus, 'fully_supported');

    const empHist = assessDateIntelligenceReadiness({ question: 'Show EmployeeHistory by year.', dateMetadata: empMeta, measures: [], tables: empTables });
    assert.strictEqual(empHist.readinessStatus, 'supported_with_alternative');
    assert.strictEqual(empHist.scenario, 'target_disconnected_from_calendar');

    const empAmbig = assessDateIntelligenceReadiness({ question: 'Show employee performance YTD.', dateMetadata: empMeta, measures: [], tables: empTables });
    assert.strictEqual(empAmbig.readinessStatus, 'requires_clarification');
    assert.strictEqual(empAmbig.scenario, 'ambiguous_target_table');
    console.log('PASS 11: Similarly named tables (EmployeeSales, Employees, EmployeeHistory) resolved accurately');
  }

  console.log('\nALL 15 PHASE 3 DATE INTELLIGENCE & AUDIT REGRESSION SUITES PASSED.');
}

runTests().catch((err) => {
  console.error('TEST FAILURE:', err);
  process.exit(1);
});
