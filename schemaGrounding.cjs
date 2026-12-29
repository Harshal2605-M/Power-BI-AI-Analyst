/**
 * Deterministic Schema-Grounding Guardrails for Power BI MCP AI Analyst.
 *
 * Ensures that:
 * 1. Unsupported business concepts (e.g., revenue, churn, profit margin, employees,
 *    product categories, sales) are not silently substituted with unrelated columns.
 * 2. Generated DAX only references tables, columns, and measures present in the
 *    active semantic model schema.
 * 3. Documented synonyms / business glossary mappings are honored when their target
 *    schema object exists.
 * 4. Invalid or ungrounded requests never reach MCP dax_query_operations.
 */

const { assessDateIntelligenceReadiness, isFactDateRangeQuestion } = require('./dateIntelligence.cjs');
const { detectAmbiguousRecordCountRequest, executeMultiTableRecordCounts } = require('./multiTableDiscovery.cjs');
const { buildRelationshipGraph, isInternalDateTableName } = require('./relationshipDiscovery.cjs');
const { evaluateClarification } = require('./clarificationEngine.cjs');
const { understandQuery, summarizeQueryUnderstandingForUi } = require('./queryUnderstanding.cjs');
const { buildDaxPlan, validateDaxPlan, validateDaxAgainstPlan, summarizeDaxPlanForUi } = require('./daxPlanning.cjs');

const DOMAIN_BUSINESS_CONCEPTS = [
  { canonical: 'revenue', patterns: ['revenue', 'revenues'] },
  { canonical: 'sales', patterns: ['sales', 'sale'] },
  { canonical: 'profit margin', patterns: ['profit margin', 'profitability'] },
  { canonical: 'profit', patterns: ['profit', 'profits', 'net income', 'gross profit'] },
  { canonical: 'margin', patterns: ['margin', 'margins'] },
  { canonical: 'cost', patterns: ['cost', 'costs', 'cogs', 'expense', 'expenses'] },
  { canonical: 'churn', patterns: ['churn', 'churn rate', 'attrition', 'retention'] },
  { canonical: 'employee', patterns: ['employee', 'employees', 'headcount', 'staff', 'salary', 'payroll'] },
  { canonical: 'customer', patterns: ['customer', 'customers', 'client', 'clients'] },
  { canonical: 'product category', patterns: ['product category', 'product categories', 'sku', 'skus'] },
  { canonical: 'invoice', patterns: ['invoice', 'invoices'] },
  { canonical: 'order', patterns: ['orders', 'order value', 'order count'] },
  { canonical: 'discount', patterns: ['discount', 'discounts'] },
  { canonical: 'tax', patterns: ['tax', 'taxes'] },
  { canonical: 'budget', patterns: ['budget', 'budgets'] },
  { canonical: 'roi', patterns: ['roi', 'return on investment'] },
  { canonical: 'ltv', patterns: ['ltv', 'lifetime value'] },
  { canonical: 'cac', patterns: ['cac', 'customer acquisition cost'] },
  { canonical: 'utilization', patterns: ['utilization', 'utilisation', 'utilization rate'] },
  { canonical: 'claims', patterns: ['claim', 'claims', 'claim amount', 'claim count'] },
  { canonical: 'inventory turnover', patterns: ['inventory turnover', 'stock turnover'] },
  { canonical: 'loan delinquency', patterns: ['loan delinquency', 'delinquency', 'delinquency rate'] },
  { canonical: 'occupancy', patterns: ['occupancy', 'occupancy rate'] },
  { canonical: 'manufacturing yield', patterns: ['manufacturing yield', 'production yield', 'yield rate'] },
  { canonical: 'business health', patterns: ['business health', 'overall business performance', 'business condition'] }
];

function filterUserTables(tables) {
  const list = Array.isArray(tables) ? tables : [];
  const filtered = list.filter(
    (t) => t && t.name && !t.name.startsWith('LocalDateTable_') && !t.name.startsWith('DateTableTemplate_')
  );
  return filtered.length > 0 ? filtered : list;
}

function normalizeTokens(text) {
  return String(text || '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildSchemaIndex(schema) {
  const userTables = filterUserTables(schema && schema.tables);
  const tableMap = new Map();
  const allTokens = new Set();
  const availableColumns = [];

  for (const t of userTables) {
    if (!t || !t.name) continue;
    const colMap = new Map();
    for (const tok of normalizeTokens(t.name)) allTokens.add(tok);
    for (const c of Array.isArray(t.columns) ? t.columns : []) {
      if (!c || !c.name) continue;
      colMap.set(c.name.toLowerCase(), c);
      availableColumns.push(`'${t.name}'[${c.name}]`);
      for (const tok of normalizeTokens(c.name)) allTokens.add(tok);
      if (c.description) {
        for (const tok of normalizeTokens(c.description)) allTokens.add(tok);
      }
    }
    tableMap.set(t.name.toLowerCase(), { name: t.name, columns: colMap });
  }

  const measureMap = new Map();
  const availableMeasures = [];
  for (const m of Array.isArray(schema && schema.measures) ? schema.measures : []) {
    if (!m || !m.name) continue;
    measureMap.set(m.name.toLowerCase(), m);
    availableMeasures.push(`[${m.name}]`);
    for (const tok of normalizeTokens(m.name)) allTokens.add(tok);
    if (m.description) {
      for (const tok of normalizeTokens(m.description)) allTokens.add(tok);
    }
  }

  // Documented synonyms / business glossary: { "user term": "columnOrMeasureName" }
  const synonyms = new Map();
  const rawSynonyms = (schema && (schema.synonyms || schema.businessGlossary)) || {};
  if (rawSynonyms && typeof rawSynonyms === 'object') {
    for (const [term, target] of Object.entries(rawSynonyms)) {
      if (typeof term === 'string' && typeof target === 'string' && target.trim()) {
        synonyms.set(term.trim().toLowerCase(), target.trim());
      }
    }
  }

  return {
    userTables,
    tableMap,
    measureMap,
    allTokens,
    synonyms,
    availableColumns,
    availableMeasures
  };
}

function targetExistsInSchema(targetName, index) {
  const clean = String(targetName || '').trim();
  if (!clean) return false;
  const bracketMatch = clean.match(/^'?([^']+)'?\[([^\]]+)\]$/);
  if (bracketMatch) {
    const tbl = index.tableMap.get(bracketMatch[1].trim().toLowerCase());
    return !!(tbl && tbl.columns.has(bracketMatch[2].trim().toLowerCase()));
  }
  const measureMatch = clean.match(/^\[([^\]]+)\]$/);
  const name = (measureMatch ? measureMatch[1] : clean).toLowerCase();
  if (index.measureMap.has(name) || index.tableMap.has(name)) return true;
  for (const tbl of index.tableMap.values()) {
    if (tbl.columns.has(name)) return true;
  }
  return false;
}

function conceptSupportedInSchema(conceptEntry, index) {
  // Check documented synonyms first
  for (const pat of conceptEntry.patterns) {
    const synTarget = index.synonyms.get(pat.toLowerCase());
    if (synTarget && targetExistsInSchema(synTarget, index)) {
      return true;
    }
  }

  // Check if all tokens of the canonical concept appear in schema identifiers/descriptions
  const requiredTokens = normalizeTokens(conceptEntry.canonical);
  if (requiredTokens.length > 0 && requiredTokens.every((tok) => index.allTokens.has(tok))) {
    return true;
  }

  // Also check any pattern variant (e.g., plural vs singular)
  for (const pat of conceptEntry.patterns) {
    const patTokens = normalizeTokens(pat);
    if (patTokens.length > 0 && patTokens.every((tok) => index.allTokens.has(tok))) {
      return true;
    }
  }

  return false;
}

function detectUnsupportedConcepts(question, schema) {
  const index = buildSchemaIndex(schema);
  const qLower = String(question || '').toLowerCase();
  const unsupportedConcepts = [];

  const extraConcepts = Array.isArray(schema && schema.domainConcepts) ? schema.domainConcepts : [];
  const allConcepts = [...DOMAIN_BUSINESS_CONCEPTS, ...extraConcepts];

  for (const entry of allConcepts) {
    if (!entry || !Array.isArray(entry.patterns)) continue;
    let matchedPattern = null;
    for (const pat of entry.patterns) {
      const re = new RegExp(`\\b${escapeRegex(pat)}\\b`, 'i');
      if (re.test(qLower)) {
        matchedPattern = pat;
        break;
      }
    }
    if (!matchedPattern) continue;

    if (!conceptSupportedInSchema(entry, index)) {
      if (!unsupportedConcepts.includes(entry.canonical)) {
        unsupportedConcepts.push(entry.canonical);
      }
    }
  }

  return {
    supported: unsupportedConcepts.length === 0,
    unsupportedConcepts,
    index
  };
}

