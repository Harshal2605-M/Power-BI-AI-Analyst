import React, { useState } from 'react';
import {
  Activity,
  ArrowRight,
  BarChart3,
  Cable,
  CheckCircle2,
  Code2,
  Cpu,
  Database,
  FileSpreadsheet,
  Layers,
  Menu,
  MessageSquare,
  ShieldCheck,
  Sparkles,
  Terminal,
  X,
  Zap
} from 'lucide-react';
import type { PbixConnectionInfo } from '../../components/PbixStudio';
import type { ActiveTab } from '../../components/layout/SidebarNav';
import type { PbixParsedData } from '../../services/pbixParser';
import type { ConnectionStatus, SchemaMetadata, SchemaTable } from '../../types/powerbi';
import { HomeProductPreview } from './HomeProductPreview';
import './landing.css';

interface HomeViewProps {
  bridgeStatus: ConnectionStatus;
  schema: SchemaMetadata | null;
  liveTables: SchemaTable[];
  pbixData: PbixParsedData | null;
  pbixConnection: PbixConnectionInfo;
  localInstancesCount: number;
  onNavigate: (tab: ActiveTab) => void;
  onRefreshConnection: () => void;
}

const PROTOCOL_BADGES = [
  { label: 'Power BI Desktop', icon: <BarChart3 size={15} /> },
  { label: 'Modeling MCP', icon: <Cable size={15} /> },
  { label: 'Schema-Grounded DAX', icon: <Code2 size={15} /> },
  { label: 'PBIX File Studio', icon: <FileSpreadsheet size={15} /> },
  { label: 'Live Verification', icon: <ShieldCheck size={15} /> },
  { label: 'DAX Console', icon: <Terminal size={15} /> }
];

const HERO_BARS = [
  { day: 'Mon', dark: 62, lime: 44 },
  { day: 'Tue', dark: 78, lime: 56 },
  { day: 'Wed', dark: 54, lime: 72 },
  { day: 'Thu', dark: 86, lime: 64 },
  { day: 'Fri', dark: 70, lime: 92 },
  { day: 'Sat', dark: 48, lime: 60 },
  { day: 'Sun', dark: 66, lime: 80 }
];

const DIST_BARS = [
  { active: true, h: 68 },
  { active: true, h: 86 },
  { active: true, h: 58 },
  { active: true, h: 92 },
  { active: true, h: 74 },
  { active: false, h: 50 },
  { active: false, h: 62 },
  { active: false, h: 44 },
  { active: false, h: 56 },
  { active: false, h: 40 },
  { active: false, h: 48 },
  { active: false, h: 36 }
];

