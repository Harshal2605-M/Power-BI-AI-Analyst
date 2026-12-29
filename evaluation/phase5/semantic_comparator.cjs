/**
 * Phase 5 — Model-Agnostic Semantic Result Comparator.
 *
 * Compares expected Golden Dataset results against actual Power BI query results
 * based on structure, canonical grouping keys, data types, and configurable
 * numeric/date tolerances rather than relying exclusively on output column aliases.
 *
 * Never hardcodes dataset-specific table, column, or measure names.
 * Never converts uncertain or ambiguous mappings into PASS.
 */

const { isOrderSensitiveQuery } = require('../phase1/validator.cjs');

const DEFAULT_NUMERIC_TOLERANCE = {
  absolute: 1e-6,
  relative: 1e-6
};

/**
 * Normalize an identifier/alias for comparison (lowercase, strip non-alphanumeric).
 */
function normalizeIdentifier(name) {
  return String(name || '')
    .trim()
    .replace(/^['"]|['"]$/g, '')
    .replace(/[^a-zA-Z0-9]/g, '')
    .toLowerCase();
}

/**
 * Classify a JS value's semantic type for safe column compatibility checks.
 */
function inferValueType(val) {
  if (val === null || val === undefined) return 'null';
  if (typeof val === 'number') return Number.isFinite(val) ? 'number' : 'invalid_number';
  if (typeof val === 'boolean') return 'boolean';
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (/^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)?$/.test(trimmed)) {
      return 'date';
    }
    if (trimmed !== '' && !Number.isNaN(Number(trimmed))) {
      return 'numeric_string';
    }
    return 'string';
  }
  return 'other';
}

function inferColumnType(rows, colName) {
  const types = new Set();
  for (const r of rows) {
    if (!r || typeof r !== 'object') continue;
    const t = inferValueType(r[colName]);
    if (t !== 'null') types.add(t);
  }
  if (types.size === 0) return 'null';
  if (types.size === 1) return Array.from(types)[0];
  if (types.has('number') && types.has('numeric_string')) return 'number';
  return 'mixed';
}

function typesCompatible(t1, t2) {
  if (t1 === 'null' || t2 === 'null') return true;
  if (t1 === t2) return true;
  if ((t1 === 'number' && t2 === 'numeric_string') || (t1 === 'numeric_string' && t2 === 'number')) {
    return true;
  }
  return false;
}

/**
 * Parse a date/datetime string while preserving time components and detecting
 * explicit non-UTC timezone offsets that could cause ambiguous comparisons.
 */
function parseDateValue(val) {
  if (typeof val !== 'string') return { isDate: false };
  const s = val.trim();
  const m = s.match(/^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}:\d{2})(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/);
  if (!m) return { isDate: false };
  const datePart = m[1];
  const timePart = m[2] || null;
  const tzPart = m[3] || null;
  const hasExplicitTime = Boolean(timePart);
  const hasNonZeroTime = Boolean(timePart && timePart !== '00:00:00');
  const hasNonUtcOffset = Boolean(tzPart && tzPart !== 'Z' && tzPart !== '+00:00' && tzPart !== '+0000');
  return {
    isDate: true,
    datePart,
    timePart: hasNonZeroTime ? timePart : null,
    tzPart,
    hasExplicitTime,
    hasNonUtcOffset,
    canonical: hasNonZeroTime ? `${datePart}T${timePart}` : datePart
  };
}

/**
 * Compare two scalar values with explicit BLANK/null vs 0 distinction,
 * configurable numeric tolerance, and strict date/timezone checks.
 */
