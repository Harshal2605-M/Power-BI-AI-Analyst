import { useEffect, useRef, useState } from 'react';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { SidebarNav, type ActiveTab } from './components/layout/SidebarNav';
import { TopHeader } from './components/layout/TopHeader';
import { PbixStudio } from './components/PbixStudio';
import { ConnectionsView } from './features/connections/ConnectionsView';
import { CopilotSidebar } from './features/copilot/CopilotSidebar';
import { DaxConsolePanel } from './features/dax-console/DaxConsolePanel';
import { HomeView } from './features/home/HomeView';
import { QueryHistoryView } from './features/history/QueryHistoryView';
import { SchemaExplorerView } from './features/schema/SchemaExplorerView';
import { SystemSettingsView } from './features/settings/SystemSettingsView';
import { DaxPresentationCard } from './features/visualizer/DaxPresentationCard';
import { ResultWorkspace } from './features/visualizer/ResultWorkspace';
import { useBridgeConnection } from './hooks/useBridgeConnection';
import { useCopilotChat } from './hooks/useCopilotChat';
import { groundedRepository } from './services/daxGenerator';
import type { PbixParsedData } from './services/pbixParser';
import './App.css';

export function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('home');
  const [viewTab, setViewTab] = useState<'visual' | 'table'>('visual');
  const [gridSearch, setGridSearch] = useState('');
  const [isVisualizerFullScreen, setIsVisualizerFullScreen] = useState(false);
  const [isDevToolsExpanded, setIsDevToolsExpanded] = useState(false);
  const [copilotCollapsed, setCopilotCollapsed] = useState<boolean>(true);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const canvasRef = useRef<HTMLDivElement>(null);

  const bridge = useBridgeConnection();
  const { syncBridgeStatus } = bridge;
  const chat = useCopilotChat({
    bridgeStatus: bridge.bridgeStatus,
    pbixData: bridge.pbixData,
    pbixConnection: bridge.pbixConnection,
    fabricConnectionState: bridge.fabricConnectionState
  });

  useEffect(() => {
    syncBridgeStatus();
    window.scrollTo(0, 0);
  }, [syncBridgeStatus]);

  const handleTabChange = (tab: ActiveTab) => {
    setActiveTab(tab);
    setMobileMenuOpen(false);
    window.scrollTo(0, 0);
    canvasRef.current?.scrollTo({ top: 0 });
  };

  const handlePbixLoaded = (data: PbixParsedData) => {
    bridge.setPbixData(data);
    bridge.setExtractedPbixSchema(data);
    const userTables = data.tables.filter((t) => !t.isHidden);
    chat.appendMessage({
      id: 'pbix_init_' + Date.now(),
      sender: 'assistant',
      text: `Metadata Extracted from ${data.fileName}\n\n- ${userTables.length} Data Tables (${data.tables.reduce((acc, t) => acc + t.columns.length, 0)} total columns)\n- ${data.measures.length} DAX Measures\n- ${data.pages.length} Report Pages & ${data.relationships.length} Relationships\n\nNot Yet Connected for Live Queries: Click "Open in Power BI Desktop & Connect" (or verify an already-open Power BI Desktop instance) in PBIX Studio to execute real DAX queries against this model.`,
      timestamp: new Date()
    });
  };

  const categoriesList = [
    { id: 'all', label: 'All Queries' },
    { id: 'revenue', label: 'Revenue & Margin' },
    { id: 'customers', label: 'Customer Analytics' },
    { id: 'inventory', label: 'Inventory & Ops' },
    { id: 'forecasting', label: 'Trends & Forecasting' }
  ];

  const filteredSuggestions = groundedRepository.filter(
    (g) => chat.filterCategory === 'all' || g.category === chat.filterCategory
  );

  if (activeTab === 'home') {
    return (
      <ErrorBoundary title="Home View Error">
        <HomeView
          bridgeStatus={bridge.bridgeStatus}
          schema={bridge.schema}
          liveTables={bridge.liveTables}
          pbixData={bridge.pbixData}
          pbixConnection={bridge.pbixConnection}
          localInstancesCount={bridge.localInstances.length}
          onNavigate={(tab) => {
            if (tab === 'overview') {
              setCopilotCollapsed(false);
            }
            handleTabChange(tab);
          }}
          onRefreshConnection={bridge.syncBridgeStatus}
        />
      </ErrorBoundary>
    );
  }

  return (
    <div className="app-container">
      <SidebarNav
        activeTab={activeTab}
        mobileMenuOpen={mobileMenuOpen}
        collapsed={sidebarCollapsed}
        bridgeStatus={bridge.bridgeStatus}
        onSelectTab={handleTabChange}
        onToggleCollapse={() => setSidebarCollapsed((prev) => !prev)}
      />

      {mobileMenuOpen && (
        <div
          className="mobile-sidebar-backdrop"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      <div className="main-workspace">
        <TopHeader
          activeTab={activeTab}
          settingsMode={bridge.settingsMode}
          mobileMenuOpen={mobileMenuOpen}
          onToggleMobileMenu={() => setMobileMenuOpen(!mobileMenuOpen)}
          sidebarCollapsed={sidebarCollapsed}
          onExpandSidebar={() => setSidebarCollapsed(false)}
          bridgeStatus={bridge.bridgeStatus}
          pbixData={bridge.pbixData}
          pbixConnection={bridge.pbixConnection}
          onSyncBridge={bridge.syncBridgeStatus}
          onOpenPbix={() => handleTabChange('pbix')}
          onOpenCopilot={() => setCopilotCollapsed(false)}
        />

        <div className="dashboard-canvas" ref={canvasRef}>
          <div className="canvas-header">
            <h1 className="canvas-title">
              {activeTab === 'overview' && 'Analytics Copilot'}
              {activeTab === 'history' && 'Session Query History'}
              {activeTab === 'explorer' && 'Schema & Relationships'}
              {activeTab === 'pbix' && 'PBIX Report Studio'}
              {activeTab === 'dax-console' && 'Grounded DAX Console'}
              {activeTab === 'settings' && 'Connections & Gateway'}
              {activeTab === 'system-settings' && 'System Settings'}
            </h1>
            <p className="canvas-subtitle">
              {activeTab === 'overview' &&
                'Ask analytical questions in natural language, inspect generated DAX, and explore verified Power BI results.'}
              {activeTab === 'history' &&
                'Review executed questions, generated DAX queries, and execution provenance from this session.'}
              {activeTab === 'explorer' &&
                'Inspect tables, columns, explicit measures, relationships, and date intelligence from /api/schema.'}
              {activeTab === 'pbix' &&
                'Upload a .pbix or .pbit file, extract metadata, and connect Power BI Desktop for verified live execution.'}
              {activeTab === 'dax-console' &&
                'Author or modify DAX queries and execute them directly against your connected semantic model.'}
              {activeTab === 'settings' &&
                'Configure your local Power BI Desktop MCP bridge or experimental Microsoft Fabric XMLA endpoint.'}
              {activeTab === 'system-settings' &&
                'Inspect active gateway configuration, authentication state, and grounding safety guarantees.'}
            </p>
          </div>

          <ErrorBoundary title="Workspace View Error">
            {activeTab === 'settings' && (
              <ConnectionsView
                settingsMode={bridge.settingsMode}
                setSettingsMode={bridge.setSettingsMode}
                bridgeStatus={bridge.bridgeStatus}
                isConnecting={bridge.isConnecting}
                fabricWorkspace={bridge.fabricWorkspace}
                setFabricWorkspace={bridge.setFabricWorkspace}
                fabricModel={bridge.fabricModel}
                setFabricModel={bridge.setFabricModel}
                fabricConnectionState={bridge.fabricConnectionState}
                handleConnectFabric={bridge.handleConnectFabric}
                handleDisconnectFabric={bridge.handleDisconnectFabric}
                onAskCopilot={() => {
                  setCopilotCollapsed(false);
                  handleTabChange('overview');
                }}
                customGatewayUrl={bridge.customGatewayUrl}
                setCustomGatewayUrl={bridge.setCustomGatewayUrl}
                bridgeToken={bridge.bridgeToken}
                setBridgeToken={bridge.setBridgeToken}
                gatewayStatusMsg={bridge.gatewayStatusMsg}
                handleSaveGateway={bridge.handleSaveGateway}
                handleResetGateway={bridge.handleResetGateway}
                localInstances={bridge.localInstances}
                handleConnectLocal={bridge.handleConnectLocal}
              />
            )}

            {activeTab === 'system-settings' && (
              <SystemSettingsView
                bridgeStatus={bridge.bridgeStatus}
                customGatewayUrl={bridge.customGatewayUrl}
                hasBridgeToken={Boolean(bridge.bridgeToken)}
                onOpenConnections={() => handleTabChange('settings')}
              />
            )}

            {activeTab === 'explorer' && (
              <SchemaExplorerView
                schema={bridge.schema}
                liveTables={bridge.liveTables}
                schemaLoading={bridge.schemaLoading}
                schemaError={bridge.schemaError}
                onRefresh={bridge.fetchLiveSchema}
              />
            )}

            {activeTab === 'pbix' && (
              <PbixStudio
                pbixData={bridge.pbixData}
                onPbixLoaded={handlePbixLoaded}
                onAskQuestion={chat.handleExecuteQuestion}
                isBridgeConnected={bridge.bridgeStatus.isConnected}
                onRefreshBridge={bridge.syncBridgeStatus}
                pbixConnection={bridge.pbixConnection}
                onPbixConnectionChange={bridge.setPbixConnection}
                localInstances={bridge.localInstances}
              />
            )}

            {activeTab === 'history' && (
              <QueryHistoryView
                messages={chat.messages}
                onLoadEntry={(msg) => {
                  chat.loadHistoryEntry(msg);
                  handleTabChange('overview');
                }}
              />
            )}

            {activeTab === 'dax-console' && (
              <>
                <DaxConsolePanel
                  standalone
                  isExpanded
                  onToggle={() => {}}
                  currentDax={chat.currentDax}
                  onDaxChange={chat.setCurrentDax}
                  onRunCustomDax={chat.handleRunCustomDax}
                  bridgeStatus={bridge.bridgeStatus}
                  liveTables={bridge.liveTables}
                />
                <ResultWorkspace
                  activeQuery={chat.activeQuery}
                  daxResult={chat.daxResult}
                  viewTab={viewTab}
                  setViewTab={setViewTab}
                  gridSearch={gridSearch}
                  setGridSearch={setGridSearch}
                  isVisualizerFullScreen={isVisualizerFullScreen}
                  setIsVisualizerFullScreen={setIsVisualizerFullScreen}
                  bridgeStatus={bridge.bridgeStatus}
                  messages={chat.messages}
                  executionSource={chat.executionSource}
                  isExecuting={chat.isExecuting}
                  latestClarification={chat.latestClarification}
                  clarificationError={chat.clarificationError}
                  onSelectSuggestion={(q) => {
                    setCopilotCollapsed(false);
                    chat.handleExecuteQuestion(q);
                  }}
                  onCancelClarification={chat.cancelClarification}
                />
              </>
            )}

            {activeTab === 'overview' && (
              <>
                <ResultWorkspace
                  activeQuery={chat.activeQuery}
                  daxResult={chat.daxResult}
                  viewTab={viewTab}
                  setViewTab={setViewTab}
                  gridSearch={gridSearch}
                  setGridSearch={setGridSearch}
                  isVisualizerFullScreen={isVisualizerFullScreen}
                  setIsVisualizerFullScreen={setIsVisualizerFullScreen}
                  bridgeStatus={bridge.bridgeStatus}
                  messages={chat.messages}
                  executionSource={chat.executionSource}
                  isExecuting={chat.isExecuting}
                  latestClarification={chat.latestClarification}
                  clarificationError={chat.clarificationError}
                  onSelectSuggestion={(q) => {
                    setCopilotCollapsed(false);
                    chat.handleExecuteQuestion(q);
                  }}
                  onCancelClarification={chat.cancelClarification}
                />

                <DaxPresentationCard
                  dax={chat.currentDax}
                  executionSource={chat.executionSource}
                  executionTimeMs={chat.daxResult?.executionTimeMs}
                  isExecuting={chat.isExecuting}
                  onRunCustomDax={chat.handleRunCustomDax}
                  onOpenDaxConsole={() => handleTabChange('dax-console')}
                />

                <DaxConsolePanel
                  isExpanded={isDevToolsExpanded}
                  onToggle={() => setIsDevToolsExpanded(!isDevToolsExpanded)}
                  currentDax={chat.currentDax}
                  onDaxChange={chat.setCurrentDax}
                  onRunCustomDax={chat.handleRunCustomDax}
                  bridgeStatus={bridge.bridgeStatus}
                  liveTables={bridge.liveTables}
                />
              </>
            )}
          </ErrorBoundary>
        </div>
      </div>

      <CopilotSidebar
        copilotCollapsed={copilotCollapsed}
        onExpand={() => setCopilotCollapsed(false)}
        onCollapse={() => setCopilotCollapsed(true)}
        messages={chat.messages}
        inputValue={chat.inputValue}
        onInputChange={chat.setInputValue}
        onSubmitQuestion={chat.handleExecuteQuestion}
        filterCategory={chat.filterCategory}
        onSelectCategory={chat.setFilterCategory}
        categoriesList={categoriesList}
        filteredSuggestions={filteredSuggestions}
        bridgeStatus={bridge.bridgeStatus}
        isExecuting={chat.isExecuting}
        clarificationError={chat.clarificationError}
        onCancelClarification={chat.cancelClarification}
      />
    </div>
  );
}

export default App;
