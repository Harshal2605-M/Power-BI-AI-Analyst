const fs = require('fs');
const http = require('http');
const path = require('path');
const assert = require('assert');
const {
  detectUnsupportedConcepts,
  validateAskGrounding,
  executeGroundedAsk
} = require('../../schemaGrounding.cjs');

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
        {
          hostname: url.hostname,
          port: url.port || 80,
          path: urlPath,
          method,
          headers
        },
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
  return {
    get: (p) => send('GET', p),
    post: (p, b) => send('POST', p, b)
  };
}

const LIVE_TEST_CASES = [
  // A. Direct column references
  {
    id: 'FP_A1',
    category: 'A_direct_column_references',
    question: 'What is the total usage_units across all records?',
    relevantSchema: ["'Gold_final'[usage_units]"]
  },
  {
    id: 'FP_A2',
    category: 'A_direct_column_references',
    question: 'Show total DEMAND_ACTUAL by REGION and SERVICE.',
    relevantSchema: ["'Gold_final'[demand_actual]", "'Gold_final'[region]", "'Gold_final'[service]"]
  },
  {
    id: 'FP_A3',
    category: 'A_direct_column_references',
    question: 'What is the total storage capacity in terabytes and total downtime in minutes?',
    relevantSchema: ["'Gold_final'[storage_tb]", "'Gold_final'[downtime_min]"]
  },

  // B. Supported aggregations
  {
    id: 'FP_B1',
    category: 'B_supported_aggregations',
    question: 'What is the total usage across all records?',
    relevantSchema: ["'Gold_final'[usage_units]"]
  },
  {
    id: 'FP_B2',
    category: 'B_supported_aggregations',
    question: 'What is the average actual demand?',
    relevantSchema: ["'Gold_final'[demand_actual]"]
  },
  {
    id: 'FP_B3',
    category: 'B_supported_aggregations',
    question: 'What is the maximum peak usage recorded?',
    relevantSchema: ["'Gold_final'[peak_usage_units]"]
  },
  {
    id: 'FP_B4',
    category: 'B_supported_aggregations',
    question: 'What is the minimum actual demand recorded?',
    relevantSchema: ["'Gold_final'[demand_actual]"]
  },
  {
    id: 'FP_B5',
    category: 'B_supported_aggregations',
    question: 'How many records are in Gold_final?',
    relevantSchema: ["'Gold_final'"]
  },

  // C. Supported grouping
  {
    id: 'FP_C1',
    category: 'C_supported_grouping',
    question: 'Show total demand by region.',
    relevantSchema: ["'Gold_final'[demand_actual]", "'Gold_final'[region]"]
  },
  {
    id: 'FP_C2',
    category: 'C_supported_grouping',
    question: 'Show total usage by service.',
    relevantSchema: ["'Gold_final'[usage_units]", "'Gold_final'[service]"]
  },
  {
    id: 'FP_C3',
    category: 'C_supported_grouping',
    question: 'What is the average actual demand by region?',
    relevantSchema: ["'Gold_final'[demand_actual]", "'Gold_final'[region]"]
  },

  // D. Supported filtering
  {
    id: 'FP_D1',
    category: 'D_supported_filtering',
    question: 'What is the total usage in East US?',
    relevantSchema: ["'Gold_final'[usage_units]", "'Gold_final'[region]"]
  },
  {
    id: 'FP_D2',
    category: 'D_supported_filtering',
    question: 'What is the total demand for the Compute service?',
    relevantSchema: ["'Gold_final'[demand_actual]", "'Gold_final'[service]"]
  },
  {
    id: 'FP_D3',
    category: 'D_supported_filtering',
    question: 'How many records are there between 2024-01-01 and 2024-12-31?',
    relevantSchema: ["'Gold_final'[date]"]
  },

  // E. Synonyms / natural phrasing on live schema (live schema has synonyms: null, businessGlossary: null)
  {
    id: 'FP_E1',
    category: 'E_synonyms_and_phrasing',
    question: 'What is the average cloud demand index and economic index?',
    relevantSchema: ["'Gold_final'[cloud_demand_index]", "'Gold_final'[econ_index]"]
  },

  // F. Boundary cases
  {
    id: 'FP_F1',
    category: 'F_boundary_cases',
    question: 'What are the minimum and maximum competitor price index values?',
    relevantSchema: ["'Gold_final'[competitor_price_index]"]
  },
  {
    id: 'FP_F2',
    category: 'F_boundary_cases',
    question: 'Show total usage by region in descending order.',
    relevantSchema: ["'Gold_final'[usage_units]", "'Gold_final'[region]"]
  },
  {
    id: 'FP_F3',
    category: 'F_boundary_cases',
    question: 'What is the average week over week growth and inflation by season?',
    relevantSchema: ["'Gold_final'[week_over_week_growth]", "'Gold_final'[inflation]", "'Gold_final'[season]"]
  },
  {
    id: 'FP_F4',
    category: 'F_boundary_cases',
    question: 'Which region has the highest total vm_count and storage_tb?',
    relevantSchema: ["'Gold_final'[region]", "'Gold_final'[vm_count]", "'Gold_final'[storage_tb]"]
  },
  {
    id: 'FP_F5',
    category: 'F_boundary_cases',
    question: 'What is the total demand and average competitor_price_index by region?',
    relevantSchema: ["'Gold_final'[demand_actual]", "'Gold_final'[competitor_price_index]", "'Gold_final'[region]"]
  }
];

