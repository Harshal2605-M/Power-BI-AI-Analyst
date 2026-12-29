import type { DaxResult } from '../../db/daxEngine';
import type { AnalyzedColumn, AnalyzedResult, ColumnKind, DateGranularity, ResultShape } from './types';

export interface ParsedDateInfo {
  timestamp: number;
  hasTime: boolean;
  granularity: DateGranularity;
}

const MONTH_NAME_MAP: Record<string, number> = {
  jan: 0, january: 0,
  feb: 1, february: 1,
  mar: 2, march: 2,
  apr: 3, april: 3,
  may: 4,
  jun: 5, june: 5,
  jul: 6, july: 6,
  aug: 7, august: 7,
  sep: 8, sept: 8, september: 8,
  oct: 9, october: 9,
  nov: 10, november: 10,
  dec: 11, december: 11
};

/**
 * Safely parse a numeric value without silently turning null/undefined/NaN into 0.
 */
export function parseNumericValue(val: unknown): number | null {
  if (val === null || val === undefined || val === '' || typeof val === 'boolean') {
    return null;
  }
  if (typeof val === 'number') {
    return Number.isFinite(val) ? val : null;
  }
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return null;
    const cleaned = trimmed.replace(/[$,%\s,]/g, '');
    if (!/^[-+]?(\d+(\.\d+)?|\.\d+)$/.test(cleaned)) return null;
    const num = Number(cleaned);
    return Number.isFinite(num) ? num : null;
  }
  return null;
}

/**
 * Safely parse date/datetime values in common Power BI / ISO / human-readable formats.
 * Rejects plain numbers so numeric metrics are never mistaken for dates.
 */
export function parseDateValue(val: unknown): ParsedDateInfo | null {
  if (val === null || val === undefined || typeof val === 'number' || typeof val === 'boolean') {
    return null;
  }
  if (val instanceof Date) {
    const ms = val.getTime();
    if (Number.isNaN(ms)) return null;
    const hasTime = val.getUTCHours() !== 0 || val.getUTCMinutes() !== 0 || val.getUTCSeconds() !== 0;
    return { timestamp: ms, hasTime, granularity: hasTime ? 'datetime' : 'daily' };
  }
  if (typeof val !== 'string') return null;
  const s = val.trim();
  if (!s) return null;

  // ISO date or datetime: YYYY-MM-DD or YYYY-MM-DDTHH:mm:ss...
  const isoMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s](\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(s);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      const hh = isoMatch[4] ? Number(isoMatch[4]) : 0;
      const mm = isoMatch[5] ? Number(isoMatch[5]) : 0;
      const ss = isoMatch[6] ? Number(isoMatch[6]) : 0;
      const ms = Date.UTC(y, m - 1, d, hh, mm, ss);
      const probe = new Date(ms);
      if (probe.getUTCFullYear() === y && probe.getUTCMonth() === m - 1 && probe.getUTCDate() === d) {
        const hasTime = Boolean(isoMatch[4]) && (hh !== 0 || mm !== 0 || ss !== 0);
        return { timestamp: ms, hasTime, granularity: hasTime ? 'datetime' : 'daily' };
      }
    }
    return null;
  }

  // YYYY-MM or YYYY/MM
  const ymMatch = /^(\d{4})[-/](\d{1,2})$/.exec(s);
  if (ymMatch) {
    const y = Number(ymMatch[1]);
    const m = Number(ymMatch[2]);
    if (m >= 1 && m <= 12) {
      return { timestamp: Date.UTC(y, m - 1, 1), hasTime: false, granularity: 'monthly' };
    }
    return null;
  }

  // Quarter formats: Q1 2025 or 2025-Q1 or 2025 Q1
  const qMatch = /^(?:Q([1-4])\s*[-/]?\s*(\d{4})|(\d{4})\s*[-/]?\s*Q([1-4]))$/i.exec(s);
  if (qMatch) {
    const q = Number(qMatch[1] || qMatch[4]);
    const y = Number(qMatch[2] || qMatch[3]);
    return { timestamp: Date.UTC(y, (q - 1) * 3, 1), hasTime: false, granularity: 'quarterly' };
  }

  // Month YYYY or Mon YYYY (e.g. "Jan 2025", "January 2025")
  const monYrMatch = /^([A-Za-z]+)\s+(\d{4})$/.exec(s);
  if (monYrMatch) {
    const mIdx = MONTH_NAME_MAP[monYrMatch[1].toLowerCase()];
    const y = Number(monYrMatch[2]);
    if (mIdx !== undefined && y >= 1900 && y <= 2200) {
      return { timestamp: Date.UTC(y, mIdx, 1), hasTime: false, granularity: 'monthly' };
    }
  }

  return null;
}

