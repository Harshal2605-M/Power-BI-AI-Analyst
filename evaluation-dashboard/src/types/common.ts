export type ArtifactStatus = 'loaded' | 'unavailable' | 'error';

export type ArtifactLoadResult<T> =
  | {
      status: 'loaded';
      data: T;
      sourcePath: string;
      loadedAt: string;
      warnings: string[];
    }
  | {
      status: 'unavailable';
      sourcePath: string;
      reason: string;
    }
  | {
      status: 'error';
      sourcePath: string;
      reason: string;
    };

export interface MetricFraction {
  numerator: number | null;
  denominator: number | null;
  percentage: number | null;
  unavailableReason?: string;
}

export interface ArtifactDescriptor {
  id: string;
  label: string;
  phase: 'golden_dataset' | 'phase3' | 'phase4' | 'phase5' | 'generalization' | 'methodology';
  path: string;
  format: 'json' | 'jsonl' | 'csv' | 'md';
  available: boolean;
  note?: string;
}
