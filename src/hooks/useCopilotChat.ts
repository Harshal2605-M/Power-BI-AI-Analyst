import { useCallback, useMemo, useState } from 'react';
import type { PbixConnectionInfo } from '../components/PbixStudio';
import { daxEngine, type DaxResult } from '../db/daxEngine';
import { generateInsights, parseFuzzyQuestion, type GroundedQuery } from '../services/daxGenerator';
import { askLLM, toDaxResult } from '../services/llmService';
import type { PbixParsedData } from '../services/pbixParser';
import type {
  ChatMessage,
  ClarificationContextPayload,
  ClarificationSessionState,
  ConnectionStatus,
  CopilotClarification,
  ExecutionMode
} from '../types/powerbi';
import { recommendChart } from '../features/visualization/chartSelector';
import { classifyAnalyticalIntent } from '../features/visualization/intentClassifier';
import { analyzeQueryResult } from '../features/visualization/resultAnalyzer';
import { resolveClarificationOutcome } from '../features/clarification/clarificationOutcome';

interface UseCopilotChatParams {
  bridgeStatus: ConnectionStatus;
  pbixData: PbixParsedData | null;
  pbixConnection: PbixConnectionInfo;
  fabricConnectionState: { isConnected: boolean; workspace: string; model: string } | null;
}

export function detectChartType(
  q: string,
  result: DaxResult
): 'bar' | 'line' | 'donut' | 'table' | 'decomposition' | 'comparison' {
  const analysis = analyzeQueryResult(result);
  const intent = classifyAnalyticalIntent(q, analysis);
  const rec = recommendChart(analysis, intent);
  const t = rec.recommendedType;
  if (t === 'line' || t === 'area') return 'line';
  if (t === 'donut') return 'donut';
  if (t === 'table' || t === 'kpi') return 'table';
  if (t === 'bar' || t === 'column' || t === 'scatter') return 'bar';
  return 'bar';
}