function compareSemanticValues(expectedVal, actualVal, options = {}) {
  const absTol = typeof options.absolute === 'number' ? options.absolute : DEFAULT_NUMERIC_TOLERANCE.absolute;
  const relTol = typeof options.relative === 'number' ? options.relative : DEFAULT_NUMERIC_TOLERANCE.relative;
  const allowBlankAsZero = Boolean(options.allowBlankAsZero);

  const expIsNull = expectedVal === null || expectedVal === undefined;
  const actIsNull = actualVal === null || actualVal === undefined;

  if (expIsNull && actIsNull) {
    return { match: true };
  }

  if (expIsNull && !actIsNull) {
    if (actualVal === 0) {
      if (allowBlankAsZero) return { match: true, warning: 'BLANK_TREATED_AS_ZERO_BY_RULE' };
      return { match: false, blankZeroMismatch: true, reason: 'Expected BLANK/null, got numeric 0' };
    }
    return { match: false, reason: `Expected BLANK/null, got ${JSON.stringify(actualVal)}` };
  }

  if (!expIsNull && actIsNull) {
    if (expectedVal === 0) {
      if (allowBlankAsZero) return { match: true, warning: 'BLANK_TREATED_AS_ZERO_BY_RULE' };
      return { match: false, blankZeroMismatch: true, reason: 'Expected numeric 0, got BLANK/null (missing COALESCE)' };
    }
    return { match: false, reason: `Expected ${JSON.stringify(expectedVal)}, got BLANK/null` };
  }

  // Numeric comparison (absolute + relative tolerance, no silent rounding)
  if (typeof expectedVal === 'number') {
    const numActual = typeof actualVal === 'number' ? actualVal : Number(actualVal);
    if (typeof actualVal !== 'number' && (actualVal === '' || Number.isNaN(numActual))) {
      return { match: false, reason: `Expected number ${expectedVal}, got non-numeric ${JSON.stringify(actualVal)}` };
    }
    if (!Number.isFinite(expectedVal) || !Number.isFinite(numActual)) {
      return { match: false, reason: `Non-finite numeric value (expected=${expectedVal}, actual=${numActual})` };
    }
    const diff = Math.abs(expectedVal - numActual);
    const scale = Math.max(Math.abs(expectedVal), Math.abs(numActual));
    const allowedTol = Math.max(absTol, relTol * scale);
    if (diff <= allowedTol) {
      return { match: true };
    }
    return {
      match: false,
      reason: `Numeric mismatch: expected ${expectedVal}, actual ${numActual} (diff=${diff}, allowedTolerance=${allowedTol})`
    };
  }

  // Date / datetime comparison
  if (typeof expectedVal === 'string' && typeof actualVal === 'string') {
    const expDate = parseDateValue(expectedVal);
    const actDate = parseDateValue(actualVal);
    if (expDate.isDate || actDate.isDate) {
      if (!expDate.isDate || !actDate.isDate) {
        return { match: false, reason: `Date/string type mismatch: expected ${JSON.stringify(expectedVal)}, actual ${JSON.stringify(actualVal)}` };
      }
      if (expDate.hasNonUtcOffset || actDate.hasNonUtcOffset) {
        if (expDate.tzPart !== actDate.tzPart) {
          return {
            match: false,
            needsReview: true,
            reason: `Ambiguous timezone offset comparison: expected ${JSON.stringify(expectedVal)}, actual ${JSON.stringify(actualVal)}`
          };
        }
      }
      // Naive datetime vs explicit UTC Z (when both specify time components) -> NEEDS_REVIEW
      if (expDate.hasExplicitTime && actDate.hasExplicitTime && expDate.tzPart !== actDate.tzPart) {
        return {
          match: false,
          needsReview: true,
          reason: `Ambiguous naive-vs-timezone datetime comparison: expected ${JSON.stringify(expectedVal)}, actual ${JSON.stringify(actualVal)}`
        };
      }
      if (expDate.canonical === actDate.canonical) {
        return { match: true };
      }
      return { match: false, reason: `Date mismatch: expected ${expDate.canonical}, actual ${actDate.canonical}` };
    }

    if (expectedVal === actualVal) return { match: true };
    return { match: false, reason: `String mismatch: expected ${JSON.stringify(expectedVal)}, actual ${JSON.stringify(actualVal)}` };
  }

  if (expectedVal === actualVal) return { match: true };
  return { match: false, reason: `Value mismatch: expected ${JSON.stringify(expectedVal)}, actual ${JSON.stringify(actualVal)}` };
}

/**
 * Extract quoted aliases from a DAX query in declaration order (best-effort metadata only).
 */
function extractDaxAliases(dax) {
  if (!dax || typeof dax !== 'string') return [];
  const aliases = [];
  const re = /"([^"]+)"\s*,/g;
  let m;
  while ((m = re.exec(dax)) !== null) {
    aliases.push(m[1]);
  }
  return aliases;
}

/**
 * Map expected columns to actual columns safely without arbitrary positional guessing.
 * Priority:
 *  1. Explicitly supplied mapping metadata (options.explicitColumnMap)
 *  2. Exact column name match
 *  3. Normalized identifier match (case/underscore/space insensitive, unique)
 *  4. Single-column scalar/single-row type-compatible 1-to-1 match
 *  5. Multi-column type-partitioned unique match (only when each data type has a unique candidate)
 *
 * Returns { ok, statusOnFailure, mappings, unmappedExpected, extraActual, reason }
 */