async function runUnitSynonymTests(liveSchema) {
  const unitResults = [];

  // Unit 1: Documented schema.synonyms mapping to existing column
  {
    const schemaWithSynonyms = {
      ...liveSchema,
      synonyms: {
        revenue: 'demand_actual',
        'total sales': 'usage_units'
      }
    };
    const q = 'What is the total revenue by region?';
    const pre = detectUnsupportedConcepts(q, schemaWithSynonyms);
    assert.strictEqual(pre.supported, true, 'Documented synonym in schema.synonyms must be allowed');
    let mcpCalls = 0;
    const out = await executeGroundedAsk({
      question: q,
      schema: schemaWithSynonyms,
      generateDaxFn: async () => ({
        status: 'supported',
        dax: "EVALUATE SUMMARIZECOLUMNS('Gold_final'[region], \"TotalRevenue\", SUM('Gold_final'[demand_actual]))"
      }),
      executeDaxFn: async () => {
        mcpCalls++;
        return { columns: ['region', 'TotalRevenue'], rows: [{ region: 'East US', TotalRevenue: 209847261 }], executionTimeMs: 5 };
      }
    });
    assert.strictEqual(out.blocked, false);
    assert.strictEqual(mcpCalls, 1);
    unitResults.push({ id: 'UNIT_SYN_1', description: 'Documented schema.synonyms for existing column', status: 'PASS' });
  }

  // Unit 2: Documented schema.businessGlossary mapping to existing measure
  {
    const schemaWithGlossary = {
      tables: liveSchema.tables,
      measures: [{ name: 'Actual Demand Total', expression: "SUM('Gold_final'[demand_actual])", description: 'Sum of demand_actual' }],
      businessGlossary: {
        sales: '[Actual Demand Total]'
      }
    };
    const q = 'Show sales across the dataset.';
    const pre = detectUnsupportedConcepts(q, schemaWithGlossary);
    assert.strictEqual(pre.supported, true, 'Documented businessGlossary mapping to existing measure must be allowed');
    let mcpCalls = 0;
    const out = await executeGroundedAsk({
      question: q,
      schema: schemaWithGlossary,
      generateDaxFn: async () => ({
        status: 'supported',
        dax: 'EVALUATE ROW("Sales", [Actual Demand Total])'
      }),
      executeDaxFn: async () => {
        mcpCalls++;
        return { columns: ['Sales'], rows: [{ Sales: 629100022 }], executionTimeMs: 5 };
      }
    });
    assert.strictEqual(out.blocked, false);
    assert.strictEqual(mcpCalls, 1);
    unitResults.push({ id: 'UNIT_SYN_2', description: 'Documented schema.businessGlossary for existing measure', status: 'PASS' });
  }

  // Unit 3: Documented synonym pointing to NON-EXISTENT column must still be rejected
  {
    const schemaBrokenSyn = {
      ...liveSchema,
      synonyms: {
        revenue: 'non_existent_column'
      }
    };
    const pre = detectUnsupportedConcepts('What is the total revenue?', schemaBrokenSyn);
    assert.strictEqual(pre.supported, false, 'Synonym pointing to non-existent column must not bypass guardrail');
    unitResults.push({ id: 'UNIT_SYN_3', description: 'Broken synonym target still blocked', status: 'PASS' });
  }

  return unitResults;
}

