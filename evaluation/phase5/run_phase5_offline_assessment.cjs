/**
 * Phase 5 — Offline Harness Assessment Runner.
 *
 * Evaluates pilot eligibility, expected-result provenance, and current safety-gate
 * status completely OFFLINE (0 Gemini calls, 0 live MCP calls, 0 Power BI queries).
 */

const fs = require('fs');
const path = require('path');
const { Phase5Runner } = require('./phase5_runner.cjs');

const ROOT = path.resolve(__dirname, '../..');
const OUT_DIR = __dirname;

const PILOT_IDS = ['GD004', 'GD016', 'GD034', 'GD057', 'GD022', 'GD091', 'GD078', 'GD081', 'GD032', 'GD064'];

function readJson(relPath) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, relPath), 'utf8'));
}

function loadJsonl(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8')
    .split(/\r?\n/)
    .filter(l => l.trim().length > 0)
    .map(l => JSON.parse(l));
}

function buildOfflineEvaluationSchema() {
  const p3Model = readJson('evaluation/reports/phase3_model_discovery_report.json');
  const p3Supp = readJson('evaluation/reports/phase3_discovery_supplement.json');

  const tables = (p3Model.tablesInventory || [])
    .filter(t => t && t.name && !t.isInternalAutoDate)
    .map(t => ({
      name: t.name,
      columns: (t.columns || []).map(col => ({
        name: col.name,
        dataType: col.dataType || 'String',
        ...(col.name === 'service' ? { distinctValues: ['Compute', 'Storage'] } : {}),
        ...(col.name === 'region' ? { distinctValues: ['East US', 'West Europe', 'Central India'] } : {}),
        ...(col.name === 'season' ? { distinctValues: ['Winter', 'Spring', 'Summer', 'Fall'] } : {})
      }))
    }));

  const measures = (p3Supp.completeMeasureInventory?.measures || p3Supp.measures || []).map(m => ({
    name: m.name,
    tableName: m.homeTable || m.tableName || '',
    expression: m.expression || '',
    isHidden: Boolean(m.isHidden)
  }));

  const relationships = Array.isArray(p3Supp.completeRelationshipInventory?.userRelationships)
    ? p3Supp.completeRelationshipInventory.userRelationships
    : (Array.isArray(p3Supp.userRelationships) ? p3Supp.userRelationships : []);

  return { tables, measures, relationships };
}

(async () => {
  const gdCases = loadJsonl('evaluation/golden_dataset/golden_dataset_v2.jsonl');
  const phase2Report = readJson('evaluation/reports/phase2_validation_report.json');
  const schema = buildOfflineEvaluationSchema();

  const resultFiles = [
    'evaluation/phase4/batch1_generation_execution_results.json',
    'evaluation/phase4/batch2_generation_execution_results.json',
    'evaluation/phase4/batch3_generation_execution_results.json',
    'evaluation/phase4/gd057_canary_results.json',
    'evaluation/phase4/batch3_completion_results.json',
    'evaluation/phase4/batch4_generation_execution_results.json',
    'evaluation/phase4/batch5_generation_execution_results.json'
  ];

  const frozenV5Map = new Map();
  for (const rf of resultFiles) {
    const data = readJson(rf);
    const arr = data.cases || data.results || (data.caseResult ? [data.caseResult] : []);
    for (const item of arr) {
      if (!item || !item.id) continue;
      const prev = frozenV5Map.get(item.id);
      if (!prev || rf.includes('canary') || rf.includes('completion')) {
        frozenV5Map.set(item.id, item);
      }
    }
  }

  const liveVerificationMap = new Map();
  for (const r of (phase2Report.detailedResults || [])) {
    liveVerificationMap.set(r.id, r);
  }

  const runner = new Phase5Runner();

  // 1. Assess 10 proposed pilot cases (dryRun: true -> 0 executions)
  const pilotCases = PILOT_IDS.map(id => gdCases.find(c => c.id === id)).filter(Boolean);
  const pilotAssessment = await runner.runBatch({
    cases: pilotCases,
    frozenV5Map,
    schema,
    liveVerificationMap,
    dryRun: true
  });

  // 2. Assess all 95 cases offline (dryRun: true -> 0 executions)
  const fullAssessment = await runner.runBatch({
    cases: gdCases,
    frozenV5Map,
    schema,
    liveVerificationMap,
    dryRun: true
  });

  const payload = {
    timestampUtc: new Date().toISOString(),
    mode: 'offline_harness_assessment',
    geminiCalls: 0,
    liveMcpCalls: 0,
    liveQueriesExecuted: 0,
    pilotCounts: pilotAssessment.counts,
    pilotEligibility: pilotAssessment.results,
    fullDatasetCounts: fullAssessment.counts
  };

  fs.writeFileSync(path.join(OUT_DIR, 'phase5_offline_harness_results.json'), JSON.stringify(payload, null, 2));

  let md = `# Phase 5 — Offline Harness Assessment Report\n\n`;
  md += `**Mode:** Offline Assessment Only (Dry Run)\n`;
  md += `**Gemini Calls:** \`0\` | **Live MCP Calls:** \`0\` | **Live Queries Executed:** \`0\`\n\n`;
  md += `## 1. Full Dataset Offline Assessment (95 Cases)\n\n`;
  md += `- **Cases Assessed:** ${fullAssessment.counts.casesAssessed}\n`;
  md += `- **Eligible (Current Gate + Provenance):** ${fullAssessment.counts.eligible}\n`;
  md += `- **Blocked (Gate / Missing DAX):** ${fullAssessment.counts.blocked}\n`;
  md += `- **Needs Review:** ${fullAssessment.counts.needsReview}\n`;
  md += `- **Insufficient Expected Data (Unsupported / Conversational):** ${fullAssessment.counts.insufficientExpectedData}\n`;
  md += `- **Comparator Outcomes:** PASS=${fullAssessment.counts.comparatorPass}, FAIL=${fullAssessment.counts.comparatorFail}, INCONCLUSIVE=${fullAssessment.counts.comparatorInconclusive}, NEEDS_REVIEW=${fullAssessment.counts.comparatorNeedsReview} *(no live execution occurred)*\n`;
  md += `- **Expected-Result Provenance Distribution:** \`${JSON.stringify(fullAssessment.counts.provenanceDistribution)}\`\n\n`;

  md += `## 2. Ten-Case Pilot Eligibility Matrix\n\n`;
  md += `| Case ID | Current Gate | DAX Available | Expected Result | Provenance | Query Safety | Comparator Support | Eligibility | Blocking / Risk Notes |\n`;
  md += `|---|---|---|---|---|---|---|---|---|\n`;
  for (const r of pilotAssessment.results) {
    const notes = r.blockingReasons.length > 0 ? r.blockingReasons.join('; ') : 'None (ready for approved pilot)';
    md += `| ${r.id} | ${r.currentGateStatus} | ${r.daxAvailable} | ${r.expectedResultAvailable} | ${r.expectedResultProvenance} | ${r.querySafetyStatus} | ${r.comparatorSupport} | **${r.eligibilityStatus}** | ${notes.replace(/\|/g, '\\|')} |\n`;
  }
  md += `\n`;

  fs.writeFileSync(path.join(OUT_DIR, 'phase5_offline_harness_report.md'), md, 'utf8');
  console.log('Pilot counts:', JSON.stringify(pilotAssessment.counts));
  console.log('Full dataset counts:', JSON.stringify(fullAssessment.counts));
})();
