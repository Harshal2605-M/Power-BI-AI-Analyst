export type ColumnKind = 'numeric' | 'date' | 'categorical' | 'boolean' | 'unknown';

export type DateGranularity = 'daily' | 'monthly' | 'quarterly' | 'yearly' | 'datetime' | 'unknown';

export type ResultShape =
  | 'empty'
  | 'scalar'
  | 'multi_kpi'
  | 'time_series'
  | 'multi_series_time'
  | 'categorical_single'
  | 'categorical_multi'
  | 'categorical_grouped'
  | 'relationship'
  | 'detailed_table';

export type AnalyticalIntent =
  | 'trend'
  | 'time_comparison'
  | 'category_comparison'
  | 'ranking'
  | 'composition'
  | 'distribution'
  | 'correlation'
  | 'kpi'
  | 'detail';

export type ChartTypeOption =
  | 'auto'
  | 'line'
  | 'area'
  | 'bar'
  | 'column'
  | 'pie'
  | 'donut'
  | 'scatter'
  | 'table';

export type ConcreteChartType = Exclude<ChartTypeOption, 'auto'>;

export interface AnalyzedColumn {
  name: string;
  kind: ColumnKind;
  nonNullCount: number;
  nullCount: number;
  uniqueCount: number;
  minNumeric: number | null;
  maxNumeric: number | null;
  hasNegative: boolean;
  isPercentLike: boolean;
  isCurrencyLike: boolean;
  minDateMs: number | null;
  maxDateMs: number | null;
  dateGranularity: DateGranularity;
  isChronological: boolean;
  hasDuplicateDates: boolean;
}

export interface AnalyzedResult {
  rowCount: number;
  columnCount: number;
  columns: AnalyzedColumn[];
  numericColumns: AnalyzedColumn[];
  dateColumns: AnalyzedColumn[];
  categoricalColumns: AnalyzedColumn[];
  primaryDateColumn: AnalyzedColumn | null;
  primaryCategoryColumn: AnalyzedColumn | null;
  primaryMeasureColumn: AnalyzedColumn | null;
  shape: ResultShape;
  hasNulls: boolean;
  isEmpty: boolean;
}

export interface ChartRecommendation {
  recommendedType: ConcreteChartType | 'kpi';
  compatibleTypes: ChartTypeOption[];
  reason: string;
  warnings: string[];
}

export interface ChartValidationResult {
  valid: boolean;
  reason: string | null;
}