function classifyConceptGrounding(question, schema) {
  const det = detectUnsupportedConcepts(question, schema);
  if (!det.supported) {
    return {
      status: 'unsupported',
      unsupportedConcepts: det.unsupportedConcepts,
      mappedViaSynonyms: [],
      ambiguousMatches: []
    };
  }
  const qLower = String(question || '').toLowerCase();
  const mappedViaSynonyms = [];
  for (const [term, target] of det.index.synonyms.entries()) {
    if (new RegExp(`\\b${escapeRegex(term)}\\b`, 'i').test(qLower) && targetExistsInSchema(target, det.index)) {
      mappedViaSynonyms.push({ term, target });
    }
  }
  // Detect ambiguous multiple measures sharing a non-generic question metric token when none is named explicitly
  const GENERIC_Q_WORDS = new Set(['show', 'what', 'which', 'total', 'list', 'compare', 'from', 'with', 'that', 'this', 'plan', 'table', 'data']);
  const qToks = normalizeTokens(question).filter((t) => t.length > 3 && !GENERIC_Q_WORDS.has(t));
  const exactMeasureHit = [...det.index.measureMap.values()].some((m) => qLower.includes(m.name.toLowerCase()));
  const matchingMeasures = [];
  if (!exactMeasureHit) {
    for (const m of det.index.measureMap.values()) {
      const mToks = normalizeTokens(m.name).filter((t) => t.length > 3);
      if (qToks.some((t) => mToks.includes(t))) {
        matchingMeasures.push(m.name);
      }
    }
  }
  if (matchingMeasures.length > 1) {
    return {
      status: 'ambiguous',
      unsupportedConcepts: [],
      mappedViaSynonyms,
      ambiguousMatches: matchingMeasures
    };
  }
  return {
    status: mappedViaSynonyms.length > 0 ? 'mapped_by_synonym' : 'supported',
    unsupportedConcepts: [],
    mappedViaSynonyms,
    ambiguousMatches: []
  };
}

function stripDaxCommentsAndStrings(dax) {
  const stringLiterals = [];
  const stringLiteralEntries = [];
  let out = '';
  let i = 0;
  const src = String(dax || '');

  while (i < src.length) {
    if (src[i] === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2);
      i = end === -1 ? src.length : end + 2;
      out += ' ';
      continue;
    }
    if ((src[i] === '-' && src[i + 1] === '-') || (src[i] === '/' && src[i + 1] === '/')) {
      const end = src.indexOf('\n', i + 2);
      i = end === -1 ? src.length : end + 1;
      out += '\n';
      continue;
    }
    if (src[i] === '"') {
      let j = i + 1;
      let lit = '';
      while (j < src.length) {
        if (src[j] === '"' && src[j + 1] === '"') {
          lit += '"';
          j += 2;
        } else if (src[j] === '"') {
          j++;
          break;
        } else {
          lit += src[j];
          j++;
        }
      }
      const strippedPos = out.length;
      stringLiterals.push(lit);
      stringLiteralEntries.push({ value: lit, strippedPos });
      out += '""';
      i = j;
      continue;
    }
    out += src[i];
    i++;
  }

  return { stripped: out, stringLiterals, stringLiteralEntries };
}

