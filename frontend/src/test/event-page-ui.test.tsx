import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

import { I18nProvider } from '../lib/i18n';
import { saveParticipantCredentials, saveParticipantEvent } from '../lib/sessionStore';
import { ThemeProvider } from '../lib/theme';
import { EventPage } from '../pages/EventPage';
import type { EventView } from '../types/api';
import {
  createParticipant,
  eventUpdatesUrl,
  getEvent,
  lockEvent,
  replaceAvailability
} from '../api/client';

vi.mock('../api/client', () => ({
  createParticipant: vi.fn(),
  eventUpdatesUrl: vi.fn((slug: string) => `http://test.local/api/events/${slug}/stream`),
  getEvent: vi.fn(),
  icsUrl: vi.fn((slug: string) => `http://test.local/api/events/${slug}/ics`),
  lockEvent: vi.fn(),
  replaceAvailability: vi.fn()
}));

const mockedGetEvent = vi.mocked(getEvent);
const mockedReplaceAvailability = vi.mocked(replaceAvailability);
const mockedCreateParticipant = vi.mocked(createParticipant);
const mockedLockEvent = vi.mocked(lockEvent);
const mockedEventUpdatesURL = vi.mocked(eventUpdatesUrl);

const SLOT_START = '2026-01-12T09:00:00Z';
const SLOT_END = '2026-01-12T09:30:00Z';

function clearCookies() {
  const cookies = document.cookie ? document.cookie.split(';') : [];
  for (const raw of cookies) {
    const name = raw.split('=')[0]?.trim();
    if (!name) {
      continue;
    }
    document.cookie = `${name}=; Max-Age=0; Path=/`;
  }
}

function makeEventView(params?: {
  heatmapCount?: number;
  participantCount?: number;
  myAvailability?: string[];
  participantTimezone?: string;
  participantID?: string;
  isOrganizerView?: boolean;
  slotVotes?: EventView['slot_votes'];
}): EventView {
  const heatmapCount = params?.heatmapCount ?? 1;
  const participantCount = params?.participantCount ?? 3;
  const myAvailability = params?.myAvailability ?? [];
  const participantTimezone = params?.participantTimezone ?? 'UTC';
  const participantID = params?.participantID ?? 'p1';
  const isOrganizerView = params?.isOrganizerView ?? false;
  const slotVotes = params?.slotVotes ?? {};

  return {
    event: {
      id: 'e1',
      slug: 'abc',
      title: 'Sprint Planning',
      event_type: 'one_time',
      event_timezone: 'UTC',
      slot_duration_minutes: 30,
      allow_if_needed: false,
      start_date: '2026-01-12',
      end_date: '2026-01-12',
      daily_start_time: '09:00',
      daily_end_time: '10:00',
      is_locked: false,
      locked_slot_start_utc: null,
      locked_slot_end_utc: null,
      created_at: '2026-01-01T00:00:00Z',
      expires_at: '9999-12-31T23:59:59Z'
    },
    event_slots: [
      {
        slot_start_utc: SLOT_START,
        slot_end_utc: SLOT_END,
        day_key: '2026-01-12',
        day_label: 'Mon 2026-01-12',
        day_sort: 0,
        time_key: '09:00',
        time_label: '09:00',
        time_sort: 540
      }
    ],
    participants: Array.from({ length: participantCount }, (_, index) => ({
      id: index === 0 ? participantID : `p${index + 1}`,
      event_id: 'e1',
      name: index === 0 ? 'Alice' : '',
      timezone: index === 0 ? participantTimezone : 'UTC',
      anonymous: index > 0,
      created_at: '2026-01-01T00:00:00Z'
    })),
    heatmap: [
      {
        slot_start_utc: SLOT_START,
        slot_end_utc: SLOT_END,
        count: heatmapCount,
        available_count: heatmapCount,
        if_needed_count: 0
      }
    ],
    my_availability: myAvailability,
    my_if_needed_availability: [],
    is_organizer_view: isOrganizerView,
    slot_votes: slotVotes
  };
}