function buildSafeColumnMappings({
  expectedCols,
  actualCols,
  expectedRows,
  actualRows,
  explicitColumnMap = null,
  referenceDax = null
}) {
  const mappings = [];
  const usedActual = new Set();
  const unmappedExpected = [];
  const refAliases = extractDaxAliases(referenceDax);

  // 1. Explicit mapping
  if (explicitColumnMap && typeof explicitColumnMap === 'object') {
    for (const expCol of expectedCols) {
      const mapped = explicitColumnMap[expCol];
      if (mapped && actualCols.includes(mapped) && !usedActual.has(mapped)) {
        mappings.push({ expected: expCol, actual: mapped, strategy: 'explicit_mapping' });
        usedActual.add(mapped);
      }
    }
  }

  const mappedExpSet = new Set(mappings.map(m => m.expected));

  // 2. Exact name match
  for (const expCol of expectedCols) {
    if (mappedExpSet.has(expCol)) continue;
    if (actualCols.includes(expCol) && !usedActual.has(expCol)) {
      mappings.push({ expected: expCol, actual: expCol, strategy: 'exact_name' });
      usedActual.add(expCol);
      mappedExpSet.add(expCol);
    }
  }

  // 3. Normalized identifier match (must be unique!)
  for (const expCol of expectedCols) {
    if (mappedExpSet.has(expCol)) continue;
    const normExp = normalizeIdentifier(expCol);
    const candidates = actualCols.filter(a => !usedActual.has(a) && normalizeIdentifier(a) === normExp);
    if (candidates.length === 1) {
      mappings.push({ expected: expCol, actual: candidates[0], strategy: 'normalized_name' });
      usedActual.add(candidates[0]);
      mappedExpSet.add(expCol);
    }
  }

  // 4. Single-column 1-to-1 type-compatible match (e.g., scalar ROW("Alias", expr))
  const remainingExp = expectedCols.filter(c => !mappedExpSet.has(c));
  const remainingAct = actualCols.filter(c => !usedActual.has(c));

  if (remainingExp.length === 1 && remainingAct.length === 1) {
    const expType = inferColumnType(expectedRows, remainingExp[0]);
    const actType = inferColumnType(actualRows, remainingAct[0]);
    if (typesCompatible(expType, actType)) {
      mappings.push({ expected: remainingExp[0], actual: remainingAct[0], strategy: 'single_column_type_compatible' });
      usedActual.add(remainingAct[0]);
      mappedExpSet.add(remainingExp[0]);
    }
  } else if (remainingExp.length > 0 && remainingAct.length > 0) {
    // 5. Type-unique disambiguation (only if exactly 1 remaining expected & 1 remaining actual share a compatible type)
    for (const expCol of [...remainingExp]) {
      const expType = inferColumnType(expectedRows, expCol);
      const compatExpCount = remainingExp.filter(e => typesCompatible(inferColumnType(expectedRows, e), expType)).length;
      const compatActs = remainingAct.filter(a => !usedActual.has(a) && typesCompatible(expType, inferColumnType(actualRows, a)));
      if (compatExpCount === 1 && compatActs.length === 1) {
        mappings.push({ expected: expCol, actual: compatActs[0], strategy: 'unique_type_match' });
        usedActual.add(compatActs[0]);
        mappedExpSet.add(expCol);
      }
    }
  }

  for (const expCol of expectedCols) {
    if (!mappedExpSet.has(expCol)) unmappedExpected.push(expCol);
  }
  const extraActual = actualCols.filter(a => !usedActual.has(a));

  if (unmappedExpected.length > 0) {
    return {
      ok: false,
      statusOnFailure: 'NEEDS_REVIEW',
      mappings,
      unmappedExpected,
      extraActual,
      refAliases,
      reason: `Ambiguous or unmapped expected column(s): [${unmappedExpected.join(', ')}] against remaining actual column(s): [${extraActual.join(', ')}]`
    };
  }

  return {
    ok: true,
    mappings,
    unmappedExpected: [],
    extraActual,
    refAliases,
    reason: null
  };
}

function buildCanonicalGroupKey(row, groupCols) {
  return JSON.stringify(groupCols.map(c => {
    const v = row ? row[c] : undefined;
    if (typeof v === 'string') {
      const dv = parseDateValue(v);
      if (dv.isDate) return dv.canonical;
    }
    return v === undefined ? null : v;
  }));
}