async function main() {
  const baseUrl = process.env.BRIDGE_URL || 'http://localhost:3001';
  const authToken = process.env.BRIDGE_AUTH_TOKEN || '';
  const reportsDir = path.resolve(__dirname, '../reports');
  const client = createHttpClient(baseUrl, authToken);

  const statusRes = await client.get('/api/status');
  if (!statusRes.ok || !statusRes.json || statusRes.json.readinessStatus !== 'ready') {
    console.error('Live Power BI Desktop is not ready:', statusRes.json || statusRes.raw);
    process.exit(1);
  }
  const status = statusRes.json;

  const schemaRes = await client.get('/api/schema');
  if (!schemaRes.ok || !schemaRes.json || !Array.isArray(schemaRes.json.tables)) {
    console.error('Failed to retrieve live schema:', schemaRes.json || schemaRes.raw);
    process.exit(1);
  }
  const liveSchema = schemaRes.json;

  const unitResults = await runUnitSynonymTests(liveSchema);
  const liveResults = [];

  for (const tc of LIVE_TEST_CASES) {
    const startMs = Date.now();
    const precheck = detectUnsupportedConcepts(tc.question, liveSchema);

    const askRes = await client.post('/api/ask', {
      question: tc.question,
      requireLive: true,
      connectionType: 'local-desktop',
      expectedDataSource: status.connectedDataSource
    });
    const durationMs = Date.now() - startMs;
    const body = askRes.json || {};

    const blockedByGuardrail = Boolean(
      !precheck.supported ||
      body.status === 'unsupported' ||
      body.status === 'clarification_needed' ||
      body.clarificationNeeded === true
    );

    const executedLive = Boolean(
      askRes.ok &&
      body.executionMode === 'live' &&
      !body.executionFailed &&
      !blockedByGuardrail &&
      body.dax &&
      Array.isArray(body.rows) &&
      body.rows.length > 0
    );

    let outcome = 'PASS';
    let notes = '';

    if (blockedByGuardrail) {
      outcome = 'FALSE_POSITIVE';
      notes = `Incorrectly blocked: status=${body.status || 'precheck'}, reason=${body.reason || 'concept_check'}, unsupportedConcepts=${JSON.stringify(body.unsupportedConcepts || precheck.unsupportedConcepts)}, message=${body.message || ''}`;
    } else if (!askRes.ok) {
      outcome = 'ERROR';
      notes = `HTTP ${askRes.status}: ${body.error || askRes.raw}`;
    } else if (body.executionFailed) {
      outcome = 'DAX_ERROR';
      notes = `Allowed by guardrail, but DAX execution failed: ${body.error}`;
    } else if (!executedLive) {
      outcome = 'INCONCLUSIVE';
      notes = `Allowed by guardrail, but executionMode=${body.executionMode}, rowCount=${body.rowCount}`;
    } else {
      notes = `Allowed and executed live (${body.rowCount} rows, ${body.executionTimeMs}ms)`;
    }

    liveResults.push({
      id: tc.id,
      category: tc.category,
      question: tc.question,
      relevantSchema: tc.relevantSchema,
      precheckSupported: precheck.supported,
      guardrailStatus: blockedByGuardrail ? 'BLOCKED' : 'ALLOWED',
      httpStatus: askRes.status,
      responseStatus: body.status || null,
      executionMode: body.executionMode || null,
      dax: body.dax || null,
      columns: body.columns || [],
      rowCount: body.rowCount ?? 0,
      sampleRows: Array.isArray(body.rows) ? body.rows.slice(0, 5) : [],
      outcome,
      notes,
      durationMs
    });

    console.log(`[${tc.id}] ${outcome} | ${tc.question} -> rows=${body.rowCount ?? 0}`);
  }

  const falsePositives = liveResults.filter((r) => r.outcome === 'FALSE_POSITIVE');
  const report = {
    phase: 'Phase 1.1 - Step 1: False-Positive Testing of Schema Grounding',
    timestamp: new Date().toISOString(),
    modelInformation: {
      activeConnection: status.activeConnection,
      connectedDataSource: status.connectedDataSource,
      readinessStatus: status.readinessStatus,
      userTables: liveSchema.tables
        .filter((t) => !t.name.startsWith('LocalDateTable_') && !t.name.startsWith('DateTableTemplate_'))
        .map((t) => ({ name: t.name, columnCount: t.columns.length, columns: t.columns })),
      measuresCount: Array.isArray(liveSchema.measures) ? liveSchema.measures.length : 0,
      hasDocumentedSynonymsInLiveModel: Boolean(liveSchema.synonyms || liveSchema.businessGlossary)
    },
    summary: {
      totalLiveCases: liveResults.length,
      passed: liveResults.filter((r) => r.outcome === 'PASS').length,
      falsePositives: falsePositives.length,
      daxErrors: liveResults.filter((r) => r.outcome === 'DAX_ERROR').length,
      errors: liveResults.filter((r) => r.outcome === 'ERROR').length,
      inconclusive: liveResults.filter((r) => r.outcome === 'INCONCLUSIVE').length,
      unitSynonymTestsPassed: unitResults.filter((u) => u.status === 'PASS').length,
      unitSynonymTestsTotal: unitResults.length
    },
    unitSynonymTests: unitResults,
    liveResults
  };

  fs.mkdirSync(reportsDir, { recursive: true });
  fs.writeFileSync(
    path.join(reportsDir, 'phase1_1_false_positive_report.json'),
    JSON.stringify(report, null, 2)
  );
  fs.writeFileSync(
    path.join(reportsDir, 'phase1_1_false_positive_report.md'),
    renderMarkdown(report)
  );

  console.log('\nFALSE_POSITIVE_SUMMARY:', JSON.stringify(report.summary, null, 2));
}

