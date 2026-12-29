const assert = require('assert');
const {
  discoverRelationshipsFromModel,
  buildRelationshipGraph
} = require('../../relationshipDiscovery.cjs');
const {
  validateRelationshipGrounding,
  validateIntentToSchemaGrounding,
  evaluatePreExecutionGate,
  validateAskGrounding
} = require('../../schemaGrounding.cjs');
const { buildSystemPrompt } = require('../../schemaPrompt.cjs');

async function runTests() {
  // ─── A. Relationship Discovery: 1:M, 1:1, M:M, Inactive, Bidirectional, Self-Ref, None, Disconnected ───
  {
    const tables = [
      { name: 'Orders', columns: [{ name: 'OrderID', dataType: 'Int64' }, { name: 'CustomerID', dataType: 'Int64' }, { name: 'ShipRegionID', dataType: 'Int64' }, { name: 'Amount', dataType: 'Double' }] },
      { name: 'Customers', columns: [{ name: 'CustomerID', dataType: 'Int64' }, { name: 'ProfileID', dataType: 'Int64' }, { name: 'Name', dataType: 'String' }] },
      { name: 'CustomerProfiles', columns: [{ name: 'ProfileID', dataType: 'Int64' }, { name: 'Tier', dataType: 'String' }] },
      { name: 'Regions', columns: [{ name: 'RegionID', dataType: 'Int64' }, { name: 'RegionName', dataType: 'String' }] },
      { name: 'Employees', columns: [{ name: 'EmpID', dataType: 'Int64' }, { name: 'ManagerID', dataType: 'Int64' }] },
      { name: 'Tags', columns: [{ name: 'TagKey', dataType: 'String' }] },
      { name: 'StandaloneNotes', columns: [{ name: 'NoteID', dataType: 'Int64' }] }
    ];

    const out = await discoverRelationshipsFromModel({
      tables,
      callToolFn: async () => ({
        isError: false,
        content: [{
          text: JSON.stringify({
            success: true,
            data: [
              { fromTable: 'Orders', fromColumn: 'CustomerID', toTable: 'Customers', toColumn: 'CustomerID', isActive: true },
              { fromTable: 'Customers', fromColumn: 'ProfileID', toTable: 'CustomerProfiles', toColumn: 'ProfileID', isActive: true },
              { fromTable: 'Orders', fromColumn: 'ShipRegionID', toTable: 'Regions', toColumn: 'RegionID', isActive: false },
              { fromTable: 'Orders', fromColumn: 'OrderID', toTable: 'Tags', toColumn: 'TagKey', isActive: true },
              { fromTable: 'Employees', fromColumn: 'ManagerID', toTable: 'Employees', toColumn: 'EmpID', isActive: true }
            ]
          })
        }]
      }),
      executeDaxFn: async (dax) => {
        if (dax.includes('INFO.TABLES')) {
          return {
            rows: [
              { ID: 1, Name: 'Orders' },
              { ID: 2, Name: 'Customers' },
              { ID: 3, Name: 'CustomerProfiles' },
              { ID: 4, Name: 'Regions' },
              { ID: 5, Name: 'Employees' },
              { ID: 6, Name: 'Tags' },
              { ID: 7, Name: 'StandaloneNotes' }
            ]
          };
        }
        if (dax.includes('INFO.COLUMNS')) {
          return {
            rows: [
              { ID: 10, ExplicitName: 'CustomerID' },
              { ID: 11, ExplicitName: 'ShipRegionID' },
              { ID: 12, ExplicitName: 'OrderID' },
              { ID: 20, ExplicitName: 'CustomerID' },
              { ID: 21, ExplicitName: 'ProfileID' },
              { ID: 30, ExplicitName: 'ProfileID' },
              { ID: 40, ExplicitName: 'RegionID' },
              { ID: 50, ExplicitName: 'ManagerID' },
              { ID: 51, ExplicitName: 'EmpID' },
              { ID: 60, ExplicitName: 'TagKey' }
            ]
          };
        }
        return {
          rows: [
            { Name: 'r_m2o', FromTableID: 1, FromColumnID: 10, ToTableID: 2, ToColumnID: 20, FromCardinality: 2, ToCardinality: 1, IsActive: true, CrossFilteringBehavior: 1, SecurityFilteringBehavior: 1 },
            { Name: 'r_o2o', FromTableID: 2, FromColumnID: 21, ToTableID: 3, ToColumnID: 30, FromCardinality: 1, ToCardinality: 1, IsActive: true, CrossFilteringBehavior: 2, SecurityFilteringBehavior: 2 },
            { Name: 'r_inact', FromTableID: 1, FromColumnID: 11, ToTableID: 4, ToColumnID: 40, FromCardinality: 2, ToCardinality: 1, IsActive: false, CrossFilteringBehavior: 1, SecurityFilteringBehavior: 1 },
            { Name: 'r_m2m', FromTableID: 1, FromColumnID: 12, ToTableID: 6, ToColumnID: 60, FromCardinality: 2, ToCardinality: 2, IsActive: true, CrossFilteringBehavior: 2, SecurityFilteringBehavior: 1 },
            { Name: 'r_self', FromTableID: 5, FromColumnID: 50, ToTableID: 5, ToColumnID: 51, FromCardinality: 2, ToCardinality: 1, IsActive: true, CrossFilteringBehavior: 1, SecurityFilteringBehavior: 1 }
          ]
        };
      }
    });

    assert.strictEqual(out.status, 'complete');
    assert.strictEqual(out.userRelationships.length, 5);
    assert.strictEqual(out.userRelationships[0].cardinality, 'Many-to-One');
    assert.strictEqual(out.userRelationships[1].cardinality, 'One-to-One');
    assert.strictEqual(out.userRelationships[1].crossFilterDirection, 'Both');
    assert.strictEqual(out.userRelationships[2].isActive, false);
    assert.strictEqual(out.userRelationships[3].cardinality, 'Many-to-Many');
    assert.strictEqual(out.userRelationships[4].isSelfReferencing, true);
    assert.deepStrictEqual(out.disconnectedUserTables, ['StandaloneNotes']);
    console.log('PASS A1: Discovery of 1:M, 1:1, M:M, inactive, bidirectional, self-ref, and disconnected tables');
  }

  // Zero relationships
  {
    const out = await discoverRelationshipsFromModel({
      tables: [{ name: 'T1' }, { name: 'T2' }],
      callToolFn: async () => ({ isError: false, content: [{ text: JSON.stringify({ data: [] }) }] }),
      executeDaxFn: async () => ({ rows: [] })
    });
    assert.strictEqual(out.relationships.length, 0);
    assert.deepStrictEqual(out.disconnectedUserTables, ['T1', 'T2']);
    console.log('PASS A2: Zero-relationship model handled cleanly');
  }

  // ─── B. Relationship Graph: Direct, Multi-hop, Multiple/Ambiguous, Disconnected Components ───
  {
    const tables = [
      { name: 'FactSales', columns: [{ name: 'SubCatID', dataType: 'Int64' }, { name: 'AltCatID', dataType: 'Int64' }, { name: 'Revenue', dataType: 'Double' }] },
      { name: 'SubCategories', columns: [{ name: 'SubCatID', dataType: 'Int64' }, { name: 'CatID', dataType: 'Int64' }] },
      { name: 'Categories', columns: [{ name: 'CatID', dataType: 'Int64' }, { name: 'CategoryName', dataType: 'String' }] },
      { name: 'AuditLog', columns: [{ name: 'LogID', dataType: 'Int64' }] }
    ];
    const rels = [
      { fromTable: 'FactSales', fromColumn: 'SubCatID', toTable: 'SubCategories', toColumn: 'SubCatID', cardinality: 'Many-to-One', isActive: true, crossFilterDirection: 'Single' },
      { fromTable: 'SubCategories', fromColumn: 'CatID', toTable: 'Categories', toColumn: 'CatID', cardinality: 'Many-to-One', isActive: true, crossFilterDirection: 'Single' },
      { fromTable: 'FactSales', fromColumn: 'AltCatID', toTable: 'Categories', toColumn: 'CatID', cardinality: 'Many-to-One', isActive: true, crossFilterDirection: 'Single' }
    ];

    const graph = buildRelationshipGraph(tables, rels);

    // Direct path
    const direct = graph.getDirectRelationships('FactSales', 'SubCategories');
    assert.strictEqual(direct.length, 1);

    // Multi-hop + diamond multiple paths between FactSales and Categories
    const paths = graph.findPaths('FactSales', 'Categories');
    assert.strictEqual(paths.length, 2, 'Should find both 1-hop and 2-hop paths');

    const pairAnalysis = graph.analyzeTablePair('FactSales', 'Categories');
    assert.strictEqual(pairAnalysis.isAmbiguous, true, 'Diamond paths should be flagged ambiguous');

    // Disconnected components
    assert.strictEqual(graph.activeComponents.length, 2);
    assert.deepStrictEqual(graph.disconnectedTables, ['AuditLog']);
    console.log('PASS B: Relationship graph direct, multi-hop, ambiguous diamond, and disconnected components');
  }

  // ─── C. DAX Grounding: Valid multi-table, Missing rel, Inactive rel, USERELATIONSHIP, Ambiguous ───
  {
    const schema = {
      tables: [
        { name: 'Orders', columns: [{ name: 'OrderID', dataType: 'Int64' }, { name: 'CustomerID', dataType: 'Int64' }, { name: 'ShipRegionID', dataType: 'Int64' }, { name: 'Amount', dataType: 'Double' }] },
        { name: 'Customers', columns: [{ name: 'CustomerID', dataType: 'Int64' }, { name: 'Segment', dataType: 'String' }] },
        { name: 'Regions', columns: [{ name: 'RegionID', dataType: 'Int64' }, { name: 'RegionName', dataType: 'String' }] },
        { name: 'UnrelatedLog', columns: [{ name: 'LogID', dataType: 'Int64' }, { name: 'Status', dataType: 'String' }] }
      ],
      measures: [{ name: 'Total Amount', expression: "SUM('Orders'[Amount])" }],
      relationships: [
        { fromTable: 'Orders', fromColumn: 'CustomerID', toTable: 'Customers', toColumn: 'CustomerID', cardinality: 'Many-to-One', isActive: true, crossFilterDirection: 'Single' },
        { fromTable: 'Orders', fromColumn: 'ShipRegionID', toTable: 'Regions', toColumn: 'RegionID', cardinality: 'Many-to-One', isActive: false, crossFilterDirection: 'Single' }
      ],
      disconnectedTables: ['UnrelatedLog'],
      relationshipDiscoveryStatus: 'complete'
    };

    // C1. Valid multi-table query along active path
    {
      const dax = "EVALUATE SUMMARIZECOLUMNS('Customers'[Segment], \"Total\", [Total Amount])";
      const relCheck = validateRelationshipGrounding({ dax, schema });
      assert.strictEqual(relCheck.valid, true);
      const intent = validateIntentToSchemaGrounding({ question: 'Show total amount by customer segment', dax, schema });
      assert.strictEqual(intent.valid, true);
      console.log('PASS C1: Valid multi-table query allowed');
    }

    // C2. Disconnected / missing relationship blocked
    {
      const dax = "EVALUATE SUMMARIZECOLUMNS('UnrelatedLog'[Status], \"Total\", SUM('Orders'[Amount]))";
      const intent = validateIntentToSchemaGrounding({ question: 'Show total amount by log status', dax, schema });
      assert.strictEqual(intent.valid, false);
      assert.ok(intent.issues.some((i) => i.type === 'missing_relationship_path'));
      const gate = evaluatePreExecutionGate({ grounding: { allowed: true }, intentGrounding: intent });
      assert.strictEqual(gate.allowed, false);
      console.log('PASS C2: Disconnected table combination blocked');
    }

    // C3. Inactive relationship WITHOUT USERELATIONSHIP blocked
    {
      const dax = "EVALUATE SUMMARIZECOLUMNS('Regions'[RegionName], \"Total\", SUM('Orders'[Amount]))";
      const intent = validateIntentToSchemaGrounding({ question: 'Show total amount by region name', dax, schema });
      assert.strictEqual(intent.valid, false);
      assert.ok(intent.issues.some((i) => i.type === 'inactive_relationship_not_activated'));
      console.log('PASS C3: Inactive relationship without USERELATIONSHIP blocked');
    }

    // C4. Inactive relationship WITH valid USERELATIONSHIP allowed
    {
      const dax = "EVALUATE SUMMARIZECOLUMNS('Regions'[RegionName], \"Total\", CALCULATE(SUM('Orders'[Amount]), USERELATIONSHIP('Orders'[ShipRegionID], 'Regions'[RegionID])))";
      const intent = validateIntentToSchemaGrounding({ question: 'Show total amount by ship region name', dax, schema });
      assert.strictEqual(intent.valid, true);
      console.log('PASS C4: Inactive relationship with valid USERELATIONSHIP allowed');
    }

    // C5. Invalid USERELATIONSHIP referencing nonexistent relationship blocked
    {
      const dax = "EVALUATE SUMMARIZECOLUMNS('Customers'[Segment], \"Total\", CALCULATE(SUM('Orders'[Amount]), USERELATIONSHIP('Orders'[OrderID], 'Customers'[CustomerID])))";
      const intent = validateIntentToSchemaGrounding({ question: 'Show total amount by customer segment', dax, schema });
      assert.strictEqual(intent.valid, false);
      assert.ok(intent.issues.some((i) => i.type === 'invalid_userelationship'));
      console.log('PASS C5: Invalid USERELATIONSHIP blocked');
    }

    // C6. Ambiguous diamond paths -> uncertain -> clarification_needed
    {
      const diamondSchema = {
        ...schema,
        relationships: [
          { fromTable: 'Orders', fromColumn: 'CustomerID', toTable: 'Customers', toColumn: 'CustomerID', cardinality: 'Many-to-One', isActive: true, crossFilterDirection: 'Single' },
          { fromTable: 'Customers', fromColumn: 'CustomerID', toTable: 'Regions', toColumn: 'RegionID', cardinality: 'Many-to-One', isActive: true, crossFilterDirection: 'Single' },
          { fromTable: 'Orders', fromColumn: 'ShipRegionID', toTable: 'Regions', toColumn: 'RegionID', cardinality: 'Many-to-One', isActive: true, crossFilterDirection: 'Single' }
        ]
      };
      const dax = "EVALUATE SUMMARIZECOLUMNS('Regions'[RegionName], \"Total\", SUM('Orders'[Amount]))";
      const intent = validateIntentToSchemaGrounding({ question: 'Show total amount by region name', dax, schema: diamondSchema });
      assert.strictEqual(intent.status, 'uncertain');
      const gate = evaluatePreExecutionGate({ grounding: { allowed: true }, intentGrounding: intent });
      assert.strictEqual(gate.allowed, false);
      assert.strictEqual(gate.blockStatus, 'clarification_needed');

      const prompt = buildSystemPrompt('Show total amount by region name', diamondSchema);
      assert.ok(prompt.includes('RELATIONSHIP GRAPH NOTES:'));
      assert.ok(prompt.includes('Ambiguous / multi-path table pairs'));
      console.log('PASS C6: Ambiguous relationship paths trigger clarification_needed & prompt notes');
    }

    // ─── D. Final Hardening: CROSSFILTER, TREATAS, USERELATIONSHIP on active multi-path, Independent multi-table ───
    // D1. CROSSFILTER(..., NONE) disambiguates a diamond multi-path model
    {
      const diamondSchema = {
        ...schema,
        relationships: [
          { fromTable: 'Orders', fromColumn: 'CustomerID', toTable: 'Customers', toColumn: 'CustomerID', cardinality: 'Many-to-One', isActive: true, crossFilterDirection: 'Both' },
          { fromTable: 'Customers', fromColumn: 'CustomerID', toTable: 'Regions', toColumn: 'RegionID', cardinality: 'Many-to-One', isActive: true, crossFilterDirection: 'Both' },
          { fromTable: 'Orders', fromColumn: 'ShipRegionID', toTable: 'Regions', toColumn: 'RegionID', cardinality: 'Many-to-One', isActive: true, crossFilterDirection: 'Both' }
        ]
      };
      const dax = "EVALUATE SUMMARIZECOLUMNS('Regions'[RegionName], \"Total\", CALCULATE(SUM('Orders'[Amount]), CROSSFILTER('Orders'[ShipRegionID], 'Regions'[RegionID], NONE)))";
      const intent = validateIntentToSchemaGrounding({ question: 'Show total amount by region name', dax, schema: diamondSchema });
      assert.strictEqual(intent.valid, true, 'CROSSFILTER(..., NONE) should resolve diamond ambiguity');
      console.log('PASS D1: CROSSFILTER(..., NONE) resolves multi-path ambiguity');
    }

    // D2. Invalid CROSSFILTER referencing nonexistent relationship is blocked
    {
      const dax = "EVALUATE SUMMARIZECOLUMNS('Customers'[Segment], \"Total\", CALCULATE(SUM('Orders'[Amount]), CROSSFILTER('Orders'[OrderID], 'Customers'[CustomerID], BOTH)))";
      const intent = validateIntentToSchemaGrounding({ question: 'Show total amount by customer segment', dax, schema });
      assert.strictEqual(intent.valid, false);
      assert.ok(intent.issues.some((i) => i.type === 'invalid_crossfilter'));
      console.log('PASS D2: Invalid CROSSFILTER blocked');
    }

    // D3. Explicit USERELATIONSHIP disambiguates when active path + inactive path exist
    {
      const multiPathWithInactive = {
        ...schema,
        relationships: [
          { fromTable: 'Orders', fromColumn: 'CustomerID', toTable: 'Customers', toColumn: 'CustomerID', cardinality: 'Many-to-One', isActive: true, crossFilterDirection: 'Both' },
          { fromTable: 'Customers', fromColumn: 'CustomerID', toTable: 'Regions', toColumn: 'RegionID', cardinality: 'Many-to-One', isActive: true, crossFilterDirection: 'Both' },
          { fromTable: 'Orders', fromColumn: 'ShipRegionID', toTable: 'Regions', toColumn: 'RegionID', cardinality: 'Many-to-One', isActive: false, crossFilterDirection: 'Single' }
        ]
      };
      const dax = "EVALUATE SUMMARIZECOLUMNS('Regions'[RegionName], \"Total\", CALCULATE(SUM('Orders'[Amount]), USERELATIONSHIP('Orders'[ShipRegionID], 'Regions'[RegionID])))";
      const intent = validateIntentToSchemaGrounding({ question: 'Show total amount by ship region name', dax, schema: multiPathWithInactive });
      assert.strictEqual(intent.valid, true, 'Explicit USERELATIONSHIP should disambiguate');
      console.log('PASS D3: Explicit USERELATIONSHIP disambiguates multi-path');
    }

    // D4. TREATAS virtual relationship bridges disconnected tables safely
    {
      const dax = "EVALUATE CALCULATETABLE(SUMMARIZECOLUMNS('UnrelatedLog'[Status], \"LogCount\", COUNTROWS('UnrelatedLog')), TREATAS(VALUES('Orders'[OrderID]), 'UnrelatedLog'[LogID]))";
      const intent = validateIntentToSchemaGrounding({ question: 'Count unrelated log by status for orders', dax, schema });
      assert.strictEqual(intent.valid, true, 'Valid TREATAS should bridge disconnected tables without false rejection');
      console.log('PASS D4: TREATAS virtual relationship allowed');
    }

    // D5. Independent multi-table expressions (ROW / UNION) without relationship propagation allowed
    {
      const rowDax = "EVALUATE ROW(\"OrdersCount\", COUNTROWS('Orders'), \"LogCount\", COUNTROWS('UnrelatedLog'))";
      const rowIntent = validateIntentToSchemaGrounding({ question: 'Compare row counts of orders and unrelated log', dax: rowDax, schema });
      assert.strictEqual(rowIntent.valid, true, 'Independent ROW() counts should not require a relationship');

      const unionDax = "EVALUATE UNION(ROW(\"Tbl\", \"Orders\", \"Cnt\", COUNTROWS('Orders')), ROW(\"Tbl\", \"UnrelatedLog\", \"Cnt\", COUNTROWS('UnrelatedLog')))";
      const unionIntent = validateIntentToSchemaGrounding({ question: 'Show row counts for orders and unrelated log', dax: unionDax, schema });
      assert.strictEqual(unionIntent.valid, true, 'Independent UNION(ROW()) counts should not require a relationship');
      console.log('PASS D5: Independent multi-table ROW/UNION queries allowed without false ambiguity');
    }
  }

  console.log('\nALL STEP 3 RELATIONSHIP GRAPH & GROUNDING TESTS PASSED.');
}

runTests().catch((err) => {
  console.error('TEST FAILURE:', err);
  process.exit(1);
});