/**
 * Compare expected Golden Dataset result against actual query result semantically.
 *
 * @param {*} expectedResult
 * @param {string[]} actualColumns
 * @param {object[]} actualRows
 * @param {object} options
 * @returns {object} Structured comparison result matching the Phase 5 output contract
 */
function compareSemanticResults(expectedResult, actualColumns, actualRows, options = {}) {
  const absTol = typeof options.absoluteTolerance === 'number'
    ? options.absoluteTolerance
    : DEFAULT_NUMERIC_TOLERANCE.absolute;
  const relTol = typeof options.relativeTolerance === 'number'
    ? options.relativeTolerance
    : DEFAULT_NUMERIC_TOLERANCE.relative;
  const allowBlankAsZero = Boolean(options.allowBlankAsZero);
  const generatedDax = options.generatedDax || null;
  const referenceDax = options.referenceDax || null;
  const explicitOrdered = typeof options.ordered === 'boolean'
    ? options.ordered
    : isOrderSensitiveQuery(generatedDax || '');

  const baseResult = {
    status: 'INCONCLUSIVE',
    comparisonType: 'tabular',
    expectedRowCount: 0,
    actualRowCount: Array.isArray(actualRows) ? actualRows.length : 0,
    matchedRows: 0,
    missingGroups: [],
    unexpectedGroups: [],
    duplicateGroupKeys: [],
    columnMappings: [],
    valueMismatches: [],
    numericTolerance: { absolute: absTol, relative: relTol },
    blankZeroMismatches: [],
    warnings: [],
    reason: ''
  };

  try {
    if (expectedResult === null || expectedResult === undefined) {
      return {
        ...baseResult,
        status: 'INCONCLUSIVE',
        reason: 'Missing expected result evidence (expectedResult is null or undefined).'
      };
    }

    if (!Array.isArray(actualColumns) || !Array.isArray(actualRows)) {
      return {
        ...baseResult,
        status: 'INCONCLUSIVE',
        reason: 'Malformed actual result payload: actualColumns and actualRows must be arrays.'
      };
    }

    for (const r of actualRows) {
      if (!r || typeof r !== 'object' || Array.isArray(r)) {
        return {
          ...baseResult,
          status: 'INCONCLUSIVE',
          reason: 'Malformed actual result payload: every row must be a non-null object.'
        };
      }
    }

    const expectedRows = Array.isArray(expectedResult) ? expectedResult : [expectedResult];
    baseResult.expectedRowCount = expectedRows.length;

    // Empty result handling
    if (expectedRows.length === 0) {
      baseResult.comparisonType = 'empty';
      if (actualRows.length === 0) {
        return {
          ...baseResult,
          status: 'PASS',
          reason: 'Empty result matched (0 rows returned as expected).'
        };
      }
      return {
        ...baseResult,
        status: 'FAIL',
        reason: `Expected empty result (0 rows), but got ${actualRows.length} row(s).`
      };
    }

    // Validate expectedRows structure
    if (!expectedRows[0] || typeof expectedRows[0] !== 'object' || Array.isArray(expectedRows[0])) {
      return {
        ...baseResult,
        status: 'INCONCLUSIVE',
        reason: 'Malformed expectedResult: rows must be objects.'
      };
    }

    const expectedCols = Object.keys(expectedRows[0]);
    if (expectedCols.length === 0) {
      return {
        ...baseResult,
        status: 'INCONCLUSIVE',
        reason: 'Expected result has zero columns.'
      };
    }

    // Determine comparisonType
    if (expectedRows.length === 1 && expectedCols.length === 1) {
      baseResult.comparisonType = 'scalar';
    } else if (expectedRows.length === 1) {
      baseResult.comparisonType = 'single_row';
    } else {
      // Multi-row: check if there are non-numeric/grouping columns
      const hasGroupingCols = expectedCols.some(c => {
        const t = inferColumnType(expectedRows, c);
        return t === 'string' || t === 'date' || t === 'boolean';
      });
      baseResult.comparisonType = hasGroupingCols ? 'grouped' : 'tabular';
    }

    // Unexpected empty actual result
    if (actualRows.length === 0) {
      return {
        ...baseResult,
        status: 'FAIL',
        reason: `Unexpected empty result: expected ${expectedRows.length} row(s), got 0.`
      };
    }

    // Safe alias-tolerant column mapping
    const mapRes = buildSafeColumnMappings({
      expectedCols,
      actualCols: actualColumns,
      expectedRows,
      actualRows,
      explicitColumnMap: options.explicitColumnMap || null,
      referenceDax
    });
    baseResult.columnMappings = mapRes.mappings;

    if (mapRes.extraActual.length > 0) {
      baseResult.warnings.push(`Extra actual column(s) ignored for value comparison: [${mapRes.extraActual.join(', ')}]`);
    }

    if (!mapRes.ok) {
      return {
        ...baseResult,
        status: mapRes.statusOnFailure,
        reason: mapRes.reason
      };
    }

    const aliasMap = new Map(mapRes.mappings.map(m => [m.expected, m.actual]));
    const hasAliasDiff = mapRes.mappings.some(m => m.expected !== m.actual);
    if (hasAliasDiff) {
      baseResult.warnings.push('Output column aliases differ from expected-result keys (mapped semantically).');
    }

    const groupExpCols = Array.isArray(options.groupColumns) && options.groupColumns.length > 0
      ? options.groupColumns
      : expectedCols.filter(c => {
          const t = inferColumnType(expectedRows, c);
          return t === 'string' || t === 'date' || t === 'boolean';
        });

    // Row-count mismatch check for non-grouped queries
    if (expectedRows.length !== actualRows.length && groupExpCols.length === 0) {
      return {
        ...baseResult,
        status: 'FAIL',
        reason: `Row count mismatch: expected ${expectedRows.length}, actual ${actualRows.length}.`
      };
    }

    const valOpts = { absolute: absTol, relative: relTol, allowBlankAsZero };

    // Ordered comparison (explicit ORDER BY or non-grouped scalar/single_row)
    if (explicitOrdered || (expectedRows.length === 1 && actualRows.length === 1 && groupExpCols.length === 0)) {
      if (expectedRows.length !== actualRows.length) {
        return {
          ...baseResult,
          status: 'FAIL',
          reason: `Row count mismatch: expected ${expectedRows.length}, actual ${actualRows.length}.`
        };
      }

      let matched = 0;
      let needsReview = false;
      for (let i = 0; i < expectedRows.length; i++) {
        let rowOk = true;
        for (const expCol of expectedCols) {
          const actCol = aliasMap.get(expCol);
          const cmp = compareSemanticValues(expectedRows[i][expCol], actualRows[i][actCol], valOpts);
          if (cmp.warning) baseResult.warnings.push(cmp.warning);
          if (!cmp.match) {
            rowOk = false;
            if (cmp.needsReview) needsReview = true;
            if (cmp.blankZeroMismatch) {
              baseResult.blankZeroMismatches.push({ rowIndex: i, expectedColumn: expCol, actualColumn: actCol, reason: cmp.reason });
            }
            baseResult.valueMismatches.push({
              rowIndex: i,
              expectedColumn: expCol,
              actualColumn: actCol,
              expected: expectedRows[i][expCol],
              actual: actualRows[i][actCol],
              reason: cmp.reason
            });
          }
        }
        if (rowOk) matched++;
      }

      baseResult.matchedRows = matched;
      if (baseResult.valueMismatches.length === 0) {
        return {
          ...baseResult,
          status: 'PASS',
          reason: `Matched ${matched}/${expectedRows.length} ${baseResult.comparisonType} row(s) semantically.`
        };
      }
      return {
        ...baseResult,
        status: needsReview ? 'NEEDS_REVIEW' : 'FAIL',
        reason: baseResult.valueMismatches[0].reason
      };
    }

    // Grouped / unordered comparison using canonical grouping keys when grouping columns exist
    if (groupExpCols.length > 0) {
      const groupActCols = groupExpCols.map(c => aliasMap.get(c));

      // Detect duplicate group keys in expected or actual
      const expMap = new Map();
      for (let i = 0; i < expectedRows.length; i++) {
        const key = buildCanonicalGroupKey(expectedRows[i], groupExpCols);
        if (expMap.has(key)) {
          baseResult.duplicateGroupKeys.push({ side: 'expected', key });
        } else {
          expMap.set(key, { row: expectedRows[i], index: i });
        }
      }

      const actMap = new Map();
      for (let i = 0; i < actualRows.length; i++) {
        const key = buildCanonicalGroupKey(actualRows[i], groupActCols);
        if (actMap.has(key)) {
          baseResult.duplicateGroupKeys.push({ side: 'actual', key });
        } else {
          actMap.set(key, { row: actualRows[i], index: i });
        }
      }

      if (baseResult.duplicateGroupKeys.length > 0) {
        return {
          ...baseResult,
          status: 'FAIL',
          reason: `Duplicate grouping key(s) detected: ${baseResult.duplicateGroupKeys.map(d => `${d.side}:${d.key}`).join(', ')}`
        };
      }

      for (const [key] of expMap.entries()) {
        if (!actMap.has(key)) baseResult.missingGroups.push(key);
      }
      for (const [key] of actMap.entries()) {
        if (!expMap.has(key)) baseResult.unexpectedGroups.push(key);
      }

      let matched = 0;
      let needsReview = false;
      for (const [key, expEntry] of expMap.entries()) {
        const actEntry = actMap.get(key);
        if (!actEntry) continue;
        let rowOk = true;
        for (const expCol of expectedCols) {
          const actCol = aliasMap.get(expCol);
          const cmp = compareSemanticValues(expEntry.row[expCol], actEntry.row[actCol], valOpts);
          if (cmp.warning) baseResult.warnings.push(cmp.warning);
          if (!cmp.match) {
            rowOk = false;
            if (cmp.needsReview) needsReview = true;
            if (cmp.blankZeroMismatch) {
              baseResult.blankZeroMismatches.push({ groupKey: key, expectedColumn: expCol, actualColumn: actCol, reason: cmp.reason });
            }
            baseResult.valueMismatches.push({
              groupKey: key,
              expectedColumn: expCol,
              actualColumn: actCol,
              expected: expEntry.row[expCol],
              actual: actEntry.row[actCol],
              reason: cmp.reason
            });
          }
        }
        if (rowOk) matched++;
      }

      baseResult.matchedRows = matched;
      if (baseResult.missingGroups.length > 0 || baseResult.unexpectedGroups.length > 0 || baseResult.valueMismatches.length > 0) {
        const reasons = [];
        if (baseResult.missingGroups.length > 0) reasons.push(`${baseResult.missingGroups.length} missing group(s)`);
        if (baseResult.unexpectedGroups.length > 0) reasons.push(`${baseResult.unexpectedGroups.length} unexpected group(s)`);
        if (baseResult.valueMismatches.length > 0) reasons.push(baseResult.valueMismatches[0].reason);
        return {
          ...baseResult,
          status: needsReview && baseResult.missingGroups.length === 0 && baseResult.unexpectedGroups.length === 0 ? 'NEEDS_REVIEW' : 'FAIL',
          reason: reasons.join('; ')
        };
      }

      return {
        ...baseResult,
        status: 'PASS',
        reason: `All ${matched} grouped row(s) matched semantically.`
      };
    }

    // Unordered multi-row numeric/tabular multiset matching
    const used = new Array(actualRows.length).fill(false);
    let matched = 0;
    let needsReview = false;
    for (let i = 0; i < expectedRows.length; i++) {
      let foundIdx = -1;
      let rowSawNeedsReview = false;
      for (let j = 0; j < actualRows.length; j++) {
        if (used[j]) continue;
        let allOk = true;
        for (const expCol of expectedCols) {
          const actCol = aliasMap.get(expCol);
          const cmp = compareSemanticValues(expectedRows[i][expCol], actualRows[j][actCol], valOpts);
          if (!cmp.match) {
            allOk = false;
            if (cmp.needsReview) rowSawNeedsReview = true;
            break;
          }
        }
        if (allOk) {
          foundIdx = j;
          break;
        }
      }
      if (foundIdx !== -1) {
        used[foundIdx] = true;
        matched++;
      } else {
        if (rowSawNeedsReview) needsReview = true;
        baseResult.valueMismatches.push({
          rowIndex: i,
          expected: expectedRows[i],
          reason: rowSawNeedsReview
            ? `Unordered expected row ${i} encountered ambiguous timezone/value comparison.`
            : `Unordered expected row ${i} not found in actual rows.`
        });
      }
    }

    baseResult.matchedRows = matched;
    if (baseResult.valueMismatches.length > 0) {
      return {
        ...baseResult,
        status: needsReview ? 'NEEDS_REVIEW' : 'FAIL',
        reason: baseResult.valueMismatches[0].reason
      };
    }

    return {
      ...baseResult,
      status: 'PASS',
      reason: `All ${matched} unordered tabular row(s) matched semantically.`
    };
  } catch (err) {
    return {
      ...baseResult,
      status: 'INCONCLUSIVE',
      reason: `Comparator error on payload: ${err.message}`
    };
  }
}

module.exports = {
  DEFAULT_NUMERIC_TOLERANCE,
  normalizeIdentifier,
  parseDateValue,
  compareSemanticValues,
  buildSafeColumnMappings,
  compareSemanticResults
};
