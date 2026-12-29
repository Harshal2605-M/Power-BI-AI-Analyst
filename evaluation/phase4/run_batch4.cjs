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
  RateLimiter,
  normalizeTokenUsage,
  isQuotaExhaustedError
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

  const measures = (p3Supp.completeMeasureInventory?.measures || p3Supp.measures || []).map((m) => ({
    name: m.name,
    tableName: m.homeTable || m.tableName || '',
    expression: m.expression || '',
    isHidden: Boolean(m.isHidden)
  }));

  const relationships = Array.isArray(p3Supp.completeRelationshipInventory?.userRelationships)
    ? p3Supp.completeRelationshipInventory.userRelationships
    : (Array.isArray(p3Supp.userRelationships) ? p3Supp.userRelationships : []);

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
  const extractRefs = (s) => [
    ...new Set(
      [...String(s).matchAll(/'?([A-Za-z0-9_]+)'?\[([^\]]+)\]/g)].map(
        (m) => `${m[1].toLowerCase()}[${m[2].toLowerCase()}]`
      )
    )
  ];
  const genRefs = extractRefs(generatedDax);
  const refRefs = extractRefs(referenceDax);
  const hasCountrows = /\bCOUNTROWS\s*\(/i.test(generatedDax) && /\bCOUNTROWS\s*\(/i.test(referenceDax);
  if (hasCountrows && /'Gold_final'/i.test(generatedDax) && /'Gold_final'/i.test(referenceDax)) {
    return { equivalentOrCompatible: true, matchType: 'structural_equivalent_countrows', genRefs, refRefs };
  }
  const allRefColsCovered = refRefs.length > 0 && refRefs.every((r) => genRefs.includes(r));
  return {
    equivalentOrCompatible: allRefColsCovered && genRefs.length > 0,
    matchType: allRefColsCovered ? 'structural_column_aligned' : 'structural_mismatch',
    genRefs,
    refRefs
  };
}

async function runGroup({ cases, groupName, runner, schema, generationSettings, dispatchGeminiFn, minSpacingMs = 10000 }) {
  const results = [];
  let freshCalls = 0;
  let cacheHits = 0;
  let haltedError = null;
  let lastDispatchAt = 0;

  for (const tc of cases) {
    if (haltedError) {
      results.push({
        id: tc.id,
        group: groupName,
        category: tc.category,
        question: tc.question,
        status: 'NOT_ATTEMPTED_QUOTA_HALTED',
        fromCache: false,
        geminiCalled: false,
        mcpExecuted: false,
        daxGenerationSuccess: null,
        objectValidity: null,
        intentToSchemaGrounding: null,
        referenceDaxComparison: null,
        failureCategory: null,
        blockingReason: `Not attempted due to earlier halt: ${haltedError}`
      });
      continue;
    }

    try {
      const elapsed = lastDispatchAt > 0 ? (Date.now() - lastDispatchAt) : minSpacingMs;
      if (elapsed < minSpacingMs) {
        await new Promise((r) => setTimeout(r, minSpacingMs - elapsed));
      }

      const evalOut = await runner.evaluateCase({
        testCase: { id: tc.id, category: tc.category, question: tc.question },
        schema,
        generationSettings,
        dispatchGeminiFn: async (args) => {
          lastDispatchAt = Date.now();
          return dispatchGeminiFn(args);
        },
        executeDaxFn: null
      });

      if (evalOut.fromCache) cacheHits++;
      if (evalOut.geminiCalled) freshCalls++;

      const generatedDax = evalOut.llmResult && evalOut.llmResult.dax ? evalOut.llmResult.dax : '';
      const grounding = evalOut.grounding || validateAskGrounding({ question: tc.question, llmResult: evalOut.llmResult, schema });
      const intentGrounding = evalOut.intentGrounding !== undefined
        ? evalOut.intentGrounding
        : (grounding.allowed ? validateIntentToSchemaGrounding({ question: tc.question, dax: grounding.dax, schema }) : null);
      const gate = evalOut.preExecutionGate || evaluatePreExecutionGate({ grounding, intentGrounding });
      const refComp = generatedDax
        ? compareDaxStructurally(generatedDax, tc.reference_dax)
        : { equivalentOrCompatible: false, matchType: 'no_dax_generated' };

      results.push({
        id: tc.id,
        group: groupName,
        category: tc.category,
        question: tc.question,
        status: !gate.allowed ? 'BLOCKED_BY_GATE' : 'GENERATED_AND_VALIDATED',
        fromCache: Boolean(evalOut.fromCache),
        geminiCalled: Boolean(evalOut.geminiCalled),
        mcpExecuted: false,
        tokenUsage: evalOut.tokenUsage || null,
        generatedDax,
        clarificationMessage: !generatedDax ? (evalOut.llmResult?.message || gate.reason || '') : null,
        referenceDax: tc.reference_dax,
        daxGenerationSuccess: Boolean(generatedDax),
        objectValidity: Boolean(grounding.allowed),
        intentToSchemaGrounding: intentGrounding ? intentGrounding.status : null,
        intentIssues: intentGrounding ? intentGrounding.issues : [],
        preExecutionGate: gate,
        referenceDaxComparison: refComp,
        failureCategory: !gate.allowed ? gate.failureCategory : null,
        blockingReason: !gate.allowed ? gate.reason : null
      });
    } catch (err) {
      if (isQuotaExhaustedError(err) || err.code === 'HTTP_429' || err.code === 'RESOURCE_EXHAUSTED' || err.code === 'PHASE4_HALTED' || err.code === 'PHASE4_RPD_LIMIT') {
        haltedError = err.message;
        results.push({
          id: tc.id,
          group: groupName,
          category: tc.category,
          question: tc.question,
          status: 'NOT_ATTEMPTED_QUOTA_HALTED',
          fromCache: false,
          geminiCalled: false,
          mcpExecuted: false,
          daxGenerationSuccess: null,
          objectValidity: null,
          intentToSchemaGrounding: null,
          referenceDaxComparison: null,
          failureCategory: 'quota_exhausted',
          blockingReason: err.message
        });
      } else {
        results.push({
          id: tc.id,
          group: groupName,
          category: tc.category,
          question: tc.question,
          status: 'GENERATION_ERROR',
          fromCache: false,
          geminiCalled: true,
          mcpExecuted: false,
          daxGenerationSuccess: false,
          objectValidity: false,
          intentToSchemaGrounding: null,
          referenceDaxComparison: { equivalentOrCompatible: false, matchType: 'generation_error' },
          failureCategory: 'generation_failure',
          blockingReason: err.message
        });
      }
    }
  }

  return { results, freshCalls, cacheHits, haltedError };
}

function summarize(list) {
  const attempted = list.filter((r) => r.status !== 'NOT_ATTEMPTED_QUOTA_HALTED');
  const generated = attempted.filter((r) => r.daxGenerationSuccess);
  const intentEligible = attempted.filter((r) => r.intentToSchemaGrounding !== null);
  return {
    totalCases: list.length,
    casesAttempted: attempted.length,
    casesNotAttempted: list.length - attempted.length,
    daxGenerationSuccess: { numerator: generated.length, denominator: attempted.length },
    objectValidityAllAttempted: { numerator: attempted.filter((r) => r.objectValidity).length, denominator: attempted.length },
    objectValidityOfGenerated: { numerator: generated.filter((r) => r.objectValidity).length, denominator: generated.length },
    intentToSchemaGrounding: {
      numerator: intentEligible.filter((r) => r.intentToSchemaGrounding === 'valid').length,
      denominator: intentEligible.length
    },
    gateAllowed: { numerator: attempted.filter((r) => r.preExecutionGate && r.preExecutionGate.allowed).length, denominator: attempted.length },
    blockedByGate: attempted.filter((r) => r.status === 'BLOCKED_BY_GATE').length,
    referenceDaxCompatible: { numerator: attempted.filter((r) => r.referenceDaxComparison && r.referenceDaxComparison.equivalentOrCompatible).length, denominator: attempted.length }
  };
}

async function main() {
  const budgetFilePath = path.resolve(__dirname, 'phase4_budget.json');
  const cacheFilePath = path.resolve(__dirname, 'phase4_cache.json');
  const v2Path = path.join(ROOT, 'evaluation/golden_dataset/golden_dataset_v2.jsonl');

  const allCases = fs.readFileSync(v2Path, 'utf8')
    .split(/\r?\n/)
    .filter((l) => l.trim().length > 0)
    .map((l) => JSON.parse(l));

  const byId = new Map(allCases.map((c) => [c.id, c]));
  const groups = [
    { name: 'Group 1', ids: ['GD066', 'GD067', 'GD068', 'GD069', 'GD070'] },
    { name: 'Group 2', ids: ['GD071', 'GD072', 'GD073', 'GD074', 'GD075'] },
    { name: 'Group 3', ids: ['GD076', 'GD077', 'GD078', 'GD079', 'GD080'] },
    { name: 'Group 4', ids: ['GD081', 'GD082', 'GD083', 'GD091', 'GD092'] }
  ];

  const model = (process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite').trim();
  const promptVersion = 'v5';
  const rateLimiter = new RateLimiter({ maxRequestsPerMinute: 12 });

  const runner = new Phase4Runner({
    config: {
      evaluationEnabled: String(process.env.PHASE4_EVALUATION_ENABLED || 'false').toLowerCase() === 'true',
      maxGeminiCalls: null,
      maxRequestsPerMinute: 12,
      maxOutputTokens: Number(process.env.PHASE4_MAX_OUTPUT_TOKENS || 1024),
      model,
      promptVersion
    },
    budgetFilePath,
    cacheFilePath,
    rateLimiter
  });

  if (!runner.config.evaluationEnabled || runner.config.mode !== 'live') {
    throw new Error(`Preflight failed: PHASE4_EVALUATION_ENABLED=${runner.config.evaluationEnabled}`);
  }
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  if (!apiKey) throw new Error('Preflight failed: GEMINI_API_KEY missing');

  const budgetBefore = runner.budget.getState();
  if (budgetBefore.halted) {
    throw new Error(`Preflight failed: Budget halted (${budgetBefore.haltedReason})`);
  }

  const openai = new OpenAI({
    apiKey,
    baseURL: 'https://generativelanguage.googleapis.com/v1beta/openai/'
  });

  const schema = buildOfflineEvaluationSchema();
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

  let haltedError = null;
  let totalFreshCalls = 0;
  let totalCacheHits = 0;
  const groupSummaries = [];
  const allResults = [];

  for (let gIdx = 0; gIdx < groups.length; gIdx++) {
    const g = groups[gIdx];
    const gCases = g.ids.map((id) => {
      const c = byId.get(id);
      if (!c) throw new Error(`Missing case ${id}`);
      return c;
    });

    if (haltedError || runner.budget.getState().halted) {
      const skipped = gCases.map((tc) => ({
        id: tc.id,
        group: g.name,
        category: tc.category,
        question: tc.question,
        status: 'NOT_ATTEMPTED_QUOTA_HALTED',
        fromCache: false,
        geminiCalled: false,
        mcpExecuted: false,
        daxGenerationSuccess: null,
        objectValidity: null,
        intentToSchemaGrounding: null,
        referenceDaxComparison: null,
        failureCategory: null,
        blockingReason: `Group skipped due to earlier halt: ${haltedError || runner.budget.getState().haltedReason}`
      }));
      allResults.push(...skipped);
      groupSummaries.push({ group: g.name, budgetAfter: runner.budget.getState().callsDispatched, ...summarize(skipped) });
      continue;
    }

    if (gIdx > 0) {
      await new Promise((r) => setTimeout(r, 10000));
    }

    const out = await runGroup({
      cases: gCases,
      groupName: g.name,
      runner,
      schema,
      generationSettings,
      dispatchGeminiFn,
      minSpacingMs: 10000
    });

    totalFreshCalls += out.freshCalls;
    totalCacheHits += out.cacheHits;
    if (out.haltedError) haltedError = out.haltedError;
    allResults.push(...out.results);
    groupSummaries.push({
      group: g.name,
      freshCalls: out.freshCalls,
      cacheHits: out.cacheHits,
      budgetAfter: runner.budget.getState().callsDispatched,
      ...summarize(out.results)
    });
  }

  const budgetAfter = runner.budget.getState();
  const freshEntries = allResults.filter((r) => r.geminiCalled && r.tokenUsage && typeof r.tokenUsage.promptTokens === 'number');
  const promptTokens = freshEntries.reduce((s, r) => s + r.tokenUsage.promptTokens, 0);
  const completionTokens = freshEntries.reduce((s, r) => s + r.tokenUsage.completionTokens, 0);

  const report = {
    batch: 'Batch 4 (GD066-GD083, GD091-GD092)',
    evaluationMode: 'generation_only',
    timestampUtc: new Date().toISOString(),
    model,
    promptVersion,
    targetRpm: 6,
    hardRpmLimit: 12,
    throttleWaits: rateLimiter.throttleWaits,
    totalThrottleWaitMs: rateLimiter.totalWaitMs,
    mcpExecutionCount: 0,
    halted: Boolean(haltedError || budgetAfter.halted),
    haltedReason: haltedError || budgetAfter.haltedReason || null,
    budget: {
      before: budgetBefore.callsDispatched,
      after: budgetAfter.callsDispatched,
      freshCallsDispatched: totalFreshCalls,
      cacheHits: totalCacheHits,
      maxGeminiCalls: budgetAfter.maxGeminiCalls
    },
    tokenUsageFreshCalls: {
      promptTokens,
      completionTokens,
      totalTokens: promptTokens + completionTokens
    },
    groupSummaries,
    summary: summarize(allResults),
    cases: allResults
  };

  fs.writeFileSync(path.join(__dirname, 'batch4_generation_execution_results.json'), JSON.stringify(report, null, 2), 'utf8');
  console.log(JSON.stringify({
    groupSummaries: report.groupSummaries,
    summary: report.summary,
    budget: report.budget,
    throttleWaits: report.throttleWaits,
    halted: report.halted,
    haltedReason: report.haltedReason
  }, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
