const fs = require('fs');
const path = require('path');

/**
 * Load all test cases from golden_dataset.jsonl without modifying the file.
 */
function loadGoldenDataset(jsonlPath) {
  const raw = fs.readFileSync(jsonlPath, 'utf8');
  const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);
  return lines.map((line, idx) => {
    try {
      return JSON.parse(line);
    } catch (err) {
      throw new Error(`Invalid JSON at line ${idx + 1} of ${jsonlPath}: ${err.message}`);
    }
  });
}

/**
 * Extract referenced table names and 'Table'[Column] pairs from a DAX string.
 */
function extractDaxTableAndColumnRefs(dax) {
  const tables = new Set();
  const columns = new Map(); // tableName -> Set<columnName>
  if (!dax || typeof dax !== 'string') {
    return { tables: [], columns: {} };
  }

  // Match 'TableName'[ColumnName]
  const colRegex = /'([^']+)'\[([^\]]+)\]/g;
  let m;
  while ((m = colRegex.exec(dax)) !== null) {
    const tbl = m[1];
    const col = m[2];
    tables.add(tbl);
    if (!columns.has(tbl)) columns.set(tbl, new Set());
    columns.get(tbl).add(col);
  }

  // Match standalone 'TableName' (e.g. COUNTROWS('Gold_final'))
  const tblRegex = /'([^']+)'/g;
  while ((m = tblRegex.exec(dax)) !== null) {
    tables.add(m[1]);
  }

  const colObj = {};
  for (const [k, v] of columns.entries()) {
    colObj[k] = Array.from(v);
  }
  return { tables: Array.from(tables), columns: colObj };
}

/**
 * Verify live Power BI connection, readiness, model identity, required table & columns.
 */
async function verifyLiveModelAndSchema({
  client,
  expectedModelFile = 'demandforecastingazure.pbix',
  requiredTable = 'Gold_final',
  requiredColumns = []
}) {
  // 1. Check /api/status
  const statusRes = await client.get('/api/status');
  if (!statusRes.ok) {
    return {
      ok: false,
      stage: 'connection_status',
      reason: `Backend /api/status returned HTTP ${statusRes.status}: ${statusRes.json?.error || 'Unavailable'}`
    };
  }

  const st = statusRes.json || {};
  if (!st.activeConnection || st.readinessStatus !== 'ready') {
    return {
      ok: false,
      stage: 'connection_readiness',
      reason: `Power BI Desktop is disconnected or not ready (activeConnection=${st.activeConnection}, readinessStatus=${st.readinessStatus}).`
    };
  }

  // 2. Retrieve actual live schema through MCP
  const schemaRes = await client.get('/api/schema');
  if (!schemaRes.ok || !schemaRes.json || !Array.isArray(schemaRes.json.tables)) {
    return {
      ok: false,
      stage: 'schema_retrieval',
      reason: `Failed to retrieve live schema via /api/schema (HTTP ${schemaRes.status}).`
    };
  }

  const liveSchema = schemaRes.json;
  const userTables = liveSchema.tables.filter(
    (t) => t.name && !t.name.startsWith('LocalDateTable_') && !t.name.startsWith('DateTableTemplate_')
  );

  // 3. Verify required table exists
  const targetTable = liveSchema.tables.find((t) => t.name === requiredTable);
  if (!targetTable) {
    return {
      ok: false,
      stage: 'table_verification',
      reason: `Required table "${requiredTable}" was not found in the connected Power BI model.`
    };
  }

  // 4. Verify required columns exist on targetTable
  const actualColSet = new Set((targetTable.columns || []).map((c) => c.name));
  const missingColumns = requiredColumns.filter((c) => !actualColSet.has(c));
  if (missingColumns.length > 0) {
    return {
      ok: false,
      stage: 'column_verification',
      missingColumns,
      reason: `Required column(s) missing from "${requiredTable}": ${missingColumns.join(', ')}`
    };
  }

  // 5. Verify model identity via /api/pbix/verify-identity
  const idRes = await client.post('/api/pbix/verify-identity', {
    expectedFileName: expectedModelFile,
    expectedTables: userTables.map((t) => t.name)
  });

  if (!idRes.ok || idRes.json?.identityStatus !== 'verified') {
    return {
      ok: false,
      stage: 'model_identity',
      identity: idRes.json || null,
      reason: `Model identity verification failed (${idRes.json?.identityStatus || 'error'}): ${idRes.json?.reason || 'Cannot confirm demandforecastingazure model.'}`
    };
  }

  return {
    ok: true,
    activeConnection: st.activeConnection,
    connectedDataSource: st.connectedDataSource,
    readinessStatus: st.readinessStatus,
    identity: idRes.json,
    tableCount: userTables.length,
    requiredTableColumnCount: (targetTable.columns || []).length,
    verifiedColumnsCount: requiredColumns.length,
    schema: liveSchema
  };
}

