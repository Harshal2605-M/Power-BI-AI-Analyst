/**
 * Deterministic, Model-Agnostic Intelligent Clarification Engine (Phase 3 Step 5B).
 *
 * Evaluates analytical requests against dynamically discovered Power BI semantic-model
 * metadata and separates outcomes into:
 *   - READY
 *   - CLARIFICATION_REQUIRED
 *   - UNSUPPORTED
 *
 * Never hardcodes table names, column names, measure names, business terminology,
 * or filter values. Never calls Gemini or executes MCP DAX.
 */

const { buildRelationshipGraph, isInternalDateTableName } = require('./relationshipDiscovery.cjs');
const {
  assessDateIntelligenceReadiness,
  resolveTargetTables
} = require('./dateIntelligence.cjs');

function isDateIntelligenceQuestion(question) {
  return /\b(ytd|year[- ]to[- ]date|qtd|mtd|previous year|last year|prior year|yoy|mom|qoq|previous month|last month|previous quarter|same period|sameperiodlastyear|dateadd|totalytd|rolling|trailing|moving average|last \d+\s+(?:days?|weeks?|months?|quarters?|years?)|over time|by year|by month|monthly|quarterly|yearly|weekly|daily|trend|trends)\b/i.test(
    String(question || '')
  );
}
const { detectAmbiguousRecordCountRequest } = require('./multiTableDiscovery.cjs');

const SLOT_PRIORITY = [
  'table',
  'metric',
  'dateRole',
  'calendarTable',
  'relationshipPath',
  'dimension',
  'filterValue',
  'aggregation',
  'timePeriod',
  'comparisonBaseline'
];

const DEPENDENT_SLOTS = {
  table: ['metric', 'dateRole', 'dimension', 'filterValue'],
  metric: ['aggregation', 'comparisonBaseline'],
  dateRole: ['timePeriod', 'comparisonBaseline'],
  calendarTable: ['dateRole', 'timePeriod'],
  relationshipPath: ['dimension', 'filterValue']
};

function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function getUserTables(schema) {
  const tables = Array.isArray(schema && schema.tables) ? schema.tables : [];
  return tables.filter((t) => t && t.name && !isInternalDateTableName(t.name) && !t.isHidden);
}

function getVisibleMeasures(schema) {
  const measures = Array.isArray(schema && schema.measures) ? schema.measures : [];
  return measures.filter((m) => m && m.name && !m.isHidden);
}

function getNumericColumns(userTables) {
  const cols = [];
  for (const t of userTables) {
    for (const c of t.columns || []) {
      if (!c || !c.name) continue;
      const dt = String(c.dataType || '').toLowerCase();
      if (dt === 'int64' || dt === 'double' || dt === 'decimal' || dt === 'currency' || dt === 'number' || dt === 'whole number') {
        cols.push({ tableName: t.name, columnName: c.name, dataType: c.dataType });
      }
    }
  }
  return cols;
}

function getDimensionColumns(userTables) {
  const cols = [];
  for (const t of userTables) {
    for (const c of t.columns || []) {
      if (!c || !c.name) continue;
      const dt = String(c.dataType || '').toLowerCase();
      if (dt === 'string' || dt === 'text' || dt === 'boolean') {
        cols.push({
          tableName: t.name,
          columnName: c.name,
          dataType: c.dataType,
          distinctValues: Array.isArray(c.distinctValues) ? c.distinctValues : []
        });
      }
    }
  }
  return cols;
}

