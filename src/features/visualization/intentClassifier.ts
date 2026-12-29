import type { AnalyticalIntent, AnalyzedResult } from './types';

/**
 * Deterministically classify analytical intent from the user question and
 * fall back to the analyzed query result structure when the question is ambiguous.
 */
export function classifyAnalyticalIntent(question: string, analysis: AnalyzedResult): AnalyticalIntent {
  if (analysis.isEmpty) return 'detail';
  if (analysis.shape === 'scalar' || analysis.shape === 'multi_kpi') return 'kpi';

  const q = String(question || '').toLowerCase();

  if (/\b(yoy|mom|qoq|year[- ]over[- ]year|month[- ]over[- ]month|quarter[- ]over[- ]quarter|previous\s+(?:month|quarter|year)|prior\s+(?:month|quarter|year)|same\s+period)\b/i.test(q)) {
    if (analysis.dateColumns.length > 0 || analysis.numericColumns.length >= 2) {
      return 'time_comparison';
    }
  }

  if (/\b(trend|over time|timeline|trajectory|monthly|quarterly|yearly|daily|weekly|by\s+(?:date|month|quarter|year|week)|rolling|trailing)\b/i.test(q)) {
    if (analysis.dateColumns.length > 0) {
      return 'trend';
    }
  }

  if (/\b(top\s+\d+|bottom\s+\d+|highest|lowest|largest|smallest|most|least|best|worst|rank|ranking)\b/i.test(q)) {
    if (analysis.numericColumns.length > 0) {
      return 'ranking';
    }
  }

  if (/\b(share|proportion|composition|breakdown|split|percent(?:age)?\s+of|mix)\b/i.test(q)) {
    if (analysis.categoricalColumns.length > 0 && analysis.numericColumns.length > 0) {
      return 'composition';
    }
  }

  if (/\b(correlation|scatter|relationship\s+between|against)\b/i.test(q)) {
    if (analysis.numericColumns.length >= 2) {
      return 'correlation';
    }
  }

  if (/\b(distribution|histogram|frequency|spread|buckets?)\b/i.test(q)) {
    if (analysis.numericColumns.length > 0) {
      return 'distribution';
    }
  }

  if (/\b(list|all\s+records|all\s+rows|details|detailed|raw\s+data|table)\b/i.test(q)) {
    return 'detail';
  }

  // Structural fallback based on analyzed result shape
  if (analysis.shape === 'time_series' || analysis.shape === 'multi_series_time') {
    return 'trend';
  }
  if (analysis.shape === 'categorical_single' || analysis.shape === 'categorical_multi') {
    return 'category_comparison';
  }
  if (analysis.shape === 'relationship') {
    return 'correlation';
  }
  return 'detail';
}