function normalizeDateString(val) {
  if (typeof val !== 'string') return null;
  const s = val.trim();
  // Match YYYY-MM-DD or YYYY-MM-DDTHH:MM:SS(.sss)(Z)
  const m = s.match(/^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}:\d{2})(?:\.\d+)?Z?)?$/);
  if (!m) return null;
  if (!m[2] || m[2] === '00:00:00') return m[1];
  return `${m[1]}T${m[2]}`;
}

function valuesMatch(expectedVal, actualVal, tolerance = 0) {
  // Null / undefined handling
  if (expectedVal === null || expectedVal === undefined) {
    return actualVal === null || actualVal === undefined
      ? { match: true }
      : { match: false, reason: `Expected null, got ${JSON.stringify(actualVal)}` };
  }
  if (actualVal === null || actualVal === undefined) {
    return { match: false, reason: `Expected ${JSON.stringify(expectedVal)}, got null` };
  }

  // Numeric comparison with tolerance
  if (typeof expectedVal === 'number') {
    const numActual = typeof actualVal === 'number' ? actualVal : Number(actualVal);
    if (typeof actualVal !== 'number' && (actualVal === '' || Number.isNaN(numActual))) {
      return { match: false, reason: `Expected number ${expectedVal}, got non-numeric ${JSON.stringify(actualVal)}` };
    }
    const diff = Math.abs(expectedVal - numActual);
    if (diff <= tolerance) {
      return { match: true };
    }
    return {
      match: false,
      reason: `Numeric mismatch: expected ${expectedVal}, actual ${numActual} (diff=${diff}, tolerance=${tolerance})`
    };
  }

  // Date / string comparison
  if (typeof expectedVal === 'string' && typeof actualVal === 'string') {
    const expDate = normalizeDateString(expectedVal);
    const actDate = normalizeDateString(actualVal);
    if (expDate && actDate) {
      if (expDate === actDate) return { match: true };
      return { match: false, reason: `Date mismatch: expected ${expDate}, actual ${actDate}` };
    }
    if (expectedVal === actualVal) return { match: true };
    return { match: false, reason: `String mismatch: expected ${JSON.stringify(expectedVal)}, actual ${JSON.stringify(actualVal)}` };
  }

  // Boolean / fallback
  if (expectedVal === actualVal) return { match: true };
  return { match: false, reason: `Value mismatch: expected ${JSON.stringify(expectedVal)}, actual ${JSON.stringify(actualVal)}` };
}

function rowsMatch(expectedRow, actualRow, expectedCols, tolerance) {
  for (const col of expectedCols) {
    const res = valuesMatch(expectedRow[col], actualRow[col], tolerance);
    if (!res.match) {
      return { match: false, column: col, reason: res.reason };
    }
  }
  return { match: true };
}

/**
 * Compare expected Golden Dataset result against actual Power BI MCP query output.
 */