export function useCopilotChat({
  bridgeStatus,
  pbixData,
  pbixConnection,
  fabricConnectionState
}: UseCopilotChatParams) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [inputValue, setInputValue] = useState('');
  const [activeQuery, setActiveQuery] = useState<GroundedQuery | null>(null);
  const [currentDax, setCurrentDax] = useState('');
  const [daxResult, setDaxResult] = useState<DaxResult | null>(null);
  const [filterCategory, setFilterCategory] = useState<string>('all');
  const [isExecuting, setIsExecuting] = useState<boolean>(false);
  const [executionSource, setExecutionSource] = useState<'live' | 'simulated' | 'manual' | null>(null);
  const [latestClarification, setLatestClarification] = useState<CopilotClarification | null>(null);
  const [clarificationSession, setClarificationSession] = useState<ClarificationSessionState | null>(null);
  const [clarificationError, setClarificationError] = useState<string | null>(null);

  const activeModelIdentity =
    pbixConnection.modelIdentity ||
    fabricConnectionState?.model ||
    bridgeStatus.connectionName ||
    null;

  // Automatically treat any clarification session from a different semantic model as invalidated
  const effectiveClarificationSession = useMemo(() => {
    if (!clarificationSession) return null;
    if (
      clarificationSession.modelIdentity &&
      activeModelIdentity &&
      clarificationSession.modelIdentity !== activeModelIdentity
    ) {
      return null;
    }
    return clarificationSession;
  }, [activeModelIdentity, clarificationSession]);

  const effectiveLatestClarification = useMemo(() => {
    if (!latestClarification) return null;
    if (
      clarificationSession &&
      clarificationSession.modelIdentity &&
      activeModelIdentity &&
      clarificationSession.modelIdentity !== activeModelIdentity
    ) {
      return null;
    }
    return latestClarification;
  }, [activeModelIdentity, clarificationSession, latestClarification]);

  const cancelClarification = useCallback(() => {
    setClarificationSession(null);
    setLatestClarification(null);
    setClarificationError(null);
  }, []);

  const appendMessage = useCallback((msg: ChatMessage) => {
    setMessages((prev) => [...prev, msg]);
  }, []);

  const handleExecuteQuestion = useCallback(
    async (
      questionText: string,
      options?: { updatedSlot?: string; updatedValue?: string; resetClarification?: boolean }
    ) => {
      if (!questionText.trim()) return;

      const userMsgId = 'u_' + Date.now();
      const assistantMsgId = 'a_' + Date.now();

      const userMessage: ChatMessage = {
        id: userMsgId,
        sender: 'user',
        text: questionText,
        timestamp: new Date()
      };

      // Block simulated PBIX execution: require genuine Power BI Desktop connection & verified identity
      if (pbixData && pbixConnection.status !== 'connected_ready') {
        const assistantMessage: ChatMessage = {
          id: assistantMsgId,
          sender: 'assistant',
          text: `❌ **Cannot run live PBIX query:** \`${pbixData.fileName}\` is not connected & verified in Power BI Desktop (current status: \`${pbixConnection.status}\`).\n\nGo to **PBIX File Studio** and click **"Open in Power BI Desktop & Connect"** (or verify an open Desktop instance) before querying.`,
          timestamp: new Date()
        };
        setMessages((prev) => [...prev, userMessage, assistantMessage]);
        setIsExecuting(true);
        setClarificationError(null);
        if (!effectiveClarificationSession || options?.resetClarification) {
          setLatestClarification(null);
          if (options?.resetClarification) {
            setClarificationSession(null);
          }
        }
        return;
      }

      if (bridgeStatus.isConnected || fabricConnectionState) {
        const modelDisplayName =
          pbixData && pbixConnection.status === 'connected_ready'
            ? `${pbixData.fileName} (${pbixConnection.modelIdentity || 'Live Desktop'})`
            : fabricConnectionState
              ? `Fabric: ${fabricConnectionState.model}`
              : bridgeStatus.connectionName;

        const isVerifiedPbixLive = Boolean(pbixData && pbixConnection.status === 'connected_ready');
        const isFabricLive = Boolean(fabricConnectionState?.isConnected && bridgeStatus.isConnected);
        const isLiveDesktopMode =
          (bridgeStatus.isConnected && !pbixData && !fabricConnectionState) ||
          isVerifiedPbixLive ||
          isFabricLive;

        const liveSteps = [
          {
            name: isVerifiedPbixLive
              ? 'Reading live PBIX Desktop schema'
              : fabricConnectionState
                ? 'Reading Fabric XMLA schema'
                : 'Reading live model schema',
            status: 'running' as const
          },
          { name: 'Gemini generating DAX query', status: 'pending' as const },
          {
            name: isLiveDesktopMode
              ? 'Executing DAX via Modeling MCP'
              : 'Synthesizing grounded data preview',
            status: 'pending' as const
          },
          { name: 'Synthesizing chart & narrative', status: 'pending' as const }
        ];

        const assistantMessage: ChatMessage = {
          id: assistantMsgId,
          sender: 'assistant',
          text: `Analyzing your question against ${modelDisplayName}...`,
          timestamp: new Date(),
          statusSteps: liveSteps
        };

        setMessages((prev) => [...prev, userMessage, assistantMessage]);
        setIsExecuting(true);
        setClarificationError(null);
        if (!effectiveClarificationSession || options?.resetClarification) {
          setLatestClarification(null);
          if (options?.resetClarification) {
            setClarificationSession(null);
          }
        }

        const advanceStep = (stepIdx: number) => {
          setMessages((prev) =>
            prev.map((msg) => {
              if (msg.id !== assistantMsgId || !msg.statusSteps) return msg;
              return {
                ...msg,
                statusSteps: msg.statusSteps.map((s, i) => {
                  if (i < stepIdx) return { ...s, status: 'completed' as const };
                  if (i === stepIdx) return { ...s, status: 'running' as const };
                  return s;
                })
              };
            })
          );
        };

        try {
          advanceStep(1);

          const activeClarificationContext: ClarificationContextPayload | null =
            effectiveClarificationSession && !options?.resetClarification
              ? {
                  sessionId: effectiveClarificationSession.sessionId,
                  originalQuestion: effectiveClarificationSession.originalQuestion,
                  pendingSlot: effectiveClarificationSession.pendingSlot,
                  resolvedSlots: effectiveClarificationSession.resolvedSlots,
                  clarificationHistory: effectiveClarificationSession.clarificationHistory,
                  currentOptions: effectiveClarificationSession.currentOptions,
                  clarificationQuestion: effectiveClarificationSession.currentQuestion,
                  modelIdentity: effectiveClarificationSession.modelIdentity,
                  ...(options?.updatedSlot ? { updatedSlot: options.updatedSlot } : {}),
                  ...(options?.updatedValue ? { updatedValue: options.updatedValue } : {})
                }
              : null;

          const askResponse = await askLLM({
            question: questionText,
            requireLive: true,
            connectionType: isVerifiedPbixLive
              ? 'pbix-desktop'
              : fabricConnectionState
                ? 'fabric-xmla'
                : 'local-desktop',
            expectedDataSource: isVerifiedPbixLive ? pbixConnection.dataSource : undefined,
            clarificationContext: activeClarificationContext
          });

          advanceStep(2);

          if (
            askResponse.outcome === 'CANCELLED' ||
            askResponse.status === 'cancelled' ||
            Boolean((askResponse as unknown as Record<string, unknown>).clarificationCancelled)
          ) {
            advanceStep(3);
            setClarificationSession(null);
            setLatestClarification(null);
            setClarificationError(null);
            setIsExecuting(false);
            setMessages((prev) =>
              prev.map((msg) => {
                if (msg.id !== assistantMsgId) return msg;
                return {
                  ...msg,
                  question: questionText,
                  text: askResponse.message || 'Clarification session cancelled.',
                  statusSteps: undefined
                };
              })
            );
            return;
          }

          const isUnsupportedOrClarification =
            askResponse.outcome === 'UNSUPPORTED' ||
            askResponse.outcome === 'CLARIFICATION_REQUIRED' ||
            askResponse.status === 'unsupported' ||
            askResponse.status === 'clarification_needed' ||
            Boolean(askResponse.clarificationNeeded);

          if (isUnsupportedOrClarification) {
            advanceStep(3);
            const resolvedOutcome = resolveClarificationOutcome(askResponse);
            const isClarificationRequired = resolvedOutcome === 'CLARIFICATION_REQUIRED';
            const clarData = askResponse.clarification || null;
            const resolvedMsg =
              clarData?.question ||
              askResponse.message ||
              askResponse.explanation ||
              (isClarificationRequired
                ? 'Clarification is required before generating a DAX query.'
                : 'The requested concept is not available in the active semantic model.');

            if (isClarificationRequired) {
              const sessionId = effectiveClarificationSession?.sessionId || `clar_${Date.now()}`;
              setClarificationSession({
                sessionId,
                originalQuestion: clarData?.originalQuestion || effectiveClarificationSession?.originalQuestion || questionText,
                currentQuestion: resolvedMsg,
                pendingSlot: clarData?.pendingSlot ?? null,
                resolvedSlots: clarData?.resolvedSlots || {},
                clarificationHistory: clarData?.clarificationHistory || [],
                currentOptions: clarData?.options || [],
                modelIdentity: activeModelIdentity,
                status: 'CLARIFICATION_REQUIRED'
              });
            } else {
              setClarificationSession(null);
            }

            const clarificationObj: CopilotClarification = {
              status: isClarificationRequired ? 'clarification_needed' : 'unsupported',
              outcome: resolvedOutcome,
              failureType: askResponse.failureType,
              message: resolvedMsg,
              unsupportedConcepts: askResponse.unsupportedConcepts,
              suggestions: isClarificationRequired ? askResponse.suggestions : [],
              pendingSlot: clarData?.pendingSlot ?? null,
              options: isClarificationRequired ? (clarData?.options || []) : [],
              resolvedSlots: clarData?.resolvedSlots || {},
              originalQuestion: clarData?.originalQuestion || effectiveClarificationSession?.originalQuestion || questionText,
              clarificationHistory: clarData?.clarificationHistory || []
            };
            setLatestClarification(clarificationObj);
            setIsExecuting(false);

            const conceptList =
              askResponse.unsupportedConcepts && askResponse.unsupportedConcepts.length > 0
                ? `\nMissing/unsupported concepts: ${askResponse.unsupportedConcepts.join(', ')}.`
                : '';
            const failurePrefixMap: Record<string, string> = {
              PLANNING_ERROR: 'DAX Planning Failed',
              GENERATION_ERROR: 'DAX Generation Failed',
              DAX_VALIDATION_ERROR: 'DAX Validation Failed',
              MODEL_IDENTITY_ERROR: 'Model Identity Mismatch',
              EXECUTION_ERROR: 'DAX Execution Failed'
            };
            const failurePrefix =
              (askResponse.failureType && failurePrefixMap[askResponse.failureType]) || 'Unsupported Request';
            const clarificationText = isClarificationRequired
              ? `Clarification Required: ${clarificationObj.message}`
              : `${failurePrefix}: ${clarificationObj.message}${conceptList}`;

            setMessages((prev) =>
              prev.map((msg) => {
                if (msg.id !== assistantMsgId) return msg;
                return {
                  ...msg,
                  question: questionText,
                  text: clarificationText,
                  statusSteps: undefined,
                  clarification: clarificationObj,
                  insights: {
                    summary: clarificationObj.message,
                    bullets:
                      askResponse.unsupportedConcepts && askResponse.unsupportedConcepts.length > 0
                        ? [
                            `Unsupported or missing concepts: ${askResponse.unsupportedConcepts.join(', ')}`
                          ]
                        : ['No DAX query was generated or executed.'],
                    recommendations: [
                      'Try rephrasing your question using the available tables, columns, or measures shown in Schema & Relationships.'
                    ]
                  },
                  suggestions: askResponse.suggestions || []
                };
              })
            );
            return;
          }

          const result = toDaxResult(askResponse);
          setDaxResult(result);
          setLatestClarification(null);
          setClarificationSession(null);
          setClarificationError(null);
          const resolvedMode: ExecutionMode =
            askResponse.executionMode === 'simulated' ? 'simulated' : 'live';
          setExecutionSource(resolvedMode);
          advanceStep(3);

          const liveQueryInfo: GroundedQuery = {
            question: questionText,
            dax: askResponse.dax,
            category: 'general',
            chartType: detectChartType(questionText, result),
            description: askResponse.explanation || `Query formulated for ${modelDisplayName}.`,
            queryUnderstanding: askResponse.queryUnderstanding || null,
            daxPlan: askResponse.daxPlan || null
          };
          setActiveQuery(liveQueryInfo);
          setCurrentDax(askResponse.dax);

          const businessInsights =
            askResponse.error || askResponse.executionFailed
              ? {
                  summary: `DAX execution failed: ${askResponse.error}`,
                  bullets: [
                    'Check the Grounded DAX Execution Editor in DAX Console to inspect or edit the generated query.'
                  ],
                  recommendations: ['Verify column/measure names in Schema & Relationships and retry.']
                }
              : generateInsights(questionText, result);

          const modeLabel =
            resolvedMode === 'simulated'
              ? `Simulated Preview (${modelDisplayName}) — Generated from schema metadata without live Power BI execution.\n${askResponse.explanation}`
              : `Live DAX executed on ${modelDisplayName} (${result.rows.length} row${result.rows.length === 1 ? '' : 's'} returned).\n${askResponse.explanation}`;

          setMessages((prev) =>
            prev.map((msg) => {
              if (msg.id !== assistantMsgId) return msg;
              return {
                ...msg,
                question: questionText,
                dax: askResponse.dax,
                executionMode: resolvedMode,
                text:
                  askResponse.error || askResponse.executionFailed
                    ? `DAX Execution Error: ${askResponse.error}`
                    : modeLabel,
                statusSteps: undefined,
                daxResult: result,
                insights: businessInsights,
                suggestions: askResponse.suggestions || []
              };
            })
          );
          setIsExecuting(false);
        } catch (err: unknown) {
          setIsExecuting(false);
          const errMsg = err instanceof Error ? err.message : 'Unknown error';
          if (effectiveClarificationSession && !options?.resetClarification) {
            setClarificationError(errMsg);
          }
          setMessages((prev) =>
            prev.map((msg) => {
              if (msg.id !== assistantMsgId) return msg;
              return {
                ...msg,
                text: `❌ AI query failed: ${errMsg}. Please verify the connection or try rephrasing.`,
                statusSteps: undefined
              };
            })
          );
        }
        return;
      }

      const queryInfo = parseFuzzyQuestion(questionText);
      setActiveQuery(queryInfo);

      const assistantMessage: ChatMessage = {
        id: assistantMsgId,
        sender: 'assistant',
        text: '⚠️ No Power BI model is currently connected. Please open a Power BI Desktop file under Connection Settings, or upload a `.pbix` file under **PBIX File Studio** to query your data.',
        timestamp: new Date()
      };

      setMessages((prev) => [...prev, userMessage, assistantMessage]);
    },
    [activeModelIdentity, bridgeStatus, effectiveClarificationSession, fabricConnectionState, pbixConnection, pbixData]
  );

  const handleRunCustomDax = useCallback(async () => {
    if (!currentDax.trim()) return;
    if (pbixData && pbixConnection.status !== 'connected_ready') {
      appendMessage({
        id: 'dax_err_' + Date.now(),
        sender: 'assistant',
        text: `❌ **Cannot run manual DAX:** \`${pbixData.fileName}\` is not connected & verified in Power BI Desktop (status: \`${pbixConnection.status}\`).`,
        timestamp: new Date()
      });
      return;
    }

    setIsExecuting(true);
    setLatestClarification(null);
    const result = await daxEngine.evaluate(currentDax, {
      expectedDataSource:
        pbixData && pbixConnection.status === 'connected_ready'
          ? pbixConnection.dataSource
          : undefined,
      connectionType:
        pbixData && pbixConnection.status === 'connected_ready' ? 'pbix-desktop' : 'local-desktop'
    });
    setIsExecuting(false);
    setDaxResult(result);
    setExecutionSource('manual');

    const qText = activeQuery ? activeQuery.question : 'Custom DAX Execution';
    const businessInsights = result.error
      ? {
          summary: `Manual DAX execution failed: ${result.error}`,
          bullets: ['Verify DAX syntax and ensure Power BI Desktop is connected.'],
          recommendations: ['Check table and column names in Schema & Relationships.']
        }
      : generateInsights(qText, result);

    appendMessage({
      id: 'dax_upd_' + Date.now(),
      sender: 'assistant',
      question: qText,
      dax: currentDax,
      executionMode: result.executionMode,
      isManual: true,
      text: result.error
        ? `Manual DAX Execution Error: ${result.error}`
        : `Custom DAX query executed manually (${result.rows.length} row${result.rows.length === 1 ? '' : 's'} returned in ${result.executionTimeMs}ms).`,
      timestamp: new Date(),
      insights: businessInsights,
      daxResult: result
    });
  }, [activeQuery, appendMessage, currentDax, pbixConnection, pbixData]);

  const loadHistoryEntry = useCallback((msg: ChatMessage) => {
    if (msg.dax) setCurrentDax(msg.dax);
    if (msg.daxResult) {
      setDaxResult(msg.daxResult);
      setActiveQuery({
        question: msg.question || 'Historical Query',
        dax: msg.dax || '',
        category: 'general',
        chartType: detectChartType(msg.question || '', msg.daxResult),
        description: msg.text
      });
      setExecutionSource(msg.isManual ? 'manual' : msg.executionMode || 'live');
      setLatestClarification(null);
    }
  }, []);

  return {
    messages,
    appendMessage,
    inputValue,
    setInputValue,
    activeQuery,
    currentDax,
    setCurrentDax,
    daxResult,
    filterCategory,
    setFilterCategory,
    isExecuting,
    executionSource,
    latestClarification: effectiveLatestClarification,
    clarificationSession: effectiveClarificationSession,
    clarificationError,
    cancelClarification,
    loadHistoryEntry,
    handleExecuteQuestion,
    handleRunCustomDax
  };
}
