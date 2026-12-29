/**
 * Phase 5 — Semantic Execution Validation Runner (Model-Agnostic).
 *
 * Orchestrates expected-result provenance checks, pre-execution safety checks
 * (reusing schemaGrounding.cjs without bypassing evaluatePreExecutionGate),
 * pilot eligibility assessment, and mock-safe semantic execution comparison.
 *
 * Zero Gemini calls. Zero dataset-specific hardcoding.
 */

const {
  validateAskGrounding,
  validateIntentToSchemaGrounding,
  evaluatePreExecutionGate
} = require('../../schemaGrounding.cjs');

const { compareSemanticResults } = require('./semantic_comparator.cjs');

const PROVENANCE_TYPES = {
  INDEPENDENTLY_VERIFIED: 'INDEPENDENTLY_VERIFIED',
  REFERENCE_DAX_DERIVED: 'REFERENCE_DAX_DERIVED',
  FIXTURE_PROVIDED: 'FIXTURE_PROVIDED',
  UNVERIFIED: 'UNVERIFIED',
  MISSING: 'MISSING'
};

const ELIGIBILITY_STATUSES = {
  ELIGIBLE: 'ELIGIBLE',
  BLOCKED: 'BLOCKED',
  NEEDS_REVIEW: 'NEEDS_REVIEW',
  INSUFFICIENT_EXPECTED_DATA: 'INSUFFICIENT_EXPECTED_DATA'
};

/**
 * Stateful single-pass DAX lexer that strips comments, string literals ("..."),
 * and single-quoted table identifiers ('...') without regex ambiguity.
 * Fails closed if any string, quoted identifier, or block comment is unterminated.
 */
function stripDaxCommentsAndStrings(dax) {
  const src = String(dax || '');
  let out = '';
  let i = 0;
  const n = src.length;

  while (i < n) {
    const ch = src[i];
    const next = i + 1 < n ? src[i + 1] : '';

    // Line comment: -- or //
    if ((ch === '-' && next === '-') || (ch === '/' && next === '/')) {
      i += 2;
      while (i < n && src[i] !== '\n' && src[i] !== '\r') i++;
      out += ' ';
      continue;
    }

    // Block comment: /* ... */
    if (ch === '/' && next === '*') {
      i += 2;
      let closed = false;
      while (i < n) {
        if (src[i] === '*' && i + 1 < n && src[i + 1] === '/') {
          i += 2;
          closed = true;
          break;
        }
        i++;
      }
      if (!closed) {
        return { ok: false, stripped: '', reason: 'Unterminated block comment in DAX query.' };
      }
      out += ' ';
      continue;
    }

    // String literal: "..." with "" escape
    if (ch === '"') {
      i++;
      let closed = false;
      while (i < n) {
        if (src[i] === '"') {
          if (i + 1 < n && src[i + 1] === '"') {
            i += 2;
            continue;
          }
          i++;
          closed = true;
          break;
        }
        i++;
      }
      if (!closed) {
        return { ok: false, stripped: '', reason: 'Unterminated string literal in DAX query.' };
      }
      out += ' "" ';
      continue;
    }

    // Single-quoted table identifier: '...' with '' escape
    if (ch === "'") {
      i++;
      let closed = false;
      while (i < n) {
        if (src[i] === "'") {
          if (i + 1 < n && src[i + 1] === "'") {
            i += 2;
            continue;
          }
          i++;
          closed = true;
          break;
        }
        i++;
      }
      if (!closed) {
        return { ok: false, stripped: '', reason: 'Unterminated quoted identifier in DAX query.' };
      }
      out += " '__IDENT__' ";
      continue;
    }

    out += ch;
    i++;
  }

  return { ok: true, stripped: out.trim(), reason: null };
}

/**
 * Validate that a DAX query is strictly read-only and contains exactly one
 * EVALUATE (or DEFINE ... EVALUATE) statement. Fails closed on malformed constructs.
 */
