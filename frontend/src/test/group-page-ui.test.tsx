import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

import { GroupPage } from '../pages/GroupPage';
import { I18nProvider } from '../lib/i18n';
import { ThemeProvider } from '../lib/theme';
import { createGroupEvent, getGroup, getGroupHistory } from '../api/client';

vi.mock('../api/client', () => ({
  createGroupEvent: vi.fn(),
  getGroup: vi.fn(),
  getGroupHistory: vi.fn()
}));

const mockedCreateGroupEvent = vi.mocked(createGroupEvent);
const mockedGetGroup = vi.mocked(getGroup);
const mockedGetGroupHistory = vi.mocked(getGroupHistory);

function makeGroup() {
  return {
    slug: 'product-ops',
    name: 'Product Ops',
    description: 'Recurring planning for product operations.',
    default_event_type: 'recurring' as const,
    event_timezone: 'UTC',
    slot_duration_minutes: 30,
    allow_if_needed: false,
    proposed_slots: [{ weekday: 2, time: '18:00' }],
    event_count: 2,
    last_event_slug: 'event-2',
    created_at: '2026-01-01T00:00:00Z'
  };
}

function renderGroupPage(path = '/g/product-ops') {
  return render(
    <MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <ThemeProvider>
        <I18nProvider>
          <Routes>
            <Route path="/g/:group_slug" element={<GroupPage />} />
          </Routes>
        </I18nProvider>
      </ThemeProvider>
    </MemoryRouter>
  );
}

describe('GroupPage behavior', () => {
  beforeEach(() => {
    window.localStorage.clear();
    mockedGetGroup.mockResolvedValue({
      group: makeGroup(),
      recent_events: []
    });
    mockedGetGroupHistory.mockResolvedValue({
      group: makeGroup(),
      events: [
        {
          slug: 'event-recurring',
          title: 'Weekly sync',
          event_type: 'recurring',
          is_locked: false,
          participant_count: 2,
          created_at: '2026-01-15T00:00:00Z',
          last_accessed_at: '2026-01-15T00:00:00Z'
        },
        {
          slug: 'event-onetime',
          title: 'Quarterly retro',
          event_type: 'one_time',
          is_locked: true,
          participant_count: 4,
          created_at: '2026-01-10T00:00:00Z',
          last_accessed_at: '2026-01-10T00:00:00Z'
        }
      ]
    });
    mockedCreateGroupEvent.mockResolvedValue({
      group_slug: 'product-ops',
      slug: 'event-new',
      organizer_token: 'org-new',
      share_url: '/s/event-new',
      event: {
        id: 'event-new-id',
        slug: 'event-new',
        title: 'New recurring poll',
        event_type: 'recurring',
        event_timezone: 'UTC',
        slot_duration_minutes: 30,
        allow_if_needed: false,
        anonymous_mode: false,
        start_date: '2026-01-20',
        end_date: '2026-01-20',
        daily_start_time: '18:00',
        daily_end_time: '18:30',
        is_locked: false,
        locked_slot_start_utc: null,
        locked_slot_end_utc: null,
        created_at: '2026-01-20T00:00:00Z',
        expires_at: '9999-12-31T23:59:59Z',
        last_accessed_at: '2026-01-20T00:00:00Z'
      }
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders group history and applies recurring filter', async () => {
    const user = userEvent.setup();
    renderGroupPage();

    expect(await screen.findByRole('heading', { name: 'Product Ops' })).toBeInTheDocument();
    expect(screen.getByText('Group history')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Recurring only' }));
    expect(mockedGetGroupHistory).toHaveBeenLastCalledWith('product-ops', 'recurring');
  });

  it('creates a poll from group defaults and shows success panel', async () => {
    const user = userEvent.setup();
    mockedGetGroupHistory
      .mockResolvedValueOnce({
        group: makeGroup(),
        events: []
      })
      .mockResolvedValueOnce({
        group: {
          ...makeGroup(),
          event_count: 3,
          last_event_slug: 'event-new'
        },
        events: [
          {
            slug: 'event-new',
            title: 'New recurring poll',
            event_type: 'recurring',
            is_locked: false,
            participant_count: 0,
            created_at: '2026-01-20T00:00:00Z',
            last_accessed_at: '2026-01-20T00:00:00Z'
          }
        ]
      });

    renderGroupPage();
    await screen.findByRole('heading', { name: 'Product Ops' });

    await user.type(screen.getByPlaceholderText('Product Ops weekly sync'), 'Sprint planning');
    await user.click(screen.getByRole('button', { name: 'Create from group defaults' }));

    expect(mockedCreateGroupEvent).toHaveBeenCalledWith('product-ops', {
      title: 'Sprint planning',
      event_type: 'recurring'
    });
    expect(await screen.findByText('Created from group: Product Ops')).toBeInTheDocument();
    const openPollLink = await screen.findByRole('link', { name: 'Open poll' });
    expect(openPollLink).toHaveAttribute('href', '/e/event-new');
    expect(openPollLink.getAttribute('href')).not.toContain('organizer_token');
  });
});
