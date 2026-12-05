import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

vi.mock('../api/client', () => ({ planNextTelegramEvent: vi.fn() }));

import { planNextTelegramEvent } from '../api/client';
import { I18nProvider } from '../lib/i18n';
import { TelegramNextPage } from '../pages/TelegramNextPage';

const planNext = vi.mocked(planNextTelegramEvent);

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/tg/next/old-slug']}>
      <I18nProvider>
        <Routes>
          <Route path="/tg/next/:slug" element={<TelegramNextPage />} />
          <Route path="/e/:slug" element={<p>event page</p>} />
        </Routes>
      </I18nProvider>
    </MemoryRouter>
  );
}

describe('Plan the next one (Telegram)', () => {
  const close = vi.fn();
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.setItem('whenwemeet:telegram', JSON.stringify({ initData: 'signed', setupId: '' }));
    window.Telegram = { WebApp: { close, initDataUnsafe: {} } as never };
  });
  afterEach(() => {
    sessionStorage.clear();
    delete window.Telegram;
    vi.clearAllMocks();
  });

  it('posts the next card, keeps organizer access and closes', async () => {
    planNext.mockResolvedValue({
      id: 'e2', slug: 'new-slug', organizer_token: 'org-2', url: '', posted_to_group: true,
      event: { id: 'e2', slug: 'new-slug', title: 'Friday dinner', event_type: 'one_time', event_timezone: 'UTC', created_at: '2026-12-05T00:00:00Z' }
    } as never);
    renderPage();
    await waitFor(() => expect(close).toHaveBeenCalled());
    expect(planNext).toHaveBeenCalledWith('signed', 'old-slug');
    expect(planNext).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem('whenwemeet:org:new-slug')).toBe('org-2');
    expect(screen.getByTestId('telegram-next')).toHaveAttribute('data-state', 'posted');
  });

  it('explains why not, with a way back to the event', async () => {
    planNext.mockRejectedValue(new Error('Only the person who created this event can plan the next one.'));
    renderPage();
    expect(await screen.findByRole('alert')).toHaveTextContent('Only the person who created this event');
    expect(screen.getByRole('link', { name: 'Open event' })).toHaveAttribute('href', '/e/old-slug');
    expect(close).not.toHaveBeenCalled();
  });
});
