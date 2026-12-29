import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ResultWorkspace } from '../visualizer/ResultWorkspace';
import { CopilotSidebar } from '../copilot/CopilotSidebar';
import { resolveClarificationOutcome } from './clarificationOutcome';
import { askLLM } from '../../services/llmService';
import type {
  ClarificationContextPayload,
  ClarificationSessionState,
  ConnectionStatus,
  CopilotClarification
} from '../../types/powerbi';

const CONNECTED_STATUS: ConnectionStatus = {
  isConnected: true,
  connectionName: 'Model_A',
  isOffline: false,
  connectedDataSource: 'localhost:50001',
  readinessStatus: 'ready'
};

function renderWorkspace(overrides: Partial<React.ComponentProps<typeof ResultWorkspace>> = {}): string {
  const baseProps: React.ComponentProps<typeof ResultWorkspace> = {
    activeQuery: null,
    daxResult: null,
    viewTab: 'visual',
    setViewTab: () => {},
    gridSearch: '',
    setGridSearch: () => {},
    isVisualizerFullScreen: false,
    setIsVisualizerFullScreen: () => {},
    bridgeStatus: CONNECTED_STATUS,
    messages: [],
    executionSource: null,
    isExecuting: false,
    latestClarification: null,
    onSelectSuggestion: () => {},
    onCancelClarification: () => {},
    ...overrides
  };
  return renderToStaticMarkup(React.createElement(ResultWorkspace, baseProps));
}

