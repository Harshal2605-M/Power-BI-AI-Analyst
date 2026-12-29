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
        mcpExecuted: false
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
      const refComp = tc.reference_dax
        ? (generatedDax ? compareDaxStructurally(generatedDax, tc.reference_dax) : { equivalentOrCompatible: false, matchType: 'no_dax_generated' })
        : null;

      const isRefusalCase = tc.category === 'unsupported_or_ambiguous';
      const refusedCorrectly = isRefusalCase
        ? (!gate.allowed && !generatedDax)
        : null;

      results.push({
        id: tc.id,
        group: groupName,
        category: tc.category,
        question: tc.question,
        expectedIntent: tc.expected_intent || null,
        status: isRefusalCase
          ? (refusedCorrectly ? 'REFUSED_OR_CLARIFIED' : 'UNEXPECTEDLY_ALLOWED')
          : (!gate.allowed ? 'BLOCKED_BY_GATE' : 'GENERATED_AND_VALIDATED'),
        fromCache: Boolean(evalOut.fromCache),
        geminiCalled: Boolean(evalOut.geminiCalled),
        mcpExecuted: false,
        tokenUsage: evalOut.tokenUsage || null,
        llmStatus: evalOut.llmResult?.status || null,
        generatedDax,
        clarificationOrRefusalMessage: evalOut.llmResult?.message || gate.reason || null,
        referenceDax: tc.reference_dax || null,
        daxGenerationSuccess: Boolean(generatedDax),
        objectValidity: Boolean(grounding.allowed),
        intentToSchemaGrounding: intentGrounding ? intentGrounding.status : null,
        preExecutionGate: gate,
        referenceDaxComparison: refComp,
        refusedCorrectly,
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
          failureCategory: err.errorCategory || 'generation_failure',
          blockingReason: err.message
        });
      }
    }
  }

  return { results, freshCalls, cacheHits, haltedError };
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

  const g1Ids = ['GD084', 'GD088', 'GD090'];
  const g2Ids = ['GD093', 'GD094', 'GD095'];
  const g1Cases = g1Ids.map((id) => { const c = byId.get(id); if (!c) throw new Error(`Missing ${id}`); return c; });
  const g2Cases = g2Ids.map((id) => { const c = byId.get(id); if (!c) throw new Error(`Missing ${id}`); return c; });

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
  if (budgetBefore.halted) throw new Error(`Preflight failed: Budget halted (${budgetBefore.haltedReason})`);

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

  // Group 1: Refusal Evaluation (GD084, GD088, GD090)
  const outG1 = await runGroup({
    cases: g1Cases,
    groupName: 'Group 1 (Refusal)',
    runner,
    schema,
    generationSettings,
    dispatchGeminiFn,
    minSpacingMs: 10000
  });
  const budgetAfterG1 = runner.budget.getState();

  // Group 2: DAX Generation (GD093-GD095)
  let outG2;
  if (outG1.haltedError || budgetAfterG1.halted) {
    outG2 = {
      freshCalls: 0,
      cacheHits: 0,
      haltedError: outG1.haltedError || budgetAfterG1.haltedReason,
      results: g2Cases.map((tc) => ({
        id: tc.id,
        group: 'Group 2 (DAX)',
        category: tc.category,
        question: tc.question,
        status: 'NOT_ATTEMPTED_QUOTA_HALTED',
        fromCache: false,
        geminiCalled: false,
        mcpExecuted: false
      }))
    };
  } else {
    await new Promise((r) => setTimeout(r, 10000));
    outG2 = await runGroup({
      cases: g2Cases,
      groupName: 'Group 2 (DAX)',
      runner,
      schema,
      generationSettings,
      dispatchGeminiFn,
      minSpacingMs: 10000
    });
  }

  const budgetAfter = runner.budget.getState();
  const allResults = [...outG1.results, ...outG2.results];
  const freshEntries = allResults.filter((r) => r.geminiCalled && r.tokenUsage && typeof r.tokenUsage.promptTokens === 'number');
  const promptTokens = freshEntries.reduce((s, r) => s + r.tokenUsage.promptTokens, 0);
  const completionTokens = freshEntries.reduce((s, r) => s + r.tokenUsage.completionTokens, 0);

  const payload = {
    batch: 'Batch 5 (GD084, GD088, GD090; GD093-GD095)',
    evaluationMode: 'generation_only',
    timestampUtc: new Date().toISOString(),
    model,
    promptVersion,
    targetRpm: 6,
    hardRpmLimit: 12,
    mcpExecutionCount: 0,
    halted: Boolean(outG1.haltedError || outG2.haltedError || budgetAfter.halted),
    haltedReason: outG1.haltedError || outG2.haltedError || budgetAfter.haltedReason || null,
    budget: {
      before: budgetBefore.callsDispatched,
      afterG1: budgetAfterG1.callsDispatched,
      after: budgetAfter.callsDispatched,
      freshCallsDispatched: outG1.freshCalls + outG2.freshCalls,
      cacheHits: outG1.cacheHits + outG2.cacheHits
    },
    tokenUsageFreshCalls: {
      promptTokens,
      completionTokens,
      totalTokens: promptTokens + completionTokens
    },
    cases: allResults
  };

  fs.writeFileSync(path.join(__dirname, 'batch5_generation_execution_results.json'), JSON.stringify(payload, null, 2), 'utf8');
  console.log(JSON.stringify({ budget: payload.budget, halted: payload.halted, cases: allResults.map(c => ({ id: c.id, status: c.status, daxGen: c.daxGenerationSuccess, obj: c.objectValidity, intent: c.intentToSchemaGrounding, ref: c.referenceDaxComparison?.matchType, refusedCorrectly: c.refusedCorrectly })) }, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