function renderEventPage(path = '/e/abc') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <ThemeProvider>
        <I18nProvider>
          <Routes>
            <Route path="/" element={<div>Create event</div>} />
            <Route path="/e/:slug" element={<EventPage />} />
          </Routes>
        </I18nProvider>
      </ThemeProvider>
    </MemoryRouter>
  );
}

class MockEventSource {
  static instances: MockEventSource[] = [];

  public onopen: ((event: Event) => void) | null = null;
  public onerror: ((event: Event) => void) | null = null;
  private listeners: Map<string, Array<(event: Event) => void>> = new Map();

  constructor(public readonly url: string) {
    MockEventSource.instances.push(this);
    queueMicrotask(() => {
      this.onopen?.(new Event('open'));
      this.emit('ready');
    });
  }

  addEventListener(type: string, listener: (event: Event) => void) {
    const list = this.listeners.get(type) || [];
    list.push(listener);
    this.listeners.set(type, list);
  }

  removeEventListener(type: string, listener: (event: Event) => void) {
    const list = this.listeners.get(type) || [];
    this.listeners.set(
      type,
      list.filter((item) => item !== listener)
    );
  }

  close() {
    this.listeners.clear();
  }

  emit(type: string) {
    const list = this.listeners.get(type) || [];
    const event = new Event(type);
    for (const listener of list) {
      listener(event);
    }
  }
}