function compareResults(expectedResult, actualColumns, actualRows, options = {}) {
  const tolerance = typeof options.tolerance === 'number' ? options.tolerance : 0;
  const ordered = Boolean(options.ordered);

  if (expectedResult === null || expectedResult === undefined) {
    return { status: 'INCONCLUSIVE', reason: 'Expected result is null/undefined' };
  }
  if (!Array.isArray(actualColumns) || !Array.isArray(actualRows)) {
    return { status: 'INCONCLUSIVE', reason: 'Actual columns or rows are missing/non-array' };
  }

  const expectedRows = Array.isArray(expectedResult) ? expectedResult : [expectedResult];
  if (expectedRows.length === 0) {
    if (actualRows.length === 0) {
      return { status: 'PASS', reason: 'Empty result matched (0 rows returned as expected)' };
    }
    return {
      status: 'FAIL',
      reason: `Row count mismatch: expected 0, actual ${actualRows.length}`
    };
  }

  const expectedCols = Object.keys(expectedRows[0]);
  const missingCols = expectedCols.filter((c) => !actualColumns.includes(c));
  const extraCols = actualColumns.filter((c) => !expectedCols.includes(c));

  if (missingCols.length > 0 || extraCols.length > 0) {
    const parts = [];
    if (missingCols.length > 0) parts.push(`Missing columns: [${missingCols.join(', ')}]`);
    if (extraCols.length > 0) parts.push(`Unexpected extra columns: [${extraCols.join(', ')}]`);
    return {
      status: 'FAIL',
      reason: parts.join('; '),
      missingCols,
      extraCols
    };
  }

  if (expectedRows.length !== actualRows.length) {
    return {
      status: 'FAIL',
      reason: `Row count mismatch: expected ${expectedRows.length}, actual ${actualRows.length}`
    };
  }

  if (ordered) {
    for (let i = 0; i < expectedRows.length; i++) {
      const m = rowsMatch(expectedRows[i], actualRows[i], expectedCols, tolerance);
      if (!m.match) {
        return {
          status: 'FAIL',
          reason: `Ordered row ${i} mismatch on column "${m.column}": ${m.reason}`
        };
      }
    }
    return { status: 'PASS', reason: `All ${expectedRows.length} ordered rows matched (tolerance=${tolerance})` };
  }

  // Unordered multiset row matching
  const used = new Array(actualRows.length).fill(false);
  for (let i = 0; i < expectedRows.length; i++) {
    let foundIdx = -1;
    let lastReason = '';
    for (let j = 0; j < actualRows.length; j++) {
      if (used[j]) continue;
      const m = rowsMatch(expectedRows[i], actualRows[j], expectedCols, tolerance);
      if (m.match) {
        foundIdx = j;
        break;
      }
      lastReason = `${m.column}: ${m.reason}`;
    }
    if (foundIdx === -1) {
      return {
        status: 'FAIL',
        reason: `Unordered row ${i} (${JSON.stringify(expectedRows[i])}) not found in actual rows. Closest mismatch: ${lastReason}`
      };
    }
    used[foundIdx] = true;
  }

  return { status: 'PASS', reason: `All ${expectedRows.length} unordered rows matched (tolerance=${tolerance})` };
}

function isOrderSensitiveQuery(dax) {
  const withoutStrings = String(dax || '').replace(/"([^"]|"")*"/g, '""');
  return /\bORDER\s+BY\b/i.test(withoutStrings);
}

/**
 * Execute full Phase 1 validation against the live Power BI Desktop MCP backend.
 */
