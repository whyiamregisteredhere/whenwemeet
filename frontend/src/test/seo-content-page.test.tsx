import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

import { I18nProvider } from '../lib/i18n';
import { ThemeProvider } from '../lib/theme';
import { SeoContentPage } from '../pages/SeoContentPage';

function renderSeoPage(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <ThemeProvider>
        <I18nProvider>
          <Routes>
            <Route path="/alternatives/:slug" element={<SeoContentPage />} />
            <Route path="/guides/:slug" element={<SeoContentPage />} />
          </Routes>
        </I18nProvider>
      </ThemeProvider>
    </MemoryRouter>
  );
}

function readMetadata() {
  return {
    title: document.title,
    description: document.head.querySelector('meta[name="description"]')?.getAttribute('content'),
    canonical: document.head.querySelector('link[rel="canonical"]')?.getAttribute('href'),
    robots: document.head.querySelector('meta[name="robots"]')?.getAttribute('content'),
    ogTitle: document.head.querySelector('meta[property="og:title"]')?.getAttribute('content'),
    ogType: document.head.querySelector('meta[property="og:type"]')?.getAttribute('content')
  };
}

describe('SeoContentPage routing and metadata', () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.title = '';
  });

  it('renders alternatives and guides routes', () => {
    const { unmount } = renderSeoPage('/alternatives/when2meet');
    expect(screen.getByRole('heading', { name: 'When2meet Alternative: whenwemeet.io' })).toBeInTheDocument();
    expect(screen.getByText('The grid is only part of the job')).toBeInTheDocument();
    unmount();

    renderSeoPage('/guides/timezone');
    expect(screen.getByRole('heading', { name: 'Timezone Scheduling Guide' })).toBeInTheDocument();
    expect(screen.getByText('Open one more page only if you need it')).toBeInTheDocument();
  });

  it('renders the new week-one use-case pages', () => {
    const cases = [
      ['/guides/schedule-study-group', 'Schedule a Study Group'],
      ['/guides/club-meeting-poll', 'Club Meeting Poll Guide'],
      ['/guides/find-time-across-time-zones', 'Find a Time Across Time Zones'],
      ['/guides/friend-group-plans', 'Plan Group Hangouts Faster'],
      ['/guides/schedule-lab-meeting', 'Schedule a Lab Meeting'],
      ['/guides/schedule-volunteer-group', 'Schedule a Volunteer Group'],
      ['/guides/schedule-game-night', 'Schedule a Game Night'],
      ['/guides/recurring-team-sync', 'Find a Recurring Team Sync Time']
    ] as const;

    for (const [path, heading] of cases) {
      const { unmount } = renderSeoPage(path);
      expect(screen.getByRole('heading', { name: heading })).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: 'Explore the full library' })).toBeInTheDocument();
      unmount();
    }
  });

  it('shows trust links on SEO landing pages', () => {
    renderSeoPage('/alternatives/when2meet');

    expect(screen.getByRole('link', { name: 'Privacy' })).toHaveAttribute('href', '/privacy');
    expect(screen.getByRole('link', { name: 'Security' })).toHaveAttribute(
      'href',
      expect.stringContaining('mailto:whenwemeet.suppport@gmail.com')
    );
  });

  it('applies deterministic metadata for SEO pages', () => {
    renderSeoPage('/guides/availability-poll');

    expect(readMetadata()).toMatchInlineSnapshot(`
      {
        "canonical": "https://whenwemeet.io/guides/availability-poll",
        "description": "End-to-end availability poll guide for organizers: setup, participant reminders, choosing best slots, and locking final times.",
        "ogTitle": "Availability Poll Guide: From Creation to Final Slot | whenwemeet.io",
        "ogType": "article",
        "robots": "index,follow",
        "title": "Availability Poll Guide: From Creation to Final Slot | whenwemeet.io",
      }
    `);
  });

  it('returns not found metadata for unknown slugs', () => {
    renderSeoPage('/guides/not-real');

    expect(screen.getByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
    expect(readMetadata().robots).toBe('noindex,nofollow');
  });
});