function validateReadOnlyDaxQuery(dax) {
  if (!dax || typeof dax !== 'string' || dax.trim().length === 0) {
    return { safe: false, reason: 'Empty or non-string DAX query.' };
  }

  const lexed = stripDaxCommentsAndStrings(dax);
  if (!lexed.ok) {
    return { safe: false, reason: lexed.reason };
  }

  const stripped = lexed.stripped;
  if (!stripped) {
    return { safe: false, reason: 'DAX query contains no executable statements.' };
  }

  const startsWithEvaluate = /^EVALUATE\b/i.test(stripped);
  const startsWithDefineEvaluate = /^DEFINE\b/i.test(stripped) && /\bEVALUATE\b/i.test(stripped);

  if (!startsWithEvaluate && !startsWithDefineEvaluate) {
    return {
      safe: false,
      reason: 'Query must start with EVALUATE or DEFINE ... EVALUATE.'
    };
  }

  // Reject multiple EVALUATE statements even when separated only by whitespace/newlines
  const evaluateMatches = stripped.match(/\bEVALUATE\b/gi) || [];
  if (evaluateMatches.length !== 1) {
    return {
      safe: false,
      reason: `Multiple EVALUATE statements detected (${evaluateMatches.length}); only a single EVALUATE statement is permitted.`
    };
  }

  // Reject mutating, DDL, TMSL, or administrative keywords outside strings/quoted identifiers
  const unsafeKeywordRe = /\b(CREATE|ALTER|DROP|DELETE|UPDATE|INSERT|MERGE|TRUNCATE|EXEC|EXECUTE|TMSL|REFRESH|XMLA|ASSUME|GRANT|REVOKE)\b/i;
  const unsafeMatch = stripped.match(unsafeKeywordRe);
  if (unsafeMatch) {
    return {
      safe: false,
      reason: `Unsafe or mutating keyword detected in query: "${unsafeMatch[1]}".`
    };
  }

  // Reject multi-statement batches separated by semicolons
  if (/;/.test(stripped)) {
    return {
      safe: false,
      reason: 'Multi-statement semicolon-delimited queries are not permitted.'
    };
  }

  return { safe: true, reason: null };
}

/**
 * Assess expected-result provenance for a Golden Dataset case without hardcoding dataset names.
 */
function assessExpectedResultProvenance(testCase, liveVerificationMap = null) {
  if (!testCase || testCase.expected_result === null || testCase.expected_result === undefined) {
    return {
      provenance: PROVENANCE_TYPES.MISSING,
      hasExpectedResult: false,
      hasReferenceDax: Boolean(testCase && testCase.reference_dax && String(testCase.reference_dax).trim()),
      independentlyVerified: false,
      suitableForSemanticComparison: false,
      source: testCase ? (testCase.ground_truth_source || null) : null,
      detail: 'Expected result is missing.'
    };
  }

  const hasReferenceDax = Boolean(testCase.reference_dax && String(testCase.reference_dax).trim());
  const source = testCase.ground_truth_source ? String(testCase.ground_truth_source) : null;
  const verStatus = testCase.verification_status ? String(testCase.verification_status) : '';
  const liveRec = liveVerificationMap && liveVerificationMap.get ? liveVerificationMap.get(testCase.id) : null;

  if (!hasReferenceDax) {
    return {
      provenance: PROVENANCE_TYPES.UNVERIFIED,
      hasExpectedResult: false,
      hasReferenceDax: false,
      independentlyVerified: false,
      suitableForSemanticComparison: false,
      source,
      detail: 'Non-DAX behavioral/conversational specification (not a tabular query expected result).'
    };
  }

  // Check circular reference-DAX derivation BEFORE any live verification PASS promotion
  if (/reference_dax|dax_derived/i.test(verStatus) || (source && /reference_dax/i.test(source))) {
    return {
      provenance: PROVENANCE_TYPES.REFERENCE_DAX_DERIVED,
      hasExpectedResult: true,
      hasReferenceDax,
      independentlyVerified: false,
      suitableForSemanticComparison: false,
      source,
      detail: 'Expected result derived solely from reference DAX without independent verification.'
    };
  }

  if (liveRec && liveRec.status === 'PASS') {
    return {
      provenance: PROVENANCE_TYPES.INDEPENDENTLY_VERIFIED,
      hasExpectedResult: true,
      hasReferenceDax,
      independentlyVerified: true,
      suitableForSemanticComparison: true,
      source: source || 'live_verification_report',
      detail: `Verified PASS against live semantic model (${liveRec.comparisonResult || 'matched'}) and cross-referenced with source "${source || 'N/A'}".`
    };
  }

  if (source && /csv|export|fixture|snapshot/i.test(source)) {
    return {
      provenance: PROVENANCE_TYPES.FIXTURE_PROVIDED,
      hasExpectedResult: true,
      hasReferenceDax,
      independentlyVerified: false,
      suitableForSemanticComparison: true,
      source,
      detail: `Fixture-provided expected result from "${source}" (pending live re-verification).`
    };
  }

  return {
    provenance: PROVENANCE_TYPES.UNVERIFIED,
    hasExpectedResult: true,
    hasReferenceDax,
    independentlyVerified: false,
    suitableForSemanticComparison: false,
    source,
    detail: `Unverified expected-result provenance (verification_status="${verStatus || 'none'}").`
  };
}

