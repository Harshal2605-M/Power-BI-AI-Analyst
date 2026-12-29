require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { OpenAI } = require('openai');
const { buildSystemPrompt } = require('../../schemaPrompt.cjs');
const {
  validateAskGrounding,
  validateIntentToSchemaGrounding,
  evaluatePreExecutionGate
} = require('../../schemaGrounding.cjs');
const {
  Phase4Runner,
  computeSchemaHash,
  computeCacheKey,
  normalizeTokenUsage
} = require('./phase4_runner.cjs');

const ROOT = path.resolve(__dirname, '../..');

function buildOfflineEvaluationSchema() {
  const p3Model = JSON.parse(fs.readFileSync(path.join(ROOT, 'evaluation/reports/phase3_model_discovery_report.json'), 'utf8'));
  const p3Supp = JSON.parse(fs.readFileSync(path.join(ROOT, 'evaluation/reports/phase3_discovery_supplement.json'), 'utf8'));

  const tables = (p3Model.tablesInventory || [])
    .filter((t) => t && t.name && !t.isInternalAutoDate)
    .map((t) => ({
      name: t.name,
      columns: (t.columns || []).map((col) => ({
        name: col.name,
        dataType: col.dataType || 'String',
        ...(col.name === 'service' ? { distinctValues: ['Compute', 'Storage'] } : {}),
        ...(col.name === 'region' ? { distinctValues: ['East US', 'West Europe', 'Central India'] } : {}),
        ...(col.name === 'season' ? { distinctValues: ['Winter', 'Spring', 'Summer', 'Fall'] } : {})
      }))
    }));

  const measures = (p3Supp.measures || []).map((m) => ({
    name: m.name,
    tableName: m.homeTable || m.tableName || '',
    expression: m.expression || '',
    isHidden: Boolean(m.isHidden)
  }));

  const relationships = Array.isArray(p3Supp.userRelationships) ? p3Supp.userRelationships : [];

  return {
    tables,
    measures,
    relationships,
    dateIntelligence: {
      status: 'complete',
      candidateDateColumns: [
        { tableName: 'Gold_final', columnName: 'date', dataType: 'DateTime', role: 'transaction_date', minDate: '2020-01-01', maxDate: '2024-12-31', distinctDays: 1827, gapCount: 0, granularity: 'daily' },
        { tableName: 'Storage_Gold', columnName: 'date', dataType: 'DateTime', role: 'transaction_date', minDate: '2020-01-01', maxDate: '2024-12-31', distinctDays: 1827, gapCount: 0, granularity: 'daily' },
        { tableName: 'DateTable', columnName: 'Date', dataType: 'DateTime', role: 'dedicated_calendar', minDate: '2019-01-01', maxDate: '2025-12-31', distinctDays: 2557, gapCount: 0, granularity: 'daily' }
      ],
      calendarTables: [
        { tableName: 'DateTable', dateColumn: 'Date', isMarkedDateTable: false, isConnected: true, activeRelationships: 1, inactiveRelationships: 0, connectedFactTables: ['Storage_Gold'], minDate: '2019-01-01', maxDate: '2025-12-31', isContinuous: true, gapCount: 0 }
      ],
      dateRelationships: relationships.filter((r) => String(r.toTable || '').toLowerCase() === 'datetable')
    }
  };
}

