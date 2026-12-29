const assert = require('assert');
const { discoverRelationshipsFromModel } = require('../../relationshipDiscovery.cjs');
const { validateDaxAgainstSchema } = require('../../schemaGrounding.cjs');

const MODEL_A_TABLES = [
  { name: 'Sales', columns: [{ name: 'SaleID', dataType: 'Int64' }, { name: 'ProductID', dataType: 'Int64' }, { name: 'CustomerID', dataType: 'Int64' }, { name: 'Amount', dataType: 'Double' }] },
  { name: 'Products', columns: [{ name: 'ProductID', dataType: 'Int64' }, { name: 'Category', dataType: 'String' }] },
  { name: 'Customers', columns: [{ name: 'CustomerID', dataType: 'Int64' }, { name: 'Segment', dataType: 'String' }] }
];

const MODEL_B_TABLES = [
  { name: 'Fact', columns: [{ name: 'DateKey', dataType: 'Int64' }, { name: 'DimKey', dataType: 'Int64' }, { name: 'Val', dataType: 'Double' }] },
  { name: 'Dimension', columns: [{ name: 'DimKey', dataType: 'Int64' }, { name: 'Label', dataType: 'String' }] },
  { name: 'BridgeLeft', columns: [{ name: 'Key', dataType: 'String' }] },
  { name: 'BridgeRight', columns: [{ name: 'Key', dataType: 'String' }] }
];

const MODEL_C_TABLES = [
  { name: 'StandaloneA', columns: [{ name: 'Id', dataType: 'Int64' }, { name: 'Metric', dataType: 'Double' }] },
  { name: 'StandaloneB', columns: [{ name: 'Code', dataType: 'String' }] }
];

