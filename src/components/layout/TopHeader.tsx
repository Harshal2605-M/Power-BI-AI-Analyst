import React from 'react';
import { FileSpreadsheet, Link, Menu, PanelLeftOpen, RefreshCw, ShieldCheck, Sparkles, X } from 'lucide-react';
import type { PbixConnectionInfo } from '../PbixStudio';
import type { PbixParsedData } from '../../services/pbixParser';
import type { ConnectionStatus } from '../../types/powerbi';
import type { ActiveTab } from './SidebarNav';

interface TopHeaderProps {
  activeTab: ActiveTab;
  settingsMode: 'fabric' | 'local';
  mobileMenuOpen: boolean;
  onToggleMobileMenu: () => void;
  sidebarCollapsed?: boolean;
  onExpandSidebar?: () => void;
  bridgeStatus: ConnectionStatus;
  pbixData: PbixParsedData | null;
  pbixConnection: PbixConnectionInfo;
  onSyncBridge: () => void;
  onOpenPbix: () => void;
  onOpenCopilot: () => void;
}

const TAB_TITLES: Record<ActiveTab, string> = {
  home: 'Home',
  overview: 'Analytics Copilot',
  history: 'Query History',
  explorer: 'Schema & Relationships',
  pbix: 'PBIX Studio',
  'dax-console': 'DAX Console',
  settings: 'Connections & Gateway',
  'system-settings': 'Settings'
};

export const TopHeader: React.FC<TopHeaderProps> = ({
  activeTab,
  settingsMode,
  mobileMenuOpen,
  onToggleMobileMenu,
  sidebarCollapsed = false,
  onExpandSidebar,
  bridgeStatus,
  pbixData,
  pbixConnection,
  onSyncBridge,
  onOpenPbix,
  onOpenCopilot
}) => {
  const isVerifiedPbix = Boolean(pbixData && pbixConnection.status === 'connected_ready');
  const modelLabel = isVerifiedPbix && pbixData
    ? `PBIX Live: ${pbixData.fileName}`
    : bridgeStatus.connectionName;

  const pageTitle =
    activeTab === 'settings'
      ? settingsMode === 'fabric'
        ? 'Connections & Gateway · Fabric XMLA (Experimental)'
        : 'Connections & Gateway · Local Desktop'
      : TAB_TITLES[activeTab];

  return (
    <header className="top-nav-header">
      <div className="title-group">
        <button
          type="button"
          className="mobile-menu-btn"
          onClick={onToggleMobileMenu}
          aria-label="Toggle Menu"
        >
          {mobileMenuOpen ? <X size={18} /> : <Menu size={18} />}
        </button>

        {sidebarCollapsed && onExpandSidebar && (
          <button
            type="button"
            className="desktop-sidebar-expand-btn"
            onClick={onExpandSidebar}
            title="Expand Sidebar"
            aria-label="Expand Sidebar"
          >
            <PanelLeftOpen size={16} />
          </button>
        )}

        <h2 className="header-page-title">{pageTitle}</h2>
      </div>

      <div className="header-actions-group">
        <div
          className="pbi-badge"
          title={modelLabel}
          style={{
            background: bridgeStatus.isConnected
              ? 'rgba(16, 185, 129, 0.12)'
              : 'rgba(148, 163, 184, 0.06)',
            borderColor: bridgeStatus.isConnected
              ? 'rgba(16, 185, 129, 0.35)'
              : 'var(--glass-border)',
            color: bridgeStatus.isConnected ? 'var(--success)' : 'var(--text-secondary)',
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap'
          }}
        >
          {isVerifiedPbix ? <ShieldCheck size={12} /> : <Link size={12} />}
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{modelLabel}</span>
        </div>

        <button
          type="button"
          className="btn btn-secondary"
          onClick={onSyncBridge}
          title="Refresh Power BI Connection"
          style={{ padding: '0.35rem 0.6rem', fontSize: '0.78rem' }}
        >
          <RefreshCw size={13} />
        </button>

        <button
          type="button"
          className={`btn ${activeTab === 'pbix' ? 'btn-primary' : 'btn-secondary'} header-pbix-btn`}
          onClick={onOpenPbix}
          style={{ padding: '0.35rem 0.75rem', fontSize: '0.78rem' }}
        >
          <FileSpreadsheet size={13} />
          <span className="btn-label-text">Add .pbix</span>
        </button>

        <button
          type="button"
          className="btn btn-primary header-copilot-toggle-btn"
          onClick={onOpenCopilot}
          style={{ padding: '0.35rem 0.75rem', fontSize: '0.78rem' }}
        >
          <Sparkles size={13} />
          <span className="btn-label-text">Ask Copilot</span>
        </button>
      </div>
    </header>
  );
};
