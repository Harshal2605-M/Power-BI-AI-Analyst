import type { RouteObject } from 'react-router-dom';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { AmbiguityAnalysis } from '@/pages/AmbiguityAnalysis';
import { FailureAnalysis } from '@/pages/FailureAnalysis';
import { GoldenDataset } from '@/pages/GoldenDataset';
import { Methodology } from '@/pages/Methodology';
import { Overview } from '@/pages/Overview';
import { Phase3Evaluation } from '@/pages/Phase3Evaluation';
import { Phase4Evaluation } from '@/pages/Phase4Evaluation';
import { Phase5Evaluation } from '@/pages/Phase5Evaluation';
import { Reports } from '@/pages/Reports';
import { TestCaseDetails } from '@/pages/TestCaseDetails';

export const ROUTE_DEFINITIONS: RouteObject[] = [
  {
    path: '/',
    element: <DashboardLayout />,
    children: [
      { index: true, element: <Overview /> },
      { path: 'golden-dataset', element: <GoldenDataset /> },
      { path: 'golden-dataset/:id', element: <TestCaseDetails /> },
      { path: 'phase-3', element: <Phase3Evaluation /> },
      { path: 'phase-4', element: <Phase4Evaluation /> },
      { path: 'phase-5', element: <Phase5Evaluation /> },
      { path: 'failure-analysis', element: <FailureAnalysis /> },
      { path: 'ambiguity-analysis', element: <AmbiguityAnalysis /> },
      { path: 'methodology', element: <Methodology /> },
      { path: 'reports', element: <Reports /> }
    ]
  }
];