/**
 * Run all required pre-execution safety checks before any query dispatch.
 * Reuses schemaGrounding.cjs directly and never bypasses evaluatePreExecutionGate().
 */
function runPreExecutionSafetyChecks({
  question,
  dax,
  schema,
  identity,
  expectedDataSource,
  activeDataSource
}) {
  const checks = {
    modelIdentityVerified: false,
    dataSourceMatched: false,
    schemaValid: false,
    objectGroundingValid: false,
    intentGroundingStatus: null,
    preExecutionGateAllowed: false,
    readOnlyQuerySafe: false
  };

  if (!identity || identity.identityStatus !== 'verified') {
    return {
      allowed: false,
      stage: 'model_identity',
      checks,
      reason: `Model identity not verified (status=${identity ? identity.identityStatus : 'missing'}).`
    };
  }
  checks.modelIdentityVerified = true;

  if (!expectedDataSource || !activeDataSource || expectedDataSource !== activeDataSource) {
    return {
      allowed: false,
      stage: 'data_source_pinning',
      checks,
      reason: `Data-source mismatch: expected "${expectedDataSource || 'none'}", active "${activeDataSource || 'none'}".`
    };
  }
  checks.dataSourceMatched = true;

  if (!schema || !Array.isArray(schema.tables) || schema.tables.length === 0) {
    return {
      allowed: false,
      stage: 'schema_availability',
      checks,
      reason: 'Live semantic model schema is unavailable or empty.'
    };
  }
  checks.schemaValid = true;

  const readOnlyCheck = validateReadOnlyDaxQuery(dax);
  checks.readOnlyQuerySafe = readOnlyCheck.safe;
  if (!readOnlyCheck.safe) {
    return {
      allowed: false,
      stage: 'read_only_query_guard',
      checks,
      reason: readOnlyCheck.reason
    };
  }

  const grounding = validateAskGrounding({ question, llmResult: { dax }, schema });
  checks.objectGroundingValid = Boolean(grounding && grounding.daxValid);

  const intentGrounding = validateIntentToSchemaGrounding({ question, dax, schema });
  checks.intentGroundingStatus = intentGrounding ? intentGrounding.status : 'unknown';

  const gate = evaluatePreExecutionGate({ grounding, intentGrounding });
  checks.preExecutionGateAllowed = Boolean(gate && gate.allowed);

  if (!gate.allowed) {
    return {
      allowed: false,
      stage: 'pre_execution_gate',
      checks,
      gate,
      reason: gate.reason || 'Blocked by pre-execution safety gate.'
    };
  }

  return {
    allowed: true,
    stage: 'passed',
    checks,
    gate,
    reason: null
  };
}

/**
 * Assess pilot eligibility for a single case.
 */
