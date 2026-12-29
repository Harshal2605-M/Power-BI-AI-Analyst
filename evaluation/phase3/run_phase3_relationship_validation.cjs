const assert = require('assert');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { validateDaxAgainstSchema } = require('../../schemaGrounding.cjs');

function createHttpClient(baseUrl = 'http://localhost:3001', authToken = '') {
  const url = new URL(baseUrl);
  function send(method, urlPath, body = null) {
    return new Promise((resolve, reject) => {
      const data = body ? JSON.stringify(body) : null;
      const headers = {
        ...(data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {}),
        ...(authToken ? { 'x-bridge-token': authToken } : {})
      };
      const req = http.request(
        { hostname: url.hostname, port: url.port || 80, path: urlPath, method, headers },
        (res) => {
          let raw = '';
          res.on('data', (c) => (raw += c));
          res.on('end', () => {
            let json = null;
            try { json = JSON.parse(raw); } catch {}
            resolve({ ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode, json, raw });
          });
        }
      );
      req.on('error', reject);
      if (data) req.write(data);
      req.end();
    });
  }
  return { get: (p) => send('GET', p), post: (p, b) => send('POST', p, b) };
}

async function main() {
  const client = createHttpClient(process.env.BRIDGE_URL || 'http://localhost:3001');
  const reportsDir = path.resolve(__dirname, '../reports');

  let status = null;
  for (let i = 0; i < 15; i++) {
    try {
      const s = await client.get('/api/status');
      if (s.ok && s.json && s.json.readinessStatus === 'ready') {
        status = s.json;
        break;
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 2000));
  }
  if (!status) {
    console.error('Power BI Desktop not ready');
    process.exit(1);
  }

  const schemaRes = await client.get('/api/schema');
  const schema = schemaRes.json || {};
  const allRels = Array.isArray(schema.relationships) ? schema.relationships : [];
  const userRels = allRels.filter((r) => !r.isInternalDateRel);
  const disconnectedTables = Array.isArray(schema.disconnectedTables) ? schema.disconnectedTables : [];

  assert.strictEqual(userRels.length, 4, `Expected 4 user relationships, got ${userRels.length}`);
  assert.strictEqual(disconnectedTables.length, 8, `Expected 8 disconnected tables, got ${disconnectedTables.length}`);
  assert.ok(userRels.every((r) => r.cardinality && r.cardinality !== 'Unknown'), 'All user relationships must have cardinality');
  assert.ok(userRels.every((r) => r.crossFilterDirection && r.crossFilterDirection !== 'Unknown'), 'All user relationships must have crossFilterDirection');

  // Execute 4 live reference DAX queries validating relationship semantics
  const liveTests = [
    {
      id: 'REL_01',
      scenario: 'Connected dimension -> fact (RegionTable -> Storage_Gold)',
      dax: "EVALUATE SUMMARIZECOLUMNS('RegionTable'[region], \"StorageTB\", SUM('Storage_Gold'[storage_tb]))",
      verify: (rows) => {
        const total = rows.reduce((a, r) => a + Number(r.StorageTB || 0), 0);
        assert.strictEqual(rows.length, 3);
        assert.strictEqual(total, 4120965);
        return `3 regions summed to ${total} (matches Gold_final total storage_tb)`;
      }
    },
    {
      id: 'REL_02',
      scenario: 'Different connected path (DateTable -> Storage_Gold for 2024)',
      dax: "EVALUATE ROW(\"StorageTB_2024\", CALCULATE(SUM('Storage_Gold'[storage_tb]), YEAR('DateTable'[Date]) = 2024))",
      verify: (rows) => {
        assert.strictEqual(rows.length, 1);
        assert.ok(Number(rows[0].StorageTB_2024) > 0);
        return `DateTable 2024 filter propagated to Storage_Gold: ${rows[0].StorageTB_2024}`;
      }
    },
    {
      id: 'REL_03',
      scenario: 'Many-to-Many Bidirectional (Gold_final <-> compute_forecast_single)',
      dax: "EVALUATE SUMMARIZECOLUMNS('Gold_final'[region], \"ForecastRows\", COUNTROWS('compute_forecast_single'), \"TotalUsage\", SUM('Gold_final'[usage_units]))",
      verify: (rows) => {
        assert.strictEqual(rows.length, 3);
        const byRegion = Object.fromEntries(rows.map((r) => [r.region, r]));
        assert.strictEqual(byRegion['Central India'].TotalUsage, 209469235);
        assert.strictEqual(byRegion['East US'].TotalUsage, 209847261);
        assert.strictEqual(byRegion['West Europe'].TotalUsage, 209783526);
        assert.strictEqual(byRegion['Central India'].ForecastRows, 30);
        assert.strictEqual(byRegion['East US'].ForecastRows, 30);
        assert.strictEqual(byRegion['West Europe'].ForecastRows, 30);
        return 'All 3 regions matched exact expected TotalUsage (209469235/209847261/209783526) and ForecastRows (30 each)';
      }
    },
    {
      id: 'REL_04',
      scenario: 'Disconnected table (RegionTable filter does NOT propagate to Storage_Actual_2024)',
      dax: "EVALUATE ROW(\"UnfilteredRows\", COUNTROWS('Storage_Actual_2024'), \"WithRegionFilter\", CALCULATE(COUNTROWS('Storage_Actual_2024'), 'RegionTable'[region] = \"East US\"))",
      verify: (rows) => {
        assert.strictEqual(rows.length, 1);
        assert.strictEqual(rows[0].UnfilteredRows, rows[0].WithRegionFilter);
        return `Confirmed no automatic propagation: UnfilteredRows=${rows[0].UnfilteredRows} === WithRegionFilter=${rows[0].WithRegionFilter}`;
      }
    }
  ];

  const liveDaxResults = [];
  for (const tc of liveTests) {
    const grounding = validateDaxAgainstSchema(tc.dax, schema);
    assert.strictEqual(grounding.valid, true, `Grounding failed for ${tc.id}: ${grounding.errors.join('; ')}`);
    const qRes = await client.post('/api/query', { query: tc.dax });
    const body = qRes.json || {};
    assert.strictEqual(qRes.ok && body.executionMode === 'live', true);
    const verificationNote = tc.verify(body.rows || []);
    liveDaxResults.push({
      id: tc.id,
      scenario: tc.scenario,
      dax: tc.dax,
      groundingValid: grounding.valid,
      rowCount: body.rowCount,
      rows: body.rows,
      verificationNote,
      status: 'PASS'
    });
  }

  const report = {
    phase: 'Phase 3 - Step 3: Generic Relationship Discovery and Grounding',
    timestamp: new Date().toISOString(),
    modelInformation: {
      activeConnection: status.activeConnection,
      connectedDataSource: status.connectedDataSource,
      readinessStatus: status.readinessStatus
    },
    apiSchemaComparison: {
      before: '12 raw relationships (including 8 LocalDateTable_*), fields: fromTable/fromColumn/toTable/toColumn/isActive only; no disconnectedTables',
      after: `${allRels.length} total (${userRels.length} user + ${allRels.length - userRels.length} internal), enriched with cardinality, crossFilterDirection, securityFilteringBehavior, isInternalDateRel, and disconnectedTables (${disconnectedTables.length})`
    },
    liveRelationshipInventory: userRels,
    disconnectedUserTables: disconnectedTables,
    liveDaxResults
  };

  fs.writeFileSync(
    path.join(reportsDir, 'phase3_relationship_grounding_report.json'),
    JSON.stringify(report, null, 2)
  );
  fs.writeFileSync(
    path.join(reportsDir, 'phase3_relationship_grounding_report.md'),
    [
      '# Phase 3 — Step 3: Generic Relationship Discovery & Grounding Report',
      '',
      `- **Connected Model:** \`${status.activeConnection}\` (\`${status.connectedDataSource}\`)`,
      `- **Timestamp (UTC):** \`${report.timestamp}\``,
      `- **User Relationships Discovered:** ${userRels.length}`,
      `- **Disconnected User Tables (${disconnectedTables.length}):** ${disconnectedTables.map((t) => `\`${t}\``).join(', ')}`,
      '',
      '## Live Relationship Inventory',
      '| From | To | Cardinality | Active | Cross-Filter | Security |',
      '|---|---|---|---|---|---|',
      ...userRels.map((r) => `| \`${r.fromTable}[${r.fromColumn}]\` | \`${r.toTable}[${r.toColumn}]\` | ${r.cardinality} | ${r.isActive} | ${r.crossFilterDirection} | ${r.securityFilteringBehavior} |`),
      '',
      '## Live Reference DAX Relationship Validation',
      '| ID | Scenario | Rows | Verification | Status |',
      '|---|---|---:|---|---|',
      ...liveDaxResults.map((r) => `| ${r.id} | ${r.scenario} | ${r.rowCount} | ${r.verificationNote} | **${r.status}** |`)
    ].join('\n') + '\n'
  );

  console.log('PHASE_3_STEP3_LIVE_COMPLETE:', {
    userRelationships: userRels.length,
    disconnectedTables: disconnectedTables.length,
    liveDaxPass: liveDaxResults.length
  });
}

main().catch((err) => {
  console.error('PHASE_3_STEP3_ERROR:', err);
  process.exit(1);
});
