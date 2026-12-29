const fs = require('fs');
const http = require('http');
const path = require('path');

function createClient(baseUrl = 'http://localhost:3001') {
  const url = new URL(baseUrl);
  function send(method, urlPath, body = null) {
    return new Promise((resolve, reject) => {
      const data = body ? JSON.stringify(body) : null;
      const headers = data
        ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) }
        : {};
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

async function runDax(client, query) {
  const r = await client.post('/api/query', { query });
  return r.json || { error: r.raw };
}

async function main() {
  const client = createClient(process.env.BRIDGE_URL || 'http://localhost:3001');
  const reportsDir = path.resolve(__dirname, '../reports');

  const statusRes = await client.get('/api/status');
  const status = statusRes.json;
  const schemaRes = await client.get('/api/schema');
  const appSchema = schemaRes.json;

  // Read-only INFO.* metadata queries
  const infoModel = await runDax(client, 'EVALUATE INFO.MODEL()');
  const infoTables = await runDax(client, 'EVALUATE INFO.TABLES()');
  const infoColumns = await runDax(client, 'EVALUATE INFO.COLUMNS()');
  const infoMeasures = await runDax(client, 'EVALUATE INFO.MEASURES()');
  const infoRels = await runDax(client, 'EVALUATE INFO.RELATIONSHIPS()');

  const tableById = new Map();
  for (const t of infoTables.rows || []) {
    tableById.set(t.ID, t);
  }
  const colById = new Map();
  for (const c of infoColumns.rows || []) {
    colById.set(c.ID, c);
  }

  // Table & Column inventory
  const tablesInventory = (infoTables.rows || []).map((t) => {
    const appTbl = (appSchema.tables || []).find((x) => x.name === t.Name);
    const cols = (infoColumns.rows || [])
      .filter((c) => c.TableID === t.ID && c.Type !== 3) // exclude RowNumber internal
      .map((c) => {
        const appCol = appTbl && (appTbl.columns || []).find((ac) => ac.name === c.ExplicitName || ac.name === c.InferredName);
        return {
          name: c.ExplicitName || c.InferredName,
          dataType: appCol ? appCol.dataType : String(c.ExplicitDataType),
          isHidden: Boolean(c.IsHidden),
          isKey: Boolean(c.IsKey),
          columnType: c.Type === 2 ? 'CalculatedColumn' : (c.Type === 1 ? 'DataColumn' : `Type_${c.Type}`),
          dataCategory: c.DataCategory || null
        };
      });
    return {
      id: t.ID,
      name: t.Name,
      isHidden: Boolean(t.IsHidden),
      isPrivate: Boolean(t.IsPrivate),
      isDateTable: String(t.DataCategory || '').toLowerCase() === 'time',
      dataCategory: t.DataCategory || null,
      isInternalAutoDate: t.Name.startsWith('LocalDateTable_') || t.Name.startsWith('DateTableTemplate_'),
      columnCount: cols.length,
      columns: cols
    };
  });

  // Measures inventory
  const measuresInventory = (infoMeasures.rows || []).map((m) => {
    const tbl = tableById.get(m.TableID);
    return {
      id: m.ID,
      name: m.Name,
      tableName: tbl ? tbl.Name : `TableID_${m.TableID}`,
      expression: (m.Expression || '').trim(),
      formatString: m.FormatString || null,
      description: m.Description || null,
      isHidden: Boolean(m.IsHidden)
    };
  });

  // Relationships inventory
  const cardLabel = (c) => (c === 1 ? 'One' : (c === 2 ? 'Many' : String(c)));
  const crossFilterLabel = (cf) => (cf === 1 ? 'Single' : (cf === 2 ? 'Both' : String(cf)));
  const secFilterLabel = (sf) => (sf === 1 ? 'OneDirection' : (sf === 2 ? 'BothDirections' : String(sf)));

  const relationshipsInventory = (infoRels.rows || []).map((r) => {
    const ft = tableById.get(r.FromTableID);
    const fc = colById.get(r.FromColumnID);
    const tt = tableById.get(r.ToTableID);
    const tc = colById.get(r.ToColumnID);
    return {
      name: r.Name,
      fromTable: ft ? ft.Name : String(r.FromTableID),
      fromColumn: fc ? (fc.ExplicitName || fc.InferredName) : String(r.FromColumnID),
      toTable: tt ? tt.Name : String(r.ToTableID),
      toColumn: tc ? (tc.ExplicitName || tc.InferredName) : String(r.ToColumnID),
      cardinality: `${cardLabel(r.FromCardinality)}-to-${cardLabel(r.ToCardinality)}`,
      isActive: Boolean(r.IsActive),
      crossFilterDirection: crossFilterLabel(r.CrossFilteringBehavior),
      securityFilteringBehavior: secFilterLabel(r.SecurityFilteringBehavior),
      isInternalDateRel: Boolean(tt && (tt.Name.startsWith('LocalDateTable_') || tt.Name.startsWith('DateTableTemplate_')))
    };
  });

  // Date readiness checks (read-only)
  const dateReadinessChecks = {};
  for (const [label, tblName, colName] of [
    ['Gold_final.date', 'Gold_final', 'date'],
    ['DateTable.Date', 'DateTable', 'Date'],
    ['Storage_Gold.date', 'Storage_Gold', 'date'],
    ['Storage_Actual_2024.date', 'Storage_Actual_2024', 'date']
  ]) {
    const q = `EVALUATE ROW("MinDate", MIN('${tblName}'[${colName}]), "MaxDate", MAX('${tblName}'[${colName}]), "DistinctDates", DISTINCTCOUNT('${tblName}'[${colName}]), "RowCount", COUNTROWS('${tblName}'))`;
    const res = await runDax(client, q);
    const row = (res.rows && res.rows[0]) || null;
    let calendarDaysSpan = null;
    let gapCount = null;
    if (row && row.MinDate && row.MaxDate) {
      const d1 = new Date(String(row.MinDate).slice(0, 10) + 'T00:00:00Z');
      const d2 = new Date(String(row.MaxDate).slice(0, 10) + 'T00:00:00Z');
      calendarDaysSpan = Math.round((d2 - d1) / 86400000) + 1;
      gapCount = calendarDaysSpan - Number(row.DistinctDates);
    }
    dateReadinessChecks[label] = { ...row, calendarDaysSpan, gapCount };
  }

  const userTables = tablesInventory.filter((t) => !t.isInternalAutoDate);
  const userRels = relationshipsInventory.filter((r) => !r.isInternalDateRel);
  const connectedUserTables = new Set();
  for (const r of userRels) {
    connectedUserTables.add(r.fromTable);
    connectedUserTables.add(r.toTable);
  }
  const disconnectedUserTables = userTables
    .map((t) => t.name)
    .filter((name) => !connectedUserTables.has(name));

  const report = {
    phase: 'Phase 3 - Step 1: Power BI Model Discovery and Capability Assessment',
    timestamp: new Date().toISOString(),
    connectionInformation: {
      activeConnection: status.activeConnection,
      connectedDataSource: status.connectedDataSource,
      readinessStatus: status.readinessStatus,
      executionMode: 'live',
      serverExecutable: status.serverExecutable,
      mcpToolsUsedByBackend: [
        'connection_operations',
        'table_operations',
        'column_operations',
        'measure_operations',
        'relationship_operations',
        'dax_query_operations'
      ]
    },
    modelMetadata: (infoModel.rows && infoModel.rows[0]) || null,
    summary: {
      totalTables: tablesInventory.length,
      userTables: userTables.length,
      internalAutoDateTables: tablesInventory.length - userTables.length,
      explicitMeasuresCount: measuresInventory.length,
      appSchemaMeasuresReturned: (appSchema.measures || []).length,
      totalRelationships: relationshipsInventory.length,
      userRelationships: userRels.length,
      internalDateRelationships: relationshipsInventory.length - userRels.length,
      disconnectedUserTablesCount: disconnectedUserTables.length
    },
    tablesInventory,
    measuresInventory,
    relationshipsInventory,
    dateIntelligenceReadiness: {
      dedicatedDateTable: userTables.find((t) => t.name === 'DateTable') || null,
      markedAsDateTable: userTables.some((t) => t.isDateTable),
      dateChecks: dateReadinessChecks
    },
    filterPropagationAnalysis: {
      userRelationships: userRels,
      disconnectedUserTables
    },
    applicationCapabilityAssessment: {
      retrievesExplicitMeasuresViaMcp: false,
      appSchemaMeasuresCount: (appSchema.measures || []).length,
      actualLiveMeasuresCount: measuresInventory.length,
      measureRetrievalGap: 'server.cjs fetchFullSchema() calls measure_operations with tableName="All Measures" then without tableName, returning 0 measures even though INFO.MEASURES() exposes 73 explicit measures.',
      includesMeasuresInGeminiPromptWhenPopulated: true,
      retrievesRelationships: true,
      includesRelationshipsInGeminiPrompt: true,
      daxValidatorRecognizesMeasuresWhenPopulated: true,
      understandsRelatedTables: 'Partial (fromTable/fromColumn/toTable/toColumn/isActive included in prompt, but cardinality and cross-filter direction are omitted).',
      supportsTimeIntelligenceRequirements: 'Partial (no date-table marking metadata retrieved; 0 measures currently reach schemaGrounding/Gemini due to measure_operations gap).'
    },
    phase3TestabilityMatrix: [
      {
        capability: 'Explicit Measures (DAX execution via reference DAX)',
        status: 'READY',
        evidence: `${measuresInventory.length} explicit measures verified via INFO.MEASURES() across model tables.`
      },
      {
        capability: 'Explicit Measures (via /api/schema & /api/ask)',
        status: 'NOT EXPOSED',
        evidence: 'server.cjs fetchFullSchema() currently returns 0 measures from measure_operations; must be fixed before testing /api/ask with explicit measures.'
      },
      {
        capability: 'Relationships & Cross-Table Filtering',
        status: 'LIMITED',
        evidence: `${userRels.length} user relationships exist (e.g. Storage_Gold -> DateTable, Storage_Gold -> RegionTable, Storage_Gold -> YearMonth), while ${disconnectedUserTables.length} user tables (including Gold_final) are disconnected.`
      },
      {
        capability: 'Date Intelligence & Time-Intelligence Functions',
        status: 'LIMITED',
        evidence: 'DateTable exists and connects to Storage_Gold[date], but DateTable is not marked as a Date Table (DataCategory=null) and Gold_final is not connected to DateTable.'
      }
    ]
  };

  fs.mkdirSync(reportsDir, { recursive: true });
  fs.writeFileSync(
    path.join(reportsDir, 'phase3_model_discovery_report.json'),
    JSON.stringify(report, null, 2)
  );
  fs.writeFileSync(
    path.join(reportsDir, 'phase3_model_discovery_report.md'),
    renderMarkdown(report)
  );

  console.log('PHASE_3_DISCOVERY_SUMMARY:', JSON.stringify(report.summary, null, 2));
}

function renderMarkdown(r) {
  const c = r.connectionInformation;
  const s = r.summary;
  const lines = [
    '# Phase 3 — Step 1: Power BI Model Discovery & Capability Assessment',
    '',
    '## A. Connection Information',
    `- **Connected Instance:** \`${c.activeConnection}\``,
    `- **Data Source:** \`${c.connectedDataSource}\``,
    `- **Readiness Status:** \`${c.readinessStatus}\``,
    `- **Execution Mode:** \`${c.executionMode}\``,
    `- **Timestamp (UTC):** \`${r.timestamp}\``,
    `- **MCP Tools Used by Backend:** ${c.mcpToolsUsedByBackend.map((t) => `\`${t}\``).join(', ')}`,
    '',
    '## B. Table and Column Inventory',
    `- **Total Tables:** ${s.totalTables} (${s.userTables} user tables + ${s.internalAutoDateTables} internal auto-date tables)`,
    '',
    '| Table Name | Columns | Hidden | Date Table | Type |',
    '|---|---:|---|---|---|'
  ];

  for (const t of r.tablesInventory.filter((x) => !x.isInternalAutoDate)) {
    lines.push(`| \`${t.name}\` | ${t.columnCount} | ${t.isHidden} | ${t.isDateTable} | User Table |`);
  }

  lines.push('');
  lines.push('## C. Measure Inventory');
  lines.push(`- **Actual Explicit Measures in Model (\`INFO.MEASURES()\`):** ${s.explicitMeasuresCount}`);
  lines.push(`- **Measures Returned by App \`/api/schema\`:** ${s.appSchemaMeasuresReturned}`);
  lines.push('');
  lines.push('| Measure | Table | Format | Hidden | Expression (Preview) |');
  lines.push('|---|---|---|---|---|');
  for (const m of r.measuresInventory.slice(0, 30)) {
    const expr = m.expression.replace(/\s+/g, ' ').slice(0, 80).replace(/\|/g, '\\|');
    lines.push(`| \`[${m.name}]\` | \`${m.tableName}\` | ${m.formatString || '-'} | ${m.isHidden} | \`${expr}\` |`);
  }
  if (r.measuresInventory.length > 30) {
    lines.push(`| ... | *(${r.measuresInventory.length - 30} more measures in JSON)* | | | |`);
  }

  lines.push('');
  lines.push('## D. Relationship Inventory (User Relationships)');
  lines.push(`- **Total Relationships:** ${s.totalRelationships} (${s.userRelationships} user + ${s.internalDateRelationships} internal auto-date)`);
  lines.push('');
  lines.push('| From | To | Cardinality | Active | Cross-Filter |');
  lines.push('|---|---|---|---|---|');
  for (const rel of r.filterPropagationAnalysis.userRelationships) {
    lines.push(`| \`${rel.fromTable}[${rel.fromColumn}]\` | \`${rel.toTable}[${rel.toColumn}]\` | ${rel.cardinality} | ${rel.isActive} | ${rel.crossFilterDirection} |`);
  }

  lines.push('');
  lines.push('## E. Date Intelligence Readiness');
  lines.push(`- **Dedicated \`DateTable\` Present:** ${r.dateIntelligenceReadiness.dedicatedDateTable ? 'Yes' : 'No'}`);
  lines.push(`- **Marked as Date Table (\`DataCategory=Time\`):** ${r.dateIntelligenceReadiness.markedAsDateTable ? 'Yes' : 'No'}`);
  lines.push('');
  lines.push('| Column | MinDate | MaxDate | DistinctDates | CalendarSpan | Gaps | Rows |');
  lines.push('|---|---|---|---:|---:|---:|---:|');
  for (const [k, v] of Object.entries(r.dateIntelligenceReadiness.dateChecks)) {
    lines.push(`| \`${k}\` | ${String(v.MinDate || '').slice(0, 10)} | ${String(v.MaxDate || '').slice(0, 10)} | ${v.DistinctDates} | ${v.calendarDaysSpan} | ${v.gapCount} | ${v.RowCount} |`);
  }

  lines.push('');
  lines.push('## F. Filter Propagation Analysis');
  lines.push(`- **Disconnected User Tables (${r.filterPropagationAnalysis.disconnectedUserTables.length}):** ${r.filterPropagationAnalysis.disconnectedUserTables.map((t) => `\`${t}\``).join(', ')}`);

  lines.push('');
  lines.push('## G. Application Capability Assessment');
  const a = r.applicationCapabilityAssessment;
  lines.push(`- **Retrieves Explicit Measures via MCP:** ${a.retrievesExplicitMeasuresViaMcp} (${a.measureRetrievalGap})`);
  lines.push(`- **Retrieves Relationships:** ${a.retrievesRelationships}`);
  lines.push(`- **Includes Relationships in Gemini Prompt:** ${a.includesRelationshipsInGeminiPrompt}`);
  lines.push(`- **Related Tables Understanding:** ${a.understandsRelatedTables}`);
  lines.push(`- **Time-Intelligence Readiness:** ${a.supportsTimeIntelligenceRequirements}`);

  lines.push('');
  lines.push('## H. Phase 3 Testability Matrix');
  lines.push('');
  lines.push('| Capability | Status | Evidence |');
  lines.push('|---|---|---|');
  for (const item of r.phase3TestabilityMatrix) {
    lines.push(`| ${item.capability} | **${item.status}** | ${item.evidence} |`);
  }

  lines.push('');
  lines.push('## I. Recommended Next Steps');
  lines.push('1. Fix `fetchFullSchema()` in `server.cjs` to retrieve all 73 explicit measures (e.g., via per-table `measure_operations` or `INFO.MEASURES()` fallback).');
  lines.push('2. Include relationship cardinality and cross-filter direction in `generateDaxWithGPT()` prompt.');
  lines.push('3. Design Phase 3 Golden Dataset cases around the actual connected tables (`Storage_Gold` <-> `DateTable`, `RegionTable`, `YearMonth`) and the 73 verified explicit measures.');

  return lines.join('\n') + '\n';
}

main().catch((err) => {
  console.error('PHASE_3_DISCOVERY_ERROR:', err);
  process.exit(1);
});