describe('EventPage multi-user + multitasking behavior', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockedGetEvent.mockReset();
    localStorage.clear();
    clearCookies();
    HTMLElement.prototype.scrollIntoView = vi.fn();
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'visible'
    });

    mockedCreateParticipant.mockResolvedValue({
      participant: {
        id: 'p-joined',
        event_id: 'e1',
        name: 'Joined User',
        timezone: 'UTC',
        created_at: '2026-01-01T00:00:00Z'
      },
      edit_token: 'joined-token'
    });
    mockedLockEvent.mockResolvedValue({
      event: {
        locked_slot_start_utc: SLOT_START,
        locked_slot_end_utc: SLOT_END,
        is_locked: true
      }
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    clearCookies();
  });

  it('updates the heatmap in polling mode when other participants vote', async () => {
    vi.stubGlobal('EventSource', undefined);
    mockedGetEvent
      .mockResolvedValueOnce(makeEventView({ heatmapCount: 1, participantCount: 3 }))
      .mockResolvedValueOnce(makeEventView({ heatmapCount: 2, participantCount: 3 }))
      .mockResolvedValue(makeEventView({ heatmapCount: 2, participantCount: 3 }));

    renderEventPage('/e/abc');

    expect(await screen.findByRole('heading', { name: 'Sprint Planning' })).toBeInTheDocument();
    const findSlotButton = () =>
      screen.getAllByRole('button').find((button) => /\d{2}:\d{2}/.test(button.getAttribute('aria-label') || ''));
    const slotButton = findSlotButton();
    if (!slotButton) {
      throw new Error('Expected at least one availability slot button');
    }
    expect(slotButton.getAttribute('title')).toBe('1 available, 3 participants');
    expect(mockedGetEvent).toHaveBeenCalledTimes(1);

    document.dispatchEvent(new Event('visibilitychange'));
    await waitFor(() => expect(mockedGetEvent).toHaveBeenCalledTimes(2));

    const updatedSlotButton = findSlotButton();
    if (!updatedSlotButton) {
      throw new Error('Expected availability slot button after refresh');
    }
    expect(updatedSlotButton.getAttribute('title')).toBe('2 available, 3 participants');
    expect(mockedGetEvent).toHaveBeenCalledTimes(2);
  });

  it('redirects to the create page when the event is missing', async () => {
    vi.stubGlobal('EventSource', undefined);
    mockedGetEvent.mockRejectedValueOnce(new Error('not found'));

    renderEventPage('/e/missing');

    expect(await screen.findByText('Create event')).toBeInTheDocument();
  });

  it('shows current badge in My votes for the active event', async () => {
    vi.stubGlobal('EventSource', undefined);
    mockedGetEvent.mockResolvedValue(makeEventView({ heatmapCount: 1, participantCount: 1 }));
    saveParticipantEvent({
      slug: 'abc',
      title: 'Sprint Planning',
      eventType: 'one_time',
      shareUrl: 'https://whenwemeet.io/e/abc'
    });
    saveParticipantEvent({
      slug: 'def',
      title: 'Weekly Sync',
      eventType: 'recurring',
      shareUrl: 'https://whenwemeet.io/e/def'
    });

    renderEventPage('/e/abc');

    const myVotesSummary = await screen.findByText(/My votes/);
    const myVotesPanel = myVotesSummary.closest('details');
    expect(myVotesPanel).toBeTruthy();
    if (!myVotesPanel) {
      return;
    }
    expect(within(myVotesPanel).getByText('Current')).toBeInTheDocument();
    const openLinks = within(myVotesPanel).getAllByRole('link', { name: 'Open' });
    expect(openLinks.some((link) => link.getAttribute('href') === '/e/abc')).toBe(false);
    expect(openLinks.some((link) => link.getAttribute('href') === '/e/def')).toBe(true);
  });

  it('shows slot voter names for organizers', async () => {
    vi.stubGlobal('EventSource', undefined);
    mockedGetEvent.mockResolvedValue(
      makeEventView({
        heatmapCount: 2,
        participantCount: 2,
        isOrganizerView: true,
        slotVotes: {
          [SLOT_START]: [
            { participant_id: 'p1', name: 'Alice', anonymous: false },
            { participant_id: 'p2', name: '', anonymous: true }
          ]
        }
      })
    );

    renderEventPage('/e/abc');

    expect(await screen.findByText('Slot voters')).toBeInTheDocument();
    expect(screen.getByText('Voters: 2')).toBeInTheDocument();
    expect(screen.getByText('Alice')).toBeInTheDocument();
    expect(screen.getByText('Anonymous')).toBeInTheDocument();
  });

  it('skips live refresh while edits are dirty, then refreshes after save', async () => {
    saveParticipantCredentials('abc', {
      participantId: 'p1',
      editToken: 'edit-1'
    });
    vi.stubGlobal('EventSource', MockEventSource as unknown as typeof EventSource);

    mockedGetEvent.mockResolvedValue(makeEventView({ heatmapCount: 1, participantCount: 2, participantID: 'p1' }));
    mockedReplaceAvailability.mockResolvedValue({
      updated_slots: 1,
      heatmap: [
        {
          slot_start_utc: SLOT_START,
          slot_end_utc: SLOT_END,
          count: 1,
          available_count: 1,
          if_needed_count: 0
        }
      ]
    });

    const user = userEvent.setup();
    renderEventPage('/e/abc');

    expect(await screen.findByText('Your vote saved')).toBeInTheDocument();
    await waitFor(() => expect(MockEventSource.instances.length).toBe(1));
    expect(mockedGetEvent).toHaveBeenCalledTimes(1);
    expect(mockedEventUpdatesURL).toHaveBeenCalledWith('abc');

    const slotButton = screen
      .getAllByRole('button')
      .find((button) => /\d{2}:\d{2}/.test(button.getAttribute('aria-label') || ''));
    if (!slotButton) {
      throw new Error('Expected at least one availability slot button');
    }
    await user.click(slotButton);

    MockEventSource.instances[0]?.emit('event_updated');
    await act(async () => {
      await Promise.resolve();
    });
    expect(mockedGetEvent).toHaveBeenCalledTimes(1);

    await waitFor(() => expect(mockedReplaceAvailability).toHaveBeenCalledTimes(1), { timeout: 1500 });
    expect(mockedReplaceAvailability).toHaveBeenCalledWith(
      'abc',
      'p1',
      expect.objectContaining({
        timezone: 'UTC',
        edit_token: 'edit-1',
        slot_start_utc: [SLOT_START]
      })
    );

    MockEventSource.instances[0]?.emit('event_updated');
    await waitFor(() => expect(mockedGetEvent).toHaveBeenCalledTimes(2));
  });
});