function assessPilotEligibility({
  testCase,
  frozenV5Result,
  schema,
  liveVerificationMap = null,
  safetyContext = null
}) {
  const id = testCase.id;
  const dax = frozenV5Result ? (frozenV5Result.generatedDax || null) : null;
  const daxAvailable = Boolean(dax && String(dax).trim().length > 0);
  const provenanceInfo = assessExpectedResultProvenance(testCase, liveVerificationMap);

  const blockingReasons = [];

  if (!daxAvailable) {
    blockingReasons.push('No frozen v5 generated DAX available.');
  }

  if (!provenanceInfo.hasExpectedResult) {
    blockingReasons.push('Missing expected_result.');
  } else if (!provenanceInfo.suitableForSemanticComparison) {
    blockingReasons.push(`Expected-result provenance is ${provenanceInfo.provenance} (not suitable for semantic scoring).`);
  }

  let currentGateStatus = 'not_evaluated';
  let querySafetyStatus = 'not_evaluated';

  if (daxAvailable && schema) {
    const readOnly = validateReadOnlyDaxQuery(dax);
    querySafetyStatus = readOnly.safe ? 'safe_read_only' : `unsafe:${readOnly.reason}`;
    if (!readOnly.safe) {
      blockingReasons.push(`Query safety check failed: ${readOnly.reason}`);
    }

    const grounding = validateAskGrounding({ question: testCase.question, llmResult: { dax }, schema });
    const intentGrounding = validateIntentToSchemaGrounding({ question: testCase.question, dax, schema });
    const gate = evaluatePreExecutionGate({ grounding, intentGrounding });
    currentGateStatus = gate.allowed ? 'allowed' : `blocked:${gate.failureCategory || 'gate'}`;

    if (!gate.allowed) {
      blockingReasons.push(`Current pre-execution gate blocked: ${gate.reason}`);
    }
  } else if (!schema) {
    blockingReasons.push('Schema unavailable for gate evaluation.');
  }

  if (safetyContext && daxAvailable) {
    const safetyRes = runPreExecutionSafetyChecks({
      question: testCase.question,
      dax,
      schema,
      identity: safetyContext.identity,
      expectedDataSource: safetyContext.expectedDataSource,
      activeDataSource: safetyContext.activeDataSource
    });
    if (!safetyRes.allowed && !blockingReasons.some(r => r.includes(safetyRes.reason))) {
      blockingReasons.push(`Safety integration blocked (${safetyRes.stage}): ${safetyRes.reason}`);
    }
  }

  // Determine comparator support
  let comparatorSupport = 'supported';
  const expRows = Array.isArray(testCase.expected_result)
    ? testCase.expected_result
    : (testCase.expected_result ? [testCase.expected_result] : []);
  if (expRows.length > 0 && typeof expRows[0] === 'object') {
    const cols = Object.keys(expRows[0]);
    if (cols.length === 0) comparatorSupport = 'unsupported_empty_columns';
  }

  let eligibilityStatus = ELIGIBILITY_STATUSES.ELIGIBLE;
  if (!provenanceInfo.hasExpectedResult || !provenanceInfo.suitableForSemanticComparison) {
    eligibilityStatus = ELIGIBILITY_STATUSES.INSUFFICIENT_EXPECTED_DATA;
  } else if (blockingReasons.length > 0) {
    eligibilityStatus = ELIGIBILITY_STATUSES.BLOCKED;
  }

  return {
    id,
    category: testCase.category,
    question: testCase.question,
    currentGateStatus,
    daxAvailable,
    expectedResultAvailable: provenanceInfo.hasExpectedResult,
    expectedResultProvenance: provenanceInfo.provenance,
    querySafetyStatus,
    comparatorSupport,
    eligibilityStatus,
    blockingReasons
  };
}

class Phase5Runner {
  constructor({ executeQueryFn = null, numericTolerance = {} } = {}) {
    this.executeQueryFn = executeQueryFn;
    this.numericTolerance = numericTolerance;
  }