function compareDaxStructurally(generatedDax, referenceDax) {
  if (!generatedDax || !referenceDax) {
    return { equivalentOrCompatible: false, matchType: 'missing_dax' };
  }
  const norm = (s) => String(s).replace(/\s+/g, ' ').trim().toLowerCase();
  if (norm(generatedDax) === norm(referenceDax)) {
    return { equivalentOrCompatible: true, matchType: 'exact_normalized_match' };
  }
  // Structural comparison: check primary aggregation/table/column overlap
  const extractRefs = (s) => [...new Set([...String(s).matchAll(/'?([A-Za-z0-9_]+)'?\[([^\]]+)\]/g)].map((m) => `${m[1].toLowerCase()}[${m[2].toLowerCase()}]`))];
  const genRefs = extractRefs(generatedDax);
  const refRefs = extractRefs(referenceDax);
  const hasCountrows = /\bCOUNTROWS\s*\(/i.test(generatedDax) && /\bCOUNTROWS\s*\(/i.test(referenceDax);
  const sameTable = genRefs.length === 0 && refRefs.length === 0
    ? /'Gold_final'/i.test(generatedDax) && /'Gold_final'/i.test(referenceDax)
    : refRefs.every((r) => genRefs.includes(r));
  if (hasCountrows && /'Gold_final'/i.test(generatedDax) && /'Gold_final'/i.test(referenceDax)) {
    return { equivalentOrCompatible: true, matchType: 'structural_equivalent_countrows' };
  }
  return {
    equivalentOrCompatible: sameTable && genRefs.length > 0,
    matchType: sameTable ? 'structural_column_aligned' : 'structural_mismatch',
    genRefs,
    refRefs
  };
}

async function main() {
  const budgetFilePath = path.resolve(__dirname, 'phase4_budget.json');
  const cacheFilePath = path.resolve(__dirname, 'phase4_cache.json');
  const configPath = path.resolve(__dirname, 'batch1_evaluation_config.json');

  const batchConfig = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  const model = (process.env.GEMINI_MODEL || batchConfig.model || 'gemini-3.5-flash-lite').trim();
  const promptVersion = batchConfig.promptVersion || 'v5';
  const PILOT_CAP = 28;

  const runner = new Phase4Runner({
    config: {
      evaluationEnabled: String(process.env.PHASE4_EVALUATION_ENABLED || 'false').toLowerCase() === 'true',
      maxGeminiCalls: 30,
      maxOutputTokens: Number(process.env.PHASE4_MAX_OUTPUT_TOKENS || 1024),
      model,
      promptVersion
    },
    budgetFilePath,
    cacheFilePath
  });

  if (!runner.config.evaluationEnabled || runner.config.mode !== 'live') {
    throw new Error(`Preflight failed: PHASE4_EVALUATION_ENABLED=${runner.config.evaluationEnabled}`);
  }
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  if (!apiKey) throw new Error('Preflight failed: GEMINI_API_KEY missing');

  const budgetBefore = runner.budget.getState();
  if (budgetBefore.halted) throw new Error(`Preflight failed: budget halted (${budgetBefore.haltedReason})`);
  if (budgetBefore.callsDispatched >= PILOT_CAP) {
    throw new Error(`Preflight failed: pilot cap (${PILOT_CAP}) already reached (${budgetBefore.callsDispatched})`);
  }

  const openai = new OpenAI({
    apiKey,
    baseURL: 'https://generativelanguage.googleapis.com/v1beta/openai/'
  });

  const schema = buildOfflineEvaluationSchema();
  const schemaHash = computeSchemaHash(schema);
  const generationSettings = { temperature: 0.1, max_tokens: runner.config.maxOutputTokens };

  const dispatchGeminiFn = async ({ question, schema: activeSchema }) => {
    const systemPrompt = buildSystemPrompt(question, activeSchema);
    const resp = await openai.chat.completions.create({
      model,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: `Generate a DAX query to answer this question: "${question}"` }
      ],
      temperature: 0.1,
      max_tokens: runner.config.maxOutputTokens,
      response_format: { type: 'json_object' }
    });
    const content = resp.choices?.[0]?.message?.content?.trim() || '';
    const jsonMatch = content.match(/\{[\s\S]*\}/);
    if (!jsonMatch) throw new Error(`Gemini returned non-JSON: ${content.slice(0, 120)}`);
    const parsed = JSON.parse(jsonMatch[0]);
    return {
      response: {
        status: parsed.status || (parsed.dax ? 'supported' : 'unsupported'),
        reason: parsed.reason || null,
        unsupportedConcepts: Array.isArray(parsed.unsupportedConcepts) ? parsed.unsupportedConcepts : [],
        clarificationNeeded: Boolean(parsed.clarificationNeeded),
        dax: parsed.dax ? String(parsed.dax).trim() : '',
        explanation: parsed.explanation || '',
        message: parsed.message || '',
        suggestions: Array.isArray(parsed.suggestions) ? parsed.suggestions : []
      },
      tokenUsage: normalizeTokenUsage(resp.usage)
    };
  };

  let freshCallsMade = 0;
  let cacheHits = 0;
  let capReached = false;
  const caseResults = [];

  for (const tc of batchConfig.cases) {
    const cacheKey = computeCacheKey({
      question: tc.question,
      schemaHash,
      model,
      promptVersion,
      generationSettings
    });
    const cached = runner.cache.get(cacheKey);

    if (!cached && (capReached || runner.budget.getState().callsDispatched >= PILOT_CAP || freshCallsMade >= 1)) {
      capReached = true;
      caseResults.push({
        id: tc.id,
        category: tc.category,
        question: tc.question,
        status: 'NOT_ATTEMPTED_BUDGET_CAP',
        fromCache: false,
        geminiCalled: false,
        mcpExecuted: false,
        daxGenerationSuccess: null,
        objectValidity: null,
        intentToSchemaGrounding: null,
        referenceDaxComparison: null,
        failureCategory: null,
        blockingReason: `Stopped: pilot cap (${PILOT_CAP}) reached after ${freshCallsMade} authorized fresh call(s).`
      });
      continue;
    }

    // Evaluate via Phase4Runner with executeDaxFn=null (generation-only, zero live MCP)
    const evalOut = await runner.evaluateCase({
      testCase: { id: tc.id, category: tc.category, question: tc.question },
      schema,
      generationSettings,
      dispatchGeminiFn,
      executeDaxFn: null
    });

    if (evalOut.fromCache) cacheHits++;
    if (evalOut.geminiCalled) freshCallsMade++;

    const generatedDax = evalOut.llmResult && evalOut.llmResult.dax ? evalOut.llmResult.dax : '';
    const refComp = generatedDax ? compareDaxStructurally(generatedDax, tc.reference_dax) : { equivalentOrCompatible: false, matchType: 'no_dax_generated' };

    caseResults.push({
      id: tc.id,
      category: tc.category,
      question: tc.question,
      status: evalOut.executionBlocked ? 'BLOCKED_BY_GATE' : 'GENERATED_AND_VALIDATED',
      fromCache: Boolean(evalOut.fromCache),
      geminiCalled: Boolean(evalOut.geminiCalled),
      mcpExecuted: false,
      tokenUsage: evalOut.tokenUsage || null,
      generatedDax,
      referenceDax: tc.reference_dax,
      daxGenerationSuccess: Boolean(generatedDax),
      objectValidity: evalOut.grounding ? evalOut.grounding.allowed : false,
      intentToSchemaGrounding: evalOut.intentGrounding ? evalOut.intentGrounding.status : null,
      preExecutionGate: evalOut.preExecutionGate || null,
      referenceDaxComparison: refComp,
      failureCategory: evalOut.failureCategory || null,
      blockingReason: evalOut.blockingReason || null
    });

    if (runner.budget.getState().callsDispatched >= PILOT_CAP || freshCallsMade >= 1) {
      capReached = true;
    }
  }

  const budgetAfter = runner.budget.getState();
  const attempted = caseResults.filter((r) => r.status !== 'NOT_ATTEMPTED_BUDGET_CAP');
  const notAttempted = caseResults.filter((r) => r.status === 'NOT_ATTEMPTED_BUDGET_CAP');

  const report = {
    batch: 'Batch 1 (GD001-GD020)',
    evaluationMode: 'generation_only',
    timestampUtc: new Date().toISOString(),
    model,
    promptVersion,
    pilotCap: PILOT_CAP,
    maxGeminiCalls: budgetAfter.maxGeminiCalls,
    mcpExecutionCount: 0,
    budget: {
      before: budgetBefore.callsDispatched,
      after: budgetAfter.callsDispatched,
      freshCallsDispatched: freshCallsMade,
      cacheHits,
      halted: budgetAfter.halted,
      haltedReason: budgetAfter.haltedReason
    },
    summary: {
      totalBatchCases: caseResults.length,
      casesAttempted: attempted.length,
      casesNotAttemptedBudgetCap: notAttempted.length,
      daxGenerationSuccessCount: attempted.filter((r) => r.daxGenerationSuccess).length,
      objectValidityCount: attempted.filter((r) => r.objectValidity).length,
      intentGroundedCount: attempted.filter((r) => r.intentToSchemaGrounding === 'valid').length,
      gateAllowedCount: attempted.filter((r) => r.preExecutionGate && r.preExecutionGate.allowed).length,
      blockedCount: attempted.filter((r) => r.status === 'BLOCKED_BY_GATE').length,
      referenceCompatibleCount: attempted.filter((r) => r.referenceDaxComparison && r.referenceDaxComparison.equivalentOrCompatible).length
    },
    cases: caseResults
  };

  fs.writeFileSync(path.join(__dirname, 'batch1_execution_results.json'), JSON.stringify(report, null, 2), 'utf8');
  console.log(JSON.stringify({ summary: report.summary, budget: report.budget }, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