function collectOutputAliasesInRange(stripped, stringLiteralEntries, start, end) {
  const aliases = new Set();
  for (const entry of stringLiteralEntries) {
    if (entry.strippedPos < start || entry.strippedPos >= end) continue;
    // Output column aliases in ROW/SUMMARIZECOLUMNS/ADDCOLUMNS/SELECTCOLUMNS
    // appear as ( "Alias", <expr> ) or , "Alias", <expr>
    const before = stripped.slice(Math.max(start, entry.strippedPos - 20), entry.strippedPos);
    const after = stripped.slice(entry.strippedPos + 2, Math.min(end, entry.strippedPos + 22));
    if (/[(\s,]$/.test(before) && /^\s*,/.test(after) && !/=\s*$/.test(before)) {
      aliases.add(entry.value.toLowerCase());
    }
  }
  return aliases;
}

function extractTopnSortAliasScopes(stripped, stringLiteralEntries) {
  const scopes = [];
  const topnRe = /\bTOPN\s*\(/gi;
  let m;
  while ((m = topnRe.exec(stripped)) !== null) {
    const openParen = m.index + m[0].length - 1;
    let depth = 1;
    let i = openParen + 1;
    const args = [];
    let argStart = i;

    while (i < stripped.length && depth > 0) {
      const ch = stripped[i];
      if (ch === '(') {
        depth++;
      } else if (ch === ')') {
        depth--;
        if (depth === 0) {
          args.push({ start: argStart, end: i });
          break;
        }
      } else if (ch === ',' && depth === 1) {
        args.push({ start: argStart, end: i });
        argStart = i + 1;
      }
      i++;
    }

    if (args.length >= 3) {
      const tableArg = args[1];
      const allowedAliases = collectOutputAliasesInRange(
        stripped,
        stringLiteralEntries,
        tableArg.start,
        tableArg.end
      );
      // Even argument indices >= 2 are TOPN orderBy_expression arguments (1st, 2nd, 3rd, ... sort keys)
      for (let k = 2; k < args.length; k += 2) {
        scopes.push({ start: args[k].start, end: args[k].end, allowedAliases });
      }
    }
  }
  return scopes;
}

function extractSummarizeGroupAliasScopes(stripped, stringLiteralEntries) {
  const scopes = [];
  const summarizeRe = /\bSUMMARIZE\s*\(/gi;
  let m;
  while ((m = summarizeRe.exec(stripped)) !== null) {
    const openParen = m.index + m[0].length - 1;
    let depth = 1;
    let i = openParen + 1;
    const args = [];
    let argStart = i;

    while (i < stripped.length && depth > 0) {
      const ch = stripped[i];
      if (ch === '(') {
        depth++;
      } else if (ch === ')') {
        depth--;
        if (depth === 0) {
          args.push({ start: argStart, end: i });
          break;
        }
      } else if (ch === ',' && depth === 1) {
        args.push({ start: argStart, end: i });
        argStart = i + 1;
      }
      i++;
    }

    if (args.length >= 2) {
      const tableArg = args[0];
      const allowedAliases = collectOutputAliasesInRange(
        stripped,
        stringLiteralEntries,
        tableArg.start,
        tableArg.end
      );
      if (allowedAliases.size === 0) continue;

      let k = 1;
      while (k < args.length) {
        const argText = stripped.slice(args[k].start, args[k].end).trim();
        // Skip ("AliasName", <expr>) output-measure pairs so fake measures inside <expr> cannot self-whitelist
        if (/^""/.test(argText)) {
          k += 2;
          continue;
        }
        scopes.push({ start: args[k].start, end: args[k].end, allowedAliases });
        k += 1;
      }
    }
  }
  return scopes;
}

function validateDaxAgainstSchema(dax, schema) {
  const index = buildSchemaIndex(schema);
  const { stripped, stringLiteralEntries } = stripDaxCommentsAndStrings(dax);
  // Collect output aliases ONLY for ORDER BY, TOPN sort expressions, and SUMMARIZE groupBy arguments,
  // so an alias like ROW("Fake", [Fake]) cannot disguise an invalid measure inside its own definition.
  const orderByAndTopnContextRe = /\bORDER\s+BY\b[\s\S]*$/i;
  const orderByMatch = orderByAndTopnContextRe.exec(stripped);
  const orderByStart = orderByMatch ? orderByMatch.index : stripped.length;
  const queryOutputAliases = collectOutputAliasesInRange(stripped, stringLiteralEntries, 0, orderByStart);
  const topnSortScopes = extractTopnSortAliasScopes(stripped, stringLiteralEntries);
  const summarizeGroupScopes = extractSummarizeGroupAliasScopes(stripped, stringLiteralEntries);

  // Collect VAR declarations
  const varSet = new Set();
  const varRe = /\bVAR\s+([A-Za-z_][A-Za-z0-9_]*)\s*=/gi;
  let vm;
  while ((vm = varRe.exec(stripped)) !== null) {
    varSet.add(vm[1].toLowerCase());
  }

  const missingTables = [];
  const missingColumns = [];
  const missingMeasures = [];
  const referencedTables = new Set();

  // Extract 'Table'[Column] and Table[Column] (ignoring DAX keywords like ORDER BY [Alias])
  const DAX_KEYWORDS = new Set([
    'BY', 'IN', 'ON', 'AS', 'AND', 'OR', 'NOT', 'RETURN', 'EVALUATE', 'DEFINE', 'VAR', 'ORDER', 'ASC', 'DESC', 'TRUE', 'FALSE'
  ]);
  const qualifiedRanges = [];
  const qualifiedRe = /(?:'([^']+)'|([A-Za-z_][A-Za-z0-9_]*))\s*\[([^\]]+)\]/g;
  let qm;
  while ((qm = qualifiedRe.exec(stripped)) !== null) {
    if (!qm[1] && qm[2] && DAX_KEYWORDS.has(qm[2].toUpperCase())) {
      continue;
    }
    qualifiedRanges.push([qm.index, qm.index + qm[0].length]);
    const tableName = (qm[1] || qm[2]).trim();
    const colName = qm[3].trim();
    const tbl = index.tableMap.get(tableName.toLowerCase());
    if (!tbl) {
      if (!missingTables.includes(tableName)) missingTables.push(tableName);
    } else {
      referencedTables.add(tbl);
      if (!tbl.columns.has(colName.toLowerCase())) {
        const ref = `'${tableName}'[${colName}]`;
        if (!missingColumns.includes(ref)) missingColumns.push(ref);
      }
    }
  }

  // Extract bare table references in table-taking DAX functions (e.g. COUNTROWS('Table'), FILTER('Table', ...))
  const bareTableFnRe = /\b(?:COUNTROWS|ALL|ALLEXCEPT|ALLNOBLANKROW|VALUES|DISTINCT|RELATEDTABLE|FILTER|SUMMARIZE)\s*\(\s*(?:'([^']+)'|([A-Za-z_][A-Za-z0-9_]*))\s*(?=[,)])/gi;
  let btm;
  while ((btm = bareTableFnRe.exec(stripped)) !== null) {
    const tableName = (btm[1] || btm[2] || '').trim();
    if (!tableName || DAX_KEYWORDS.has(tableName.toUpperCase())) continue;
    const tbl = index.tableMap.get(tableName.toLowerCase());
    if (!tbl) {
      if (!missingTables.includes(tableName)) missingTables.push(tableName);
    } else {
      referencedTables.add(tbl);
    }
  }

  // Extract standalone [Identifier] not part of a qualified Table[Col]
  const bracketRe = /\[([^\]]+)\]/g;
  let bm;
  while ((bm = bracketRe.exec(stripped)) !== null) {
    const pos = bm.index;
    const insideQualified = qualifiedRanges.some(([s, e]) => pos >= s && pos < e);
    if (insideQualified) continue;

    const ident = bm[1].trim();
    const lower = ident.toLowerCase();
    if (index.measureMap.has(lower)) continue;
    const inOrderBy = pos >= orderByStart && queryOutputAliases.has(lower);
    const inTopnSortExpr = topnSortScopes.some(
      (sc) => pos >= sc.start && pos < sc.end && sc.allowedAliases.has(lower)
    );
    const inSummarizeGroup = summarizeGroupScopes.some(
      (sc) => pos >= sc.start && pos < sc.end && sc.allowedAliases.has(lower)
    );
    if (inOrderBy || inTopnSortExpr || inSummarizeGroup) continue;
    if (varSet.has(lower)) continue;

    let foundAsCol = false;
    for (const tbl of referencedTables) {
      if (tbl.columns.has(lower)) {
        foundAsCol = true;
        break;
      }
    }
    if (!foundAsCol) {
      if (!missingMeasures.includes(`[${ident}]`)) missingMeasures.push(`[${ident}]`);
    }
  }

  const errors = [];
  if (missingTables.length > 0) errors.push(`Unknown table(s): ${missingTables.join(', ')}`);
  if (missingColumns.length > 0) errors.push(`Unknown column(s): ${missingColumns.join(', ')}`);
  if (missingMeasures.length > 0) errors.push(`Unknown measure(s)/column(s): ${missingMeasures.join(', ')}`);

  return {
    valid: errors.length === 0,
    missingTables,
    missingColumns,
    missingMeasures,
    errors
  };
}

function buildUnsupportedResponse({
  reason,
  unsupportedConcepts,
  message,
  suggestions,
  index,
  status,
  outcome,
  clarificationNeeded,
  clarification
}) {
  const sampleCols = (index && index.availableColumns ? index.availableColumns : []).slice(0, 8).join(', ');
  const sampleMeasures = (index && index.availableMeasures ? index.availableMeasures : []).slice(0, 5).join(', ');
  const availableHint = [
    sampleCols ? `Available columns include: ${sampleCols}` : '',
    sampleMeasures ? `Available measures include: ${sampleMeasures}` : ''
  ]
    .filter(Boolean)
    .join('. ');

  const finalMessage =
    message ||
    `This question cannot be answered from the active semantic model because the following concept(s) are not present in the schema: ${
      unsupportedConcepts.length > 0 ? unsupportedConcepts.join(', ') : 'requested metric or dimension'
    }.${availableHint ? ' ' + availableHint + '.' : ''}`;

  const isClarification =
    outcome === 'CLARIFICATION_REQUIRED' ||
    (outcome !== 'UNSUPPORTED' &&
      (status === 'clarification_needed' ||
        clarificationNeeded === true ||
        reason === 'ambiguous_request' ||
        reason === 'clarification_needed'));

  return {
    allowed: false,
    status: isClarification ? 'clarification_needed' : 'unsupported',
    outcome: isClarification ? 'CLARIFICATION_REQUIRED' : 'UNSUPPORTED',
    reason: reason || (isClarification ? 'clarification_needed' : 'unsupported_schema'),
    unsupportedConcepts: unsupportedConcepts || [],
    clarificationNeeded: isClarification,
    ...(isClarification
      ? {
          clarification: clarification || {
            pendingSlot: null,
            question: finalMessage,
            options: [],
            resolvedSlots: {},
            clarificationHistory: []
          }
        }
      : {}),
    message: finalMessage,
    explanation: finalMessage,
    suggestions: Array.isArray(suggestions) ? suggestions : [],
    dax: ''
  };
}

function validateAskGrounding({ question, llmResult, schema }) {
  const precheck = detectUnsupportedConcepts(question, schema);

  if (!llmResult || llmResult.status === 'unsupported' || llmResult.status === 'clarification_needed' || llmResult.clarificationNeeded === true || !llmResult.dax) {
    const concepts = Array.isArray(llmResult && llmResult.unsupportedConcepts) && llmResult.unsupportedConcepts.length > 0
      ? llmResult.unsupportedConcepts
      : precheck.unsupportedConcepts;
    return buildUnsupportedResponse({
      reason: (llmResult && llmResult.reason) || (concepts.length > 0 ? 'unsupported_schema' : 'ambiguous_request'),
      unsupportedConcepts: concepts,
      message: llmResult && (llmResult.message || llmResult.explanation),
      suggestions: llmResult && llmResult.suggestions,
      status: llmResult && llmResult.status,
      outcome: llmResult && llmResult.outcome,
      clarificationNeeded: llmResult && llmResult.clarificationNeeded,
      clarification: llmResult && llmResult.clarification,
      index: precheck.index
    });
  }

  // Block if deterministic concept check flagged unsupported concepts (prevents Gemini column substitution)
  if (!precheck.supported) {
    return buildUnsupportedResponse({
      reason: 'unsupported_schema',
      unsupportedConcepts: precheck.unsupportedConcepts,
      suggestions: llmResult.suggestions,
      index: precheck.index
    });
  }

  // Validate DAX references against actual schema
  const daxCheck = validateDaxAgainstSchema(llmResult.dax, schema);
  if (!daxCheck.valid) {
    const missing = [...daxCheck.missingTables, ...daxCheck.missingColumns, ...daxCheck.missingMeasures];
    return buildUnsupportedResponse({
      reason: 'schema_validation_failed',
      unsupportedConcepts: missing,
      message: `Generated DAX referenced schema objects that do not exist in the active model (${daxCheck.errors.join('; ')}). Execution was blocked.`,
      suggestions: llmResult.suggestions,
      index: precheck.index
    });
  }

  return {
    allowed: true,
    status: 'supported',
    reason: null,
    unsupportedConcepts: [],
    clarificationNeeded: false,
    dax: String(llmResult.dax).trim(),
    explanation: llmResult.explanation || '',
    suggestions: Array.isArray(llmResult.suggestions) ? llmResult.suggestions : []
  };
}

function isDateIntelligenceQuestion(question) {
  return /\b(ytd|year[- ]to[- ]date|qtd|mtd|previous year|last year|prior year|yoy|mom|qoq|previous month|last month|previous quarter|same period|sameperiodlastyear|dateadd|totalytd|rolling|trailing|moving average|last \d+\s+(?:days?|weeks?|months?|quarters?|years?)|over time|by year|by month|trend|trends)\b/i.test(
    String(question || '')
  );
}

function evaluatePreExecutionGate({ grounding, intentGrounding }) {
  if (!grounding || typeof grounding !== 'object') {
    return {
      allowed: false,
      blockStatus: 'blocked_missing_grounding',
      failureCategory: 'execution_blocked_by_validation',
      reason: 'Missing object-validity grounding metadata; execution blocked.'
    };
  }
  if (grounding.allowed !== true) {
    return {
      allowed: false,
      blockStatus: grounding.status || 'unsupported',
      failureCategory: 'object_validation_failure',
      reason: grounding.message || grounding.reason || 'Object-validity grounding failed; execution blocked.'
    };
  }
  if (!intentGrounding || typeof intentGrounding !== 'object' || typeof intentGrounding.valid !== 'boolean') {
    return {
      allowed: false,
      blockStatus: 'blocked_missing_grounding',
      failureCategory: 'execution_blocked_by_validation',
      reason: 'Missing intent-to-schema grounding metadata; execution blocked.'
    };
  }
  if (intentGrounding.status === 'uncertain' || intentGrounding.uncertain === true) {
    return {
      allowed: false,
      blockStatus: 'clarification_needed',
      failureCategory: 'execution_blocked_by_validation',
      reason:
        (intentGrounding.issues || []).map((i) => i.message).join('; ') ||
        'Intent-to-schema grounding is uncertain; manual review or clarification required before execution.'
    };
  }
  if (intentGrounding.status !== 'valid' || intentGrounding.valid !== true) {
    return {
      allowed: false,
      blockStatus: 'blocked_intent_grounding',
      failureCategory: 'intent_grounding_failure',
      reason:
        (intentGrounding.issues || []).map((i) => i.message).join('; ') ||
        'Intent-to-schema grounding failed; execution blocked.'
    };
  }
  return {
    allowed: true,
    blockStatus: 'allowed',
    failureCategory: null,
    reason: null
  };
}

async function executeGroundedAsk({
  question,
  schema,
  generateDaxFn,
  executeDaxFn,
  clarificationContext = null,
  modelIdentity = null
}) {
  if (!clarificationContext) {
    const ambiguousCountReq = detectAmbiguousRecordCountRequest(question, schema);
    if (ambiguousCountReq.matched) {
      return executeMultiTableRecordCounts({
        question,
        schema,
        executeDaxFn,
        validators: {
          validateAskGrounding,
          validateIntentToSchemaGrounding,
          evaluatePreExecutionGate
        }
      });
    }
  }

  // Run deterministic Clarification Engine BEFORE Gemini
  const clarificationEval = evaluateClarification({
    question,
    schema,
    dateIntelligence: schema && schema.dateIntelligence,
    valueDiscovery: schema && schema.valueDiscovery,
    classifyConceptGroundingFn: classifyConceptGrounding,
    previousContext: clarificationContext,
    modelIdentity
  });

  if (clarificationEval.outcome === 'CANCELLED') {
    return {
      blocked: true,
      response: {
        allowed: false,
        status: 'cancelled',
        outcome: 'CANCELLED',
        reason: 'user_cancelled',
        unsupportedConcepts: [],
        clarificationNeeded: false,
        clarificationCancelled: true,
        message: clarificationEval.clarificationQuestion || 'Clarification session cancelled.',
        explanation: clarificationEval.clarificationQuestion || 'Clarification session cancelled.',
        suggestions: [],
        dax: ''
      },
      queryResult: null
    };
  }

  const precheck = detectUnsupportedConcepts(clarificationEval.originalQuestion || question, schema);

  if (clarificationEval.outcome === 'UNSUPPORTED') {
    const blocked = buildUnsupportedResponse({
      reason: clarificationEval.reason || 'unsupported_schema',
      unsupportedConcepts: clarificationEval.unsupportedConcepts || precheck.unsupportedConcepts || [],
      message: clarificationEval.clarificationQuestion || undefined,
      index: precheck.index
    });
    return { blocked: true, response: blocked, queryResult: null };
  }

  if (clarificationEval.outcome === 'CLARIFICATION_REQUIRED') {
    const msg = clarificationEval.clarificationQuestion || 'Clarification is required before generating a DAX query.';
    const blocked = {
      allowed: false,
      status: 'clarification_needed',
      outcome: 'CLARIFICATION_REQUIRED',
      reason: clarificationEval.reason || 'ambiguous_request',
      unsupportedConcepts: [],
      clarificationNeeded: true,
      message: msg,
      explanation: msg,
      suggestions: (clarificationEval.options || []).slice(0, 4).map((o) => o.label),
      dax: '',
      clarification: {
        pendingSlot: clarificationEval.pendingSlot,
        question: msg,
        options: clarificationEval.options || [],
        resolvedSlots: clarificationEval.resolvedSlots || {},
        originalQuestion: clarificationEval.originalQuestion,
        effectiveQuestion: clarificationEval.effectiveQuestion,
        clarificationHistory: clarificationEval.clarificationHistory || [],
        sessionInvalidated: Boolean(clarificationEval.sessionInvalidated),
        metadataEvidence: clarificationEval.metadataEvidence || {}
      }
    };
    return { blocked: true, response: blocked, queryResult: null };
  }

  const resolvedQuestion = clarificationEval.effectiveQuestion || question;

  // Deterministic date-intelligence readiness check (for resolvedQuestion)
  if (isDateIntelligenceQuestion(resolvedQuestion) && schema && (schema.dateIntelligence || schema.dateDiscoveryError)) {
    const dateMetadata = schema.dateIntelligence || {
      status: 'failed',
      error: schema.dateDiscoveryError,
      candidateDateColumns: [],
      calendarTables: [],
      dateRelationships: [],
      dateRelevantMeasures: [],
      warnings: [schema.dateDiscoveryError]
    };
    const dateAssessment = assessDateIntelligenceReadiness({
      question: resolvedQuestion,
      dateMetadata,
      measures: schema.measures,
      tables: schema.tables
    });
    if (dateAssessment.readinessStatus === 'requires_clarification' || dateAssessment.readinessStatus === 'unsupported') {
      const blocked = buildUnsupportedResponse({
        reason: dateAssessment.readinessStatus === 'requires_clarification' ? 'clarification_needed' : (dateAssessment.scenario || 'unsupported_schema'),
        unsupportedConcepts: [],
        message: dateAssessment.recommendedApproach,
        index: precheck.index
      });
      return { blocked: true, response: blocked, queryResult: null };
    }
  }

  const querySpec = understandQuery({
    question: clarificationEval.originalQuestion || question,
    schema,
    dateIntelligence: schema && schema.dateIntelligence,
    clarificationContext,
    resolvedSlots: clarificationEval.resolvedSlots
  });
  if (querySpec.status === 'UNSUPPORTED') {
    const missingPairs = (querySpec.metadataEvidence && querySpec.metadataEvidence.disconnectedPairs) || [];
    const msg = missingPairs.length > 0
      ? `Tables '${missingPairs[0].tableA}' and '${missingPairs[0].tableB}' have no relationship path in the semantic model.`
      : undefined;
    const blocked = buildUnsupportedResponse({
      reason: missingPairs.length > 0 ? 'disconnected_tables' : 'unsupported_schema',
      unsupportedConcepts: precheck.unsupportedConcepts || [],
      message: msg,
      index: precheck.index
    });
    return { blocked: true, failureType: 'UNSUPPORTED_REQUEST', response: blocked, queryResult: null };
  }

  // Stage C: Deterministic DAX Planning & Plan Validation
  const daxPlan = buildDaxPlan({
    querySpec,
    schema,
    dateIntelligence: schema && schema.dateIntelligence
  });
  const planValidation = daxPlan && daxPlan.validation ? daxPlan.validation : validateDaxPlan({ plan: daxPlan, schema });

  if (!daxPlan || daxPlan.status === 'UNSUPPORTED' || (!planValidation.passed && daxPlan.status !== 'CLARIFICATION_REQUIRED')) {
    const firstErr = (planValidation && planValidation.errors && planValidation.errors[0]) || null;
    const planningErrorCodes = new Set([
      'malformed_query_spec',
      'invalid_plan',
      'invalid_result_limit',
      'invalid_sort_direction',
      'invalid_sort_field',
      'unsupported_aggregation',
      'non_numeric_metric_column',
      'invalid_metric_source_type'
    ]);
    const isPlanningErr = Boolean(firstErr && planningErrorCodes.has(firstErr.code));
    const blocked = buildUnsupportedResponse({
      reason: (firstErr && firstErr.code) || 'unsupported_schema',
      unsupportedConcepts: precheck.unsupportedConcepts || [],
      message: (firstErr && firstErr.message) || (daxPlan && daxPlan.explanation) || undefined,
      index: precheck.index
    });
    return {
      blocked: true,
      failureType: isPlanningErr ? 'PLANNING_ERROR' : 'UNSUPPORTED_REQUEST',
      daxPlanSummary: null,
      response: blocked,
      queryResult: null
    };
  }

  const onlyMetricParaphrasePending =
    daxPlan.status === 'CLARIFICATION_REQUIRED' &&
    Array.isArray(daxPlan.unresolvedRequirements) &&
    daxPlan.unresolvedRequirements.length === 1 &&
    daxPlan.unresolvedRequirements[0] === 'metric';

  if (daxPlan.status === 'CLARIFICATION_REQUIRED' && !onlyMetricParaphrasePending) {
    const pendingSlot = (daxPlan.unresolvedRequirements && daxPlan.unresolvedRequirements[0]) || null;
    const clarMsg = daxPlan.explanation || 'Additional clarification is required before generating a DAX query.';
    const blocked = buildUnsupportedResponse({
      reason: 'clarification_needed',
      status: 'clarification_needed',
      outcome: 'CLARIFICATION_REQUIRED',
      clarificationNeeded: true,
      unsupportedConcepts: [],
      message: clarMsg,
      clarification: {
        pendingSlot,
        question: clarMsg,
        options: [],
        resolvedSlots: clarificationEval.resolvedSlots || {},
        originalQuestion: clarificationEval.originalQuestion || question,
        effectiveQuestion: resolvedQuestion,
        clarificationHistory: clarificationEval.clarificationHistory || []
      },
      index: precheck.index
    });
    return {
      blocked: true,
      failureType: 'CLARIFICATION_REQUIRED',
      daxPlanSummary: null,
      response: blocked,
      queryResult: null
    };
  }

  const activeDaxPlan = daxPlan.status === 'READY' ? daxPlan : null;

  let llmResult;
  try {
    llmResult = await generateDaxFn(resolvedQuestion, schema, querySpec, activeDaxPlan);
  } catch (genErr) {
    const genMsg = genErr && genErr.message ? genErr.message : 'DAX generation failed.';
    const blocked = buildUnsupportedResponse({
      reason: 'generation_error',
      unsupportedConcepts: [],
      message: genMsg,
      index: precheck.index
    });
    return {
      blocked: true,
      failureType: 'GENERATION_ERROR',
      response: blocked,
      queryResult: null
    };
  }

  const grounding = validateAskGrounding({ question: resolvedQuestion, llmResult, schema });
  if (!grounding.allowed) {
    const failureType = grounding.outcome === 'CLARIFICATION_REQUIRED'
      ? 'CLARIFICATION_REQUIRED'
      : (grounding.reason === 'schema_validation_failed' ? 'DAX_VALIDATION_ERROR' : 'UNSUPPORTED_REQUEST');
    return { blocked: true, failureType, response: grounding, queryResult: null };
  }

  const intentGrounding = validateIntentToSchemaGrounding({ question: resolvedQuestion, dax: grounding.dax, schema });
  const relGrounding = validateRelationshipGrounding({ dax: grounding.dax, schema });
  if (!relGrounding.valid) {
    const relMsg = (relGrounding.issues || []).map((i) => i.message).join('; ') || 'Generated DAX violated relationship grounding rules.';
    const blocked = buildUnsupportedResponse({
      reason: 'relationship_validation_failed',
      unsupportedConcepts: [],
      message: relMsg,
      suggestions: grounding.suggestions,
      index: precheck.index
    });
    return {
      blocked: true,
      failureType: 'DAX_VALIDATION_ERROR',
      response: blocked,
      queryResult: null
    };
  }

  const planAlignment = activeDaxPlan
    ? validateDaxAgainstPlan({ dax: grounding.dax, plan: activeDaxPlan, schema })
    : { valid: true, status: 'skipped_unplanned', issues: [] };
  if (!planAlignment.valid) {
    const alignMsg = (planAlignment.issues || []).map((i) => i.message).join('; ') || 'Generated DAX is misaligned with the validated plan.';
    const blocked = buildUnsupportedResponse({
      reason: 'plan_alignment_failed',
      unsupportedConcepts: [],
      message: alignMsg,
      suggestions: grounding.suggestions,
      index: precheck.index
    });
    return {
      blocked: true,
      failureType: 'DAX_VALIDATION_ERROR',
      planAlignment,
      response: blocked,
      queryResult: null
    };
  }

  const gate = evaluatePreExecutionGate({ grounding, intentGrounding });
  if (!gate.allowed) {
    const blocked = buildUnsupportedResponse({
      reason: gate.blockStatus === 'clarification_needed' ? 'ambiguous_request' : 'intent_grounding_failed',
      unsupportedConcepts: [],
      message: gate.reason,
      suggestions: grounding.suggestions,
      index: precheck.index
    });
    return {
      blocked: true,
      failureType: gate.blockStatus === 'clarification_needed' ? 'CLARIFICATION_REQUIRED' : 'DAX_VALIDATION_ERROR',
      gate,
      intentGrounding,
      response: blocked,
      queryResult: null
    };
  }

  try {
    const queryResult = await executeDaxFn(grounding.dax);
    return {
      blocked: false,
      daxFailed: false,
      gate,
      intentGrounding,
      queryUnderstanding: summarizeQueryUnderstandingForUi(querySpec),
      daxPlan: summarizeDaxPlanForUi(daxPlan),
      response: grounding,
      queryResult
    };
  } catch (execErr) {
    return {
      blocked: false,
      daxFailed: true,
      failureType: 'EXECUTION_ERROR',
      gate,
      intentGrounding,
      queryUnderstanding: summarizeQueryUnderstandingForUi(querySpec),
      daxPlan: summarizeDaxPlanForUi(daxPlan),
      response: grounding,
      error: execErr && execErr.message ? execErr.message : String(execErr),
      queryResult: null
    };
  }
}

function validateIntentToSchemaGrounding({ question, dax, schema }) {
  const issues = [];
  let hasUncertain = false;
  const qLower = String(question || '').toLowerCase();
  const srcDax = String(dax || '');
  const index = buildSchemaIndex(schema);

  const NUMBER_WORDS = {
    '0': 'zero', '1': 'one', '2': 'two', '3': 'three', '4': 'four',
    '5': 'five', '6': 'six', '7': 'seven', '8': 'eight', '9': 'nine', '10': 'ten'
  };

  // Helper: check if a filter literal is justified by the user's question or documented synonyms
  function isLiteralRequestedInQuestion(lit) {
    const cleanLit = String(lit || '').trim();
    if (!cleanLit) return false;
    if (new RegExp(`\\b${escapeRegex(cleanLit.toLowerCase())}\\b`, 'i').test(qLower)) {
      return true;
    }
    if (/^\d+$/.test(cleanLit) && NUMBER_WORDS[cleanLit]) {
      if (new RegExp(`\\b${NUMBER_WORDS[cleanLit]}\\b`, 'i').test(qLower)) {
        return true;
      }
    }
    const monthAbbrev = cleanLit.toLowerCase().match(/^(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)\s+((?:19|20)\d{2})$/i);
    if (monthAbbrev) {
      const FULL_BY_ABBR = {
        jan: 'january', feb: 'february', mar: 'march', apr: 'april', may: 'may', jun: 'june',
        jul: 'july', aug: 'august', sep: 'september', sept: 'september', oct: 'october', nov: 'november', dec: 'december'
      };
      const fullM = FULL_BY_ABBR[monthAbbrev[1].toLowerCase()];
      if (fullM && new RegExp(`\\b${fullM}\\s+${monthAbbrev[2]}\\b`, 'i').test(qLower)) {
        return true;
      }
    }
    for (const [term, target] of index.synonyms.entries()) {
      if (target.toLowerCase() === cleanLit.toLowerCase() && new RegExp(`\\b${escapeRegex(term)}\\b`, 'i').test(qLower)) {
        return true;
      }
    }
    return false;
  }

  // Collect all equality filter literals embedded in existing model measures (preserving all introducing measures)
  const measureEmbeddedFilters = new Map(); // `${colLower}=${litLower}` -> string[]
  for (const mObj of index.measureMap.values()) {
    if (!mObj || !mObj.expression) continue;
    const mEqRe = /\[([^\]]+)\]\s*=\s*"([^"]+)"/g;
    let mf;
    while ((mf = mEqRe.exec(mObj.expression)) !== null) {
      const key = `${mf[1].trim().toLowerCase()}=${mf[2].trim().toLowerCase()}`;
      const arr = measureEmbeddedFilters.get(key) || [];
      if (!arr.includes(mObj.name)) arr.push(mObj.name);
      measureEmbeddedFilters.set(key, arr);
    }
  }

  // 1. Measure filter-scope compatibility: check standalone [Measure] references
  const bracketRe = /\[([^\]]+)\]/g;
  let bm;
  const checkedMeasures = new Set();
  while ((bm = bracketRe.exec(srcDax)) !== null) {
    const pos = bm.index;
    const prefix = srcDax.slice(Math.max(0, pos - 1), pos);
    if (/['A-Za-z0-9_\]]/.test(prefix)) continue; // skip Table[Col]
    const mName = bm[1].trim();
    const mKey = mName.toLowerCase();
    if (checkedMeasures.has(mKey)) continue;
    const mObj = index.measureMap.get(mKey);
    if (!mObj || !mObj.expression) continue;
    checkedMeasures.add(mKey);

    const eqFilterRe = /\[[^\]]+\]\s*=\s*"([^"]+)"/g;
    let fm;
    const missingScopeLiterals = [];
    while ((fm = eqFilterRe.exec(mObj.expression)) !== null) {
      const lit = fm[1].trim();
      if (!lit) continue;
      if (!isLiteralRequestedInQuestion(lit)) {
        missingScopeLiterals.push(lit);
      }
    }
    if (missingScopeLiterals.length > 0) {
      issues.push({
        type: 'measure_filter_scope_mismatch',
        measure: mObj.name,
        embeddedFilters: missingScopeLiterals,
        message: `Measure [${mObj.name}] embeds filter literal(s) [${missingScopeLiterals.join(', ')}] not requested in the question.`
      });
    }
  }

  // 2. Inline filter predicate validation: detect unrequested, inherited, or contradictory inline filters
  const inlineEqRe = /(?:'([^']+)'|([A-Za-z_][A-Za-z0-9_]*))\s*\[([^\]]+)\]\s*=\s*"([^"]+)"/g;
  let im;
  const unrequestedByCol = new Map(); // colLower -> [{ filterValue, inheritedFromMeasures }]
  while ((im = inlineEqRe.exec(srcDax)) !== null) {
    const colName = im[3].trim();
    const lit = im[4].trim();
    if (!isLiteralRequestedInQuestion(lit)) {
      const inheritedList = measureEmbeddedFilters.get(`${colName.toLowerCase()}=${lit.toLowerCase()}`) || [];
      const inheritedFrom = inheritedList[0] || null;
      const colKey = colName.toLowerCase();
      const prev = unrequestedByCol.get(colKey) || [];
      prev.push({ column: colName, filterValue: lit, inheritedFromMeasures: inheritedList });
      unrequestedByCol.set(colKey, prev);

      issues.push({
        type: inheritedFrom ? 'inherited_unrequested_measure_filter' : 'unrequested_inline_filter',
        column: colName,
        filterValue: lit,
        ...(inheritedFrom ? { inheritedFromMeasure: inheritedFrom, inheritedFromMeasures: inheritedList } : {}),
        message: inheritedFrom
          ? `Inline filter [${colName}] = "${lit}" appears inherited from measure [${inheritedList.join(', ')}] and was not requested in the question.`
          : `Inline filter [${colName}] = "${lit}" was not requested in the question.`
      });
    }
  }

  for (const [, entries] of unrequestedByCol.entries()) {
    const distinctVals = [...new Set(entries.map((e) => e.filterValue.toLowerCase()))];
    if (distinctVals.length > 1) {
      const details = entries.map((e) =>
        e.inheritedFromMeasures.length > 0
          ? `[${e.column}] = "${e.filterValue}" (from [${e.inheritedFromMeasures.join(', ')}])`
          : `[${e.column}] = "${e.filterValue}"`
      );
      issues.push({
        type: 'contradictory_inherited_filters',
        column: entries[0].column,
        conflictingFilters: entries.map((e) => ({
          filterValue: e.filterValue,
          inheritedFromMeasures: e.inheritedFromMeasures
        })),
        message: `Contradictory unrequested filters on [${entries[0].column}]: ${details.join(' vs ')}.`
      });
    }
  }

  // 2b. Complex/unrecognized inline filters (e.g., IN { ... } or FILTER(...)) that cannot be verified reliably
  const inClauseRe = /\[([^\]]+)\]\s+IN\s*\{([^}]+)\}/gi;
  let inm;
  while ((inm = inClauseRe.exec(srcDax)) !== null) {
    const lits = [...inm[2].matchAll(/"([^"]+)"/g)].map((m) => m[1].trim());
    if (lits.length === 0 || lits.some((l) => !isLiteralRequestedInQuestion(l))) {
      hasUncertain = true;
      issues.push({
        type: 'uncertain_inline_filter',
        column: inm[1].trim(),
        message: `Inline IN filter on [${inm[1].trim()}] could not be reliably verified against the question.`
      });
    }
  }
  const hasFilterFn = /\bFILTER\s*\(/i.test(srcDax);
  if (hasFilterFn) {
    const filterNumsOrStrings = [...srcDax.matchAll(/(?:[><=]+\s*(\d+(?:\.\d+)?)|=\s*"([^"]+)")/g)]
      .map((m) => m[1] || m[2])
      .filter(Boolean);
    for (const dm of srcDax.matchAll(/\bDATE\s*\(\s*(\d{4})\s*,\s*(\d{1,2})\s*,\s*(\d{1,2})\s*\)/gi)) {
      const iso = `${dm[1]}-${String(dm[2]).padStart(2, '0')}-${String(dm[3]).padStart(2, '0')}`;
      filterNumsOrStrings.push(iso);
    }
    const allJustified =
      filterNumsOrStrings.length > 0 && filterNumsOrStrings.every((v) => isLiteralRequestedInQuestion(v));
    if (!allJustified) {
      hasUncertain = true;
      issues.push({
        type: 'uncertain_inline_filter',
        message: 'Complex FILTER() predicate could not be reliably verified against the question.'
      });
    }
  }

  // 3. Fact-date vs Calendar-date alignment for dataset/fact date-range questions
  if (isFactDateRangeQuestion(question) && schema && schema.dateIntelligence) {
    const calendars = Array.isArray(schema.dateIntelligence.calendarTables) ? schema.dateIntelligence.calendarTables : [];
    for (const cal of calendars) {
      if (!cal || !cal.tableName) continue;
      const calMentionedInQ = new RegExp(`\\b${escapeRegex(cal.tableName.toLowerCase())}\\b`, 'i').test(qLower);
      const calRefRe = new RegExp(`(?:'${escapeRegex(cal.tableName)}'|\\b${escapeRegex(cal.tableName)})\\s*\\[`, 'i');
      if (!calMentionedInQ && calRefRe.test(srcDax)) {
        issues.push({
          type: 'calendar_table_used_for_fact_date_range',
          calendarTable: cal.tableName,
          message: `Fact-date range question queried calendar dimension '${cal.tableName}' instead of a fact-table date column.`
        });
      }
    }
  }

  // 4. Explicit date-period context check (both relative time-intelligence and standard date-filtered queries)
  if (srcDax.trim().length > 0) {
    const { stripped: daxCodeOnly } = stripDaxCommentsAndStrings(srcDax);
    const filterStringLiterals = [...srcDax.matchAll(/=\s*"([^"]+)"/g)].map((m) => m[1]);

    // Extract fiscal period requests (e.g., FY2024, FY24, Fiscal Q1 2024)
    const hasFiscalMetadata =
      Boolean(schema && schema.fiscalConfig) ||
      index.availableColumns.some((c) => /\bfiscal/i.test(c)) ||
      index.allTokens.has('fiscal');

    const fiscalYearMatches = [...qLower.matchAll(/\bfy\s*[- ]?(20\d{2}|\d{2})\b/gi)];
    const fiscalQuarterMatches = [...qLower.matchAll(/\bfiscal\s+(?:quarter\s*)?q([1-4])(?:\s+(?:fy\s*)?(20\d{2}|\d{2}))?\b/gi)];

    if (fiscalYearMatches.length > 0 || fiscalQuarterMatches.length > 0) {
      if (!hasFiscalMetadata) {
        hasUncertain = true;
        issues.push({
          type: 'ambiguous_fiscal_period',
          message: 'Fiscal period requested, but the active model exposes no fiscal calendar metadata; clarification required rather than assuming calendar year.'
        });
      } else {
        for (const fm of fiscalYearMatches) {
          const yrFull = fm[1].length === 2 ? `20${fm[1]}` : fm[1];
          const hasFyInDax =
            new RegExp(`\\b${yrFull}\\b`).test(daxCodeOnly) ||
            filterStringLiterals.some((lit) => new RegExp(`(?:fy\\s*)?${yrFull}`, 'i').test(lit));
          if (!hasFyInDax) {
            issues.push({
              type: 'missing_requested_date_context',
              missingPeriod: `FY${yrFull}`,
              message: `Time-intelligence DAX omitted the requested fiscal year "FY${yrFull}" from the filter context.`
            });
          }
        }
        for (const fq of fiscalQuarterMatches) {
          const qNum = fq[1];
          const yrRaw = fq[2];
          const yrFull = yrRaw ? (yrRaw.length === 2 ? `20${yrRaw}` : yrRaw) : null;
          const hasQ =
            new RegExp(`\\b${qNum}\\b`).test(daxCodeOnly) ||
            filterStringLiterals.some((lit) => new RegExp(`\\bQ${qNum}\\b`, 'i').test(lit));
          const hasY = !yrFull || new RegExp(`\\b${yrFull}\\b`).test(daxCodeOnly) || filterStringLiterals.some((lit) => new RegExp(`\\b${yrFull}\\b`).test(lit));
          if (!hasQ || !hasY) {
            issues.push({
              type: 'missing_requested_date_context',
              missingPeriod: `Fiscal Q${qNum}${yrFull ? ' ' + yrFull : ''}`,
              message: `Time-intelligence DAX omitted the requested fiscal quarter "Q${qNum}${yrFull ? ' ' + yrFull : ''}" from the filter context.`
            });
          }
        }
      }
    }

    // Standard calendar years (excluding years already handled as FYxxxx)
    const reqYears = [...qLower.matchAll(/(?<!fy\s*)(?<!fy)\b(19\d{2}|20\d{2})\b/gi)].map((m) => m[1]);
    for (const yr of new Set(reqYears)) {
      const hasYearInCode =
        new RegExp(`\\b${yr}\\b`).test(daxCodeOnly) ||
        new RegExp(`\\b${yr}(?:0[1-9]|1[0-2])\\b`).test(daxCodeOnly);
      const hasYearInFilterLiteral = filterStringLiterals.some((lit) => new RegExp(`\\b${yr}\\b`).test(lit));
      if (!hasYearInCode && !hasYearInFilterLiteral) {
        issues.push({
          type: 'missing_requested_date_context',
          missingPeriod: yr,
          message: `DAX omitted the requested year "${yr}" from the filter context.`
        });
      }
    }

    // Numeric month-year formats: YYYY-MM, MM/YYYY, YYYYMM
    const numericPeriods = [];
    for (const m of qLower.matchAll(/\b(19\d{2}|20\d{2})-(0?[1-9]|1[0-2])\b/g)) {
      numericPeriods.push({ year: m[1], month: parseInt(m[2], 10), label: m[0] });
    }
    for (const m of qLower.matchAll(/\b(0?[1-9]|1[0-2])\/(19\d{2}|20\d{2})\b/g)) {
      numericPeriods.push({ year: m[2], month: parseInt(m[1], 10), label: m[0] });
    }
    for (const m of qLower.matchAll(/\b(19\d{2}|20\d{2})(0[1-9]|1[0-2])\b/g)) {
      numericPeriods.push({ year: m[1], month: parseInt(m[2], 10), label: m[0] });
    }

    const MONTHS = [
      ['january', 'jan', 1], ['february', 'feb', 2], ['march', 'mar', 3], ['april', 'apr', 4],
      ['may', 'may', 5], ['june', 'jun', 6], ['july', 'jul', 7], ['august', 'aug', 8],
      ['september', 'sep', 9], ['october', 'oct', 10], ['november', 'nov', 11], ['december', 'dec', 12]
    ];

    function daxHasMonth(numM, yrPattern, shortM = null, fullM = null) {
      const paddedM = String(numM).padStart(2, '0');
      return (
        new RegExp(`DATE\\s*\\(\\s*${yrPattern}\\s*,\\s*0?${numM}\\b`, 'i').test(daxCodeOnly) ||
        new RegExp(`MONTH\\s*\\([^)]+\\)\\s*=\\s*0?${numM}\\b`, 'i').test(daxCodeOnly) ||
        new RegExp(`\\b${yrPattern}${paddedM}\\b`).test(daxCodeOnly) ||
        (shortM && fullM && filterStringLiterals.some((lit) => new RegExp(`\\b(?:${shortM}|${fullM})\\b`, 'i').test(lit))) ||
        filterStringLiterals.some((lit) => new RegExp(`\\b${yrPattern}[-/]0?${numM}\\b`).test(lit))
      );
    }

    for (const np of numericPeriods) {
      const monthEntry = MONTHS.find(([, , num]) => num === np.month);
      if (!daxHasMonth(np.month, np.year, monthEntry && monthEntry[1], monthEntry && monthEntry[0])) {
        issues.push({
          type: 'missing_requested_date_context',
          missingPeriod: np.label,
          message: `Time-intelligence DAX omitted the requested period "${np.label}" from the filter context.`
        });
      }
    }

    // Named months (full + abbreviated English + optional schema.localeMonths)
    for (const [fullM, shortM, numM] of MONTHS) {
      const altPattern = shortM === 'sep' ? '(?:september|sept|sep)' : `(?:${fullM}|${shortM})`;
      if (new RegExp(`\\b${altPattern}\\b`, 'i').test(qLower)) {
        const yearPattern = reqYears.length > 0 ? `(?:${reqYears.join('|')})` : '(?:19\\d{2}|20\\d{2})';
        if (!daxHasMonth(numM, yearPattern, shortM, fullM)) {
          issues.push({
            type: 'missing_requested_date_context',
            missingPeriod: fullM,
            message: `Time-intelligence DAX omitted the requested month "${fullM}" from the filter context.`
          });
        }
      }
    }

    const localeMonths = (schema && schema.localeMonths && typeof schema.localeMonths === 'object') ? schema.localeMonths : {};
    for (const [locName, locNum] of Object.entries(localeMonths)) {
      const numM = Number(locNum);
      if (!locName || !(numM >= 1 && numM <= 12)) continue;
      if (new RegExp(`\\b${escapeRegex(locName.toLowerCase())}\\b`, 'i').test(qLower)) {
        const yearPattern = reqYears.length > 0 ? `(?:${reqYears.join('|')})` : '(?:19\\d{2}|20\\d{2})';
        if (!daxHasMonth(numM, yearPattern, locName, locName)) {
          issues.push({
            type: 'missing_requested_date_context',
            missingPeriod: locName,
            message: `Time-intelligence DAX omitted the requested month "${locName}" from the filter context.`
          });
        }
      }
    }
  }

  const relGrounding = validateRelationshipGrounding({ dax, schema });
  if (relGrounding && Array.isArray(relGrounding.issues) && relGrounding.issues.length > 0) {
    issues.push(...relGrounding.issues);
  }

  const hasHardInvalid = issues.some(
    (i) => i.type !== 'uncertain_inline_filter' && i.type !== 'ambiguous_fiscal_period' && i.type !== 'ambiguous_relationship_path'
  );
  const hasAnyUncertain =
    hasUncertain || issues.some((i) => i.type === 'ambiguous_fiscal_period' || i.type === 'ambiguous_relationship_path');
  const status = hasHardInvalid ? 'invalid' : (hasAnyUncertain ? 'uncertain' : 'valid');

  return {
    valid: status === 'valid',
    status,
    uncertain: status === 'uncertain',
    issues
  };
}

/**
 * Parse balanced-parenthesis call arguments starting at the '(' following a function name.
 * Returns { args: string[], endIndex: number } or null if unbalanced.
 */
function parseBalancedCallArgs(text, openParenIdx) {
  if (!text || text[openParenIdx] !== '(') return null;
  const args = [];
  let depth = 0;
  let argStart = openParenIdx + 1;
  for (let i = openParenIdx; i < text.length; i++) {
    const ch = text[i];
    if (ch === '(') {
      depth++;
    } else if (ch === ')') {
      depth--;
      if (depth === 0) {
        args.push(text.slice(argStart, i).trim());
        return { args, endIndex: i };
      }
    } else if (ch === ',' && depth === 1) {
      args.push(text.slice(argStart, i).trim());
      argStart = i + 1;
    }
  }
  return null;
}

/**
 * Extract canonical user table names referenced in a DAX snippet.
 */
function extractReferencedUserTablesFromSnippet(snippet, index) {
  const referenced = new Map();
  if (!snippet) return referenced;
  const DAX_KEYWORDS = new Set([
    'BY', 'IN', 'ON', 'AS', 'AND', 'OR', 'NOT', 'RETURN', 'EVALUATE', 'DEFINE', 'VAR', 'ORDER', 'ASC', 'DESC', 'TRUE', 'FALSE'
  ]);
  const qualifiedRe = /(?:'([^']+)'|([A-Za-z_][A-Za-z0-9_]*))\s*\[([^\]]+)\]/g;
  let qm;
  while ((qm = qualifiedRe.exec(snippet)) !== null) {
    if (!qm[1] && qm[2] && DAX_KEYWORDS.has(qm[2].toUpperCase())) continue;
    const tblName = (qm[1] || qm[2] || '').trim();
    const tbl = index.tableMap.get(tblName.toLowerCase());
    if (tbl && !isInternalDateTableName(tbl.name)) {
      referenced.set(tbl.name.toLowerCase(), tbl.name);
    }
  }

  const bareTableFnRe = /\b(?:COUNTROWS|ALL|ALLEXCEPT|ALLNOBLANKROW|VALUES|DISTINCT|RELATEDTABLE|FILTER|SUMMARIZE)\s*\(\s*(?:'([^']+)'|([A-Za-z_][A-Za-z0-9_]*))/gi;
  let bm;
  while ((bm = bareTableFnRe.exec(snippet)) !== null) {
    const tblName = (bm[1] || bm[2] || '').trim();
    const tbl = index.tableMap.get(tblName.toLowerCase());
    if (tbl && !isInternalDateTableName(tbl.name)) {
      referenced.set(tbl.name.toLowerCase(), tbl.name);
    }
  }
  return referenced;
}

