import React, { useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { Menu } from 'lucide-react';
import { useEvaluationData } from '@/app/providers/EvaluationDataProvider';
import { NAV_ITEMS, Sidebar } from '@/components/navigation/Sidebar';

export const DashboardLayout: React.FC = () => {
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();
  const { snapshot } = useEvaluationData();

  const currentNav =
    NAV_ITEMS.find((n) => n.to === location.pathname) ??
    (location.pathname.startsWith('/golden-dataset/')
      ? { label: 'Test Case Trace' }
      : { label: 'Evaluation' });

  const latestBatchTimestamp = (() => {
    const loaded = (snapshot?.phase5Batches ?? [])
      .filter((b) => b.status === 'loaded')
      .map((b) => b.data.timestampUtc)
      .filter(Boolean)
      .sort();
    return loaded.length > 0 ? loaded[loaded.length - 1] : null;
  })();

  return (
    <div className="flex min-h-screen bg-[#080B14] text-[#F1F5F9]">
      <Sidebar mobileOpen={mobileOpen} onCloseMobile={() => setMobileOpen(false)} />

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-13 items-center justify-between border-b border-[#263247] bg-[#0C1120] px-4 sm:px-6">
          <div className="flex items-center gap-3 text-xs sm:text-sm">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation"
              className="rounded-md p-1.5 text-[#94A3B8] hover:bg-[#172033] hover:text-[#F1F5F9] lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 text-[#94A3B8]">
              <span className="font-medium text-[#F1F5F9]">Evaluation Console</span>
              <span className="text-slate-600">/</span>
              <span className="font-medium text-cyan-300">{currentNav.label}</span>
            </div>
          </div>

          <div className="flex items-center gap-2 font-mono text-[11px]">
            {latestBatchTimestamp && (
              <span className="hidden rounded border border-[#263247] bg-[#111827] px-2.5 py-1 text-[#94A3B8] md:inline-block">
                Artifact: {latestBatchTimestamp.slice(0, 10)}
              </span>
            )}
            <span className="rounded border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-1 font-medium text-cyan-300">
              v5 – Frozen
            </span>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6">
          <div className="mx-auto max-w-7xl">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
};
