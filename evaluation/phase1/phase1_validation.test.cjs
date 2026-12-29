const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const {
  loadGoldenDataset,
  extractDaxTableAndColumnRefs,
  verifyLiveModelAndSchema,
  compareResults,
  runPhase1Validation
} = require('./validator.cjs');

function makeMockClient(routes) {
  return {
    async get(p) {
      if (routes[`GET ${p}`]) return routes[`GET ${p}`]();
      return { ok: false, status: 404, json: { error: 'Not found' } };
    },
    async post(p, body) {
      if (routes[`POST ${p}`]) return routes[`POST ${p}`](body);
      return { ok: false, status: 404, json: { error: 'Not found' } };
    }
  };
}

(async () => {
  const datasetPath = path.join(__dirname, '..', 'golden_dataset', 'golden_dataset.jsonl');
  const datasetBytesBefore = fs.readFileSync(datasetPath);
  const hashBefore = crypto.createHash('sha256').update(datasetBytesBefore).digest('hex');

  // Test 1: Power BI connected and ready
  {
    const client = makeMockClient({
      'GET /api/status': () => ({
        ok: true,
        status: 200,
        json: { activeConnection: 'PBIDesktop-demandforecastingazure-60593', connectedDataSource: 'localhost:60593', readinessStatus: 'ready' }
      }),
      'GET /api/schema': () => ({
        ok: true,
        status: 200,
        json: { tables: [{ name: 'Gold_final', columns: [{ name: 'region' }, { name: 'usage_units' }] }] }
      }),
      'POST /api/pbix/verify-identity': () => ({
        ok: true,
        status: 200,
        json: { identityStatus: 'verified', reason: 'Verified live model' }
      })
    });
    const res = await verifyLiveModelAndSchema({ client, requiredColumns: ['region', 'usage_units'] });
    assert.strictEqual(res.ok, true, 'Test 1 failed: connected & ready should succeed');
    console.log('PASS Test 1: Power BI connected and ready');
  }

  // Test 2: Power BI disconnected
  {
    const client = makeMockClient({
      'GET /api/status': () => ({
        ok: true,
        status: 200,
        json: { activeConnection: null, readinessStatus: 'disconnected' }
      })
    });
    const res = await verifyLiveModelAndSchema({ client, requiredColumns: ['region'] });
    assert.strictEqual(res.ok, false);
    assert.strictEqual(res.stage, 'connection_readiness');
    console.log('PASS Test 2: Power BI disconnected');
  }

  // Test 3: Missing Gold_final table
  {
    const client = makeMockClient({
      'GET /api/status': () => ({
        ok: true,
        status: 200,
        json: { activeConnection: 'PBIDesktop-Other-1234', readinessStatus: 'ready' }
      }),
      'GET /api/schema': () => ({
        ok: true,
        status: 200,
        json: { tables: [{ name: 'OtherTable', columns: [{ name: 'id' }] }] }
      })
    });
    const res = await verifyLiveModelAndSchema({ client, requiredColumns: ['region'] });
    assert.strictEqual(res.ok, false);
    assert.strictEqual(res.stage, 'table_verification');
    console.log('PASS Test 3: Missing Gold_final table');
  }

  // Test 4: Missing required column
  {
    const client = makeMockClient({
      'GET /api/status': () => ({
        ok: true,
        status: 200,
        json: { activeConnection: 'PBIDesktop-demandforecastingazure-60593', readinessStatus: 'ready' }
      }),
      'GET /api/schema': () => ({
        ok: true,
        status: 200,
        json: { tables: [{ name: 'Gold_final', columns: [{ name: 'region' }] }] }
      })
    });
    const res = await verifyLiveModelAndSchema({ client, requiredColumns: ['region', 'missing_col'] });
    assert.strictEqual(res.ok, false);
    assert.strictEqual(res.stage, 'column_verification');
    assert.deepStrictEqual(res.missingColumns, ['missing_col']);
    console.log('PASS Test 4: Missing required column');
  }

  // Test 5 & 6: Valid DAX query vs Invalid DAX query (inside runPhase1Validation flow)
  {
    const tmpJsonl = path.join(__dirname, '_tmp_test_cases.jsonl');
    fs.writeFileSync(
      tmpJsonl,
      [
        JSON.stringify({
          id: 'T1',
          category: 'basic_analytics',
          question: 'Count rows',
          reference_dax: "EVALUATE ROW(\"TotalRows\", COUNTROWS('Gold_final'))",
          expected_result: { TotalRows: 10962 },
          validation: { type: 'exact_match' }
        }),
        JSON.stringify({
          id: 'T2',
          category: 'basic_analytics',
          question: 'Invalid dax',
          reference_dax: 'EVALUATE INVALID_FUNC()',
          expected_result: { X: 1 },
          validation: { type: 'exact_match' }
        })
      ].join('\n')
    );

    const client = makeMockClient({
      'GET /api/status': () => ({
        ok: true,
        status: 200,
        json: { activeConnection: 'PBIDesktop-demandforecastingazure-60593', connectedDataSource: 'localhost:60593', readinessStatus: 'ready' }
      }),
      'GET /api/schema': () => ({
        ok: true,
        status: 200,
        json: { tables: [{ name: 'Gold_final', columns: [{ name: 'region' }] }] }
      }),
      'POST /api/pbix/verify-identity': () => ({
        ok: true,
        status: 200,
        json: { identityStatus: 'verified', reason: 'Verified' }
      }),
      'POST /api/query': (body) => {
        if (body.query.includes('INVALID_FUNC')) {
          return { ok: false, status: 422, json: { executionMode: 'live', executionFailed: true, error: 'Syntax error' } };
        }
        return { ok: true, status: 200, json: { executionMode: 'live', columns: ['TotalRows'], rows: [{ TotalRows: 10962 }], rowCount: 1 } };
      }
    });

    const out = await runPhase1Validation({ client, datasetPath: tmpJsonl, reportsDir: null, testUnsupportedViaAsk: false });
    fs.unlinkSync(tmpJsonl);
    assert.strictEqual(out.aborted, false);
    assert.strictEqual(out.report.detailedResults[0].status, 'PASS');
    assert.strictEqual(out.report.detailedResults[1].status, 'ERROR');
    console.log('PASS Test 5 & 6: Valid DAX (PASS) and Invalid DAX (ERROR)');
  }

  // Test 7: Numeric comparison within tolerance
  {
    const cmp = compareResults({ AverageUsage: 57389.164569 }, ['AverageUsage'], [{ AverageUsage: 57389.1645694 }], { tolerance: 1e-5 });
    assert.strictEqual(cmp.status, 'PASS');
    console.log('PASS Test 7: Numeric comparison within tolerance');
  }

  // Test 8: Numeric comparison outside tolerance
  {
    const cmp = compareResults({ AverageUsage: 57389.164569 }, ['AverageUsage'], [{ AverageUsage: 57389.2 }], { tolerance: 1e-5 });
    assert.strictEqual(cmp.status, 'FAIL');
    console.log('PASS Test 8: Numeric comparison outside tolerance');
  }

  // Test 9: Unordered row comparison
  {
    const cmp = compareResults(
      [{ region: 'East US', TotalUsage: 10 }, { region: 'Central India', TotalUsage: 20 }],
      ['region', 'TotalUsage'],
      [{ region: 'Central India', TotalUsage: 20 }, { region: 'East US', TotalUsage: 10 }],
      { ordered: false }
    );
    assert.strictEqual(cmp.status, 'PASS');
    const cmpOrd = compareResults(
      [{ region: 'East US', TotalUsage: 10 }, { region: 'Central India', TotalUsage: 20 }],
      ['region', 'TotalUsage'],
      [{ region: 'Central India', TotalUsage: 20 }, { region: 'East US', TotalUsage: 10 }],
      { ordered: true }
    );
    assert.strictEqual(cmpOrd.status, 'FAIL');
    console.log('PASS Test 9: Unordered row comparison (and ordered sensitivity)');
  }

  // Test 10: Missing or extra result columns
  {
    const missing = compareResults({ TotalRows: 10 }, ['OtherCol'], [{ OtherCol: 10 }]);
    assert.strictEqual(missing.status, 'FAIL');
    const extra = compareResults({ TotalRows: 10 }, ['TotalRows', 'Extra'], [{ TotalRows: 10, Extra: 1 }]);
    assert.strictEqual(extra.status, 'FAIL');
    console.log('PASS Test 10: Missing or extra result columns');
  }

  // Test 11: No simulation fallback when MCP fails (simulated executionMode rejected)
  {
    const tmpJsonl = path.join(__dirname, '_tmp_sim_test.jsonl');
    fs.writeFileSync(
      tmpJsonl,
      JSON.stringify({
        id: 'S1',
        category: 'basic_analytics',
        question: 'Count rows',
        reference_dax: "EVALUATE ROW(\"TotalRows\", COUNTROWS('Gold_final'))",
        expected_result: { TotalRows: 10962 },
        validation: { type: 'exact_match' }
      })
    );
    const client = makeMockClient({
      'GET /api/status': () => ({
        ok: true,
        status: 200,
        json: { activeConnection: 'PBIDesktop-demandforecastingazure-60593', connectedDataSource: 'localhost:60593', readinessStatus: 'ready' }
      }),
      'GET /api/schema': () => ({
        ok: true,
        status: 200,
        json: { tables: [{ name: 'Gold_final', columns: [] }] }
      }),
      'POST /api/pbix/verify-identity': () => ({
        ok: true,
        status: 200,
        json: { identityStatus: 'verified', reason: 'Verified' }
      }),
      'POST /api/query': () => ({
        ok: true,
        status: 200,
        json: { executionMode: 'simulated', columns: ['TotalRows'], rows: [{ TotalRows: 10962 }] }
      })
    });
    const out = await runPhase1Validation({ client, datasetPath: tmpJsonl, reportsDir: null, testUnsupportedViaAsk: false });
    fs.unlinkSync(tmpJsonl);
    assert.strictEqual(out.report.detailedResults[0].status, 'ERROR', 'Simulated mode must be rejected as ERROR');
    console.log('PASS Test 11: No simulation fallback accepted');
  }

  // Test 12: Original Golden Dataset remains unchanged
  {
    const cases = loadGoldenDataset(datasetPath);
    assert.strictEqual(cases.length, 45);
    const hashAfter = crypto.createHash('sha256').update(fs.readFileSync(datasetPath)).digest('hex');
    assert.strictEqual(hashBefore, hashAfter, 'golden_dataset.jsonl hash must remain unchanged');
    console.log('PASS Test 12: Original Golden Dataset unchanged (45 cases, SHA-256 verified)');
  }

  console.log('\nALL 12 UNIT & SCENARIO TESTS PASSED.');
})();
