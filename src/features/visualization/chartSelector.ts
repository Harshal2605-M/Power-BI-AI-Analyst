import type {
  AnalyticalIntent,
  AnalyzedResult,
  ChartRecommendation,
  ChartTypeOption,
  ChartValidationResult,
  ConcreteChartType
} from './types';

export function validateChartData(
  analysis: AnalyzedResult,
  chartType: ConcreteChartType
): ChartValidationResult {
  if (analysis.isEmpty || analysis.rowCount === 0) {
    return { valid: false, reason: 'Query returned no rows to visualize.' };
  }

  if (chartType === 'table') {
    return { valid: true, reason: null };
  }

  if (analysis.numericColumns.length === 0) {
    return {
      valid: false,
      reason: 'No valid numeric measure column was found in the result. View the Data Grid instead.'
    };
  }

  const hasUsableNumeric = analysis.numericColumns.some((c) => c.nonNullCount > 0);
  if (!hasUsableNumeric) {
    return {
      valid: false,
      reason: 'All numeric values in the result are null or invalid. View the Data Grid instead.'
    };
  }

  if (chartType === 'line' || chartType === 'area') {
    if (analysis.dateColumns.length === 0 && analysis.categoricalColumns.length === 0) {
      return {
        valid: false,
        reason: 'Line and area charts require a valid date or ordered category axis.'
      };
    }
    if (analysis.rowCount < 2) {
      return {
        valid: false,
        reason: 'At least 2 data points are required to plot a line or area chart.'
      };
    }
    if (analysis.dateColumns.length > 0 && analysis.dateColumns[0].nonNullCount < 2) {
      return {
        valid: false,
        reason: 'Date column has fewer than 2 valid parsed dates.'
      };
    }
  }

  if (chartType === 'donut' || chartType === 'pie') {
    const dim = analysis.primaryCategoryColumn || analysis.primaryDateColumn;
    if (!dim) {
      return { valid: false, reason: `${chartType === 'pie' ? 'Pie' : 'Donut'} charts require a categorical dimension.` };
    }
    if (analysis.numericColumns.length > 1 || analysis.categoricalColumns.length > 1) {
      return { valid: false, reason: `${chartType === 'pie' ? 'Pie' : 'Donut'} charts support a single category dimension and single numeric measure.` };
    }
    if (dim.uniqueCount > 8) {
      return {
        valid: false,
        reason: `Too many categories (${dim.uniqueCount}) for a readable ${chartType} chart (max 8). Try Bar or Data Grid.`
      };
    }
    if (analysis.primaryMeasureColumn?.hasNegative) {
      return {
        valid: false,
        reason: `${chartType === 'pie' ? 'Pie' : 'Donut'} charts cannot accurately represent negative values.`
      };
    }
  }

  if (chartType === 'scatter') {
    if (analysis.numericColumns.length < 2) {
      return { valid: false, reason: 'Scatter plots require at least 2 numeric columns.' };
    }
    if (analysis.rowCount < 2) {
      return { valid: false, reason: 'Scatter plots require at least 2 data points.' };
    }
  }

  if (chartType === 'bar' || chartType === 'column') {
    const dim = analysis.primaryCategoryColumn || analysis.primaryDateColumn;
    if (!dim) {
      return { valid: false, reason: 'Bar and column charts require a category or date axis.' };
    }
    if (dim.uniqueCount > 60 && analysis.shape !== 'time_series') {
      return {
        valid: false,
        reason: `Too many distinct categories (${dim.uniqueCount}) to display cleanly in a bar/column chart. Use Data Grid.`
      };
    }
  }

  return { valid: true, reason: null };
}