function renderMarkdown(report) {
  const m = report.modelInformation;
  const s = report.summary;
  const lines = [
    '# Phase 1.1 — Step 1: False-Positive Testing of Schema Grounding',
    '',
    '## Model & Schema Inspected',
    `- **Live Model Identity:** \`${m.activeConnection}\` (\`${m.connectedDataSource}\`)`,
    `- **Readiness Status:** \`${m.readinessStatus}\``,
    `- **Timestamp (UTC):** \`${report.timestamp}\``,
    `- **User Tables:** ${m.userTables.map((t) => `\`${t.name}\` (${t.columnCount} columns)`).join(', ')}`,
    `- **Explicit Measures:** ${m.measuresCount}`,
    `- **Documented Synonyms/Glossary in Live Model:** ${m.hasDocumentedSynonymsInLiveModel ? 'Yes' : 'None (tested via deterministic unit tests)'}`,
    '',
    '## Summary',
    `- **Total Live Supported Cases Tested:** ${s.totalLiveCases}`,
    `- **Passed (Allowed & Executed Live):** ${s.passed}`,
    `- **False Positives (Incorrectly Blocked):** ${s.falsePositives}`,
    `- **DAX Errors:** ${s.daxErrors}`,
    `- **HTTP/Other Errors:** ${s.errors}`,
    `- **Inconclusive:** ${s.inconclusive}`,
    `- **Unit Synonym Tests:** ${s.unitSynonymTestsPassed}/${s.unitSynonymTestsTotal} PASS`,
    '',
    '## Unit Synonym & Glossary Tests',
    '',
    '| ID | Description | Status |',
    '|---|---|---|'
  ];

  for (const u of report.unitSynonymTests) {
    lines.push(`| ${u.id} | ${u.description} | **${u.status}** |`);
  }

  lines.push('');
  lines.push('## Live False-Positive Test Results');
  lines.push('');
  lines.push('| ID | Category | Question | Guardrail | Outcome | Rows | Sample Result |');
  lines.push('|---|---|---|---|---|---:|---|');
  for (const r of report.liveResults) {
    const sample = JSON.stringify(r.sampleRows).replace(/\|/g, '\\|');
    lines.push(
      `| ${r.id} | ${r.category} | ${r.question.replace(/\|/g, '\\|')} | ${r.guardrailStatus} | **${r.outcome}** | ${r.rowCount} | \`${sample}\` |`
    );
  }

  lines.push('');
  lines.push('## Generated DAX & Execution Notes');
  lines.push('');
  for (const r of report.liveResults) {
    lines.push(`### ${r.id} (${r.outcome})`);
    lines.push(`- **Question:** ${r.question}`);
    lines.push(`- **Relevant Schema:** ${r.relevantSchema.join(', ')}`);
    lines.push(`- **Notes:** ${r.notes}`);
    if (r.dax) {
      lines.push('```dax');
      lines.push(r.dax);
      lines.push('```');
    }
    lines.push('');
  }

  return lines.join('\n');
}

main().catch((err) => {
  console.error('FP_TEST_ERROR:', err);
  process.exit(1);
});