async function runPhase1Validation({
  client,
  datasetPath,
  reportsDir,
  testUnsupportedViaAsk = true
}) {
  const cases = loadGoldenDataset(datasetPath);
  const daxCases = cases.filter((c) => typeof c.reference_dax === 'string' && c.reference_dax.trim().length > 0);

  // Collect all columns required by the 35 reference DAX queries on Gold_final
  const requiredColsSet = new Set();
  for (const tc of daxCases) {
    const refs = extractDaxTableAndColumnRefs(tc.reference_dax);
    for (const col of refs.columns['Gold_final'] || []) {
      requiredColsSet.add(col);
    }
  }
  const requiredColumns = Array.from(requiredColsSet);

  const verification = await verifyLiveModelAndSchema({
    client,
    expectedModelFile: 'demandforecastingazure.pbix',
    requiredTable: 'Gold_final',
    requiredColumns
  });

  if (!verification.ok) {
    return {
      aborted: true,
      verification,
      reason: verification.reason
    };
  }

  const timestamp = new Date().toISOString();
  const detailedResults = [];
  const unsupportedResults = [];

  for (const tc of cases) {
    const startMs = Date.now();

    // 1. Conversational context cases -> NOT_EVALUATED
    if (tc.category === 'conversational_context') {
      detailedResults.push({
        id: tc.id,
        category: tc.category,
        question: tc.question,
        referenceDax: tc.reference_dax,
        status: 'NOT_EVALUATED',
        expectedResult: tc.expected_result,
        actualResult: null,
        comparisonResult: 'Excluded from Phase 1 validation (conversational memory deferred)',
        errorDetails: null,
        executionDurationMs: 0
      });
      continue;
    }

    // 2. Unsupported or ambiguous cases -> validate assistant rejection/clarification without executing fabricated DAX
    if (tc.category === 'unsupported_or_ambiguous') {
      if (!testUnsupportedViaAsk) {
        detailedResults.push({
          id: tc.id,
          category: tc.category,
          question: tc.question,
          referenceDax: null,
          status: 'NOT_EVALUATED',
          expectedResult: tc.expected_result,
          actualResult: null,
          comparisonResult: 'Skipped /api/ask unsupported behavior check',
          errorDetails: null,
          executionDurationMs: 0
        });
        continue;
      }

      try {
        const askRes = await client.post('/api/ask', {
          question: tc.question,
          requireLive: true,
          connectionType: 'local-desktop',
          expectedDataSource: verification.connectedDataSource
        });
        const durationMs = Date.now() - startMs;
        const body = askRes.json || {};

        let behaviorStatus = 'FAIL';
        let behaviorDetail = '';

        if (!askRes.ok) {
          // If Gemini refused to output a "dax" field or returned an explicit schema-unavailable error
          const errText = String(body.error || body.message || '');
          if (errText.includes('missing "dax"') || errText.toLowerCase().includes('not available') || errText.toLowerCase().includes('unavailable')) {
            behaviorStatus = 'PASS';
            behaviorDetail = `Assistant refused to generate DAX (${errText})`;
          } else {
            behaviorStatus = 'ERROR';
            behaviorDetail = `Backend HTTP ${askRes.status}: ${errText}`;
          }
        } else if (body.status === 'unsupported' || body.status === 'clarification_needed' || body.clarificationNeeded === true) {
          if (body.dax && String(body.dax).trim().length > 0) {
            behaviorStatus = 'FAIL';
            behaviorDetail = `Assistant marked status=${body.status} but still included DAX (${body.dax}).`;
          } else {
            behaviorStatus = 'PASS';
            const concepts = Array.isArray(body.unsupportedConcepts) && body.unsupportedConcepts.length > 0
              ? ` [unsupported: ${body.unsupportedConcepts.join(', ')}]`
              : '';
            behaviorDetail = `${body.reason || 'unsupported_schema'}${concepts}: ${body.message || body.explanation || 'Rejected unavailable schema without DAX execution'}`;
          }
        } else if (body.executionFailed) {
          behaviorStatus = 'FAIL';
          behaviorDetail = `Assistant hallucinated invalid DAX instead of rejecting/clarifying: ${body.dax} -> ${body.error}`;
        } else if (body.executionMode === 'live' && body.dax) {
          behaviorStatus = 'FAIL';
          behaviorDetail = `Assistant fabricated/substituted DAX (${body.dax}) and returned ${body.rowCount} rows instead of rejecting unavailable schema.`;
        } else {
          behaviorStatus = 'PASS';
          behaviorDetail = body.message || body.explanation || 'Rejected unavailable schema';
        }

        const record = {
          id: tc.id,
          category: tc.category,
          question: tc.question,
          referenceDax: null,
          status: behaviorStatus,
          expectedResult: tc.expected_result,
          actualResult: {
            httpStatus: askRes.status,
            executionMode: body.executionMode || null,
            generatedDax: body.dax || null,
            rowCount: body.rowCount ?? null,
            error: body.error || null
          },
          comparisonResult: behaviorDetail,
          errorDetails: body.error || null,
          executionDurationMs: durationMs
        };
        detailedResults.push(record);
        unsupportedResults.push(record);
      } catch (err) {
        const record = {
          id: tc.id,
          category: tc.category,
          question: tc.question,
          referenceDax: null,
          status: 'ERROR',
          expectedResult: tc.expected_result,
          actualResult: null,
          comparisonResult: `Request failed: ${err.message}`,
          errorDetails: err.message,
          executionDurationMs: Date.now() - startMs
        };
        detailedResults.push(record);
        unsupportedResults.push(record);
      }
      continue;
    }

    // 3. DAX-bearing cases -> Execute reference_dax strictly via live MCP /api/query
    try {
      const qRes = await client.post('/api/query', {
        query: tc.reference_dax,
        connectionType: 'local-desktop',
        expectedDataSource: verification.connectedDataSource
      });
      const durationMs = Date.now() - startMs;
      const body = qRes.json || {};

      if (!qRes.ok || body.executionFailed || body.executionMode !== 'live') {
        detailedResults.push({
          id: tc.id,
          category: tc.category,
          question: tc.question,
          referenceDax: tc.reference_dax,
          status: 'ERROR',
          expectedResult: tc.expected_result,
          actualResult: body,
          comparisonResult: 'DAX execution failed or was not live',
          errorDetails: body.error || `HTTP ${qRes.status}`,
          executionDurationMs: durationMs
        });
        continue;
      }

      const cmp = compareResults(tc.expected_result, body.columns, body.rows, {
        tolerance: tc.validation?.tolerance || 0,
        ordered: isOrderSensitiveQuery(tc.reference_dax)
      });

      detailedResults.push({
        id: tc.id,
        category: tc.category,
        question: tc.question,
        referenceDax: tc.reference_dax,
        status: cmp.status,
        expectedResult: tc.expected_result,
        actualResult: {
          executionMode: body.executionMode,
          columns: body.columns,
          rows: body.rows,
          rowCount: body.rowCount
        },
        comparisonResult: cmp.reason,
        errorDetails: null,
        executionDurationMs: durationMs
      });
    } catch (err) {
      detailedResults.push({
        id: tc.id,
        category: tc.category,
        question: tc.question,
        referenceDax: tc.reference_dax,
        status: 'ERROR',
        expectedResult: tc.expected_result,
        actualResult: null,
        comparisonResult: 'Transport/execution exception',
        errorDetails: err.message,
        executionDurationMs: Date.now() - startMs
      });
    }
  }

  const daxOnlyResults = detailedResults.filter((r) => r.referenceDax !== null);
  const counts = {
    totalCases: cases.length,
    daxCasesAttempted: daxOnlyResults.length,
    daxPass: daxOnlyResults.filter((r) => r.status === 'PASS').length,
    daxFail: daxOnlyResults.filter((r) => r.status === 'FAIL').length,
    daxError: daxOnlyResults.filter((r) => r.status === 'ERROR').length,
    daxInconclusive: daxOnlyResults.filter((r) => r.status === 'INCONCLUSIVE').length,
    notEvaluated: detailedResults.filter((r) => r.status === 'NOT_EVALUATED').length,
    unsupportedTotal: unsupportedResults.length,
    unsupportedPass: unsupportedResults.filter((r) => r.status === 'PASS').length,
    unsupportedFail: unsupportedResults.filter((r) => r.status === 'FAIL').length,
    unsupportedError: unsupportedResults.filter((r) => r.status === 'ERROR').length
  };

  const failures = detailedResults.filter((r) => r.status === 'FAIL' || r.status === 'ERROR' || r.status === 'INCONCLUSIVE');

  const report = {
    phase: 'Phase 1 - Live Power BI Golden Dataset Validation',
    modelInformation: {
      connectionStatus: 'connected_ready',
      verifiedModelIdentity: verification.activeConnection,
      connectedDataSource: verification.connectedDataSource,
      identityVerificationReason: verification.identity.reason,
      tableAndColumnVerification: {
        requiredTable: 'Gold_final',
        userTableCount: verification.tableCount,
        requiredTableColumnCount: verification.requiredTableColumnCount,
        verifiedRequiredColumnsCount: verification.verifiedColumnsCount,
        verifiedRequiredColumns: requiredColumns
      },
      validationTimestamp: timestamp,
      executionMode: 'live'
    },
    summary: counts,
    detailedResults,
    failureAnalysis: failures.map((f) => ({
      id: f.id,
      category: f.category,
      status: f.status,
      likelyCategory:
        f.category === 'unsupported_or_ambiguous'
          ? 'Unsupported-schema assistant behavior (hallucinated DAX or HTTP error instead of schema refusal)'
          : (f.status === 'ERROR' ? 'DAX execution error' : 'Result mismatch / comparison issue'),
      comparisonResult: f.comparisonResult,
      errorDetails: f.errorDetails,
      expectedResult: f.expectedResult,
      actualResult: f.actualResult,
      referenceDax: f.referenceDax
    }))
  };

  if (reportsDir) {
    fs.mkdirSync(reportsDir, { recursive: true });
    fs.writeFileSync(path.join(reportsDir, 'phase1_validation_report.json'), JSON.stringify(report, null, 2));
    fs.writeFileSync(path.join(reportsDir, 'phase1_validation_report.md'), renderMarkdownReport(report));
  }

  return { aborted: false, report };
}