function normalizeSlotMatchText(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/['"`[\]()]/g, ' ')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripAnswerFillerWords(str) {
  return normalizeSlotMatchText(str)
    .replace(/^(please\s+)?(use|select|pick|choose|go with|analyze|try|take|show)\s+/i, '')
    .replace(/^(the|a|an)\s+/i, '')
    .replace(/\s+(table|column|measure|field|metric|option|one)$/i, '')
    .trim();
}

function isClarificationCancellation(answerText) {
  const s = normalizeSlotMatchText(answerText);
  return /^(cancel|stop|nevermind|never mind|forget it|clear|exit|abort|quit|dismiss)$/i.test(s);
}

function isClarificationRejection(answerText) {
  const s = normalizeSlotMatchText(answerText);
  return /^(none|none of these|none of them|neither|neither of these|neither of those|not these|i meant the other( one| table| column| measure)?|other one|the other one)$/i.test(s);
}

function resolveOrdinalOption(answerText, options = []) {
  if (!Array.isArray(options) || options.length === 0) return null;
  const s = normalizeSlotMatchText(answerText);
  if (!s) return null;

  // "last" / "last one" / "the last option"
  if (/^(use\s+)?(the\s+)?last(\s+(one|option))?$/i.test(s)) {
    return options[options.length - 1];
  }

  // "option 2", "#2", "2", "choice 2"
  const numMatch = s.match(/^(?:(?:use|select|pick|choose)\s+)?(?:(?:the)\s+)?(?:option|choice|#)?\s*(\d+)$/i);
  if (numMatch) {
    const idx = parseInt(numMatch[1], 10) - 1;
    if (idx >= 0 && idx < options.length) return options[idx];
    return null;
  }

  const ordinals = [
    { re: /\b(first|1st)\b/i, idx: 0 },
    { re: /\b(second|2nd)\b/i, idx: 1 },
    { re: /\b(third|3rd)\b/i, idx: 2 },
    { re: /\b(fourth|4th)\b/i, idx: 3 },
    { re: /\b(fifth|5th)\b/i, idx: 4 }
  ];
  if (/^(?:(?:use|select|pick|choose)\s+)?(?:the\s+)?(?:first|second|third|fourth|fifth|1st|2nd|3rd|4th|5th)(?:\s+(?:one|option|choice))?$/i.test(s)) {
    for (const ord of ordinals) {
      if (ord.re.test(s) && ord.idx < options.length) {
        return options[ord.idx];
      }
    }
  }
  return null;
}

function matchOptionFromMetadata(answerText, options = []) {
  const s = String(answerText || '').trim();
  if (!s || options.length === 0) return null;
  const lower = s.toLowerCase();

  const exact = options.find((o) => String(o.value).toLowerCase() === lower || String(o.label).toLowerCase() === lower);
  if (exact) return exact;

  const ordinal = resolveOrdinalOption(s, options);
  if (ordinal) return ordinal;

  const normRaw = normalizeSlotMatchText(s);
  const normStripped = stripAnswerFillerWords(s);
  const compactStripped = normStripped.replace(/\s+/g, '');

  const normMatches = options.filter((o) => {
    const valNorm = normalizeSlotMatchText(o.value);
    const lblNorm = normalizeSlotMatchText(o.label);
    const valCompact = valNorm.replace(/\s+/g, '');
    const lblCompact = lblNorm.replace(/\s+/g, '');
    return (
      valNorm === normRaw ||
      lblNorm === normRaw ||
      (normStripped && (valNorm === normStripped || lblNorm === normStripped)) ||
      (compactStripped && (valCompact === compactStripped || lblCompact === compactStripped))
    );
  });
  if (normMatches.length === 1) return normMatches[0];

  const partial = options.filter((o) => {
    const valLower = String(o.value).toLowerCase();
    const lblLower = String(o.label).toLowerCase();
    const valNorm = normalizeSlotMatchText(o.value);
    const lblNorm = normalizeSlotMatchText(o.label);
    return (
      valLower.includes(lower) ||
      lblLower.includes(lower) ||
      (normStripped.length >= 2 && (valNorm.includes(normStripped) || lblNorm.includes(normStripped)))
    );
  });
  if (partial.length === 1) return partial[0];
  return null;
}

function validateAnswerAgainstSlotMetadata(slotName, answerText, { userTables, visibleMeasures, numericCols, dateMeta }) {
  const raw = String(answerText || '').trim();
  if (!raw) return null;

  if (slotName === 'table') {
    const opts = userTables.map((t) => ({ label: t.name, value: t.name, kind: 'table' }));
    return matchOptionFromMetadata(raw, opts);
  }
  if (slotName === 'metric') {
    const opts = [
      ...visibleMeasures.map((m) => ({ label: m.name, value: m.name, kind: 'measure' })),
      ...numericCols.map((c) => ({ label: `'${c.tableName}'[${c.columnName}]`, value: `'${c.tableName}'[${c.columnName}]`, kind: 'numeric_column' }))
    ];
    return matchOptionFromMetadata(raw, opts);
  }
  if (slotName === 'dateRole') {
    const cands = (dateMeta && Array.isArray(dateMeta.candidateDateColumns)) ? dateMeta.candidateDateColumns : [];
    const opts = cands.map((d) => ({ label: `${d.tableName}[${d.columnName}]`, value: d.columnName, kind: 'dateRole' }));
    return matchOptionFromMetadata(raw, opts);
  }
  if (slotName === 'calendarTable') {
    const cals = (dateMeta && Array.isArray(dateMeta.calendarTables)) ? dateMeta.calendarTables : [];
    const opts = cals.map((c) => ({ label: c.tableName, value: c.tableName, kind: 'calendarTable' }));
    return matchOptionFromMetadata(raw, opts);
  }
  return { label: raw, value: raw, kind: slotName };
}

function isLikelyNewUnrelatedQuestion(answerText, pendingOptions = []) {
  const s = String(answerText || '').trim();
  if (!s) return false;
  if (isClarificationCancellation(s) || isClarificationRejection(s)) return false;
  if (matchOptionFromMetadata(s, pendingOptions)) return false;

  const lower = s.toLowerCase();
  // Explicit intent switch prefixes
  if (/^(actually|instead|nevermind,|never mind,|new question:|switch to)\b/i.test(lower)) {
    return true;
  }
  const words = s.split(/\s+/).filter(Boolean);
  const hasAnalyticalVerb = /^(show|list|compare|what|which|how many|count|total|top|bottom|give|find|analyze|calculate|plot|chart)\b/i.test(lower);
  const hasGroupingOrQuestionStructure = /\b(by|per|over time|across|between|vs|versus|trend|monthly|quarterly|yearly|daily)\b/i.test(lower) || s.endsWith('?');
  if (hasAnalyticalVerb && (words.length >= 3 || hasGroupingOrQuestionStructure)) {
    return true;
  }
  return false;
}

function buildEffectiveQuestion(originalQuestion, resolvedSlots = {}) {
  const parts = [String(originalQuestion || '').trim()];
  for (const slot of SLOT_PRIORITY) {
    if (resolvedSlots[slot]) {
      parts.push(`[${slot}: ${resolvedSlots[slot]}]`);
    }
  }
  return parts.filter(Boolean).join(' ');
}

function isExplicitMetricInQuestion(qLower, visibleMeasures, numericCols) {
  for (const m of visibleMeasures) {
    if (new RegExp(`\\b${escapeRegex(m.name.toLowerCase())}\\b`, 'i').test(qLower)) {
      return true;
    }
  }
  for (const nc of numericCols) {
    if (new RegExp(`\\b${escapeRegex(nc.columnName.toLowerCase())}\\b`, 'i').test(qLower)) {
      return true;
    }
  }
  if (/\b(how many|count of|number of|record count|row count|rows|records)\b/i.test(qLower)) {
    return true;
  }
  return false;
}

function isVagueMetricRequest(qLower) {
  return /\b(performance|metrics?|kpis?|overview|summary|results?|numbers?|figures?|activity|status|trends?)\b/i.test(qLower);
}

/**
 * Evaluate analytical request clarity against live discovered semantic-model metadata.
 */
function evaluateClarification({
  question = '',
  schema = {},
  relationshipGraph = null,
  dateIntelligence = null,
  valueDiscovery = null,
  conceptGrounding = null,
  classifyConceptGroundingFn = null,
  previousContext = null,
  modelIdentity = null
} = {}) {
  const userTables = getUserTables(schema);
  const visibleMeasures = getVisibleMeasures(schema);
  const numericCols = getNumericColumns(userTables);
  const dimCols = getDimensionColumns(userTables);
  const dateMeta = dateIntelligence || (schema && schema.dateIntelligence) || null;
  const relGraph = relationshipGraph || (
    Array.isArray(schema && schema.relationships)
      ? buildRelationshipGraph(userTables, schema.relationships)
      : null
  );

  // 1. Resolve multi-turn context if present
  let originalQuestion = String(question || '').trim();
  let resolvedSlots = {};
  let clarificationHistory = [];
  let sessionInvalidated = false;

  if (previousContext && typeof previousContext === 'object' && previousContext.originalQuestion) {
    const modelChanged =
      modelIdentity &&
      previousContext.modelIdentity &&
      modelIdentity !== previousContext.modelIdentity;

    const pendingOpts = Array.isArray(previousContext.currentOptions) ? previousContext.currentOptions : [];
    if (previousContext.pendingSlot && isClarificationCancellation(question)) {
      return {
        outcome: 'CANCELLED',
        status: 'cancelled',
        clarificationNeeded: false,
        clarificationCancelled: true,
        reason: 'user_cancelled',
        pendingSlot: null,
        clarificationQuestion: 'Clarification session cancelled. Ask a new analytical question whenever you are ready.',
        options: [],
        resolvedSlots: {},
        originalQuestion: String(previousContext.originalQuestion).trim(),
        effectiveQuestion: '',
        clarificationHistory: [],
        sessionInvalidated: true,
        metadataEvidence: { cancelledByUser: true }
      };
    }

    const unrelatedNewQ = previousContext.pendingSlot && isLikelyNewUnrelatedQuestion(question, pendingOpts);

    if (modelChanged || unrelatedNewQ) {
      sessionInvalidated = Boolean(modelChanged || unrelatedNewQ);
      originalQuestion = String(question || '').trim();
      resolvedSlots = {};
      clarificationHistory = [];
    } else {
      originalQuestion = String(previousContext.originalQuestion).trim();
      resolvedSlots = { ...(previousContext.resolvedSlots || {}) };
      clarificationHistory = Array.isArray(previousContext.clarificationHistory)
        ? [...previousContext.clarificationHistory]
        : [];

      // Handle explicit slot update / override
      if (previousContext.updatedSlot && previousContext.updatedValue) {
        const slotName = previousContext.updatedSlot;
        resolvedSlots[slotName] = String(previousContext.updatedValue);
        for (const dep of DEPENDENT_SLOTS[slotName] || []) {
          delete resolvedSlots[dep];
        }
      } else if (previousContext.pendingSlot && String(question || '').trim()) {
        const slotName = previousContext.pendingSlot;
        if (isClarificationRejection(question)) {
          return {
            outcome: 'CLARIFICATION_REQUIRED',
            status: 'clarification_needed',
            clarificationNeeded: true,
            reason: 'clarification_option_rejected',
            pendingSlot: slotName,
            clarificationQuestion: `No existing option was selected for ${slotName}. Please specify the exact ${slotName} you want or rephrase your request.`,
            options: pendingOpts,
            resolvedSlots,
            originalQuestion,
            effectiveQuestion: buildEffectiveQuestion(originalQuestion, resolvedSlots),
            clarificationHistory,
            sessionInvalidated,
            metadataEvidence: {
              source: 'previousContext_rejection',
              rejectedInput: question
            }
          };
        }

        const matched = pendingOpts.length > 0
          ? matchOptionFromMetadata(question, pendingOpts)
          : validateAnswerAgainstSlotMetadata(slotName, question, { userTables, visibleMeasures, numericCols, dateMeta });
        if (!matched) {
          return {
            outcome: 'CLARIFICATION_REQUIRED',
            status: 'clarification_needed',
            clarificationNeeded: true,
            reason: 'invalid_clarification_selection',
            pendingSlot: slotName,
            clarificationQuestion: `"${String(question).trim()}" is not a valid available option for ${slotName}. ${previousContext.clarificationQuestion || `Please choose a valid option for ${slotName}.`}`,
            options: pendingOpts,
            resolvedSlots,
            originalQuestion,
            effectiveQuestion: buildEffectiveQuestion(originalQuestion, resolvedSlots),
            clarificationHistory,
            sessionInvalidated,
            metadataEvidence: {
              source: 'previousContext_validation',
              invalidInput: question
            }
          };
        }
        const chosenVal = String(matched.value);
        if (resolvedSlots[slotName] && resolvedSlots[slotName] !== chosenVal) {
          for (const dep of DEPENDENT_SLOTS[slotName] || []) {
            delete resolvedSlots[dep];
          }
        }
        resolvedSlots[slotName] = chosenVal;
        clarificationHistory.push({
          slot: slotName,
          question: previousContext.clarificationQuestion || slotName,
          answer: chosenVal
        });
      }
    }
  }

  const effectiveConceptGrounding =
    typeof classifyConceptGroundingFn === 'function'
      ? classifyConceptGroundingFn(originalQuestion, schema)
      : conceptGrounding;

  const effectiveQuestion = buildEffectiveQuestion(originalQuestion, resolvedSlots);
  const qLower = effectiveQuestion.toLowerCase();

  // Preserve multi-table ambiguous record-count workflow (handled downstream by multiTableDiscovery)
  if (detectAmbiguousRecordCountRequest(originalQuestion, schema).matched) {
    return {
      outcome: 'READY',
      status: 'supported',
      clarificationNeeded: false,
      reason: null,
      pendingSlot: null,
      clarificationQuestion: null,
      options: [],
      resolvedSlots,
      originalQuestion,
      effectiveQuestion,
      clarificationHistory,
      sessionInvalidated,
      metadataEvidence: { multiTableRecordCount: true }
    };
  }

  // ── Priority 1: Unsupported request (missing concepts / empty model) ───────
  if (effectiveConceptGrounding && effectiveConceptGrounding.status === 'unsupported') {
    const missing = Array.isArray(effectiveConceptGrounding.unsupportedConcepts) ? effectiveConceptGrounding.unsupportedConcepts : [];
    return {
      outcome: 'UNSUPPORTED',
      status: 'unsupported',
      clarificationNeeded: false,
      reason: 'unsupported_schema',
      unsupportedConcepts: missing,
      pendingSlot: null,
      clarificationQuestion: null,
      options: [],
      resolvedSlots,
      originalQuestion,
      effectiveQuestion,
      clarificationHistory,
      sessionInvalidated,
      metadataEvidence: { unsupportedConcepts: missing }
    };
  }

function getCandidateAnalyticalTables(userTables, visibleMeasures, dateMeta) {
  const calendarNames = new Set(
    ((dateMeta && Array.isArray(dateMeta.calendarTables)) ? dateMeta.calendarTables : [])
      .map((c) => String(c.tableName || '').toLowerCase())
  );
  const measureTables = new Set(
    visibleMeasures
      .map((m) => String(m.tableName || '').toLowerCase())
      .filter((n) => n && !calendarNames.has(n))
  );

  return userTables.filter((t) => {
    const tLower = t.name.toLowerCase();
    if (calendarNames.has(tLower)) return false;
    if (measureTables.has(tLower)) return true;
    const cols = Array.isArray(t.columns) ? t.columns : [];
    const hasNumeric = cols.some((c) => {
      const dt = String(c && c.dataType || '').toLowerCase();
      return dt === 'int64' || dt === 'double' || dt === 'decimal' || dt === 'currency' || dt === 'number' || dt === 'whole number';
    });
    const hasDate = cols.some((c) => String(c && c.dataType || '').toLowerCase().includes('date'));
    return hasNumeric && hasDate;
  });
}

function isExplicitTableInQuestion(qLower, userTables) {
  for (const t of userTables) {
    const tLower = t.name.toLowerCase();
    const tNorm = normalizeSlotMatchText(t.name);
    if (
      new RegExp(`\\b${escapeRegex(tLower)}\\b`, 'i').test(qLower) ||
      (tNorm && new RegExp(`\\b${escapeRegex(tNorm)}\\b`, 'i').test(normalizeSlotMatchText(qLower)))
    ) {
      return true;
    }
  }
  return false;
}

  // ── Priority 1.5: Table (vague multi-table analytical request) ──────────────
  const candidateTables = getCandidateAnalyticalTables(userTables, visibleMeasures, dateMeta);
  const hasExplicitTable = isExplicitTableInQuestion(qLower, userTables);
  const hasExplicitMetricInitial = isExplicitMetricInQuestion(qLower, visibleMeasures, numericCols);
  if (!resolvedSlots.table && !hasExplicitTable && !hasExplicitMetricInitial && isVagueMetricRequest(qLower) && candidateTables.length > 1) {
    return {
      outcome: 'CLARIFICATION_REQUIRED',
      status: 'clarification_needed',
      clarificationNeeded: true,
      reason: 'missing_table',
      pendingSlot: 'table',
      clarificationQuestion: 'Which table should I use for this analysis?',
      options: candidateTables.slice(0, 8).map((t) => ({
        label: t.name,
        value: t.name,
        kind: 'table'
      })),
      resolvedSlots,
      originalQuestion,
      effectiveQuestion,
      clarificationHistory,
      sessionInvalidated,
      metadataEvidence: {
        candidateTablesCount: candidateTables.length
      }
    };
  }

  // ── Priority 2: Metric (missing or multiple plausible measures) ─────────────
  if (!resolvedSlots.metric) {
    const scopedMeasures = resolvedSlots.table
      ? visibleMeasures.filter((m) => String(m.tableName || '').toLowerCase() === String(resolvedSlots.table).toLowerCase())
      : [];
    const effectiveMeasures = scopedMeasures.length > 0 ? scopedMeasures : visibleMeasures;

    const scopedNumericCols = resolvedSlots.table
      ? numericCols.filter((c) => c.tableName.toLowerCase() === String(resolvedSlots.table).toLowerCase())
      : [];
    const effectiveNumericCols = scopedNumericCols.length > 0 ? scopedNumericCols : numericCols;

    if (effectiveConceptGrounding && Array.isArray(effectiveConceptGrounding.ambiguousMatches) && effectiveConceptGrounding.ambiguousMatches.length > 0) {
      const ambig = effectiveConceptGrounding.ambiguousMatches[0];
      const opts = (ambig.candidates || []).map((c) => ({
        label: c,
        value: c,
        kind: 'measure'
      }));
      if (opts.length > 1) {
        return {
          outcome: 'CLARIFICATION_REQUIRED',
          status: 'clarification_needed',
          clarificationNeeded: true,
          reason: 'ambiguous_metric',
          pendingSlot: 'metric',
          clarificationQuestion: `Multiple metrics match "${ambig.concept}". Which one should I use?`,
          options: opts,
          resolvedSlots,
          originalQuestion,
          effectiveQuestion,
          clarificationHistory,
          sessionInvalidated,
          metadataEvidence: { matchedConcept: ambig.concept, candidates: ambig.candidates }
        };
      }
    }

    const hasExplicitMetric = isExplicitMetricInQuestion(qLower, effectiveMeasures, effectiveNumericCols);
    if (!hasExplicitMetric && isVagueMetricRequest(qLower)) {
      const measureOpts = effectiveMeasures.slice(0, 8).map((m) => ({
        label: m.tableName ? `${m.name} (${m.tableName})` : m.name,
        value: m.name,
        kind: 'measure'
      }));
      const colOpts = measureOpts.length === 0
        ? effectiveNumericCols.slice(0, 8).map((c) => ({
            label: `'${c.tableName}'[${c.columnName}]`,
            value: `'${c.tableName}'[${c.columnName}]`,
            kind: 'numeric_column'
          }))
        : [];
      const opts = [...measureOpts, ...colOpts];
      if (opts.length > 1) {
        return {
          outcome: 'CLARIFICATION_REQUIRED',
          status: 'clarification_needed',
          clarificationNeeded: true,
          reason: 'missing_metric',
          pendingSlot: 'metric',
          clarificationQuestion: resolvedSlots.table
            ? `Which metric from '${resolvedSlots.table}' would you like to analyze?`
            : 'Which metric or measure should I analyze for this request?',
          options: opts,
          resolvedSlots,
          originalQuestion,
          effectiveQuestion,
          clarificationHistory,
          sessionInvalidated,
          metadataEvidence: {
            table: resolvedSlots.table || null,
            availableMeasuresCount: effectiveMeasures.length,
            availableNumericColumnsCount: effectiveNumericCols.length
          }
        };
      }
    }
  }

  // ── Priority 3: Date Role / Calendar Table ────────────────────────────────
  if (isDateIntelligenceQuestion(effectiveQuestion) && dateMeta) {
    if (dateMeta.status === 'failed' || (dateMeta.status === 'partial' && (dateMeta.candidateDateColumns || []).length === 0)) {
      return {
        outcome: 'CLARIFICATION_REQUIRED',
        status: 'clarification_needed',
        clarificationNeeded: true,
        reason: 'incomplete_date_metadata',
        pendingSlot: 'dateRole',
        clarificationQuestion: 'Date metadata discovery was incomplete. Please verify the model connection or specify the exact date column.',
        options: [],
        resolvedSlots,
        originalQuestion,
        effectiveQuestion,
        clarificationHistory,
        sessionInvalidated,
        metadataEvidence: { dateDiscoveryStatus: dateMeta.status, warnings: dateMeta.warnings || [] }
      };
    }

    const dateAssessment = assessDateIntelligenceReadiness({
      question: effectiveQuestion,
      dateMetadata: dateMeta,
      measures: schema.measures || [],
      tables: schema.tables || []
    });

    if (dateAssessment.readinessStatus === 'unsupported') {
      return {
        outcome: 'UNSUPPORTED',
        status: 'unsupported',
        clarificationNeeded: false,
        reason: dateAssessment.scenario || 'unsupported_date',
        pendingSlot: null,
        clarificationQuestion: dateAssessment.recommendedApproach,
        options: [],
        resolvedSlots,
        originalQuestion,
        effectiveQuestion,
        clarificationHistory,
        sessionInvalidated,
        metadataEvidence: { scenario: dateAssessment.scenario }
      };
    }

    if (dateAssessment.readinessStatus === 'requires_clarification') {
      if (dateAssessment.scenario === 'multiple_calendar_tables' && !resolvedSlots.calendarTable) {
        const calOpts = (dateMeta.calendarTables || []).map((c) => ({
          label: `${c.tableName} (${c.isMarkedDateTable ? 'Confirmed Date Table' : 'Candidate'})`,
          value: c.tableName,
          kind: 'calendarTable'
        }));
        return {
          outcome: 'CLARIFICATION_REQUIRED',
          status: 'clarification_needed',
          clarificationNeeded: true,
          reason: 'multiple_calendar_tables',
          pendingSlot: 'calendarTable',
          clarificationQuestion: dateAssessment.recommendedApproach,
          options: calOpts,
          resolvedSlots,
          originalQuestion,
          effectiveQuestion,
          clarificationHistory,
          sessionInvalidated,
          metadataEvidence: { scenario: dateAssessment.scenario, calendarCount: calOpts.length }
        };
      }

      if (!resolvedSlots.dateRole) {
        const allNonCalDates = (dateMeta.candidateDateColumns || []).filter(
          (c) => c.role !== 'dedicated_calendar' && !c.isGranularityBucket
        );
        const tableScopedDates = resolvedSlots.table
          ? allNonCalDates.filter((c) => String(c.tableName || '').toLowerCase() === String(resolvedSlots.table).toLowerCase())
          : [];
        const nonCalDates = tableScopedDates.length > 0 ? tableScopedDates : allNonCalDates;
        const dateOpts = nonCalDates.slice(0, 8).map((d) => ({
          label: `${d.tableName}[${d.columnName}]`,
          value: d.columnName,
          kind: 'dateRole'
        }));
        return {
          outcome: 'CLARIFICATION_REQUIRED',
          status: 'clarification_needed',
          clarificationNeeded: true,
          reason: dateAssessment.scenario || 'ambiguous_date_role',
          pendingSlot: 'dateRole',
          clarificationQuestion: dateAssessment.recommendedApproach,
          options: dateOpts,
          resolvedSlots,
          originalQuestion,
          effectiveQuestion,
          clarificationHistory,
          sessionInvalidated,
          metadataEvidence: { scenario: dateAssessment.scenario, dateColumnsCount: dateOpts.length }
        };
      }
    }
  }

  // ── Priority 4: Relationship Path / Disconnected Tables ───────────────────
  if (relGraph && schema.relationshipDiscoveryStatus !== 'failed' && schema.relationshipDiscoveryStatus !== 'partial' && !resolvedSlots.relationshipPath) {
    const preferredScope = new Set();
    if (resolvedSlots.table) preferredScope.add(String(resolvedSlots.table).toLowerCase());
    for (const t of userTables) {
      if (new RegExp(`\\b${escapeRegex(t.name.toLowerCase())}\\b`, 'i').test(qLower)) {
        preferredScope.add(t.name.toLowerCase());
      }
    }
    for (const m of visibleMeasures) {
      if (!m || !m.tableName) continue;
      if (
        (resolvedSlots.metric && m.name.toLowerCase() === String(resolvedSlots.metric).toLowerCase()) ||
        new RegExp(`\\b${escapeRegex(m.name.toLowerCase())}\\b`, 'i').test(qLower)
      ) {
        preferredScope.add(m.tableName.toLowerCase());
      }
    }

    const targetedSet = preferredScope.size > 0
      ? new Set(preferredScope)
      : resolveTargetTables({
          question: effectiveQuestion,
          tables: userTables,
          measures: visibleMeasures,
          candidateDateColumns: (dateMeta && dateMeta.candidateDateColumns) || []
        });

    for (const t of userTables) {
      for (const c of t.columns || []) {
        if (!c || !c.name) continue;
        if (new RegExp(`\\b${escapeRegex(c.name.toLowerCase())}\\b`, 'i').test(qLower)) {
          if (preferredScope.size > 0) {
            const colLower = c.name.toLowerCase();
            const preferredHasCol = userTables.some(
              (pt) => preferredScope.has(pt.name.toLowerCase()) && (pt.columns || []).some((pc) => pc && pc.name && pc.name.toLowerCase() === colLower)
            );
            if (preferredHasCol && !preferredScope.has(t.name.toLowerCase())) {
              continue;
            }
          }
          targetedSet.add(t.name.toLowerCase());
        }
      }
    }
    const targeted = Array.from(targetedSet);

    if (targeted.length >= 2) {
      const analysis = relGraph.analyzeTableSet(targeted);
      const hasTreatasIntent = /\btreatas\b/i.test(qLower);

      if (analysis.missingPathPairs.length > 0 && !hasTreatasIntent) {
        const pair = analysis.missingPathPairs[0];
        return {
          outcome: 'UNSUPPORTED',
          status: 'unsupported',
          clarificationNeeded: false,
          reason: 'disconnected_tables',
          pendingSlot: null,
          clarificationQuestion: `Tables '${pair.tableA}' and '${pair.tableB}' have no relationship path in the semantic model.`,
          options: [],
          resolvedSlots,
          originalQuestion,
          effectiveQuestion,
          clarificationHistory,
          sessionInvalidated,
          metadataEvidence: { missingPair: [pair.tableA, pair.tableB] }
        };
      }

      if (analysis.ambiguousPairs.length > 0) {
        const pair = analysis.ambiguousPairs[0];
        const directedAB = relGraph.findPaths(pair.tableA, pair.tableB, { includeInactive: false, respectDirection: true });
        const directedBA = relGraph.findPaths(pair.tableB, pair.tableA, { includeInactive: false, respectDirection: true });
        const uniquelyDirected = directedAB.length <= 1 && directedBA.length <= 1 && (directedAB.length + directedBA.length) === 1;

        if (!uniquelyDirected) {
          const pathOpts = pair.allPaths.slice(0, 6).map((p) => {
            const desc = p.edges.map((e) => `'${e.fromTable}'[${e.fromColumn}] -> '${e.toTable}'[${e.toColumn}]`).join(' | ');
            return { label: desc, value: desc, kind: 'relationshipPath' };
          });
          return {
            outcome: 'CLARIFICATION_REQUIRED',
            status: 'clarification_needed',
            clarificationNeeded: true,
            reason: 'ambiguous_relationship_path',
            pendingSlot: 'relationshipPath',
            clarificationQuestion: `Multiple relationship paths exist between '${pair.tableA}' and '${pair.tableB}'. Which relationship path should be used?`,
            options: pathOpts,
            resolvedSlots,
            originalQuestion,
            effectiveQuestion,
            clarificationHistory,
            sessionInvalidated,
            metadataEvidence: { pair: [pair.tableA, pair.tableB], pathCount: pair.allPaths.length }
          };
        }
      }
    }
  }

  // ── Priority 5: Missing / Vague Dimension ─────────────────────────────────
  if (!resolvedSlots.dimension && /\b(?:by\s+(?:category|dimension|group|segment|attribute)|group\s+by\b(?!\s+\w+)|breakdown)\b/i.test(qLower)) {
    const mentionedDim = dimCols.some((d) => new RegExp(`\\b${escapeRegex(d.columnName.toLowerCase())}\\b`, 'i').test(qLower));
    if (!mentionedDim && dimCols.length > 1) {
      const dimOpts = dimCols.slice(0, 8).map((d) => ({
        label: `'${d.tableName}'[${d.columnName}]`,
        value: d.columnName,
        kind: 'dimension'
      }));
      return {
        outcome: 'CLARIFICATION_REQUIRED',
        status: 'clarification_needed',
        clarificationNeeded: true,
        reason: 'missing_dimension',
        pendingSlot: 'dimension',
        clarificationQuestion: 'Which dimension column should I group the results by?',
        options: dimOpts,
        resolvedSlots,
        originalQuestion,
        effectiveQuestion,
        clarificationHistory,
        sessionInvalidated,
        metadataEvidence: { dimensionCount: dimCols.length }
      };
    }
  }

  // ── Priority 6: Ambiguous Filter Value ────────────────────────────────────
  if (!resolvedSlots.filterValue) {
    const valueSources = dimCols.filter((d) => d.distinctValues.length > 0);
    const valMatches = [];
    const tokens = qLower.split(/[^a-z0-9_-]+/).filter((w) => w.length >= 3);
    const seenVals = new Set();
    for (const d of valueSources) {
      for (const dv of d.distinctValues) {
        const dvStr = String(dv);
        const dvLower = dvStr.toLowerCase();
        // Exact match means unambiguous unless same value appears in 2+ columns
        if (tokens.includes(dvLower)) {
          const key = `${d.tableName}.${d.columnName}=${dvStr}`;
          if (!seenVals.has(key)) {
            seenVals.add(key);
            valMatches.push({ tableName: d.tableName, columnName: d.columnName, value: dvStr, exact: true });
          }
        }
      }
    }
    const exactColumns = new Set(valMatches.map((m) => `${m.tableName}.${m.columnName}=${m.value}`));
    // Only flag ambiguity if the same quoted/filter token matches 2+ distinct column-value pairs
    const byValue = new Map();
    for (const m of valMatches) {
      const arr = byValue.get(m.value.toLowerCase()) || [];
      arr.push(m);
      byValue.set(m.value.toLowerCase(), arr);
    }
    const ambigEntry = Array.from(byValue.values()).find((arr) => arr.length > 1);
    if (ambigEntry && exactColumns.size > 1) {
      const opts = ambigEntry.map((m) => ({
        label: `'${m.tableName}'[${m.columnName}] = "${m.value}"`,
        value: `'${m.tableName}'[${m.columnName}] = "${m.value}"`,
        kind: 'filterValue'
      }));
      return {
        outcome: 'CLARIFICATION_REQUIRED',
        status: 'clarification_needed',
        clarificationNeeded: true,
        reason: 'ambiguous_filter_value',
        pendingSlot: 'filterValue',
        clarificationQuestion: `The filter value "${ambigEntry[0].value}" appears in multiple columns. Which column should be filtered?`,
        options: opts,
        resolvedSlots,
        originalQuestion,
        effectiveQuestion,
        clarificationHistory,
        sessionInvalidated,
        metadataEvidence: { value: ambigEntry[0].value, matches: opts.map((o) => o.value) }
      };
    }
  }

  // ── Priority 7: Ambiguous Aggregation ─────────────────────────────────────
  if (!resolvedSlots.aggregation && /\b(aggregate|aggregation|summary\s+of|summarize)\b/i.test(qLower)) {
    const hasAggWord = /\b(sum|total|average|avg|mean|min|minimum|max|maximum|count)\b/i.test(qLower);
    const hasMeasure = visibleMeasures.some((m) => new RegExp(`\\b${escapeRegex(m.name.toLowerCase())}\\b`, 'i').test(qLower));
    if (!hasAggWord && !hasMeasure && numericCols.length > 0) {
      const aggOpts = ['SUM', 'AVERAGE', 'MIN', 'MAX'].map((fn) => ({
        label: fn,
        value: fn,
        kind: 'aggregation'
      }));
      return {
        outcome: 'CLARIFICATION_REQUIRED',
        status: 'clarification_needed',
        clarificationNeeded: true,
        reason: 'ambiguous_aggregation',
        pendingSlot: 'aggregation',
        clarificationQuestion: 'Which aggregation should be applied (SUM, AVERAGE, MIN, or MAX)?',
        options: aggOpts,
        resolvedSlots,
        originalQuestion,
        effectiveQuestion,
        clarificationHistory,
        sessionInvalidated,
        metadataEvidence: { numericColumns: numericCols.map((c) => c.columnName) }
      };
    }
  }

  // ── Priority 8: Missing Time Period ───────────────────────────────────────
  if (!resolvedSlots.timePeriod && /\b(for\s+the\s+period|specific\s+period|selected\s+period|which\s+period)\b/i.test(qLower)) {
    const hasPeriod = /\b(20\d{2}|19\d{2}|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|ytd|qtd|mtd|last\s+\d+|previous\s+(?:month|quarter|year))\b/i.test(qLower);
    if (!hasPeriod && dateMeta && Array.isArray(dateMeta.candidateDateColumns) && dateMeta.candidateDateColumns.length > 0) {
      const firstDate = dateMeta.candidateDateColumns.find((d) => d.minDate && d.maxDate);
      const opts = firstDate
        ? [
            { label: `Latest year (${firstDate.maxDate.slice(0, 4)})`, value: firstDate.maxDate.slice(0, 4), kind: 'timePeriod' },
            { label: `Full range (${firstDate.minDate} to ${firstDate.maxDate})`, value: `${firstDate.minDate} to ${firstDate.maxDate}`, kind: 'timePeriod' }
          ]
        : [];
      return {
        outcome: 'CLARIFICATION_REQUIRED',
        status: 'clarification_needed',
        clarificationNeeded: true,
        reason: 'missing_time_period',
        pendingSlot: 'timePeriod',
        clarificationQuestion: 'Which time period should this analysis cover?',
        options: opts,
        resolvedSlots,
        originalQuestion,
        effectiveQuestion,
        clarificationHistory,
        sessionInvalidated,
        metadataEvidence: { coverage: firstDate ? { minDate: firstDate.minDate, maxDate: firstDate.maxDate } : null }
      };
    }
  }

  // ── Priority 9: Missing Comparison Baseline ───────────────────────────────
  if (!resolvedSlots.comparisonBaseline && /\b(compare\s+(?:performance|metric|it)|versus\s+baseline|against\s+baseline|vs\s+baseline)\b/i.test(qLower)) {
    const hasBaseline = /\b(previous\s+(?:year|month|quarter)|last\s+(?:year|month|quarter)|prior\s+(?:year|month|quarter)|yoy|mom|qoq)\b/i.test(qLower);
    if (!hasBaseline) {
      const baseOpts = [
        { label: 'Previous Year (YoY)', value: 'Previous Year', kind: 'comparisonBaseline' },
        { label: 'Previous Month (MoM)', value: 'Previous Month', kind: 'comparisonBaseline' },
        { label: 'Previous Quarter (QoQ)', value: 'Previous Quarter', kind: 'comparisonBaseline' }
      ];
      return {
        outcome: 'CLARIFICATION_REQUIRED',
        status: 'clarification_needed',
        clarificationNeeded: true,
        reason: 'missing_comparison_baseline',
        pendingSlot: 'comparisonBaseline',
        clarificationQuestion: 'What baseline should the comparison use?',
        options: baseOpts,
        resolvedSlots,
        originalQuestion,
        effectiveQuestion,
        clarificationHistory,
        sessionInvalidated,
        metadataEvidence: { valueDiscoveryAvailable: Boolean(valueDiscovery) }
      };
    }
  }

  // ── All checks clear -> READY ─────────────────────────────────────────────
  return {
    outcome: 'READY',
    status: 'supported',
    clarificationNeeded: false,
    reason: null,
    pendingSlot: null,
    clarificationQuestion: null,
    options: [],
    resolvedSlots,
    originalQuestion,
    effectiveQuestion,
    clarificationHistory,
    sessionInvalidated,
    metadataEvidence: {
      resolvedSlotCount: Object.keys(resolvedSlots).length
    }
  };
}

module.exports = {
  SLOT_PRIORITY,
  evaluateClarification,
  buildEffectiveQuestion
};
