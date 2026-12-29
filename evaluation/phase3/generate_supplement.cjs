const fs = require('fs');
const path = require('path');

function main() {
  const reportsDir = path.resolve(__dirname, '../reports');
  const baseReport = JSON.parse(
    fs.readFileSync(path.join(reportsDir, 'phase3_model_discovery_report.json'), 'utf8')
  );

  const measures = baseReport.measuresInventory || [];
  const userRels = (baseReport.filterPropagationAnalysis && baseReport.filterPropagationAnalysis.userRelationships) || [];
  const disconnectedTables = (baseReport.filterPropagationAnalysis && baseReport.filterPropagationAnalysis.disconnectedUserTables) || [];
  const dateInfo = baseReport.dateIntelligenceReadiness || {};

  // Independent count by home table
  const measureCountsByTable = {};
  for (const m of measures) {
    measureCountsByTable[m.tableName] = (measureCountsByTable[m.tableName] || 0) + 1;
  }

  const supplement = {
    phase: 'Phase 3 - Step 1 Supplementary Evidence Audit',
    timestamp: new Date().toISOString(),
    sourceDiscoveryTimestamp: baseReport.timestamp,
    connectionInformation: baseReport.connectionInformation,
    completeMeasureInventory: {
      totalCount: measures.length,
      independentCountByHomeTable: measureCountsByTable,
      retrievalMethod: 'EVALUATE INFO.MEASURES() + EVALUATE INFO.TABLES() via live MCP dax_query_operations',
      measures: measures.map((m, idx) => ({
        index: idx + 1,
        name: m.name,
        homeTable: m.tableName,
        expression: m.expression,
        formatString: m.formatString,
        description: m.description,
        isHidden: m.isHidden
      }))
    },
    completeRelationshipInventory: {
      userRelationshipsCount: userRels.length,
      userRelationships: userRels,
      disconnectedUserTablesCount: disconnectedTables.length,
      disconnectedUserTables: disconnectedTables
    },
    applicationSchemaRetrievalDiagnosis: {
      measureOperationsToolSchema: {
        supportedOperations: ['Help', 'Create', 'Update', 'Delete', 'Get', 'List', 'Rename', 'Move', 'ExportTMDL'],
        listParameters: {
          operation: 'List (required)',
          tableName: 'optional string|null to filter by table',
          maxResults: 'optional integer|null (default 200)',
          connectionName: 'optional string|null'
        }
      },
      rootCauseOfZeroMeasuresInAppSchema: [
        'server.cjs fetchFullSchema() first calls measure_operations with { operation: "List", tableName: "All Measures" }.',
        'Because no table named "All Measures" exists in the model, powerbi-modeling-mcp.exe returns a JSON error envelope ({ "success": false, "errorMessage": "Failed to execute List operation: Table \'All Measures\' not found" }) with isError: true.',
        'server.cjs does not check measResult.isError or measPayload.success === false before calling JSON.parse() and extractMeasures(measPayload).',
        'JSON.parse() succeeds on the error JSON and extractMeasures() returns [], so no exception is thrown and the catch fallback { operation: "List" } (without tableName) never executes.'
      ],
      mcpListWithoutTableNameProbeResult: {
        testedCommand: 'measure_operations({ request: { operation: "List" } })',
        success: true,
        returnedCount: 73,
        returnedFieldsPerItem: ['name'],
        expressionsIncludedInList: false,
        note: 'List without tableName returns all 73 measure names only ({ name }); full expressions, homeTable, formatString, description, and isHidden require either measure_operations(Get) per measure or EVALUATE INFO.MEASURES().'
      },
      relationshipObjectSentToAppSchemaAndGemini: {
        appSchemaFieldsKept: ['fromTable', 'fromColumn', 'toTable', 'toColumn', 'isActive'],
        appSchemaFieldsOmitted: ['cardinality', 'crossFilterDirection', 'securityFilteringBehavior'],
        exactGeminiPromptFormat: "'${r.fromTable}'[${r.fromColumn}] -> '${r.toTable}'[${r.toColumn}]${r.isActive === false ? ' (inactive)' : ''}"
      }
    },
    dateTableVerification: {
      dedicatedDateTableName: 'DateTable',
      markedAsDateTable: dateInfo.markedAsDateTable,
      dateTableColumn: dateInfo.dedicatedDateTable ? dateInfo.dedicatedDateTable.columns : [],
      relationshipToStorageGold: userRels.find((r) => r.fromTable === 'Storage_Gold' && r.toTable === 'DateTable') || null,
      goldFinalDisconnectedFromDateTable: !userRels.some((r) => r.fromTable === 'Gold_final' && r.toTable === 'DateTable'),
      dateContinuityChecks: dateInfo.dateChecks,
      applicationRecognizesDateTableConstraints: false,
      applicationGapDetails: 'server.cjs fetchFullSchema() does not retrieve DataCategory ("Time") or mark which table is a marked Date Table, nor does it warn Gemini that Gold_final is disconnected from DateTable.'
    }
  };

  fs.writeFileSync(
    path.join(reportsDir, 'phase3_discovery_supplement.json'),
    JSON.stringify(supplement, null, 2)
  );
  fs.writeFileSync(
    path.join(reportsDir, 'phase3_discovery_supplement.md'),
    renderMarkdown(supplement)
  );

  console.log('SUPPLEMENT_GENERATED:', {
    measures: supplement.completeMeasureInventory.totalCount,
    userRelationships: supplement.completeRelationshipInventory.userRelationshipsCount,
    disconnectedUserTables: supplement.completeRelationshipInventory.disconnectedUserTablesCount
  });
}