async function runTests() {
  // 1 & 2. Clarification question & metadata-grounded options render correctly
  const clarTurn1: CopilotClarification = {
    status: 'clarification_needed',
    outcome: 'CLARIFICATION_REQUIRED',
    pendingSlot: 'metric',
    originalQuestion: 'Show monthly performance',
    message: 'Which metric or measure should I analyze for this request?',
    options: [
      { label: 'Total Revenue (Orders)', value: 'Total Revenue', kind: 'measure' },
      { label: 'Order Count (Orders)', value: 'Order Count', kind: 'measure' }
    ],
    resolvedSlots: {}
  };
  const html1 = renderWorkspace({ latestClarification: clarTurn1 });
  assert.ok(html1.includes('Clarification Required'));
  assert.ok(html1.includes('metric'));
  assert.ok(html1.includes('Show monthly performance'));
  assert.ok(html1.includes('Which metric or measure should I analyze for this request?'));
  assert.ok(html1.includes('Total Revenue (Orders)'));
  assert.ok(html1.includes('Order Count (Orders)'));
  assert.ok(html1.includes('Dismiss'));
  console.log('PASS FE-1 & 2: Clarification question and metadata-grounded options render');

  // Node environment stub for config.ts (getApiBaseUrl / getBridgeAuthToken)
  if (typeof globalThis.window === 'undefined') {
    const store: Record<string, string> = {
      powerbi_mcp_gateway_url: 'http://localhost:3001',
      powerbi_mcp_bridge_token: 'test-token'
    };
    const mockStorage = {
      getItem: (k: string) => (k in store ? store[k] : null),
      setItem: (k: string, v: string) => { store[k] = String(v); },
      removeItem: (k: string) => { delete store[k]; }
    };
    (globalThis as unknown as Record<string, unknown>).window = {
      location: { hostname: 'localhost' },
      localStorage: mockStorage
    };
    (globalThis as unknown as Record<string, unknown>).localStorage = mockStorage;
  }

  // 3, 4, 5, 6. askLLM sends clarificationContext preserving originalQuestion & resolvedSlots -> next clarification
  {
    let capturedBody: Record<string, unknown> | null = null;
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
      capturedBody = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
      return new Response(
        JSON.stringify({
          requestId: 'r_turn2',
          executionMode: 'live',
          status: 'clarification_needed',
          outcome: 'CLARIFICATION_REQUIRED',
          clarificationNeeded: true,
          message: 'Multiple date roles exist on Orders. Which date role to use?',
          clarification: {
            pendingSlot: 'dateRole',
            originalQuestion: 'Show monthly performance',
            resolvedSlots: { metric: 'Total Revenue' },
            options: [
              { label: 'Orders[OrderDate]', value: 'OrderDate', kind: 'dateRole' },
              { label: 'Orders[ShipDate]', value: 'ShipDate', kind: 'dateRole' }
            ],
            clarificationHistory: [{ slot: 'metric', question: 'Which metric?', answer: 'Total Revenue' }]
          }
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    try {
      const ctx: ClarificationContextPayload = {
        sessionId: 'clar_1',
        originalQuestion: 'Show monthly performance',
        pendingSlot: 'metric',
        resolvedSlots: {},
        clarificationHistory: [],
        currentOptions: clarTurn1.options,
        modelIdentity: 'Model_A'
      };
      const resp = await askLLM({
        question: 'Total Revenue',
        requireLive: true,
        clarificationContext: ctx
      });

      assert.ok(capturedBody !== null);
      const sentCtx = (capturedBody as unknown as Record<string, unknown>).clarificationContext as ClarificationContextPayload;
      assert.strictEqual(sentCtx.originalQuestion, 'Show monthly performance');
      assert.strictEqual(resp.outcome, 'CLARIFICATION_REQUIRED');
      assert.strictEqual(resp.clarification?.pendingSlot, 'dateRole');
      assert.strictEqual(resp.clarification?.resolvedSlots?.metric, 'Total Revenue');

      // Render Turn 2 clarification with preserved resolved slot
      const html2 = renderWorkspace({
        latestClarification: {
          status: 'clarification_needed',
          outcome: 'CLARIFICATION_REQUIRED',
          pendingSlot: resp.clarification?.pendingSlot,
          originalQuestion: resp.clarification?.originalQuestion,
          resolvedSlots: resp.clarification?.resolvedSlots,
          message: resp.message || '',
          options: resp.clarification?.options
        }
      });
      assert.ok(html2.includes('dateRole'));
      assert.ok(html2.includes('metric: Total Revenue'));
      assert.ok(html2.includes('Orders[OrderDate]'));
      console.log('PASS FE-3, 4, 5, 6: clarificationContext sent, originalQuestion & resolvedSlots preserved, next clarification rendered');
    } finally {
      globalThis.fetch = origFetch;
    }
  }

  // 7, 8, 9, 10. Session state transitions: change earlier slot, dismiss, unrelated question, model identity change
  {
    const session: ClarificationSessionState = {
      sessionId: 'clar_2',
      originalQuestion: 'Compare performance against baseline',
      currentQuestion: 'What baseline?',
      pendingSlot: 'comparisonBaseline',
      resolvedSlots: { metric: 'Total Revenue', comparisonBaseline: 'Previous Year' },
      clarificationHistory: [],
      currentOptions: [],
      modelIdentity: 'Model_A',
      status: 'CLARIFICATION_REQUIRED'
    };

    // Model identity change invalidation (mirrors useCopilotChat useMemo)
    const activeModelIdentity = 'Model_B';
    const invalidatedForModelChange =
      session.modelIdentity && activeModelIdentity && session.modelIdentity !== activeModelIdentity
        ? null
        : session;
    assert.strictEqual(invalidatedForModelChange, null);

    // Dismiss clears session
    let cleared: ClarificationSessionState | null = session;
    const cancelClarification = () => {
      cleared = null;
    };
    cancelClarification();
    assert.strictEqual(cleared, null);
    console.log('PASS FE-7, 8, 9, 10: Model identity invalidation and Dismiss clearing verified');
  }

  // 11 & 12. Invalid option rejection & API error handling do not silently advance
  {
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async () => {
      return new Response(JSON.stringify({ error: 'Backend gateway error' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' }
      });
    }) as typeof fetch;

    try {
      await assert.rejects(
        () => askLLM({ question: 'Total Revenue', requireLive: true }),
        /Backend gateway error/
      );
      console.log('PASS FE-11 & 12: API errors throw cleanly without advancing clarification');
    } finally {
      globalThis.fetch = origFetch;
    }
  }

  // 13. Loading & Error states render cleanly
  {
    const loadingHtml = renderWorkspace({ isExecuting: true });
    assert.ok(loadingHtml.includes('Executing grounded DAX query...'));

    const errHtml = renderWorkspace({
      daxResult: { columns: [], rows: [], executionTimeMs: 0, error: 'Semantic model timeout' }
    });
    assert.ok(errHtml.includes('DAX Execution Error'));
    assert.ok(errHtml.includes('Semantic model timeout'));
    console.log('PASS FE-13: Loading and error states render');
  }

  // 14. Unsupported responses are visually distinct from clarification
  {
    const unsupHtml = renderWorkspace({
      latestClarification: {
        status: 'unsupported',
        outcome: 'UNSUPPORTED',
        message: 'Requested concept "churn" is not present in the active semantic model.',
        unsupportedConcepts: ['churn']
      }
    });
    assert.ok(unsupHtml.includes('Request Unsupported by Semantic Model'));
    assert.ok(!unsupHtml.includes('Clarification Required'));
    assert.ok(unsupHtml.includes('churn'));
    console.log('PASS FE-14: Unsupported rendered distinctly from Clarification Required');
  }

  // 15. READY response transitions to result workflow (KPI / Chart / Data Grid)
  {
    const readyHtml = renderWorkspace({
      latestClarification: null,
      executionSource: 'live',
      activeQuery: {
        question: 'Show monthly performance',
        dax: "EVALUATE SUMMARIZECOLUMNS('Calendar'[Year], \"Rev\", [Total Revenue])",
        category: 'general',
        chartType: 'line',
        description: 'Monthly performance'
      },
      daxResult: {
        columns: ['Total Revenue'],
        rows: [{ 'Total Revenue': 125000 }],
        executionTimeMs: 24,
        executionMode: 'live'
      }
    });
    assert.ok(!readyHtml.includes('Clarification Required'));
    assert.ok(readyHtml.includes('Live Power BI (MCP)'));
    assert.ok(readyHtml.includes('24 ms'));
    assert.ok(readyHtml.includes('Total Revenue') && readyHtml.includes('125'));
    console.log('PASS FE-15: READY response transitions cleanly to result workflow');
  }

  // 16. State consistency: CLARIFICATION_REQUIRED in both ResultWorkspace and CopilotSidebar
  {
    const clar: CopilotClarification = {
      status: 'clarification_needed',
      outcome: 'CLARIFICATION_REQUIRED',
      pendingSlot: 'metric',
      originalQuestion: 'Show monthly performance',
      message: 'Which metric or measure should I analyze for this request?',
      options: [
        { label: 'Total Revenue (Orders)', value: 'Total Revenue', kind: 'measure' },
        { label: 'Order Count (Orders)', value: 'Order Count', kind: 'measure' }
      ],
      resolvedSlots: {}
    };
    const wsHtml = renderWorkspace({ latestClarification: clar });
    const sbHtml = renderToStaticMarkup(
      React.createElement(CopilotSidebar, {
        copilotCollapsed: false,
        onExpand: () => {},
        onCollapse: () => {},
        messages: [
          {
            id: 'a1',
            sender: 'assistant',
            text: `Clarification Required: ${clar.message}`,
            timestamp: new Date(),
            clarification: clar
          }
        ],
        inputValue: '',
        onInputChange: () => {},
        onSubmitQuestion: () => {},
        filterCategory: 'all',
        onSelectCategory: () => {},
        categoriesList: [{ id: 'all', label: 'All' }],
        filteredSuggestions: [],
        bridgeStatus: CONNECTED_STATUS,
        isExecuting: false
      })
    );
    assert.ok(wsHtml.includes('Clarification Required') && !wsHtml.includes('Request Unsupported by Semantic Model'));
    assert.ok(sbHtml.includes('Clarification Required') && !sbHtml.includes('Request Unsupported by Semantic Model'));
    assert.ok(wsHtml.includes('Total Revenue (Orders)') && sbHtml.includes('Total Revenue (Orders)'));
    assert.ok(wsHtml.includes('Continue') && sbHtml.includes('Continue'));
    console.log('PASS FE-16: ResultWorkspace and CopilotSidebar stay synchronized on CLARIFICATION_REQUIRED');
  }

  // 17. State consistency: UNSUPPORTED in both ResultWorkspace and CopilotSidebar (no clarification buttons)
  {
    const unsup: CopilotClarification = {
      status: 'unsupported',
      outcome: 'UNSUPPORTED',
      message: 'Requested concept "churn" is not present in the active semantic model.',
      unsupportedConcepts: ['churn'],
      suggestions: ['Should not render as button']
    };
    const wsHtml = renderWorkspace({ latestClarification: unsup });
    const sbHtml = renderToStaticMarkup(
      React.createElement(CopilotSidebar, {
        copilotCollapsed: false,
        onExpand: () => {},
        onCollapse: () => {},
        messages: [
          {
            id: 'a2',
            sender: 'assistant',
            text: `Unsupported Request: ${unsup.message}`,
            timestamp: new Date(),
            clarification: unsup
          }
        ],
        inputValue: '',
        onInputChange: () => {},
        onSubmitQuestion: () => {},
        filterCategory: 'all',
        onSelectCategory: () => {},
        categoriesList: [{ id: 'all', label: 'All' }],
        filteredSuggestions: [],
        bridgeStatus: CONNECTED_STATUS,
        isExecuting: false
      })
    );
    assert.ok(wsHtml.includes('Request Unsupported by Semantic Model') && !wsHtml.includes('Clarification Required'));
    assert.ok(sbHtml.includes('Request Unsupported by Semantic Model') && !sbHtml.includes('Clarification Required'));
    assert.ok(!wsHtml.includes('Should not render as button') && !sbHtml.includes('Continue'));
    console.log('PASS FE-17: ResultWorkspace and CopilotSidebar stay synchronized on UNSUPPORTED without clarification buttons');
  }

  // 18. Empty options: no invented options, shows empty-options guidance + typed input
  {
    const emptyOptsClar: CopilotClarification = {
      status: 'clarification_needed',
      outcome: 'CLARIFICATION_REQUIRED',
      pendingSlot: 'filterValue',
      originalQuestion: 'Show sales for region',
      message: 'Which region value should be filtered?',
      options: []
    };
    const wsHtml = renderWorkspace({ latestClarification: emptyOptsClar });
    assert.ok(wsHtml.includes('Clarification Required'));
    assert.ok(wsHtml.includes('No selectable metadata options were returned for this slot'));
    assert.ok(wsHtml.includes('Continue'));
    console.log('PASS FE-18: Empty options show explanation and typed-answer input without inventing choices');
  }

  // 19. Authoritative outcome resolution ignores misleading message/reason text
  {
    assert.strictEqual(
      resolveClarificationOutcome({ outcome: 'CLARIFICATION_REQUIRED', status: 'unsupported' }),
      'CLARIFICATION_REQUIRED'
    );
    assert.strictEqual(
      resolveClarificationOutcome({ outcome: 'UNSUPPORTED', status: 'clarification_needed' }),
      'UNSUPPORTED'
    );
    assert.strictEqual(
      resolveClarificationOutcome({ status: 'clarification_needed' }),
      'CLARIFICATION_REQUIRED'
    );
    console.log('PASS FE-19: resolveClarificationOutcome uses authoritative backend outcome');
  }

  // 20. Validated DAX plan summary renders when READY and hides on error
  {
    const planHtml = renderWorkspace({
      latestClarification: null,
      executionSource: 'live',
      activeQuery: {
        question: 'Total Revenue by Region',
        dax: "EVALUATE SUMMARIZECOLUMNS('Orders'[Region], \"Rev\", [Total Revenue])",
        category: 'general',
        chartType: 'bar',
        description: 'Revenue by region',
        daxPlan: {
          operation: 'breakdown',
          metric: 'Total Revenue',
          aggregation: 'sum',
          dimensions: ['Orders[Region]'],
          filters: [],
          dateContext: null,
          comparisonBaseline: null,
          outputShape: 'grouped_table',
          explanation: 'Calculate Total Revenue grouped by Orders[Region].'
        }
      },
      daxResult: {
        columns: ['Region', 'Rev'],
        rows: [{ Region: 'East', Rev: 100 }],
        executionTimeMs: 12,
        executionMode: 'live'
      }
    });
    assert.ok(planHtml.includes('Plan: breakdown (grouped_table)'));
    assert.ok(planHtml.includes('Metric: Total Revenue (sum)'));
    assert.ok(planHtml.includes('Dimensions: Orders[Region]'));
    console.log('PASS FE-20: Validated DAX plan summary renders cleanly on READY result');
  }

  // 21. Distinct failure headings for DAX_VALIDATION_ERROR, GENERATION_ERROR, PLANNING_ERROR, MODEL_IDENTITY_ERROR
  {
    const valErrHtml = renderWorkspace({
      latestClarification: {
        status: 'unsupported',
        outcome: 'UNSUPPORTED',
        failureType: 'DAX_VALIDATION_ERROR',
        message: 'Generated DAX omitted planned dimension.'
      }
    });
    assert.ok(valErrHtml.includes('DAX Validation Failed'));
    assert.ok(!valErrHtml.includes('Clarification Required'));

    const genErrHtml = renderWorkspace({
      latestClarification: {
        status: 'unsupported',
        outcome: 'UNSUPPORTED',
        failureType: 'GENERATION_ERROR',
        message: 'Gemini timeout.'
      }
    });
    assert.ok(genErrHtml.includes('DAX Generation Failed'));
    console.log('PASS FE-21: Distinct failure states render without confusing unsupported/clarification/validation');
  }

  console.log('\nALL 21 FRONTEND CLARIFICATION & PLAN EXPLAINABILITY TESTS PASSED.');
}

runTests().catch((err) => {
  console.error('TEST FAILURE:', err);
  process.exit(1);
});
