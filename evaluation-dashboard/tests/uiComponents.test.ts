import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { StatusBadge } from '@/components/common/StatusBadge';
import { ErrorState, LoadingState, UnavailableState } from '@/components/common/StateBanner';
import { KpiCard } from '@/components/metrics/KpiCard';
import { NAV_ITEMS, Sidebar } from '@/components/navigation/Sidebar';
import { ROUTE_DEFINITIONS } from '@/app/routes';

describe('Phase 2 UI Components & Navigation', () => {
  it('defines all 9 required sidebar navigation items', () => {
    const labels = NAV_ITEMS.map((i) => i.label);
    expect(labels).toEqual([
      'Overview',
      'Golden Dataset',
      'Semantic Discovery',
      'DAX Generation',
      'Live Execution',
      'Failure Analysis',
      'Ambiguity Analysis',
      'Methodology',
      'Reports'
    ]);
  });

  it('configures router paths for all 9 sections plus test case detail view', () => {
    const rootRoute = ROUTE_DEFINITIONS[0];
    const childPaths = (rootRoute.children ?? []).map((c) => (c.index ? '/' : c.path));
    expect(childPaths).toContain('/');
    expect(childPaths).toContain('golden-dataset');
    expect(childPaths).toContain('golden-dataset/:id');
    expect(childPaths).toContain('phase-3');
    expect(childPaths).toContain('phase-4');
    expect(childPaths).toContain('phase-5');
    expect(childPaths).toContain('failure-analysis');
    expect(childPaths).toContain('ambiguity-analysis');
    expect(childPaths).toContain('methodology');
    expect(childPaths).toContain('reports');
  });

  it('renders distinct status badge colors for PASS, FAIL, NEEDS_REVIEW, and INCONCLUSIVE', () => {
    const passHtml = renderToStaticMarkup(React.createElement(StatusBadge, { status: 'PASS' }));
    const failHtml = renderToStaticMarkup(React.createElement(StatusBadge, { status: 'FAIL' }));
    const reviewHtml = renderToStaticMarkup(React.createElement(StatusBadge, { status: 'NEEDS_REVIEW' }));
    const incHtml = renderToStaticMarkup(React.createElement(StatusBadge, { status: 'INCONCLUSIVE' }));

    expect(passHtml).toContain('emerald');
    expect(failHtml).toContain('red');
    expect(reviewHtml).toContain('amber');
    expect(incHtml).toContain('slate');
  });

  it('renders KpiCard with explicit denominator and Sidebar navigation', () => {
    const cardHtml = renderToStaticMarkup(
      React.createElement(KpiCard, {
        label: 'Comparison Pass Rate',
        value: '51/62 (82.3%)',
        denominator: '51 PASS / 62 completed comparisons',
        badge: { text: 'PASS', tone: 'PASS' }
      })
    );
    expect(cardHtml).toContain('51/62 (82.3%)');
    expect(cardHtml).toContain('51 PASS / 62 completed comparisons');

    const sidebarHtml = renderToStaticMarkup(
      React.createElement(
        MemoryRouter,
        null,
        React.createElement(Sidebar, { mobileOpen: false, onCloseMobile: () => {} })
      )
    );
    expect(sidebarHtml).toContain('Overview');
    expect(sidebarHtml).toContain('Live Execution');
    expect(sidebarHtml).toContain('lg:hidden');
  });

  it('renders loading, unavailable, and error state banners', () => {
    expect(renderToStaticMarkup(React.createElement(LoadingState, null))).toContain('Loading');
    expect(
      renderToStaticMarkup(
        React.createElement(UnavailableState, { title: 'Missing', reason: 'Not found' })
      )
    ).toContain('Not found');
    expect(
      renderToStaticMarkup(
        React.createElement(ErrorState, { title: 'Err', reason: 'Malformed JSON' })
      )
    ).toContain('Malformed JSON');
  });
});
