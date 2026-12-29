import React from 'react';
import { NavLink } from 'react-router-dom';
import {
  BarChart3,
  BookOpen,
  Database,
  FileText,
  GitBranch,
  HelpCircle,
  LayoutDashboard,
  PlayCircle,
  ShieldAlert,
  X
} from 'lucide-react';

export interface NavItem {
  to: string;
  label: string;
  group: 'OVERVIEW' | 'EVALUATION' | 'DIAGNOSTICS' | 'DOCUMENTATION';
  icon: React.ComponentType<{ className?: string }>;
}

export const NAV_ITEMS: NavItem[] = [
  { to: '/', label: 'Overview', group: 'OVERVIEW', icon: LayoutDashboard },
  { to: '/golden-dataset', label: 'Golden Dataset', group: 'EVALUATION', icon: Database },
  { to: '/phase-3', label: 'Semantic Discovery', group: 'EVALUATION', icon: GitBranch },
  { to: '/phase-4', label: 'DAX Generation', group: 'EVALUATION', icon: BarChart3 },
  { to: '/phase-5', label: 'Live Execution', group: 'EVALUATION', icon: PlayCircle },
  { to: '/failure-analysis', label: 'Failure Analysis', group: 'DIAGNOSTICS', icon: ShieldAlert },
  { to: '/ambiguity-analysis', label: 'Ambiguity Analysis', group: 'DIAGNOSTICS', icon: HelpCircle },
  { to: '/methodology', label: 'Methodology', group: 'DOCUMENTATION', icon: BookOpen },
  { to: '/reports', label: 'Reports', group: 'DOCUMENTATION', icon: FileText }
];

const GROUPS: Array<NavItem['group']> = [
  'OVERVIEW',
  'EVALUATION',
  'DIAGNOSTICS',
  'DOCUMENTATION'
];

const BrandLogo: React.FC = () => (
  <svg
    viewBox="0 0 28 28"
    fill="none"
    className="h-7 w-7 shrink-0"
    aria-hidden="true"
  >
    <rect
      x="1.5"
      y="1.5"
      width="25"
      height="25"
      rx="6"
      fill="#111827"
      stroke="#263247"
    />
    <circle cx="9" cy="10" r="2" fill="#22D3EE" />
    <circle cx="19" cy="10" r="2" fill="#8B5CF6" />
    <circle cx="14" cy="19" r="2.2" fill="#3B82F6" />
    <path
      d="M10.8 11L13.2 17.2M17.2 11L14.8 17.2M11 10H17"
      stroke="#94A3B8"
      strokeWidth="1.25"
      strokeLinecap="round"
    />
  </svg>
);

export const Sidebar: React.FC<{
  mobileOpen: boolean;
  onCloseMobile: () => void;
}> = ({ mobileOpen, onCloseMobile }) => {
  const navContent = (
    <div className="flex h-full flex-col bg-[#0C1120] text-[#F1F5F9]">
      <div className="flex items-center justify-between border-b border-[#263247] px-4 py-4">
        <div className="flex items-center gap-2.5">
          <BrandLogo />
          <div>
            <div className="text-xs font-semibold tracking-wider text-[#F1F5F9]">
              POWER BI MCP
            </div>
            <div className="text-[10px] font-medium tracking-widest text-cyan-400">
              AI ANALYST EVALUATION
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation"
          className="rounded p-1 text-[#94A3B8] hover:bg-[#172033] hover:text-[#F1F5F9] lg:hidden"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-4">
        {GROUPS.map((group) => {
          const items = NAV_ITEMS.filter((i) => i.group === group);
          return (
            <div key={group}>
              <div className="mb-1.5 px-2.5 text-[10px] font-semibold uppercase tracking-widest text-slate-500">
                {group}
              </div>
              <div className="space-y-0.5">
                {items.map((item) => {
                  const Icon = item.icon;
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      end={item.to === '/'}
                      onClick={onCloseMobile}
                      className={({ isActive }) =>
                        `flex items-center gap-2.5 rounded-md border px-2.5 py-2 text-xs font-medium transition-all ${
                          isActive
                            ? 'border-cyan-500/30 bg-[#172033] text-[#F1F5F9]'
                            : 'border-transparent text-[#94A3B8] hover:bg-[#111827] hover:text-[#F1F5F9]'
                        }`
                      }
                    >
                      {({ isActive }) => (
                        <>
                          <Icon
                            className={`h-4 w-4 shrink-0 ${
                              isActive ? 'text-cyan-400' : 'text-slate-500'
                            }`}
                          />
                          <span>{item.label}</span>
                        </>
                      )}
                    </NavLink>
                  );
                })}
              </div>
            </div>
          );
        })}
      </nav>

      <div className="border-t border-[#263247] px-4 py-3.5">
        <div className="text-[10px] font-semibold uppercase tracking-widest text-slate-500">
          EVALUATION BASELINE
        </div>
        <div className="mt-1 font-mono text-xs font-medium text-[#F1F5F9]">
          Prompt v5 – Frozen
        </div>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden w-60 shrink-0 border-r border-[#263247] lg:block">
        {navContent}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div className="fixed inset-0 bg-black/70" onClick={onCloseMobile} />
          <aside className="relative z-50 w-60 border-r border-[#263247]">
            {navContent}
          </aside>
        </div>
      )}
    </>
  );
};
