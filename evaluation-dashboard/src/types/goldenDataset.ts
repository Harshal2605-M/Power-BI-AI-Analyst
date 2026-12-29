export type ValidationType = 'exact_match' | 'expected_behavior' | 'multi_turn_behavior';

export interface GoldenDatasetValidationRule {
  type: ValidationType;
  [key: string]: unknown;
}

export interface GoldenDatasetRecord {
  id: string;
  category: string;
  difficulty: string;
  question: string;
  expected_intent: string;
  target_model: string;
  required_schema: string[];
  reference_dax: string | null;
  expected_result: unknown;
  validation: GoldenDatasetValidationRule;
  ground_truth_source: string;
  verification_status: string;
  eligible_for_initial_score: boolean;
  notes: string;
}

export interface SourceValidationSummary {
  source_file: string;
  rows: number;
  columns: number;
  null_cells: number;
  duplicate_complete_rows: number;
  regions: Record<string, number>;
  services: Record<string, number>;
  date_min: string;
  date_max: string;
  usage_equals_demand_all_rows: boolean;
  total_usage: number;
  total_demand: number;
  query1_assessment: string;
  limitations: string[];
}