export function recommendChart(
  analysis: AnalyzedResult,
  intent: AnalyticalIntent
): ChartRecommendation {
  const warnings: string[] = [];

  if (analysis.isEmpty) {
    return {
      recommendedType: 'table',
      compatibleTypes: ['table'],
      reason: 'Result set is empty.',
      warnings
    };
  }

  if (analysis.shape === 'scalar' || analysis.shape === 'multi_kpi' || intent === 'kpi') {
    return {
      recommendedType: 'kpi',
      compatibleTypes: ['table'],
      reason: 'Single-row summary metrics are best presented as KPI cards.',
      warnings
    };
  }

  if (analysis.numericColumns.length === 0) {
    return {
      recommendedType: 'table',
      compatibleTypes: ['table'],
      reason: 'Result has no numeric columns; displaying Data Grid.',
      warnings: ['No numeric measure columns detected.']
    };
  }

  const hasDate = analysis.dateColumns.length > 0;
  const hasCategory = analysis.categoricalColumns.length > 0;
  const catCount = analysis.primaryCategoryColumn?.uniqueCount ?? 0;

  if (analysis.shape === 'detailed_table' || intent === 'detail') {
    return {
      recommendedType: 'table',
      compatibleTypes: ['table'],
      reason: 'Detailed multi-column records are clearest in a searchable Data Grid.',
      warnings
    };
  }

  // Time-series / trend / time_comparison
  if ((intent === 'trend' || intent === 'time_comparison') && hasDate && analysis.rowCount >= 2) {
    const isSingleContinuous =
      analysis.numericColumns.length === 1 &&
      !hasCategory &&
      analysis.rowCount >= 4 &&
      !analysis.hasNulls;

    const compatible: ChartTypeOption[] = ['auto', 'line', 'area', 'column', 'bar', 'table'];
    return {
      recommendedType: isSingleContinuous && intent === 'trend' ? 'line' : 'line',
      compatibleTypes: compatible,
      reason: 'Chronological date series detected; plotting time-series trend with adaptive date ticks.',
      warnings: analysis.hasNulls ? ['Missing/null values are preserved as gaps rather than zero.'] : []
    };
  }

  // Correlation / Scatter
  if (intent === 'correlation' && analysis.numericColumns.length >= 2 && analysis.rowCount >= 3) {
    return {
      recommendedType: 'scatter',
      compatibleTypes: ['auto', 'scatter', 'line', 'table'],
      reason: 'Two or more numeric columns without categories suit a scatter relationship plot.',
      warnings
    };
  }

  // Composition
  if (intent === 'composition' && hasCategory) {
    const canDonut =
      analysis.numericColumns.length === 1 &&
      catCount >= 2 &&
      catCount <= 7 &&
      !analysis.primaryMeasureColumn?.hasNegative;
    if (canDonut) {
      return {
        recommendedType: 'donut',
        compatibleTypes: ['auto', 'donut', 'pie', 'bar', 'column', 'table'],
        reason: `Small category count (${catCount}) with non-negative values suits a donut composition chart.`,
        warnings
      };
    }
    return {
      recommendedType: 'bar',
      compatibleTypes: ['auto', 'bar', 'column', 'table'],
      reason: 'Horizontal bar chart keeps larger or multi-series breakdowns legible.',
      warnings
    };
  }

  // Ranking
  if (intent === 'ranking' && (hasCategory || hasDate)) {
    return {
      recommendedType: 'bar',
      compatibleTypes: ['auto', 'bar', 'column', 'table'],
      reason: 'Horizontal bar chart optimizes label readability for ranked items.',
      warnings
    };
  }

  // Distribution
  if (intent === 'distribution' && (hasCategory || hasDate)) {
    return {
      recommendedType: 'column',
      compatibleTypes: ['auto', 'column', 'bar', 'table'],
      reason: 'Column chart displays distribution buckets clearly.',
      warnings
    };
  }

  // Grouped / 2-category comparison
  if (analysis.shape === 'categorical_grouped') {
    return {
      recommendedType: catCount > 8 ? 'bar' : 'column',
      compatibleTypes: ['auto', 'column', 'bar', 'table'],
      reason: 'Two categorical dimensions detected; displaying grouped multi-series comparison.',
      warnings
    };
  }

  // Category comparison fallback
  if (hasCategory) {
    if (catCount > 50) {
      return {
        recommendedType: 'table',
        compatibleTypes: ['table'],
        reason: `High category cardinality (${catCount} items) is best explored in the Data Grid.`,
        warnings
      };
    }
    const useHorizontal = catCount > 8 || analysis.numericColumns.length > 2;
    const highCardinalityWarnings = catCount > 20
      ? [`Showing top 20 of ${catCount} categories sorted by ${analysis.primaryMeasureColumn?.name || 'value'} for readability.`]
      : [];
    const compatible: ChartTypeOption[] =
      catCount <= 8 && analysis.numericColumns.length === 1 && analysis.categoricalColumns.length === 1 && !analysis.primaryMeasureColumn?.hasNegative
        ? ['auto', 'column', 'bar', 'donut', 'pie', 'table']
        : ['auto', 'column', 'bar', 'table'];

    return {
      recommendedType: useHorizontal ? 'bar' : 'column',
      compatibleTypes: compatible,
      reason: useHorizontal
        ? 'Horizontal bar chart prevents label crowding across categories.'
        : 'Column chart compares values cleanly across categories.',
      warnings: [...warnings, ...highCardinalityWarnings]
    };
  }

  return {
    recommendedType: 'table',
    compatibleTypes: ['table'],
    reason: 'Result structure is best represented as a Data Grid.',
    warnings
  };
}