function renderMarkdown(s) {
  const mInv = s.completeMeasureInventory;
  const rInv = s.completeRelationshipInventory;
  const diag = s.applicationSchemaRetrievalDiagnosis;
  const dt = s.dateTableVerification;

  const lines = [
    '# Phase 3 — Step 1 Supplementary Evidence Audit',
    '',
    `- **Connected Instance:** \`${s.connectionInformation.activeConnection}\` (\`${s.connectionInformation.connectedDataSource}\`)`,
    `- **Audit Timestamp (UTC):** \`${s.timestamp}\``,
    '',
    '## 1. Complete Measure Inventory (All 73 Explicit Measures)',
    `- **Total Explicit Measures:** ${mInv.totalCount}`,
    `- **Retrieval Method:** \`${mInv.retrievalMethod}\``,
    `- **Counts by Home Table:** ${Object.entries(mInv.independentCountByHomeTable).map(([k, v]) => `\`${k}\`: ${v}`).join(', ')}`,
    '',
    '| # | Measure Name | Home Table | Format | Hidden | Description | DAX Expression |',
    '|---:|---|---|---|---|---|---|'
  ];

  for (const m of mInv.measures) {
    const expr = (m.expression || '').replace(/\s+/g, ' ').replace(/\|/g, '\\|');
    const desc = m.description ? String(m.description).replace(/\|/g, '\\|') : 'null';
    lines.push(
      `| ${m.index} | \`[${m.name}]\` | \`${m.homeTable}\` | ${m.formatString || 'null'} | ${m.isHidden} | ${desc} | \`${expr}\` |`
    );
  }

  lines.push('');
  lines.push('## 2. Complete Relationship Inventory (4 User Relationships & 8 Disconnected Tables)');
  lines.push('');
  lines.push('| From Table & Column | To Table & Column | Cardinality | Active | Cross-Filter Direction | Security Filtering |');
  lines.push('|---|---|---|---|---|---|');
  for (const rel of rInv.userRelationships) {
    lines.push(
      `| \`${rel.fromTable}[${rel.fromColumn}]\` | \`${rel.toTable}[${rel.toColumn}]\` | ${rel.cardinality} | ${rel.isActive} | ${rel.crossFilterDirection} | ${rel.securityFilteringBehavior} |`
    );
  }
  lines.push('');
  lines.push(`**Disconnected User Tables (${rInv.disconnectedUserTablesCount}):** ${rInv.disconnectedUserTables.map((t) => `\`${t}\``).join(', ')}`);

  lines.push('');
  lines.push('## 3. Application Schema Retrieval Diagnosis');
  lines.push('### Why `fetchFullSchema()` Returns 0 Measures');
  for (const step of diag.rootCauseOfZeroMeasuresInAppSchema) {
    lines.push(`- ${step}`);
  }
  lines.push('');
  lines.push('### Live MCP `measure_operations` Probe (`{ operation: "List" }` without `tableName`)');
  lines.push(`- **Success:** ${diag.mcpListWithoutTableNameProbeResult.success}`);
  lines.push(`- **Returned Count:** ${diag.mcpListWithoutTableNameProbeResult.returnedCount}`);
  lines.push(`- **Fields Returned:** \`${JSON.stringify(diag.mcpListWithoutTableNameProbeResult.returnedFieldsPerItem)}\` (expressions NOT included in \`List\`; requires \`Get\` per measure or \`INFO.MEASURES()\`).`);
  lines.push('');
  lines.push('### Relationship Object Sent to Gemini');
  lines.push(`- **Included in \`schema.relationships\`:** \`${diag.relationshipObjectSentToAppSchemaAndGemini.appSchemaFieldsKept.join(', ')}\``);
  lines.push(`- **Omitted from \`schema.relationships\`:** \`${diag.relationshipObjectSentToAppSchemaAndGemini.appSchemaFieldsOmitted.join(', ')}\``);
  lines.push(`- **Exact Prompt Line Format:** \`${diag.relationshipObjectSentToAppSchemaAndGemini.exactGeminiPromptFormat}\``);

  lines.push('');
  lines.push('## 4. Date Table Verification');
  lines.push(`- **Dedicated Date Table:** \`${dt.dedicatedDateTableName}\` (Column: \`Date\`, DateTime)`);
  lines.push(`- **Marked as Date Table (\`DataCategory=Time\`):** ${dt.markedAsDateTable}`);
  lines.push(`- **Relationship to \`Storage_Gold\`:** \`Storage_Gold[Date] -> DateTable[Date]\` (Many-to-One, Active, Single)`);
  lines.push(`- **\`Gold_final\` Disconnected from \`DateTable\`:** ${dt.goldFinalDisconnectedFromDateTable}`);
  lines.push(`- **Application Recognizes Date-Table Constraints:** ${dt.applicationRecognizesDateTableConstraints} (${dt.applicationGapDetails})`);
  lines.push('');
  lines.push('| Table.Column | MinDate | MaxDate | DistinctDates | CalendarSpan | Gaps | Rows |');
  lines.push('|---|---|---|---:|---:|---:|---:|');
  for (const [k, v] of Object.entries(dt.dateContinuityChecks || {})) {
    lines.push(`| \`${k}\` | ${String(v.MinDate || '').slice(0, 10)} | ${String(v.MaxDate || '').slice(0, 10)} | ${v.DistinctDates} | ${v.calendarDaysSpan} | ${v.gapCount} | ${v.RowCount} |`);
  }

  return lines.join('\n') + '\n';
}

main();
