import React from 'react';
import {
  Cable,
  Database,
  FileSpreadsheet,
  History,
  Home,
  PanelLeftClose,
  Settings,
  Sparkles,
  Terminal
} from 'lucide-react';
import type { ConnectionStatus } from '../../types/powerbi';

export type ActiveTab =
  | 'home'
  | 'overview'
  | 'history'
  | 'explorer'
  | 'pbix'
  | 'dax-console'
  | 'settings'
  | 'system-settings';

interface SidebarNavProps {
  activeTab: ActiveTab;
  mobileMenuOpen: boolean;
  collapsed?: boolean;
  bridgeStatus: ConnectionStatus;
  onSelectTab: (tab: ActiveTab) => void;
  onToggleCollapse?: () => void;
}

export const SidebarNav: React.FC<SidebarNavProps> = ({
  activeTab,
  mobileMenuOpen,
  collapsed = false,
  bridgeStatus,
  onSelectTab,
  onToggleCollapse
}) => (
  <aside className={`left-nav-sidebar ${mobileMenuOpen ? 'mobile-open' : ''} ${collapsed ? 'collapsed' : ''}`}>
    <div className="nav-brand">
      <div className="brand-dot" />
      <div style={{ display: 'flex', flexDirection: 'column', lineHeight: 1.15, minWidth: 0 }}>
        <span style={{ fontWeight: 800, fontSize: '0.92rem', letterSpacing: '-0.01em', color: 'var(--text-primary)', whiteSpace: 'nowrap' }}>
          Power BI Analyst
        </span>
        <span style={{ fontSize: '0.66rem', color: 'var(--text-muted)', fontWeight: 600, whiteSpace: 'nowrap' }}>
          MCP Semantic Intelligence
        </span>
      </div>
      {onToggleCollapse && (
        <button
          type="button"
          className="sidebar-collapse-btn"
          onClick={onToggleCollapse}
          title="Collapse Sidebar"
          aria-label="Collapse Sidebar"
        >
          <PanelLeftClose size={16} />
        </button>
      )}
    </div>

    <div className="nav-list">
      <div className="nav-section-label">Workspace</div>

      <div
        className={`nav-item ${activeTab === 'home' ? 'active' : ''}`}
        onClick={() => onSelectTab('home')}
      >
        <Home size={16} />
        <span>Home</span>
      </div>

      <div
        className={`nav-item ${activeTab === 'overview' ? 'active' : ''}`}
        onClick={() => onSelectTab('overview')}
      >
        <Sparkles size={16} />
        <span>Analytics Copilot</span>
      </div>

      <div
        className={`nav-item ${activeTab === 'history' ? 'active' : ''}`}
        onClick={() => onSelectTab('history')}
      >
        <History size={16} />
        <span>Query History</span>
      </div>

      <div className="nav-section-label">Semantic Model</div>

      <div
        className={`nav-item ${activeTab === 'explorer' ? 'active' : ''}`}
        onClick={() => onSelectTab('explorer')}
      >
        <Database size={16} />
        <span>Schema &amp; Relationships</span>
      </div>

      <div
        className={`nav-item ${activeTab === 'pbix' ? 'active' : ''}`}
        onClick={() => onSelectTab('pbix')}
      >
        <FileSpreadsheet size={16} />
        <span>PBIX Studio</span>
      </div>

      <div className="nav-section-label">Developer</div>

      <div
        className={`nav-item ${activeTab === 'dax-console' ? 'active' : ''}`}
        onClick={() => onSelectTab('dax-console')}
      >
        <Terminal size={16} />
        <span>DAX Console</span>
      </div>

      <div className="nav-section-label">System</div>

      <div
        className={`nav-item ${activeTab === 'settings' ? 'active' : ''}`}
        onClick={() => onSelectTab('settings')}
      >
        <Cable size={16} />
        <span>Connections &amp; Gateway</span>
      </div>

      <div
        className={`nav-item ${activeTab === 'system-settings' ? 'active' : ''}`}
        onClick={() => onSelectTab('system-settings')}
      >
        <Settings size={16} />
        <span>Settings</span>
      </div>
    </div>

    <div
      style={{
        marginTop: 'auto',
        paddingTop: '0.85rem',
        borderTop: '1px solid var(--glass-border)',
        display: 'flex',
        flexDirection: 'column',
        gap: '0.35rem',
        fontSize: '0.72rem'
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '7px', color: 'var(--text-primary)', fontWeight: 600 }}>
        <span
          style={{
            width: '7px',
            height: '7px',
            borderRadius: '50%',
            background: bridgeStatus.isConnected ? 'var(--success)' : 'var(--danger)',
            boxShadow: bridgeStatus.isConnected ? '0 0 8px rgba(16, 185, 129, 0.5)' : 'none'
          }}
        />
        <span>{bridgeStatus.isConnected ? 'MCP Bridge Connected' : 'Bridge Offline'}</span>
      </div>
      <div
        style={{
          color: 'var(--text-muted)',
          fontSize: '0.68rem',
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          textOverflow: 'ellipsis'
        }}
        title={bridgeStatus.connectionName}
      >
        {bridgeStatus.connectionName}
      </div>
    </div>
  </aside>
);