async function runTests() {
  // 1 & 3. Multiple active single-direction relationships (Model A)
  {
    const out = await discoverRelationshipsFromModel({
      tables: MODEL_A_TABLES,
      callToolFn: async () => ({
        isError: false,
        content: [{
          text: JSON.stringify({
            success: true,
            data: [
              { fromTable: 'Sales', fromColumn: 'ProductID', toTable: 'Products', toColumn: 'ProductID', isActive: true },
              { fromTable: 'Sales', fromColumn: 'CustomerID', toTable: 'Customers', toColumn: 'CustomerID', isActive: true }
            ]
          })
        }]
      }),
      executeDaxFn: async (dax) => {
        if (dax.includes('INFO.TABLES')) {
          return { rows: [{ ID: 1, Name: 'Sales' }, { ID: 2, Name: 'Products' }, { ID: 3, Name: 'Customers' }] };
        }
        if (dax.includes('INFO.COLUMNS')) {
          return {
            rows: [
              { ID: 10, ExplicitName: 'ProductID' },
              { ID: 11, ExplicitName: 'CustomerID' },
              { ID: 20, ExplicitName: 'ProductID' },
              { ID: 30, ExplicitName: 'CustomerID' }
            ]
          };
        }
        return {
          rows: [
            { Name: 'r1', FromTableID: 1, FromColumnID: 10, ToTableID: 2, ToColumnID: 20, FromCardinality: 2, ToCardinality: 1, IsActive: true, CrossFilteringBehavior: 1, SecurityFilteringBehavior: 1 },
            { Name: 'r2', FromTableID: 1, FromColumnID: 11, ToTableID: 3, ToColumnID: 30, FromCardinality: 2, ToCardinality: 1, IsActive: true, CrossFilteringBehavior: 1, SecurityFilteringBehavior: 1 }
          ]
        };
      }
    });
    assert.strictEqual(out.userRelationships.length, 2);
    assert.strictEqual(out.disconnectedUserTables.length, 0);
    assert.strictEqual(out.userRelationships[0].cardinality, 'Many-to-One');
    assert.strictEqual(out.userRelationships[0].isActive, true);
    assert.strictEqual(out.userRelationships[0].crossFilterDirection, 'Single');
    console.log('PASS 1 & 3: Multiple active relationships (Model A)');
  }

  // 2. Zero-relationship model (Model C)
  {
    const out = await discoverRelationshipsFromModel({
      tables: MODEL_C_TABLES,
      callToolFn: async () => ({
        isError: false,
        content: [{ text: JSON.stringify({ success: true, data: [] }) }]
      }),
      executeDaxFn: async () => ({ rows: [] })
    });
    assert.strictEqual(out.relationships.length, 0);
    assert.deepStrictEqual(out.disconnectedUserTables, ['StandaloneA', 'StandaloneB']);
    console.log('PASS 2: Zero-relationship model identifies all disconnected tables (Model C)');
  }

  // 4, 5, 6, 7. Inactive, Many-to-Many, Bidirectional, Security Filtering (Model B)
  {
    const out = await discoverRelationshipsFromModel({
      tables: MODEL_B_TABLES,
      callToolFn: async () => ({
        isError: false,
        content: [{
          text: JSON.stringify({
            success: true,
            data: [
              { fromTable: 'Fact', fromColumn: 'DimKey', toTable: 'Dimension', toColumn: 'DimKey', isActive: false },
              { fromTable: 'BridgeLeft', fromColumn: 'Key', toTable: 'BridgeRight', toColumn: 'Key', isActive: true }
            ]
          })
        }]
      }),
      executeDaxFn: async (dax) => {
        if (dax.includes('INFO.TABLES')) {
          return { rows: [{ ID: 1, Name: 'Fact' }, { ID: 2, Name: 'Dimension' }, { ID: 3, Name: 'BridgeLeft' }, { ID: 4, Name: 'BridgeRight' }] };
        }
        if (dax.includes('INFO.COLUMNS')) {
          return { rows: [{ ID: 10, ExplicitName: 'DimKey' }, { ID: 20, ExplicitName: 'DimKey' }, { ID: 30, ExplicitName: 'Key' }, { ID: 40, ExplicitName: 'Key' }] };
        }
        return {
          rows: [
            { Name: 'inact', FromTableID: 1, FromColumnID: 10, ToTableID: 2, ToColumnID: 20, FromCardinality: 2, ToCardinality: 1, IsActive: false, CrossFilteringBehavior: 1, SecurityFilteringBehavior: 1 },
            { Name: 'm2m', FromTableID: 3, FromColumnID: 30, ToTableID: 4, ToColumnID: 40, FromCardinality: 2, ToCardinality: 2, IsActive: true, CrossFilteringBehavior: 2, SecurityFilteringBehavior: 2 }
          ]
        };
      }
    });
    assert.strictEqual(out.userRelationships[0].isActive, false);
    assert.strictEqual(out.userRelationships[0].cardinality, 'Many-to-One');
    assert.strictEqual(out.userRelationships[1].cardinality, 'Many-to-Many');
    assert.strictEqual(out.userRelationships[1].crossFilterDirection, 'Both');
    assert.strictEqual(out.userRelationships[1].securityFilteringBehavior, 'BothDirections');
    console.log('PASS 4, 5, 6, 7: Inactive, Many-to-Many, Bidirectional, and Security Filtering (Model B)');
  }

  // 8. Partial metadata failure (INFO.RELATIONSHIPS fails -> List preserved with warning)
  {
    const out = await discoverRelationshipsFromModel({
      tables: MODEL_A_TABLES,
      callToolFn: async () => ({
        isError: false,
        content: [{
          text: JSON.stringify({
            success: true,
            data: [{ fromTable: 'Sales', fromColumn: 'ProductID', toTable: 'Products', toColumn: 'ProductID', isActive: true }]
          })
        }]
      }),
      executeDaxFn: async () => {
        throw new Error('INFO.RELATIONSHIPS unsupported');
      }
    });
    assert.strictEqual(out.userRelationships.length, 1);
    assert.strictEqual(out.userRelationships[0].cardinality, 'Unknown');
    assert.strictEqual(out.warnings.length, 1);
    console.log('PASS 8: Partial metadata failure preserves List relationships with warning');
  }

  // 9. MCP error handling (must throw instead of returning empty list)
  {
    let threw = false;
    try {
      await discoverRelationshipsFromModel({
        tables: MODEL_A_TABLES,
        callToolFn: async () => ({
          isError: true,
          content: [{ text: JSON.stringify({ success: false, errorMessage: 'MCP bridge disconnected' }) }]
        }),
        executeDaxFn: async () => {
          throw new Error('DAX failed');
        }
      });
    } catch (e) {
      threw = e.message.includes('MCP bridge disconnected');
    }
    assert.strictEqual(threw, true);
    console.log('PASS 9: MCP relationship error surfaces explicitly');
  }

  // 10, 11, 12, 13, 14. Grounding regressions: unknown table/col, disconnected tables, measures, TOPN, fake measure
  {
    const schema = {
      tables: [...MODEL_A_TABLES, ...MODEL_C_TABLES],
      measures: [{ name: 'Total Sales', tableName: 'Sales', expression: 'SUM(Sales[Amount])' }]
    };
    assert.strictEqual(validateDaxAgainstSchema("EVALUATE ROW(\"X\", SUM('Missing'[Col]))", schema).valid, false);
    assert.strictEqual(validateDaxAgainstSchema("EVALUATE ROW(\"M\", SUM('StandaloneA'[Metric]))", schema).valid, true);
    assert.strictEqual(validateDaxAgainstSchema('EVALUATE ROW("S", [Total Sales])', schema).valid, true);
    assert.strictEqual(
      validateDaxAgainstSchema(
        'EVALUATE TOPN(2, SUMMARIZECOLUMNS(\'Products\'[Category], "S", [Total Sales], "Q", COUNTROWS(\'Sales\')), [S], DESC, [Q], DESC)',
        schema
      ).valid,
      true
    );
    assert.strictEqual(validateDaxAgainstSchema('EVALUATE ROW("Fake", [Fake])', schema).valid, false);
    console.log('PASS 10, 11, 12, 13, 14: Grounding regressions (unknown refs, disconnected tables, measures, TOPN, fake measure)');
  }

  console.log('\nALL 14 PHASE 3 GENERIC RELATIONSHIP DISCOVERY TESTS PASSED.');
}

runTests().catch((err) => {
  console.error('TEST FAILURE:', err);
  process.exit(1);
});