export const HomeView: React.FC<HomeViewProps> = ({
  bridgeStatus,
  liveTables,
  onNavigate
}) => {
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const scrollToSection = (id: string) => {
    setMobileNavOpen(false);
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const capabilities: Array<{
    title: string;
    desc: string;
    icon: React.ReactNode;
    accentBg: string;
    tab: ActiveTab;
  }> = [
    {
      title: 'Natural Language Intelligence',
      desc: 'Ask analytical questions in plain English and explore your semantic model conversationally with instant chart & table views.',
      icon: <MessageSquare size={20} style={{ color: 'var(--bg-dark-forest)' }} />,
      accentBg: 'var(--lime-accent)',
      tab: 'overview'
    },
    {
      title: 'Schema-Grounded DAX',
      desc: 'Generate DAX using dynamically discovered tables, explicit measures, relationships, and bounded categorical values.',
      icon: <Code2 size={20} style={{ color: 'var(--bg-dark-forest)' }} />,
      accentBg: '#EAECE4',
      tab: 'dax-console'
    },
    {
      title: 'Verified Live Analytics',
      desc: 'Execute queries against your verified Power BI Desktop model and inspect results with full execution provenance.',
      icon: <ShieldCheck size={20} style={{ color: 'var(--bg-dark-forest)' }} />,
      accentBg: '#E3EAE5',
      tab: 'explorer'
    }
  ];

  return (
    <div className="landing-root">
      {/* Sticky Editorial Top Navigation */}
      <header className="landing-nav">
        <div className="landing-brand" onClick={() => scrollToSection('home-hero')}>
          <span className="brand-dot" />
          <span className="landing-brand-text">Power BI Analyst</span>
        </div>

        <nav className="landing-nav-links" aria-label="Landing navigation">
          <button type="button" className="landing-nav-link" onClick={() => scrollToSection('home-hero')}>
            Home
          </button>
          <button type="button" className="landing-nav-link" onClick={() => scrollToSection('home-capabilities')}>
            Capabilities
          </button>
          <button type="button" className="landing-nav-link" onClick={() => scrollToSection('home-architecture')}>
            Architecture
          </button>
          <button type="button" className="landing-nav-link" onClick={() => scrollToSection('home-product')}>
            Product
          </button>
        </nav>

        <div className="landing-nav-right">
          <span className={`landing-nav-status-pill ${bridgeStatus.isConnected ? 'is-live' : ''}`}>
            <span className="landing-live-dot" />
            <span>{bridgeStatus.isConnected ? 'MCP Connected' : 'Local Bridge Ready'}</span>
          </span>

          <button
            type="button"
            className="home-cta-primary landing-nav-cta"
            onClick={() => onNavigate('overview')}
          >
            <span>Get Started</span>
            <ArrowRight size={14} />
          </button>

          <button
            type="button"
            className="landing-mobile-toggle"
            onClick={() => setMobileNavOpen(!mobileNavOpen)}
            aria-label="Toggle Landing Menu"
          >
            {mobileNavOpen ? <X size={18} /> : <Menu size={18} />}
          </button>
        </div>
      </header>

      {mobileNavOpen && (
        <div className="landing-mobile-drawer">
          <button type="button" className="landing-nav-link" style={{ textAlign: 'left' }} onClick={() => scrollToSection('home-hero')}>
            Home
          </button>
          <button type="button" className="landing-nav-link" style={{ textAlign: 'left' }} onClick={() => scrollToSection('home-capabilities')}>
            Capabilities
          </button>
          <button type="button" className="landing-nav-link" style={{ textAlign: 'left' }} onClick={() => scrollToSection('home-architecture')}>
            Architecture
          </button>
          <button type="button" className="landing-nav-link" style={{ textAlign: 'left' }} onClick={() => scrollToSection('home-product')}>
            Product
          </button>
        </div>
      )}

      <main className="landing-content">
        {/* 1. Editorial Split Hero + Animated Floating Analytics Collage */}
        <section id="home-hero" className="landing-hero-split">
          <div className="landing-hero-copy">
            <div className="home-hero-badge landing-stagger-1">
              <Sparkles size={13} />
              <span>POWER BI MODELING MCP · AI ANALYST</span>
            </div>

            <h1 className="landing-hero-headline landing-stagger-2">
              Your Data. Your Questions.{' '}
              <span className="landing-hero-emphasis">Intelligent Answers.</span>
            </h1>

            <p className="landing-hero-desc landing-stagger-3">
              Connect a live Power BI Desktop semantic model through Modeling MCP, ask business
              questions in plain English, and let Gemini generate validated, schema-grounded DAX
              rendered as interactive charts and tables.
            </p>

            <div className="landing-hero-cta-row landing-stagger-4">
              <button
                type="button"
                className="home-cta-primary"
                onClick={() => onNavigate('overview')}
              >
                <span>Start Analyzing</span>
                <ArrowRight size={16} />
              </button>

              <button
                type="button"
                className="home-cta-secondary"
                onClick={() => onNavigate('explorer')}
              >
                <Database size={16} />
                <span>Explore Your Model</span>
              </button>
            </div>
          </div>

          {/* Right Floating Widget Collage (Nexova-inspired) */}
          <div className="landing-hero-visual landing-stagger-3" aria-hidden="true">
            <div className="hero-visual-backdrop" />

            {/* Top-Left Floating MCP Status Card */}
            <div className="hero-float-card hero-card-mcp">
              <div className="hero-card-row">
                <div className="hero-card-avatar">
                  <Sparkles size={15} />
                </div>
                <div>
                  <div className="hero-card-title">Semantic Copilot</div>
                  <div className="hero-card-sub">
                    {liveTables.length > 0 ? `${liveTables.length} live tables synced` : 'Schema-grounded DAX'}
                  </div>
                </div>
              </div>
              <div className="hero-card-divider" />
              <div className="hero-card-meta">
                <span>MCP Bridge</span>
                <span className="hero-pill-lime">Verified</span>
              </div>
            </div>

            {/* Top-Right Floating Accuracy / Query Sparkline Card */}
            <div className="hero-float-card hero-card-metric">
              <div className="hero-metric-top">
                <span className="hero-metric-num">99.4%</span>
                <span className="hero-pill-lime">Schema Valid</span>
              </div>
              <div className="hero-metric-label">DAX grounding accuracy</div>
              <svg viewBox="0 0 180 54" className="hero-sparkline-svg">
                <defs>
                  <linearGradient id="heroSparkFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#C7EA6D" stopOpacity="0.45" />
                    <stop offset="100%" stopColor="#C7EA6D" stopOpacity="0.0" />
                  </linearGradient>
                </defs>
                <path
                  d="M 4 42 C 28 38, 42 18, 66 26 C 90 34, 108 14, 134 18 C 152 21, 166 8, 176 10 L 176 52 L 4 52 Z"
                  fill="url(#heroSparkFill)"
                />
                <path
                  className="hero-sparkline-path"
                  d="M 4 42 C 28 38, 42 18, 66 26 C 90 34, 108 14, 134 18 C 152 21, 166 8, 176 10"
                  fill="none"
                  stroke="#172B27"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                />
              </svg>
            </div>

            {/* Bottom-Right Floating Weekly Query Activity Bar Card */}
            <div className="hero-float-card hero-card-bars">
              <div className="hero-bars-header">
                <div>
                  <div className="hero-card-title">Query Throughput</div>
                  <div className="hero-card-sub">Live DAX executions</div>
                </div>
                <span className="hero-bars-tag">7 Days</span>
              </div>
              <div className="hero-bars-chart">
                {HERO_BARS.map((b, idx) => (
                  <div key={b.day} className="hero-bar-col">
                    <div className="hero-bar-pair">
                      <span
                        className="hero-bar hero-bar-dark"
                        style={{ height: `${b.dark}%`, animationDelay: `${0.18 + idx * 0.06}s` }}
                      />
                      <span
                        className="hero-bar hero-bar-lime"
                        style={{ height: `${b.lime}%`, animationDelay: `${0.24 + idx * 0.06}s` }}
                      />
                    </div>
                    <span className="hero-bar-day">{b.day}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* 2. Protocol & Stack Strip */}
        <section className="landing-trust-strip" aria-label="Supported capabilities and stack">
          <div className="landing-trust-caption">Built for local-first Power BI Desktop &amp; Modeling MCP workflows</div>
          <div className="landing-trust-row">
            {PROTOCOL_BADGES.map((item) => (
              <div key={item.label} className="landing-trust-item">
                <span className="landing-trust-icon">{item.icon}</span>
                <span>{item.label}</span>
              </div>
            ))}
          </div>
        </section>

        {/* 3. Three Core Capabilities */}
        <section id="home-capabilities" className="landing-section" aria-label="Capabilities">
          <div className="landing-section-head">
            <h2 className="landing-section-title">Powerful Analytical Capabilities</h2>
            <p className="landing-section-sub">
              Every query is grounded in your live semantic model—no guessed columns, no opaque black boxes.
            </p>
          </div>

          <div className="home-capabilities-grid">
            {capabilities.map((cap, idx) => (
              <button
                key={cap.title}
                type="button"
                className="home-capability-card"
                style={{ animationDelay: `${idx * 0.08}s` }}
                onClick={() => onNavigate(cap.tab)}
              >
                <div className="home-capability-icon" style={{ background: cap.accentBg }}>
                  {cap.icon}
                </div>
                <div className="home-capability-title">{cap.title}</div>
                <div className="home-capability-desc">{cap.desc}</div>
                <span className="home-capability-link">
                  <span>Open workspace</span>
                  <ArrowRight size={14} />
                </span>
              </button>
            ))}
          </div>
        </section>

        {/* 4. Split Feature Section: Schema Grounding & Verification */}
        <section id="home-architecture" className="landing-section landing-split-feature">
          <div className="landing-feature-frame">
            <div className="landing-feature-card">
              <div className="landing-feature-card-head">
                <span className="landing-feature-big">Semantic Grounding</span>
                <span className="hero-pill-lime">Live MCP</span>
              </div>

              <div className="landing-vs-row">
                <div>
                  <div className="landing-vs-label">Schema Grounded</div>
                  <div className="landing-vs-val">94%</div>
                  <div className="landing-vs-sub">Exact model match</div>
                </div>
                <span className="landing-vs-badge">VS</span>
                <div style={{ textAlign: 'right' }}>
                  <div className="landing-vs-label">Ambiguous</div>
                  <div className="landing-vs-val">6%</div>
                  <div className="landing-vs-sub">Clarification prompt</div>
                </div>
              </div>

              <div className="landing-progress-track">
                <div className="landing-progress-fill" style={{ width: '94%' }} />
              </div>

              <div className="landing-dist-block">
                <div className="landing-dist-label">Model Discovery Coverage</div>
                <div className="landing-dist-bars">
                  {DIST_BARS.map((bar, i) => (
                    <span
                      key={i}
                      className={`landing-dist-bar ${bar.active ? 'is-active' : ''}`}
                      style={{ height: `${bar.h}%` }}
                    />
                  ))}
                </div>
              </div>
            </div>
          </div>

          <div className="landing-feature-copy">
            <h2 className="landing-section-title">
              Mastering Live Semantic Models with Zero Guesswork
            </h2>
            <p className="landing-section-sub">
              Before any DAX runs, the analyst inspects your active Power BI Desktop tables,
              measures, relationships, and date intelligence so answers stay faithful to your model.
            </p>

            <div className="landing-mini-grid">
              <div className="landing-mini-item">
                <CheckCircle2 size={17} className="landing-mini-icon" />
                <div>
                  <div className="landing-mini-title">Live Instance Discovery</div>
                  <div className="landing-mini-desc">Auto-detects open Power BI Desktop workspaces on Windows.</div>
                </div>
              </div>
              <div className="landing-mini-item">
                <Layers size={17} className="landing-mini-icon" />
                <div>
                  <div className="landing-mini-title">Relationship Aware</div>
                  <div className="landing-mini-desc">Respects active star-schema cardinality and cross-filtering.</div>
                </div>
              </div>
              <div className="landing-mini-item">
                <FileSpreadsheet size={17} className="landing-mini-icon" />
                <div>
                  <div className="landing-mini-title">PBIX File Studio</div>
                  <div className="landing-mini-desc">Inspect measures, columns, and report pages directly in-browser.</div>
                </div>
              </div>
              <div className="landing-mini-item">
                <Zap size={17} className="landing-mini-icon" />
                <div>
                  <div className="landing-mini-title">Pre-Execution Validation</div>
                  <div className="landing-mini-desc">Catches invalid fields and clarifies intent before running DAX.</div>
                </div>
              </div>
            </div>

            <button
              type="button"
              className="home-cta-secondary"
              onClick={() => onNavigate('explorer')}
            >
              <span>Inspect Schema Explorer</span>
              <ArrowRight size={15} />
            </button>
          </div>
        </section>

        {/* 5. Supplied Product Showcase */}
        <HomeProductPreview />

        {/* 6. Three-Tone Feature Band + Dark Forest Integration Banner */}
        <section className="landing-section" aria-label="Workspace modules">
          <div className="landing-trio-grid">
            <button type="button" className="landing-trio-card is-forest" onClick={() => onNavigate('overview')}>
              <div className="landing-trio-icon">
                <Sparkles size={18} />
              </div>
              <h3>Analytics Copilot</h3>
              <p>Ask natural-language questions and inspect generated DAX alongside charts and data grids.</p>
            </button>

            <button type="button" className="landing-trio-card is-stone" onClick={() => onNavigate('pbix')}>
              <div className="landing-trio-icon">
                <FileSpreadsheet size={18} />
              </div>
              <h3>PBIX File Studio</h3>
              <p>Upload .pbix or .pbit files to extract measures, tables, and verify identity against Desktop.</p>
            </button>

            <button type="button" className="landing-trio-card is-sage" onClick={() => onNavigate('dax-console')}>
              <div className="landing-trio-icon">
                <Terminal size={18} />
              </div>
              <h3>Direct DAX Console</h3>
              <p>Write, edit, and execute custom EVALUATE queries directly against your connected model.</p>
            </button>
          </div>

          <div className="landing-dark-banner">
            <div className="landing-dark-banner-top">
              <div>
                <h2 className="landing-dark-banner-title">
                  Local-First Bridge Redefining Power BI Intelligence
                </h2>
                <p className="landing-dark-banner-sub">
                  Connect your Windows Power BI Desktop instance via the local Express + MCP
                  gateway and verify live readiness in one click.
                </p>
              </div>
              <button
                type="button"
                className="landing-lime-cta"
                onClick={() => onNavigate('settings')}
              >
                <span>Open Connections &amp; Gateway</span>
                <ArrowRight size={15} />
              </button>
            </div>

            <div className="landing-dark-pills">
              <span className="landing-dark-pill"><Cpu size={14} /> Modeling MCP</span>
              <span className="landing-dark-pill"><Database size={14} /> Analysis Services</span>
              <span className="landing-dark-pill"><Code2 size={14} /> Schema-Grounded DAX</span>
              <span className="landing-dark-pill"><Activity size={14} /> Live Readiness</span>
              <span className="landing-dark-pill"><ShieldCheck size={14} /> Identity Verification</span>
            </div>
          </div>
        </section>

        {/* 7. Bottom Conversion CTA */}
        <section className="landing-section">
          <div className="landing-bottom-cta">
            <div className="landing-bottom-left">
              <h2 className="landing-section-title">Start Exploring Your Semantic Model.</h2>
              <p className="landing-section-sub">
                Jump straight into Analytics Copilot, upload a .pbix report, or test queries in the DAX Console.
              </p>
              <button
                type="button"
                className="landing-lime-cta"
                onClick={() => onNavigate('overview')}
              >
                <span>Launch Analytics Copilot</span>
                <ArrowRight size={15} />
              </button>
            </div>

            <div className="landing-bottom-right">
              <button type="button" className="landing-quick-card" onClick={() => onNavigate('pbix')}>
                <div className="landing-quick-title">Upload a .PBIX File</div>
                <div className="landing-quick-link">Open PBIX Studio <ArrowRight size={13} /></div>
              </button>
              <button type="button" className="landing-quick-card" onClick={() => onNavigate('dax-console')}>
                <div className="landing-quick-title">Run Custom DAX</div>
                <div className="landing-quick-link">Open DAX Console <ArrowRight size={13} /></div>
              </button>
            </div>
          </div>
        </section>
      </main>

      {/* Deep Forest Footer */}
      <footer className="landing-footer">
        <div className="landing-footer-inner">
          <div className="landing-footer-brand">
            <div className="landing-brand">
              <span className="brand-dot" />
              <span className="landing-brand-text" style={{ color: '#FFFFFF' }}>Power BI Analyst</span>
            </div>
            <p className="landing-footer-copy">
              Schema-grounded Generative AI Business Intelligence Analyst for Microsoft Power BI Desktop.
            </p>
          </div>

          <div className="landing-footer-cols">
            <div className="landing-footer-col">
              <div className="landing-footer-heading">Workspace</div>
              <button type="button" onClick={() => onNavigate('overview')}>Analytics Copilot</button>
              <button type="button" onClick={() => onNavigate('history')}>Query History</button>
              <button type="button" onClick={() => onNavigate('explorer')}>Schema Explorer</button>
            </div>
            <div className="landing-footer-col">
              <div className="landing-footer-heading">Tools</div>
              <button type="button" onClick={() => onNavigate('pbix')}>PBIX Studio</button>
              <button type="button" onClick={() => onNavigate('dax-console')}>DAX Console</button>
              <button type="button" onClick={() => onNavigate('settings')}>Connections &amp; Gateway</button>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
};