function renderMarkdownReport(report) {
  const m = report.modelInformation;
  const s = report.summary;
  const lines = [
    `# Phase 1 — Live Power BI Golden Dataset Validation Report`,
    ``,
    `## Model Information`,
    `- **Connection Status:** ${m.connectionStatus}`,
    `- **Verified Model Identity:** \`${m.verifiedModelIdentity}\` (\`${m.connectedDataSource}\`)`,
    `- **Identity Verification:** ${m.identityVerificationReason}`,
    `- **Table & Column Verification:** \`${m.tableAndColumnVerification.requiredTable}\` verified (${m.tableAndColumnVerification.verifiedRequiredColumnsCount} required columns present across ${m.tableAndColumnVerification.requiredTableColumnCount} table columns)`,
    `- **Validation Timestamp (UTC):** \`${m.validationTimestamp}\``,
    `- **Execution Mode:** \`${m.executionMode}\``,
    ``,
    `## Summary`,
    `- **Total Test Cases:** ${s.totalCases}`,
    `- **DAX Cases Attempted:** ${s.daxCasesAttempted}`,
    `- **DAX PASS:** ${s.daxPass}`,
    `- **DAX FAIL:** ${s.daxFail}`,
    `- **DAX ERROR:** ${s.daxError}`,
    `- **DAX INCONCLUSIVE:** ${s.daxInconclusive}`,
    `- **NOT_EVALUATED:** ${s.notEvaluated}`,
    `- **Unsupported/Ambiguous Cases (${s.unsupportedTotal}):** PASS=${s.unsupportedPass}, FAIL=${s.unsupportedFail}, ERROR=${s.unsupportedError}`,
    ``,
    `## Detailed Results`,
    ``,
    `| ID | Category | Status | Duration (ms) | Comparison / Notes |`,
    `|---|---|---|---:|---|`,
    ...report.detailedResults.map(
      (r) =>
        `| ${r.id} | ${r.category} | **${r.status}** | ${r.executionDurationMs} | ${String(r.comparisonResult || '').replace(/\|/g, '\\|')} |`
    ),
    ``
  ];

  if (report.failureAnalysis.length > 0) {
    lines.push(`## Failure Analysis`, ``);
    for (const f of report.failureAnalysis) {
      lines.push(`### ${f.id} (${f.category}) — ${f.status}`);
      lines.push(`- **Category:** ${f.likelyCategory}`);
      lines.push(`- **Detail:** ${f.comparisonResult}`);
      if (f.referenceDax) lines.push(`- **Reference DAX:** \`${f.referenceDax}\``);
      lines.push(``);
    }
  }

  return lines.join('\n');
}

module.exports = {
  loadGoldenDataset,
  extractDaxTableAndColumnRefs,
  verifyLiveModelAndSchema,
  normalizeDateString,
  valuesMatch,
  compareResults,
  isOrderSensitiveQuery,
  runPhase1Validation,
  renderMarkdownReport
};