/**
 * Determine whether a DAX query actually combines multiple tables in a relationship-dependent
 * scope (e.g. SUMMARIZECOLUMNS, SUMMARIZE, CALCULATE, FILTER, RELATED/RELATEDTABLE) rather than
 * using independent single-table expressions inside ROW(), UNION(), CROSSJOIN(), or separate VARs.
 */
function queryUsesRelationshipPropagation(stripped, index) {
  const scopeFnRe = /\b(SUMMARIZECOLUMNS|SUMMARIZE|CALCULATE|CALCULATETABLE|FILTER)\s*\(/gi;
  let sm;
  while ((sm = scopeFnRe.exec(stripped)) !== null) {
    const openIdx = sm.index + sm[0].length - 1;
    const parsed = parseBalancedCallArgs(stripped, openIdx);
    if (!parsed) continue;
    const body = stripped.slice(openIdx, parsed.endIndex + 1);
    const tablesInScope = extractReferencedUserTablesFromSnippet(body, index);
    if (tablesInScope.size >= 2) {
      return true;
    }
  }
  if (/\b(?:RELATED|RELATEDTABLE|USERELATIONSHIP|CROSSFILTER)\s*\(/i.test(stripped)) {
    return true;
  }
  // If there is no ROW / UNION / CROSSJOIN / VAR isolation, fall back to conservative check
  if (!/\b(?:ROW|UNION|CROSSJOIN)\s*\(/i.test(stripped) && !/\bVAR\s+/i.test(stripped)) {
    return true;
  }
  return false;
}

/**
 * Validate multi-table relationship connectivity, USERELATIONSHIP, CROSSFILTER, TREATAS,
 * independent multi-table expressions, and path ambiguity.
 */
function validateRelationshipGrounding({ dax, schema }) {
  const issues = [];
  if (!dax || !schema || !Array.isArray(schema.relationships)) {
    return { valid: true, status: 'valid', issues };
  }
  if (schema.relationshipDiscoveryStatus === 'failed' || schema.relationshipDiscoveryStatus === 'partial') {
    return { valid: true, status: 'valid', issues };
  }

  const index = buildSchemaIndex(schema);
  const { stripped } = stripDaxCommentsAndStrings(dax);

  const findMatchingRel = (t1, c1, t2, c2) => {
    return (schema.relationships || []).find((r) => {
      if (!r) return false;
      const ft = String(r.fromTable || '').toLowerCase();
      const fc = String(r.fromColumn || '').toLowerCase();
      const tt = String(r.toTable || '').toLowerCase();
      const tc = String(r.toColumn || '').toLowerCase();
      return (
        (ft === t1.toLowerCase() && fc === c1.toLowerCase() && tt === t2.toLowerCase() && tc === c2.toLowerCase()) ||
        (ft === t2.toLowerCase() && fc === c2.toLowerCase() && tt === t1.toLowerCase() && tc === c1.toLowerCase())
      );
    });
  };

  // 1. Extract and validate USERELATIONSHIP('T1'[C1], 'T2'[C2])
  const userelationshipPairs = [];
  const useRelRe = /\bUSERELATIONSHIP\s*\(\s*(?:'([^']+)'|([A-Za-z_][A-Za-z0-9_]*))\s*\[([^\]]+)\]\s*,\s*(?:'([^']+)'|([A-Za-z_][A-Za-z0-9_]*))\s*\[([^\]]+)\]\s*\)/gi;
  let um;
  while ((um = useRelRe.exec(stripped)) !== null) {
    const t1 = (um[1] || um[2] || '').trim();
    const c1 = (um[3] || '').trim();
    const t2 = (um[4] || um[5] || '').trim();
    const c2 = (um[6] || '').trim();
    const matchedRel = findMatchingRel(t1, c1, t2, c2);

    if (!matchedRel) {
      issues.push({
        type: 'invalid_userelationship',
        message: `USERELATIONSHIP('${t1}'[${c1}], '${t2}'[${c2}]) does not match any discovered relationship in the semantic model.`
      });
    } else {
      userelationshipPairs.push({ t1, c1, t2, c2, matchedRel });
    }
  }

  // 2. Extract and validate CROSSFILTER('T1'[C1], 'T2'[C2], <Direction>)
  const VALID_CROSSFILTER_DIRS = new Set([
    'NONE', 'ONEWAY', 'BOTH', 'ONEWAY_LEFTFILTERSRIGHT', 'ONEWAY_RIGHTFILTERSLEFT'
  ]);
  const disabledRelKeys = new Set();
  const crossFilterPairs = [];
  const crossFilterRe = /\bCROSSFILTER\s*\(\s*(?:'([^']+)'|([A-Za-z_][A-Za-z0-9_]*))\s*\[([^\]]+)\]\s*,\s*(?:'([^']+)'|([A-Za-z_][A-Za-z0-9_]*))\s*\[([^\]]+)\]\s*,\s*([A-Za-z_][A-Za-z0-9_]*)\s*\)/gi;
  let cm;
  while ((cm = crossFilterRe.exec(stripped)) !== null) {
    const t1 = (cm[1] || cm[2] || '').trim();
    const c1 = (cm[3] || '').trim();
    const t2 = (cm[4] || cm[5] || '').trim();
    const c2 = (cm[6] || '').trim();
    const dir = String(cm[7] || '').trim().toUpperCase();
    const matchedRel = findMatchingRel(t1, c1, t2, c2);

    if (!matchedRel) {
      issues.push({
        type: 'invalid_crossfilter',
        message: `CROSSFILTER('${t1}'[${c1}], '${t2}'[${c2}], ${dir}) does not match any discovered relationship in the semantic model.`
      });
      continue;
    }
    if (!VALID_CROSSFILTER_DIRS.has(dir)) {
      issues.push({
        type: 'invalid_crossfilter',
        message: `CROSSFILTER direction "${dir}" is not a valid DAX cross-filter mode.`
      });
      continue;
    }
    crossFilterPairs.push({ t1, c1, t2, c2, dir, matchedRel });
    if (dir === 'NONE') {
      const relKey = `${String(matchedRel.fromTable).toLowerCase()}|${String(matchedRel.fromColumn).toLowerCase()}|${String(matchedRel.toTable).toLowerCase()}|${String(matchedRel.toColumn).toLowerCase()}`;
      disabledRelKeys.add(relKey);
    }
  }

  // 3. Extract and validate TREATAS(<expr>, 'TargetTable'[TargetCol], ...)
  const treatasBridgedPairs = [];
  const treatasRe = /\bTREATAS\s*\(/gi;
  let tm;
  while ((tm = treatasRe.exec(stripped)) !== null) {
    const openIdx = tm.index + tm[0].length - 1;
    const parsed = parseBalancedCallArgs(stripped, openIdx);
    if (!parsed || parsed.args.length < 2) continue;

    const sourceExpr = parsed.args[0];
    const sourceTables = Array.from(extractReferencedUserTablesFromSnippet(sourceExpr, index).values());
    const targetTables = [];
    for (let k = 1; k < parsed.args.length; k++) {
      const colMatch = /^(?:'([^']+)'|([A-Za-z_][A-Za-z0-9_]*))\s*\[([^\]]+)\]$/.exec(parsed.args[k]);
      if (!colMatch) continue;
      const tName = (colMatch[1] || colMatch[2] || '').trim();
      const cName = (colMatch[3] || '').trim();
      const tbl = index.tableMap.get(tName.toLowerCase());
      if (tbl && tbl.columns.has(cName.toLowerCase()) && !isInternalDateTableName(tbl.name)) {
        targetTables.push(tbl.name);
      }
    }

    for (const st of sourceTables) {
      for (const tt of targetTables) {
        if (st.toLowerCase() !== tt.toLowerCase()) {
          treatasBridgedPairs.push([st.toLowerCase(), tt.toLowerCase()]);
        }
      }
    }
  }

  const isPairBridgedByTreatas = (tableA, tableB) => {
    const a = tableA.toLowerCase();
    const b = tableB.toLowerCase();
    return treatasBridgedPairs.some(([s, t]) => (s === a && t === b) || (s === b && t === a));
  };

  // 4. Collect all user tables referenced in the DAX query
  const referencedUserTables = extractReferencedUserTablesFromSnippet(stripped, index);
  const tableList = Array.from(referencedUserTables.values());

  if (tableList.length >= 2 && queryUsesRelationshipPropagation(stripped, index)) {
    // Filter out any relationships explicitly disabled via CROSSFILTER(..., NONE)
    const effectiveRels = (schema.relationships || []).filter((r) => {
      if (!r) return false;
      const relKey = `${String(r.fromTable || '').toLowerCase()}|${String(r.fromColumn || '').toLowerCase()}|${String(r.toTable || '').toLowerCase()}|${String(r.toColumn || '').toLowerCase()}`;
      return !disabledRelKeys.has(relKey);
    });

    const graph = buildRelationshipGraph(schema.tables || [], effectiveRels);
    const analysis = graph.analyzeTableSet(tableList);

    const edgeMatchesUseRel = (edge) => {
      const ft = edge.fromTable.toLowerCase();
      const fc = edge.fromColumn.toLowerCase();
      const tt = edge.toTable.toLowerCase();
      const tc = edge.toColumn.toLowerCase();
      return userelationshipPairs.some(
        (u) =>
          (u.t1.toLowerCase() === ft && u.c1.toLowerCase() === fc && u.t2.toLowerCase() === tt && u.c2.toLowerCase() === tc) ||
          (u.t2.toLowerCase() === ft && u.c2.toLowerCase() === fc && u.t1.toLowerCase() === tt && u.c1.toLowerCase() === tc)
      );
    };

    const pairActivatedByUseRel = (pair) => {
      return pair.inactiveOnlyPaths.some((path) =>
        path.edges.every((edge) => edge.isActive || edgeMatchesUseRel(edge))
      );
    };

    const pairExplicitlyDisambiguatedByUseRel = (pair) => {
      return pair.allPaths.some((path) => path.edges.some((edge) => edgeMatchesUseRel(edge)));
    };

    for (const pair of analysis.missingPathPairs) {
      if (isPairBridgedByTreatas(pair.tableA, pair.tableB)) {
        continue;
      }
      issues.push({
        type: 'missing_relationship_path',
        tables: [pair.tableA, pair.tableB],
        message: `No relationship path exists between '${pair.tableA}' and '${pair.tableB}'. Disconnected tables cannot be combined without a model relationship.`
      });
    }

    for (const pair of analysis.inactiveOnlyPairs) {
      if (isPairBridgedByTreatas(pair.tableA, pair.tableB)) {
        continue;
      }
      if (!pairActivatedByUseRel(pair)) {
        issues.push({
          type: 'inactive_relationship_not_activated',
          tables: [pair.tableA, pair.tableB],
          message: `Tables '${pair.tableA}' and '${pair.tableB}' are connected only via inactive relationship(s), which do not propagate filters unless explicitly activated with USERELATIONSHIP(...).`
        });
      }
    }

    for (const pair of analysis.ambiguousPairs) {
      if (isPairBridgedByTreatas(pair.tableA, pair.tableB)) {
        continue;
      }
      if (!pair.hasActivePath && pairActivatedByUseRel(pair)) {
        continue;
      }
      if (pair.hasActivePath && pairExplicitlyDisambiguatedByUseRel(pair)) {
        continue;
      }
      // Check if directional filter propagation yields a single unambiguous active path
      const directedAB = graph.findPaths(pair.tableA, pair.tableB, {
        includeInactive: false,
        respectDirection: true
      });
      const directedBA = graph.findPaths(pair.tableB, pair.tableA, {
        includeInactive: false,
        respectDirection: true
      });
      if (directedAB.length <= 1 && directedBA.length <= 1 && (directedAB.length + directedBA.length) === 1) {
        continue;
      }
      issues.push({
        type: 'ambiguous_relationship_path',
        tables: [pair.tableA, pair.tableB],
        message: `Multiple relationship paths exist between '${pair.tableA}' and '${pair.tableB}'. Clarify which relationship path should be used.`
      });
    }
  }

  const hasHardInvalid = issues.some((i) => i.type !== 'ambiguous_relationship_path');
  const hasUncertain = issues.some((i) => i.type === 'ambiguous_relationship_path');
  const status = hasHardInvalid ? 'invalid' : (hasUncertain ? 'uncertain' : 'valid');

  return { valid: status === 'valid', status, uncertain: status === 'uncertain', issues };
}

module.exports = {
  DOMAIN_BUSINESS_CONCEPTS,
  filterUserTables,
  buildSchemaIndex,
  detectUnsupportedConcepts,
  classifyConceptGrounding,
  isDateIntelligenceQuestion,
  validateDaxAgainstSchema,
  validateRelationshipGrounding,
  validateIntentToSchemaGrounding,
  evaluatePreExecutionGate,
  validateAskGrounding,
  executeGroundedAsk
};