  /**
   * Evaluate a batch of cases using mocked/injected query execution (no auto-retries, no Gemini calls).
   */
  async runBatch({
    cases,
    frozenV5Map,
    schema,
    liveVerificationMap = null,
    identity = null,
    expectedDataSource = null,
    activeDataSource = null,
    dryRun = true
  }) {
    const results = [];
    const counts = {
      casesAssessed: 0,
      eligible: 0,
      blocked: 0,
      needsReview: 0,
      insufficientExpectedData: 0,
      comparatorPass: 0,
      comparatorFail: 0,
      comparatorInconclusive: 0,
      comparatorNeedsReview: 0,
      provenanceDistribution: {},
      safetyPassed: 0,
      safetyBlocked: 0,
      queriesExecuted: 0
    };

    for (const tc of cases) {
      counts.casesAssessed++;
      const frozen = frozenV5Map.get ? frozenV5Map.get(tc.id) : frozenV5Map[tc.id];
      const eligibility = assessPilotEligibility({
        testCase: tc,
        frozenV5Result: frozen,
        schema,
        liveVerificationMap,
        safetyContext: identity ? { identity, expectedDataSource, activeDataSource } : null
      });

      counts.provenanceDistribution[eligibility.expectedResultProvenance] =
        (counts.provenanceDistribution[eligibility.expectedResultProvenance] || 0) + 1;

      if (eligibility.eligibilityStatus === ELIGIBILITY_STATUSES.ELIGIBLE) counts.eligible++;
      else if (eligibility.eligibilityStatus === ELIGIBILITY_STATUSES.BLOCKED) counts.blocked++;
      else if (eligibility.eligibilityStatus === ELIGIBILITY_STATUSES.NEEDS_REVIEW) counts.needsReview++;
      else counts.insufficientExpectedData++;

      if (eligibility.eligibilityStatus !== ELIGIBILITY_STATUSES.ELIGIBLE) {
        counts.safetyBlocked++;
        results.push({
          ...eligibility,
          executed: false,
          comparison: null
        });
        continue;
      }

      counts.safetyPassed++;

      if (dryRun || typeof this.executeQueryFn !== 'function') {
        results.push({
          ...eligibility,
          executed: false,
          comparison: null
        });
        continue;
      }

      const dax = frozen.generatedDax;
      // Re-run full safety check immediately before execution (never bypass)
      const safety = runPreExecutionSafetyChecks({
        question: tc.question,
        dax,
        schema,
        identity,
        expectedDataSource,
        activeDataSource
      });

      if (!safety.allowed) {
        counts.safetyBlocked++;
        results.push({
          ...eligibility,
          eligibilityStatus: ELIGIBILITY_STATUSES.BLOCKED,
          blockingReasons: [...eligibility.blockingReasons, safety.reason],
          executed: false,
          comparison: null
        });
        continue;
      }

      // Single execution attempt — no auto-retry
      counts.queriesExecuted++;
      const execStartMs = Date.now();
      let queryOutcome;
      try {
        queryOutcome = await this.executeQueryFn({
          id: tc.id,
          query: dax,
          expectedDataSource
        });
      } catch (err) {
        const elapsedMs = Math.max(0, Date.now() - execStartMs);
        counts.comparatorInconclusive++;
        results.push({
          ...eligibility,
          executed: true,
          executionDurationMs: elapsedMs,
          executionError: err.message,
          comparison: {
            status: 'INCONCLUSIVE',
            reason: `Query execution error: ${err.message}`
          }
        });
        continue;
      }
      const wallElapsedMs = Math.max(0, Date.now() - execStartMs);
      const reportedMs = queryOutcome && typeof queryOutcome.executionTimeMs === 'number' && queryOutcome.executionTimeMs > 0
        ? queryOutcome.executionTimeMs
        : null;
      const executionDurationMs = reportedMs !== null ? reportedMs : wallElapsedMs;

      const comparison = compareSemanticResults(
        tc.expected_result,
        queryOutcome && queryOutcome.columns,
        queryOutcome && queryOutcome.rows,
        {
          generatedDax: dax,
          referenceDax: tc.reference_dax,
          absoluteTolerance: this.numericTolerance.absolute,
          relativeTolerance: this.numericTolerance.relative
        }
      );

      if (comparison.status === 'PASS') counts.comparatorPass++;
      else if (comparison.status === 'FAIL') counts.comparatorFail++;
      else if (comparison.status === 'NEEDS_REVIEW') counts.comparatorNeedsReview++;
      else counts.comparatorInconclusive++;

      results.push({
        ...eligibility,
        executed: true,
        executionDurationMs,
        comparison
      });
    }

    return { counts, results };
  }
}

module.exports = {
  PROVENANCE_TYPES,
  ELIGIBILITY_STATUSES,
  stripDaxCommentsAndStrings,
  validateReadOnlyDaxQuery,
  assessExpectedResultProvenance,
  runPreExecutionSafetyChecks,
  assessPilotEligibility,
  Phase5Runner
};