function inferSeriesDateGranularity(parsedDates: ParsedDateInfo[]): DateGranularity {
  if (parsedDates.length === 0) return 'unknown';
  if (parsedDates.some((d) => d.hasTime)) return 'datetime';
  if (parsedDates.some((d) => d.granularity === 'quarterly')) return 'quarterly';
  if (parsedDates.every((d) => d.granularity === 'monthly')) return 'monthly';

  const uniqueMs = Array.from(new Set(parsedDates.map((d) => d.timestamp))).sort((a, b) => a - b);
  if (uniqueMs.length <= 1) return 'daily';

  const allFirstOfMonth = uniqueMs.every((ms) => new Date(ms).getUTCDate() === 1);
  if (allFirstOfMonth) {
    const avgGapDays = (uniqueMs[uniqueMs.length - 1] - uniqueMs[0]) / (86400000 * (uniqueMs.length - 1));
    if (avgGapDays >= 350) return 'yearly';
    if (avgGapDays >= 80 && avgGapDays <= 100) return 'quarterly';
    return 'monthly';
  }

  const avgGapDays = (uniqueMs[uniqueMs.length - 1] - uniqueMs[0]) / (86400000 * (uniqueMs.length - 1));
  if (avgGapDays >= 27 && avgGapDays <= 32) return 'monthly';
  if (avgGapDays >= 80 && avgGapDays <= 100) return 'quarterly';
  if (avgGapDays >= 355 && avgGapDays <= 375) return 'yearly';
  return 'daily';
}

function isYearColumn(colName: string, values: number[]): boolean {
  if (values.length === 0) return false;
  const lower = colName.toLowerCase();
  const allFourDigitYears = values.every((v) => Number.isInteger(v) && v >= 1900 && v <= 2150);
  if (!allFourDigitYears) return false;
  return /\b(year|yr|fiscal_?year)\b/i.test(lower) || values.length >= 2;
}

