const assert = require('assert');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { validateDaxAgainstSchema } = require('../../schemaGrounding.cjs');
const { assessDateIntelligenceReadiness } = require('../../dateIntelligence.cjs');
const { buildSystemPrompt } = require('../../schemaPrompt.cjs');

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
  const dateMeta = schema.dateIntelligence || {};

  assert.ok(Array.isArray(dateMeta.candidateDateColumns) && dateMeta.candidateDateColumns.length > 0, 'dateIntelligence.candidateDateColumns missing');
  assert.ok(Array.isArray(dateMeta.calendarTables) && dateMeta.calendarTables.length > 0, 'dateIntelligence.calendarTables missing');

  const promptPreview = buildSystemPrompt('Show Storage TB YTD for 2024', schema);
  assert.ok(promptPreview.includes('DATE INTELLIGENCE METADATA:'));
  assert.ok(promptPreview.includes('Date Relationships:'));

  const assess = assessDateIntelligenceReadiness({ question: 'Show Storage_Gold storage_tb YTD for 2024', dateMetadata: dateMeta, measures: schema.measures, tables: schema.tables });
  const assessGoldFinal = assessDateIntelligenceReadiness({ question: 'Show Gold_final usage_units YTD for 2024', dateMetadata: dateMeta, measures: schema.measures, tables: schema.tables });
  assert.strictEqual(assess.readinessStatus, 'fully_supported', `Expected Storage_Gold YTD to be fully_supported, got ${assess.readinessStatus} (${assess.scenario})`);
  assert.strictEqual(assessGoldFinal.readinessStatus, 'supported_with_alternative', `Expected disconnected Gold_final YTD to be supported_with_alternative, got ${assessGoldFinal.readinessStatus}`);
  assert.strictEqual(assessGoldFinal.scenario, 'target_disconnected_from_calendar');

  // Independently query raw 2023, 2024, and Jan 2024 Storage_Gold[storage_tb] for ground-truth comparison
  const baselineRes = await client.post('/api/query', {
    query: `EVALUATE ROW(
      "Storage2023", CALCULATE(SUM('Storage_Gold'[storage_tb]), 'Storage_Gold'[date] >= DATE(2023,1,1), 'Storage_Gold'[date] <= DATE(2023,12,31)),
      "Storage2024", CALCULATE(SUM('Storage_Gold'[storage_tb]), 'Storage_Gold'[date] >= DATE(2024,1,1), 'Storage_Gold'[date] <= DATE(2024,12,31)),
      "StorageJan2024", CALCULATE(SUM('Storage_Gold'[storage_tb]), 'Storage_Gold'[date] >= DATE(2024,1,1), 'Storage_Gold'[date] <= DATE(2024,1,31))
    )`
  });
  const base = (baselineRes.json && baselineRes.json.rows && baselineRes.json.rows[0]) || {};

  const timeIntelCases = [
    {
      id: 'DI_01',
      scenario: 'Previous-year comparison via SAMEPERIODLASTYEAR (DateTable -> Storage_Gold)',
      dax: "EVALUATE ROW(\"StorageTB_PriorYear_For_2024\", CALCULATE(CALCULATE(SUM('Storage_Gold'[storage_tb]), SAMEPERIODLASTYEAR('DateTable'[Date])), YEAR('DateTable'[Date]) = 2024))",
      expected: { StorageTB_PriorYear_For_2024: base.Storage2023 }
    },
    {
      id: 'DI_02',
      scenario: 'Year-to-date calculation via TOTALYTD (DateTable -> Storage_Gold, 2024)',
      dax: "EVALUATE ROW(\"StorageTB_YTD_2024\", CALCULATE(TOTALYTD(SUM('Storage_Gold'[storage_tb]), 'DateTable'[Date]), YEAR('DateTable'[Date]) = 2024))",
      expected: { StorageTB_YTD_2024: base.Storage2024 }
    },
    {
      id: 'DI_03',
      scenario: 'Previous-month comparison via PREVIOUSMONTH (DateTable -> Storage_Gold, Feb 2024 -> Jan 2024)',
      dax: "EVALUATE ROW(\"StorageTB_PrevMonth_Feb2024\", CALCULATE(CALCULATE(SUM('Storage_Gold'[storage_tb]), PREVIOUSMONTH('DateTable'[Date])), 'DateTable'[Date] >= DATE(2024,2,1) && 'DateTable'[Date] <= DATE(2024,2,29)))",
      expected: { StorageTB_PrevMonth_Feb2024: base.StorageJan2024 }
    },
    {
      id: 'DI_04',
      scenario: 'Multiple date roles on Gold_final (unsupported in this model)',
      dax: null,
      status: 'NOT_EVALUATED',
      note: 'Gold_final has only one date column and is disconnected from DateTable; multi-role date switching is covered in Model D mock suite.'
    }
  ];

  const liveResults = [];
  for (const tc of timeIntelCases) {
    if (!tc.dax) {
      liveResults.push({ ...tc, rowCount: 0, rows: [] });
      continue;
    }
    const grounding = validateDaxAgainstSchema(tc.dax, schema);
    assert.strictEqual(grounding.valid, true, `Grounding failed for ${tc.id}: ${grounding.errors.join('; ')}`);
    const qRes = await client.post('/api/query', { query: tc.dax });
    const body = qRes.json || {};
    assert.strictEqual(qRes.ok && body.executionMode === 'live', true);
    const actualRow = (body.rows && body.rows[0]) || {};
    const key = Object.keys(tc.expected)[0];
    const matched = Number(actualRow[key]) === Number(tc.expected[key]);
    liveResults.push({
      id: tc.id,
      scenario: tc.scenario,
      dax: tc.dax,
      expected: tc.expected,
      actual: actualRow,
      status: matched ? 'PASS' : 'FAIL',
      note: matched ? `Matched independent baseline (${tc.expected[key]})` : `Expected ${tc.expected[key]}, got ${actualRow[key]}`
    });
  }

  const report = {
    phase: 'Phase 3 - Step 4: Generic Date Intelligence Readiness & Grounding',
    timestamp: new Date().toISOString(),
    modelInformation: {
      activeConnection: status.activeConnection,
      connectedDataSource: status.connectedDataSource,
      readinessStatus: status.readinessStatus
    },
    dateMetadataSummary: {
      candidateDateColumnsCount: dateMeta.candidateDateColumns.length,
      calendarTables: dateMeta.calendarTables,
      dateRelationshipsCount: (dateMeta.dateRelationships || []).length,
      sampleAssessment: assess,
      disconnectedTargetAssessment: assessGoldFinal
    },
    independentBaselines: base,
    liveResults
  };

  fs.writeFileSync(
    path.join(reportsDir, 'phase3_date_intelligence_report.json'),
    JSON.stringify(report, null, 2)
  );
  fs.writeFileSync(
    path.join(reportsDir, 'phase3_date_intelligence_report.md'),
    [
      '# Phase 3 — Step 4: Generic Date Intelligence Readiness & Grounding Report',
      '',
      `- **Connected Model:** \`${status.activeConnection}\` (\`${status.connectedDataSource}\`)`,
      `- **Timestamp (UTC):** \`${report.timestamp}\``,
      `- **Candidate Date Columns Discovered:** ${dateMeta.candidateDateColumns.length}`,
      `- **Calendar Tables:** ${dateMeta.calendarTables.map((c) => `\`${c.tableName}[${c.dateColumn}]\` (marked=${c.isMarkedDateTable}, connected=${c.isConnected}, continuous=${c.isContinuous})`).join(', ')}`,
      `- **Readiness Assessment (\`Storage_Gold\` YTD):** \`${assess.readinessStatus}\` (\`${assess.scenario}\`)`,
      `- **Readiness Assessment (\`Gold_final\` YTD - disconnected from DateTable):** \`${assessGoldFinal.readinessStatus}\` (\`${assessGoldFinal.scenario}\`)`,
      '',
      '## Live Time-Intelligence Reference DAX Validation',
      '| ID | Scenario | Expected | Actual | Status |',
      '|---|---|---|---|---|',
      ...liveResults.map((r) => `| ${r.id} | ${r.scenario} | \`${JSON.stringify(r.expected || null)}\` | \`${JSON.stringify(r.actual || null)}\` | **${r.status}** |`)
    ].join('\n') + '\n'
  );

  console.log('PHASE_3_STEP4_LIVE_COMPLETE:', {
    candidateDateColumns: dateMeta.candidateDateColumns.length,
    liveResults: liveResults.map((r) => ({ id: r.id, status: r.status }))
  });
}

main().catch((err) => {
  console.error('PHASE_3_STEP4_ERROR:', err);
  process.exit(1);
});
