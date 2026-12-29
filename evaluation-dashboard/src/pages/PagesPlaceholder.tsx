import React from 'react';
import { PhasePlaceholder } from '@/components/common/PhasePlaceholder';

export const Phase5Evaluation: React.FC = () => (
  <PhasePlaceholder
    title="Phase 5 – Live Semantic Execution"
    description="Phase 1 foundation shell for Pilot 1, Batch 2, and Batch 3 live Power BI semantic execution results."
  />
);

export const FailureAnalysis: React.FC = () => (
  <PhasePlaceholder
    title="Failure Analysis"
    description="Phase 1 foundation shell for generation, grounding, runtime, and comparator failure analysis."
  />
);

export const AmbiguityAnalysis: React.FC = () => (
  <PhasePlaceholder
    title="Ambiguity & Review Analysis"
    description="Phase 1 foundation shell for NEEDS_REVIEW, INCONCLUSIVE, and unsupported/ambiguous refusal analysis."
  />
);

export const Methodology: React.FC = () => (
  <PhasePlaceholder
    title="Evaluation Methodology"
    description="Phase 1 foundation shell for the 8-stage evaluation pipeline, comparator rules, and safety gates."
  />
);

export const Reports: React.FC = () => (
  <PhasePlaceholder
    title="Evaluation Reports"
    description="Phase 1 foundation shell for read-only inspection and download of verified source artifacts."
  />
);