export function analyzeQueryResult(result: DaxResult | null | undefined): AnalyzedResult {
  if (!result || !Array.isArray(result.columns) || !Array.isArray(result.rows) || result.rows.length === 0 || result.columns.length === 0) {
    return {
      rowCount: 0,
      columnCount: result?.columns?.length ?? 0,
      columns: [],
      numericColumns: [],
      dateColumns: [],
      categoricalColumns: [],
      primaryDateColumn: null,
      primaryCategoryColumn: null,
      primaryMeasureColumn: null,
      shape: 'empty',
      hasNulls: false,
      isEmpty: true
    };
  }

  const rows = result.rows;
  const colNames = result.columns;
  let anyNulls = false;

  const analyzedCols: AnalyzedColumn[] = colNames.map((name) => {
    let nonNullCount = 0;
    let nullCount = 0;
    const rawValues: unknown[] = [];
    const numericVals: number[] = [];
    const parsedDates: ParsedDateInfo[] = [];
    let boolCount = 0;
    let percentStringCount = 0;
    let currencyStringCount = 0;

    for (const row of rows) {
      const val = row ? row[name] : undefined;
      if (val === null || val === undefined || val === '') {
        nullCount++;
        anyNulls = true;
        continue;
      }
      nonNullCount++;
      rawValues.push(val);

      if (typeof val === 'boolean') {
        boolCount++;
        continue;
      }

      if (typeof val === 'string') {
        if (val.includes('%')) percentStringCount++;
        if (/^\s*[$€£¥]/.test(val)) currencyStringCount++;
      }

      const dInfo = parseDateValue(val);
      if (dInfo) {
        parsedDates.push(dInfo);
        continue;
      }

      const num = parseNumericValue(val);
      if (num !== null) {
        numericVals.push(num);
      }
    }

    const uniqueCount = new Set(rawValues.map((v) => String(v))).size;
    let kind: ColumnKind;

    if (nonNullCount === 0) {
      kind = 'unknown';
    } else if (parsedDates.length >= Math.max(1, Math.ceil(nonNullCount * 0.8))) {
      kind = 'date';
    } else if (numericVals.length >= Math.max(1, Math.ceil(nonNullCount * 0.8))) {
      if (isYearColumn(name, numericVals) && colNames.length > 1) {
        kind = 'date';
        for (const y of numericVals) {
          parsedDates.push({ timestamp: Date.UTC(y, 0, 1), hasTime: false, granularity: 'yearly' });
        }
      } else {
        kind = 'numeric';
      }
    } else if (boolCount === nonNullCount) {
      kind = 'boolean';
    } else {
      kind = 'categorical';
    }

    const minNumeric = kind === 'numeric' && numericVals.length > 0 ? Math.min(...numericVals) : null;
    const maxNumeric = kind === 'numeric' && numericVals.length > 0 ? Math.max(...numericVals) : null;
    const hasNegative = kind === 'numeric' && numericVals.some((n) => n < 0);

    const lowerName = name.toLowerCase();
    const isPercentLike =
      percentStringCount > 0 ||
      /\b(rate|percent|pct|ratio|share|margin|growth)\b|%/i.test(lowerName);
    const isCurrencyLike =
      currencyStringCount > 0 ||
      /\b(revenue|sales|amount|price|cost|profit|budget|income|expense|spend)\b|\$/i.test(lowerName);

    let minDateMs: number | null = null;
    let maxDateMs: number | null = null;
    let dateGranularity: DateGranularity = 'unknown';
    let isChronological = true;
    let hasDuplicateDates = false;

    if (kind === 'date' && parsedDates.length > 0) {
      const timestamps = parsedDates.map((d) => d.timestamp);
      minDateMs = Math.min(...timestamps);
      maxDateMs = Math.max(...timestamps);
      dateGranularity = parsedDates.every((d) => d.granularity === 'yearly')
        ? 'yearly'
        : inferSeriesDateGranularity(parsedDates);
      const uniqueTs = new Set(timestamps);
      hasDuplicateDates = uniqueTs.size < timestamps.length;
      for (let i = 1; i < timestamps.length; i++) {
        if (timestamps[i] < timestamps[i - 1]) {
          isChronological = false;
          break;
        }
      }
    }

    return {
      name,
      kind,
      nonNullCount,
      nullCount,
      uniqueCount,
      minNumeric,
      maxNumeric,
      hasNegative,
      isPercentLike,
      isCurrencyLike,
      minDateMs,
      maxDateMs,
      dateGranularity,
      isChronological,
      hasDuplicateDates
    };
  });

  const numericColumns = analyzedCols.filter((c) => c.kind === 'numeric');
  const dateColumns = analyzedCols.filter((c) => c.kind === 'date');
  const categoricalColumns = analyzedCols.filter((c) => c.kind === 'categorical' || c.kind === 'boolean');

  const primaryDateColumn = dateColumns[0] ?? null;
  const primaryCategoryColumn = categoricalColumns[0] ?? null;
  const primaryMeasureColumn = numericColumns[0] ?? null;

  let shape: ResultShape;
  if (rows.length === 1 && numericColumns.length === 1 && colNames.length <= 2) {
    shape = 'scalar';
  } else if (rows.length === 1 && numericColumns.length >= 2 && colNames.length <= 4) {
    shape = 'multi_kpi';
  } else if (primaryDateColumn && numericColumns.length === 1 && categoricalColumns.length === 0) {
    shape = 'time_series';
  } else if (primaryDateColumn && numericColumns.length >= 2 && categoricalColumns.length === 0) {
    shape = 'multi_series_time';
  } else if (primaryDateColumn && numericColumns.length >= 1 && categoricalColumns.length === 1 && categoricalColumns[0].uniqueCount <= 8) {
    shape = 'multi_series_time';
  } else if (primaryCategoryColumn && numericColumns.length === 1 && categoricalColumns.length === 1) {
    shape = 'categorical_single';
  } else if (primaryCategoryColumn && numericColumns.length >= 2 && categoricalColumns.length === 1) {
    shape = 'categorical_multi';
  } else if (
    categoricalColumns.length === 2 &&
    numericColumns.length === 1 &&
    categoricalColumns[0].uniqueCount <= 20 &&
    categoricalColumns[1].uniqueCount <= 8
  ) {
    shape = 'categorical_grouped';
  } else if (!primaryDateColumn && categoricalColumns.length === 0 && numericColumns.length >= 2) {
    shape = 'relationship';
  } else {
    shape = 'detailed_table';
  }

  return {
    rowCount: rows.length,
    columnCount: colNames.length,
    columns: analyzedCols,
    numericColumns,
    dateColumns,
    categoricalColumns,
    primaryDateColumn,
    primaryCategoryColumn,
    primaryMeasureColumn,
    shape,
    hasNulls: anyNulls,
    isEmpty: false
  };
}
