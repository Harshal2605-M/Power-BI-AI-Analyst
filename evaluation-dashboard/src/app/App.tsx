import React from 'react';
import { RouterProvider } from 'react-router-dom';
import { EvaluationDataProvider } from '@/app/providers/EvaluationDataProvider';
import { router } from '@/app/router';

export const App: React.FC = () => {
  return (
    <EvaluationDataProvider>
      <RouterProvider router={router} />
    </EvaluationDataProvider>
  );
};

export default App;
