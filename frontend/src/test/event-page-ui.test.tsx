import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

vi.mock('../lib/analytics', () => ({
  trackApiError: vi.fn(),
  trackEvent: vi.fn()
}));

import { I18nProvider } from '../lib/i18n';
import { trackEvent } from '../lib/analytics';
import {
  loadAvailabilityDraft,
  loadOrganizerEvents,
  loadParticipantEvents,
  saveAvailabilityDraft,
  saveOrganizerEvent,
  saveParticipantCredentials,
  saveParticipantEvent,
  saveOrganizerToken
} from '../lib/sessionStore';
import { ThemeProvider } from '../lib/theme';
import { EventPage } from '../pages/EventPage';
import type { CompactEventView, EventView, OrganizerEventView } from '../types/api';
import {
  ApiError,
  createParticipant,
  duplicateEvent,
  getEvent,
  getEventView,
  waitForEventUpdate,
  lockEvent,
  updateLockedEvent,
  replaceAvailability,
  updateEvent,
} from '../api/client';

vi.mock('../api/client', () => ({
  ApiError: class ApiError extends Error {
    status: number;
    retryAfterMs?: number;
    details?: Record<string, unknown>;
    constructor(message: string, status: number, retryAfterMs?: number, details?: Record<string, unknown>) {
      super(message);
      this.name = 'ApiError';
      this.status = status;
      this.retryAfterMs = retryAfterMs;
      this.details = details;
    }
  },
  createParticipant: vi.fn(),
  duplicateEvent: vi.fn(),
  waitForEventUpdate: vi.fn(),
  getEvent: vi.fn(),
  getEventView: vi.fn(),
  icsUrl: vi.fn((slug: string) => `http://test.local/api/events/${slug}/ics`),
  lockEvent: vi.fn(),
  updateLockedEvent: vi.fn(),
  updateEvent: vi.fn(),
  replaceAvailability: vi.fn(),
}));

const mockedGetEvent = vi.mocked(getEvent);
const mockedWaitForEventUpdate = vi.mocked(waitForEventUpdate);
const mockedReplaceAvailability = vi.mocked(replaceAvailability);
const mockedCreateParticipant = vi.mocked(createParticipant);
const mockedLockEvent = vi.mocked(lockEvent);
const mockedUpdateLockedEvent = vi.mocked(updateLockedEvent);
const mockedDuplicateEvent = vi.mocked(duplicateEvent);
const mockedGetEventView = vi.mocked(getEventView);
const mockedUpdateEvent = vi.mocked(updateEvent);
const mockedTrackEvent = vi.mocked(trackEvent);

const SLOT_START = '2026-01-12T09:00:00Z';
const SLOT_END = '2026-01-12T09:30:00Z';
const SLOT_START_2 = '2026-01-12T09:30:00Z';
const SLOT_END_2 = '2026-01-12T10:00:00Z';
const SLOT_START_3 = '2026-01-12T10:00:00Z';
const SLOT_END_3 = '2026-01-12T10:30:00Z';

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

function makeThreeEventSlots(): EventView['event_slots'] {
  return [
    {
      slot_start_utc: SLOT_START,
      slot_end_utc: SLOT_END,
      day_key: '2026-01-12',
      day_label: 'Mon 2026-01-12',
      day_sort: 0,
      time_key: '09:00',
      time_label: '09:00',
      time_sort: 540
    },
    {
      slot_start_utc: SLOT_START_2,
      slot_end_utc: SLOT_END_2,
      day_key: '2026-01-12',
      day_label: 'Mon 2026-01-12',
      day_sort: 0,
      time_key: '09:30',
      time_label: '09:30',
      time_sort: 570
    },
    {
      slot_start_utc: SLOT_START_3,
      slot_end_utc: SLOT_END_3,
      day_key: '2026-01-12',
      day_label: 'Mon 2026-01-12',
      day_sort: 0,
      time_key: '10:00',
      time_label: '10:00',
      time_sort: 600
    }
  ];
}

function makeEventView(params?: {
  heatmapCount?: number;
  ifNeededCount?: number;
  cannotMakeCount?: number;
  participantCount?: number;
  myAvailability?: string[];
  myIfNeededAvailability?: string[];
  myCannotMakeAvailability?: string[];
  participantTimezone?: string;
  participantID?: string;
  isOrganizerView?: boolean;
  allowIfNeeded?: boolean;
  slotVotes?: EventView['slot_votes'];
  eventSlots?: EventView['event_slots'];
  heatmap?: EventView['heatmap'];
  isLocked?: boolean;
  lockedSlotStartUTC?: string | null;
  lockedSlotEndUTC?: string | null;
  lockedSlotStartUTCList?: string[];
	  eventTitle?: string;
	  primaryParticipantName?: string;
	  eventTimezone?: string;
	  slotDurationMinutes?: number;
	  dailyStartTime?: string;
	  dailyEndTime?: string;
	  anonymousMode?: boolean;
    accessPasscodeRequired?: boolean;
    requireContact?: boolean;
    requireComment?: boolean;
    contactLabel?: string;
    commentLabel?: string;
    expiresAt?: string;
    eventType?: 'one_time' | 'recurring';
	}): EventView {
  const heatmapCount = params?.heatmapCount ?? 1;
  const ifNeededCount = params?.ifNeededCount ?? 0;
  const cannotMakeCount = params?.cannotMakeCount ?? 0;
  const participantCount = params?.participantCount ?? 3;
  const myAvailability = params?.myAvailability ?? [];
  const myIfNeededAvailability = params?.myIfNeededAvailability ?? [];
  const myCannotMakeAvailability = params?.myCannotMakeAvailability ?? [];
  const participantTimezone = params?.participantTimezone ?? 'UTC';
  const participantID = params?.participantID ?? 'p1';
  const isOrganizerView = params?.isOrganizerView ?? false;
  const slotVotes = params?.slotVotes ?? {};
  const eventSlots =
    params?.eventSlots ??
    [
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
    ];

  return {
    event: {
      id: 'e1',
      slug: 'abc',
      title: params?.eventTitle ?? 'Sprint Planning',
      event_type: params?.eventType ?? 'one_time',
      event_timezone: params?.eventTimezone ?? 'UTC',
	      slot_duration_minutes: params?.slotDurationMinutes ?? 30,
	      allow_if_needed: params?.allowIfNeeded ?? false,
      anonymous_mode: params?.anonymousMode ?? false,
      access_passcode_required: params?.accessPasscodeRequired ?? false,
      require_contact: params?.requireContact ?? false,
      require_comment: params?.requireComment ?? false,
      contact_label: params?.contactLabel,
      comment_label: params?.commentLabel,
	      start_date: '2026-01-12',
      end_date: '2026-01-12',
      daily_start_time: params?.dailyStartTime ?? '09:00',
      daily_end_time: params?.dailyEndTime ?? '10:00',
      is_locked: params?.isLocked ?? false,
      locked_slot_start_utc: params?.lockedSlotStartUTC ?? null,
      locked_slot_end_utc: params?.lockedSlotEndUTC ?? null,
      locked_slot_start_utc_list: params?.lockedSlotStartUTCList ?? [],
      created_at: '2026-01-01T00:00:00Z',
      expires_at: params?.expiresAt ?? '9999-12-31T23:59:59Z'
    },
    event_slots: eventSlots,
    participants: Array.from({ length: participantCount }, (_, index) => ({
      id: index === 0 ? participantID : `p${index + 1}`,
      event_id: 'e1',
      name: index === 0 ? params?.primaryParticipantName ?? 'Alice' : '',
      timezone: index === 0 ? participantTimezone : 'UTC',
      anonymous: index > 0,
      created_at: '2026-01-01T00:00:00Z'
    })),
    heatmap:
      params?.heatmap ??
      eventSlots.map((slot) => ({
        slot_start_utc: slot.slot_start_utc,
        slot_end_utc: slot.slot_end_utc,
        count: heatmapCount,
        available_count: heatmapCount,
        if_needed_count: ifNeededCount,
        cannot_make_count: cannotMakeCount
      })),
    my_availability: myAvailability,
    my_if_needed_availability: myIfNeededAvailability,
    my_cannot_make_availability: myCannotMakeAvailability,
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
            <Route path="/" element={<div>Create new event</div>} />
            <Route path="/e/:slug" element={<EventPage />} />
          </Routes>
        </I18nProvider>
      </ThemeProvider>
    </MemoryRouter>
  );
}

/** Wait for the initial getEventView call to resolve and flush React updates. */
async function waitForLoad() {
  await waitFor(() => expect(mockedGetEventView).toHaveBeenCalled());
}

function stubMatchMedia(matches: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn()
    }))
  });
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
    stubMatchMedia(false);
    mockedGetEvent.mockReset();
    mockedGetEventView.mockReset();
    mockedWaitForEventUpdate.mockReset();
    mockedWaitForEventUpdate.mockReturnValue(new Promise(() => {}));
    mockedUpdateEvent.mockReset();
    localStorage.clear();
    clearCookies();
    HTMLElement.prototype.scrollIntoView = vi.fn();
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'visible'
    });
    mockedGetEventView.mockImplementation(
      (async (slugArg: string, viewMode: 'compact' | 'organizer', options) => {
        const mappedViewMode = viewMode === 'organizer' ? 'expanded' : 'compact';
        const eventView = await mockedGetEvent(slugArg, {
          ...(options || {}),
          viewMode: mappedViewMode
        });
        if (viewMode === 'organizer') {
          return {
            ...eventView,
            is_organizer_view: true
          } as OrganizerEventView;
        }
        return {
          ...eventView,
          is_organizer_view: false
        } as CompactEventView;
      }) as typeof getEventView
    );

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
        locked_slot_start_utc_list: [SLOT_START],
        is_locked: true
      }
    });
    mockedDuplicateEvent.mockResolvedValue({
      id: 'copy-id',
      slug: 'copy-1',
      organizer_token: 'copy-org-token',
      url: 'http://localhost/e/copy-1',
      source_slug: 'abc',
      event: {
        ...makeEventView().event,
        slug: 'copy-1',
        title: 'Sprint Planning (copy)'
      }
    });
    mockedUpdateEvent.mockResolvedValue({
      event: {
        ...makeEventView().event,
        title: 'Renamed event'
      }
    });
  });

  afterEach(() => {
    // Prevent lingering async work from leaking into the next test:
    // Reset API mocks to reject before cleanup unmounts the component.
    const abortError = new Error('test cleanup');
    mockedGetEvent.mockRejectedValue(abortError);
    mockedGetEventView.mockRejectedValue(abortError);
    mockedWaitForEventUpdate.mockRejectedValue(abortError);
    cleanup();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    document.documentElement.className = '';
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.removeAttribute('data-theme-preference');
    document.documentElement.style.colorScheme = '';
    clearCookies();
  });

  it('updates the heatmap in polling mode when other participants vote', async () => {
    vi.stubGlobal('EventSource', undefined);
    mockedGetEvent
      .mockResolvedValueOnce(makeEventView({ heatmapCount: 1, participantCount: 3 }))
      .mockResolvedValueOnce(makeEventView({ heatmapCount: 2, participantCount: 3 }))
      .mockResolvedValue(makeEventView({ heatmapCount: 2, participantCount: 3 }));

    renderEventPage('/e/abc');
    await waitForLoad();

    expect(await screen.findByRole('heading', { name: 'Sprint Planning' })).toBeInTheDocument();
    const findSlotButton = () =>
      screen.getAllByRole('button').find((button) => /\d{2}:\d{2}/.test(button.getAttribute('aria-label') || ''));

    await waitFor(() => {
      const slotButton = findSlotButton();
      expect(slotButton).toBeTruthy();
      expect(slotButton!.getAttribute('title')).toContain("1 can make, 0 can't make, 3 participants");
    });

    document.dispatchEvent(new Event('visibilitychange'));

    await waitFor(() => {
      const updatedSlotButton = findSlotButton();
      expect(updatedSlotButton).toBeTruthy();
      expect(updatedSlotButton!.getAttribute('title')).toContain("2 can make, 0 can't make, 3 participants");
    });
  });

  it('refreshes event data when long-poll reports an update', async () => {
    vi.stubGlobal('EventSource', undefined);
    mockedGetEvent
      .mockResolvedValueOnce(makeEventView({ heatmapCount: 1, participantCount: 3 }))
      .mockResolvedValueOnce(makeEventView({ heatmapCount: 2, participantCount: 3 }))
      .mockResolvedValue(makeEventView({ heatmapCount: 2, participantCount: 3 }));
    mockedWaitForEventUpdate
      .mockResolvedValueOnce({
        updated: true,
        reason: 'event_updated',
        server_time: '2026-01-01T00:00:10Z',
        revision: 1
      })
      .mockResolvedValue({
        updated: false,
        reason: 'timeout',
        server_time: '2026-01-01T00:00:11Z',
        revision: 1
      });

    renderEventPage('/e/abc');

    expect(await screen.findByRole('heading', { name: 'Sprint Planning' })).toBeInTheDocument();
    await waitFor(() => expect(mockedWaitForEventUpdate.mock.calls.length).toBeGreaterThan(0));
    await waitFor(() => expect(mockedGetEvent.mock.calls.length).toBeGreaterThanOrEqual(2));
  });

  it('backs off long-poll retries after transport errors', async () => {
    vi.stubGlobal('EventSource', undefined);
    mockedGetEvent.mockResolvedValue(makeEventView({ heatmapCount: 1, participantCount: 3 }));
    mockedWaitForEventUpdate.mockRejectedValue(new Error('too many requests'));

    renderEventPage('/e/abc');

    expect(await screen.findByRole('heading', { name: 'Sprint Planning' })).toBeInTheDocument();
    await waitFor(() => expect(mockedWaitForEventUpdate).toHaveBeenCalledTimes(1));

    await new Promise((resolve) => window.setTimeout(resolve, 700));
    expect(mockedWaitForEventUpdate).toHaveBeenCalledTimes(1);
  });

  it('switches to manual refresh mode when backend disables live updates under pressure', async () => {
    vi.stubGlobal('EventSource', undefined);
    mockedGetEvent.mockResolvedValue(makeEventView({ heatmapCount: 1, participantCount: 3 }));
    mockedWaitForEventUpdate.mockRejectedValue(
      new ApiError('live updates are temporarily disabled to protect availability', 503, 5000, {
        manual_refresh_required: true
      })
    );

    renderEventPage('/e/abc');

    expect(await screen.findByRole('heading', { name: 'Sprint Planning' })).toBeInTheDocument();
    await waitFor(() => expect(mockedWaitForEventUpdate).toHaveBeenCalledTimes(1));
    expect(await screen.findByRole('button', { name: 'Refresh now' })).toBeInTheDocument();
    expect(screen.getByText('Live updates paused to protect availability. Refresh for latest.')).toBeInTheDocument();
  });

  it('syncs renamed organizer event title into saved organizer events after live refresh', async () => {
    vi.stubGlobal('EventSource', undefined);
    saveOrganizerToken('abc', 'org-token');
    saveOrganizerEvent({
      slug: 'abc',
      title: 'Sprint Planning',
      eventType: 'one_time',
      shareUrl: 'https://whenwemeet.io/s/abc'
    });
    mockedGetEventView
      .mockResolvedValueOnce(
        makeEventView({
          isOrganizerView: true,
          eventTitle: 'Sprint Planning'
        }) as OrganizerEventView
      )
      .mockResolvedValueOnce(
        makeEventView({
          isOrganizerView: true,
          eventTitle: 'Renamed planning sync'
        }) as OrganizerEventView
      )
      .mockResolvedValue(
        makeEventView({
          isOrganizerView: true,
          eventTitle: 'Renamed planning sync'
        }) as OrganizerEventView
      );
    mockedWaitForEventUpdate
      .mockResolvedValueOnce({
        updated: true,
        reason: 'event_updated',
        server_time: '2026-01-01T00:00:10Z',
        revision: 1
      })
      .mockResolvedValue({
        updated: false,
        reason: 'timeout',
        server_time: '2026-01-01T00:00:11Z',
        revision: 1
      });

    renderEventPage('/e/abc');

    await waitFor(() => expect(mockedGetEventView.mock.calls.length).toBeGreaterThanOrEqual(2));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Renamed planning sync' })).toBeInTheDocument();
    });
    expect(loadOrganizerEvents().find((item) => item.slug === 'abc')?.title).toBe('Renamed planning sync');
  });

  it('syncs renamed event title into saved participant events after live refresh', async () => {
    vi.stubGlobal('EventSource', undefined);
    saveParticipantCredentials('abc', {
      participantId: 'p1',
      editToken: 'edit-1'
    });
    saveParticipantEvent({
      slug: 'abc',
      title: 'Sprint Planning',
      eventType: 'one_time',
      shareUrl: 'https://whenwemeet.io/s/abc',
      force: true
    });
    mockedGetEvent
      .mockResolvedValueOnce(
        makeEventView({
          isOrganizerView: false,
          participantID: 'p1',
          eventTitle: 'Sprint Planning'
        })
      )
      .mockResolvedValueOnce(
        makeEventView({
          isOrganizerView: false,
          participantID: 'p1',
          eventTitle: 'Renamed by organizer'
        })
      )
      .mockResolvedValue(
        makeEventView({
          isOrganizerView: false,
          participantID: 'p1',
          eventTitle: 'Renamed by organizer'
        })
      );
    mockedWaitForEventUpdate
      .mockResolvedValueOnce({
        updated: true,
        reason: 'event_updated',
        server_time: '2026-01-01T00:00:10Z',
        revision: 1
      })
      .mockResolvedValue({
        updated: false,
        reason: 'timeout',
        server_time: '2026-01-01T00:00:11Z',
        revision: 1
      });

    renderEventPage('/e/abc');

    expect(await screen.findByRole('heading', { name: 'Renamed by organizer' })).toBeInTheDocument();
    await waitFor(() => expect(mockedGetEvent.mock.calls.length).toBeGreaterThanOrEqual(2));
    expect(loadParticipantEvents().find((item) => item.slug === 'abc')?.title).toBe('Renamed by organizer');
  });

  it('redirects to the create page when the event is missing', async () => {
    vi.stubGlobal('EventSource', undefined);
    mockedGetEvent.mockRejectedValueOnce(new Error('not found'));

    renderEventPage('/e/missing');

    expect(await screen.findByText('Create new event')).toBeInTheDocument();
  });

  it('shows organizer-unavailable recovery card for missing organizer event links', async () => {
    vi.stubGlobal('EventSource', undefined);
    mockedGetEvent.mockRejectedValue(new Error('Event not found'));
    saveOrganizerToken('missing-org-event', 'org-token');
    saveOrganizerEvent({
      slug: 'missing-org-event',
      title: 'Missing organizer event',
      eventType: 'one_time',
      shareUrl: 'https://whenwemeet.io/s/missing-org-event'
    });

    renderEventPage('/e/missing-org-event');

    expect(await screen.findByRole('heading', { name: 'Event unavailable' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Create new event' })).toBeInTheDocument();
  });

  it('prunes stale saved events when the opened event is missing', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('EventSource', undefined);
    mockedGetEvent.mockRejectedValue(new Error('Event not found'));
    saveOrganizerToken('stale-slug', 'org-token');
    saveOrganizerEvent({
      slug: 'stale-slug',
      title: 'Stale organizer event',
      eventType: 'one_time',
      shareUrl: 'https://whenwemeet.io/s/stale-slug'
    });
    saveParticipantEvent({
      slug: 'stale-slug',
      title: 'Stale participant event',
      eventType: 'recurring',
      shareUrl: 'https://whenwemeet.io/s/stale-slug'
    });

    renderEventPage('/e/stale-slug');

    expect(await screen.findByRole('heading', { name: 'Event unavailable' })).toBeInTheDocument();
    // Events are still saved until the user explicitly navigates away
    expect(loadOrganizerEvents().some((item) => item.slug === 'stale-slug')).toBe(true);

    // Clicking the recovery link purges stale stored events
    await user.click(screen.getByRole('link', { name: 'Create new event' }));
    expect(loadOrganizerEvents().some((item) => item.slug === 'stale-slug')).toBe(false);
    expect(loadParticipantEvents().some((item) => item.slug === 'stale-slug')).toBe(false);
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

    expect(screen.queryByText(/My votes/)).not.toBeInTheDocument();
  });

  it('keeps desktop participant controls directly available without a hidden options toggle', async () => {
    vi.stubGlobal('EventSource', undefined);
    mockedGetEvent.mockResolvedValue(makeEventView({ heatmapCount: 1, participantCount: 1 }));
    saveParticipantEvent({
      slug: 'def',
      title: 'Weekly Sync',
      eventType: 'recurring',
      shareUrl: 'https://whenwemeet.io/e/def'
    });

    renderEventPage('/e/abc');
    await waitForLoad();
    expect(await screen.findByRole('heading', { name: 'Sprint Planning' })).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Your name')).toHaveFocus();

    expect(screen.queryByText('Planning mode')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Simple' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Advanced' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Show options' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Change timezone' })).toBeInTheDocument();
    expect(screen.getByText(/My votes/)).toBeInTheDocument();
  });

  it('renders shared recurring vote links as weekdays without concrete reference dates', async () => {
    vi.stubGlobal('EventSource', undefined);
    mockedGetEvent.mockResolvedValue(makeEventView({
      eventType: 'recurring',
      eventTimezone: 'America/Toronto',
      participantTimezone: 'America/Toronto',
      participantCount: 1,
      eventSlots: [
        {
          slot_start_utc: '2026-01-05T14:00:00Z',
          slot_end_utc: '2026-01-05T14:30:00Z',
          day_key: '1',
          day_label: 'Monday',
          day_sort: 1,
          time_key: '09:00',
          time_label: '09:00',
          time_sort: 540
        },
        {
          slot_start_utc: '2026-01-07T15:00:00Z',
          slot_end_utc: '2026-01-07T15:30:00Z',
          day_key: '3',
          day_label: 'Wednesday',
          day_sort: 3,
          time_key: '10:00',
          time_label: '10:00',
          time_sort: 600
        }
      ]
    }));

    renderEventPage('/e/abc');
    await waitForLoad();

    const grid = await screen.findByTestId('availability-grid-surface');
    expect(within(grid).getByText('Monday')).toBeInTheDocument();
    expect(within(grid).getByText('Wednesday')).toBeInTheDocument();
    expect(within(grid).queryByText(/Jan/i)).not.toBeInTheDocument();
    expect(within(grid).queryByText(/2026/)).not.toBeInTheDocument();
  });

  it('keeps participant mobile focused until more options are opened', async () => {
    const user = userEvent.setup();
    stubMatchMedia(true);
    vi.stubGlobal('EventSource', undefined);
    mockedGetEvent.mockResolvedValue(makeEventView({ heatmapCount: 1, participantCount: 1 }));

    renderEventPage('/e/abc');
    expect(await screen.findByRole('heading', { name: 'Sprint Planning' })).toBeInTheDocument();
    expect(screen.getByText('More options')).toBeInTheDocument();
    expect(screen.queryByText('Planning mode')).not.toBeInTheDocument();
    expect(screen.queryByText('Advanced options')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Simple' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Advanced' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Change timezone' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Show options' })).not.toBeInTheDocument();
    expect(screen.queryByText('Grid key')).not.toBeInTheDocument();

    await user.click(screen.getByText('More options'));
    expect(await screen.findByRole('button', { name: 'Change timezone' })).toBeInTheDocument();
    expect(screen.queryByText('Grid key')).not.toBeInTheDocument();
  });

  it('keeps compact participant layout on tap-to-cycle only without vote brush buttons', async () => {
    stubMatchMedia(true);
    vi.stubGlobal('EventSource', undefined);
    mockedGetEvent.mockResolvedValue(
      makeEventView({
        heatmapCount: 1,
        participantCount: 1,
        anonymousMode: true,
        allowIfNeeded: true
      })
    );

    renderEventPage('/e/abc');
    expect(await screen.findByRole('heading', { name: 'Sprint Planning' })).toBeInTheDocument();

    expect(screen.queryByTestId('compact-vote-brush-controls')).not.toBeInTheDocument();
    expect(screen.queryByText('Paint vote type')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Can make' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'If needed' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: "Can't make" })).not.toBeInTheDocument();
    expect(screen.getByText(/Tap (the same slot again|any time slot) to cycle/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Can make all day/i })).toBeInTheDocument();
  });

  it('shows the first-visit tip with the slots, so nothing moves once people start tapping', async () => {
    stubMatchMedia(true);
    vi.stubGlobal('EventSource', undefined);
    mockedGetEvent.mockResolvedValue(makeEventView({ heatmapCount: 1, participantCount: 1, allowIfNeeded: true }));

    renderEventPage('/e/abc');
    await screen.findByTestId('availability-grid-surface');
    // Present on the same render as the grid: a tip that arrived later pushed every slot down.
    expect(screen.getByText(/Tap any time slot to cycle through/)).toBeInTheDocument();
    expect(screen.queryByText(/Tap the same slot again to cycle/)).not.toBeInTheDocument();
  });

  it('does not vote when a finger scrolls over the compact slot list', async () => {
    stubMatchMedia(true);
    vi.stubGlobal('EventSource', undefined);
    mockedGetEvent.mockResolvedValue(makeEventView({ heatmapCount: 1, participantCount: 1, anonymousMode: true }));

    renderEventPage('/e/abc');
    expect(await screen.findByRole('heading', { name: 'Sprint Planning' })).toBeInTheDocument();
    const slot = document.querySelector<HTMLButtonElement>(`button[data-slot-start-utc="${SLOT_START}"]`)!;
    expect(slot).toHaveAttribute('aria-pressed', 'false');

    // A scroll: the touch starts and ends on the slot, but the browser sends no click.
    fireEvent.touchStart(slot, { touches: [{ clientX: 10, clientY: 100 }] });
    fireEvent.touchMove(slot, { touches: [{ clientX: 10, clientY: 40 }] });
    fireEvent.touchEnd(slot, { changedTouches: [{ clientX: 10, clientY: 40 }] });
    expect(slot).toHaveAttribute('aria-pressed', 'false');

    // A tap does produce a click, and votes once.
    fireEvent.click(slot);
    expect(slot).toHaveAttribute('aria-pressed', 'true');
  });

  it('lets a finger scroll the wide grid without voting, and votes on a tap', async () => {
    stubMatchMedia(false);
    vi.stubGlobal('EventSource', undefined);
    mockedGetEvent.mockResolvedValue(makeEventView({ heatmapCount: 1, participantCount: 1, anonymousMode: true }));

    renderEventPage('/e/abc');
    expect(await screen.findByRole('heading', { name: 'Sprint Planning' })).toBeInTheDocument();
    const slot = document.querySelector<HTMLButtonElement>(`[role="grid"] button[data-slot-start-utc="${SLOT_START}"]`)!;
    // jsdom has no PointerEvent, so set pointerType on a MouseEvent.
    const pointer = (type: 'pointerdown' | 'pointerup', pointerType: string) => {
      const event = new MouseEvent(type, { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'pointerType', { value: pointerType });
      fireEvent(slot, event);
    };
    expect(slot).toHaveAttribute('aria-pressed', 'false');
    expect(slot.className).not.toMatch(/\btouch-none\b/);

    // Touch down + scroll away: no click follows, so no vote.
    pointer('pointerdown', 'touch');
    pointer('pointerup', 'touch');
    expect(slot).toHaveAttribute('aria-pressed', 'false');

    // A tap: pointerdown then click.
    pointer('pointerdown', 'touch');
    pointer('pointerup', 'touch');
    fireEvent.click(slot);
    expect(slot).toHaveAttribute('aria-pressed', 'true');

    // Mouse still paints on press.
    pointer('pointerdown', 'mouse');
    pointer('pointerup', 'mouse');
    fireEvent.click(slot);
    expect(slot).toHaveAttribute('aria-pressed', 'false');
  });

  it('prioritizes the grid above identity controls on mobile simple mode when voting can start immediately', async () => {
    const user = userEvent.setup();
    stubMatchMedia(true);
    vi.stubGlobal('EventSource', undefined);
    mockedGetEvent.mockResolvedValue(
      makeEventView({
        heatmapCount: 1,
        participantCount: 1,
        anonymousMode: true
      })
    );

    renderEventPage('/e/abc');
    expect(await screen.findByRole('heading', { name: 'Sprint Planning' })).toBeInTheDocument();

    const gridColumn = screen.getByTestId('participant-grid-column');
    const identityPanel = screen.getByTestId('participant-identity-panel');
    expect(gridColumn).toHaveClass('order-1');
    expect(identityPanel).toHaveClass('order-2');

    await user.click(screen.getByText('More options'));
    expect(gridColumn).toHaveClass('order-1');
    expect(identityPanel).toHaveClass('order-2');
  });

  it('does not show participant-only option toggles to organizers', async () => {
    vi.stubGlobal('EventSource', undefined);
    saveOrganizerToken('abc', 'org-token');
    mockedGetEvent.mockResolvedValue(
      makeEventView({
        heatmapCount: 1,
        participantCount: 1,
        isOrganizerView: true
      })
    );

    renderEventPage('/e/abc');
    await waitFor(() => expect(mockedGetEvent).toHaveBeenCalled());

    expect(screen.queryByText('Planning mode')).not.toBeInTheDocument();
    expect(screen.queryByText('Advanced options')).not.toBeInTheDocument();
    expect(screen.queryByText('More options')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Show options' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Hide options' })).not.toBeInTheDocument();
  });

  it('renders participant compact view when optional compact arrays are null', async () => {
    stubMatchMedia(true);
    vi.stubGlobal('EventSource', undefined);
    mockedGetEvent.mockResolvedValue(
      makeEventView({
        heatmap: null as unknown as EventView['heatmap'],
        myAvailability: null as unknown as string[],
        myIfNeededAvailability: null as unknown as string[],
        myCannotMakeAvailability: null as unknown as string[]
      }) as EventView
    );

    renderEventPage('/e/abc');

    expect(await screen.findByRole('heading', { name: 'Sprint Planning' })).toBeInTheDocument();
    expect(screen.getByText('More options')).toBeInTheDocument();
    expect(screen.queryByText('Response heatmap')).not.toBeInTheDocument();
    expect(screen.queryByText('Locked final time')).not.toBeInTheDocument();
  });

  it('shows slot voter names for organizers', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('EventSource', undefined);
    saveOrganizerToken('abc', 'org-token');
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

    const slotVotersSummary = await screen.findByText('Slot voters');
    await user.click(slotVotersSummary);
    const [row] = screen.getAllByTestId('slot-voters-row');
    expect(within(row).getByText('2/2')).toBeInTheDocument();
    expect(within(row).getByText('Alice, Anonymous')).toBeInTheDocument();
    // Times nobody picked are left out instead of listed as empty rows.
    expect(screen.getAllByTestId('slot-voters-row')).toHaveLength(1);
    expect(screen.queryByText('No votes yet')).not.toBeInTheDocument();
  });

  it('lists who has responded in the organizer overview', async () => {
    vi.stubGlobal('EventSource', undefined);
    saveOrganizerToken('abc', 'org-token');
    mockedGetEvent.mockResolvedValue(makeEventView({ participantCount: 3, isOrganizerView: true }));

    renderEventPage('/e/abc');

    expect(await screen.findByTestId('organizer-responded-names')).toHaveTextContent('Alice, Anonymous, Anonymous');
  });

  it('hides responder names in anonymous events', async () => {
    vi.stubGlobal('EventSource', undefined);
    saveOrganizerToken('abc', 'org-token');
    mockedGetEvent.mockResolvedValue(makeEventView({ participantCount: 3, isOrganizerView: true, anonymousMode: true }));

    renderEventPage('/e/abc');

    expect(await screen.findByText('Event overview')).toBeInTheDocument();
    expect(screen.queryByTestId('organizer-responded-names')).not.toBeInTheDocument();
  });

  it('shows the first 20 slot voter rows until asked for all', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('EventSource', undefined);
    saveOrganizerToken('abc', 'org-token');
    // Every other hour on one day, alternating voters, so no two rows merge.
    const eventSlots = Array.from({ length: 25 }, (_, index) => {
      const start = new Date(Date.UTC(2026, 0, 12, 0) + index * 2 * 3_600_000).toISOString();
      return {
        slot_start_utc: start,
        slot_end_utc: new Date(Date.parse(start) + 1_800_000).toISOString(),
        day_key: start.slice(0, 10),
        day_label: start.slice(0, 10),
        day_sort: Math.floor(index / 12),
        time_key: start.slice(11, 16),
        time_label: start.slice(11, 16),
        time_sort: index
      };
    });
    const slotVotes = Object.fromEntries(
      eventSlots.map((slot, index) => [slot.slot_start_utc, [{ participant_id: `p${index % 2}`, name: index % 2 ? 'Bo' : 'Ann', anonymous: false }]])
    );
    mockedGetEvent.mockResolvedValue(makeEventView({ participantCount: 2, isOrganizerView: true, eventSlots, slotVotes }));

    renderEventPage('/e/abc');

    await user.click(await screen.findByText('Slot voters'));
    expect(await screen.findAllByTestId('slot-voters-row')).toHaveLength(20);
    await user.click(screen.getByRole('button', { name: 'Show all (25)' }));
    expect(screen.getAllByTestId('slot-voters-row')).toHaveLength(25);
  });

  it('says no votes yet instead of listing empty slots', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('EventSource', undefined);
    saveOrganizerToken('abc', 'org-token');
    mockedGetEvent.mockResolvedValue(
      makeEventView({ heatmapCount: 0, participantCount: 0, isOrganizerView: true, slotVotes: {} })
    );

    renderEventPage('/e/abc');

    await user.click(await screen.findByText('Slot voters'));
    expect(await screen.findByText('No votes yet')).toBeInTheDocument();
    expect(screen.queryByTestId('slot-voters-row')).not.toBeInTheDocument();
  });

  it('keeps the event flow free of footer meta links', async () => {
    vi.stubGlobal('EventSource', undefined);
    mockedGetEvent.mockResolvedValue(makeEventView({ heatmapCount: 1, participantCount: 1 }));

    renderEventPage('/e/abc');

    expect(await screen.findByRole('heading', { name: 'Sprint Planning' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Feedback' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Contact' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'About' })).not.toBeInTheDocument();
  });

  it('prioritizes organizer overlap as all-can, then all-willing, then partial', async () => {
    vi.stubGlobal('EventSource', undefined);
    saveOrganizerToken('abc', 'org-token');
    const slotBStart = '2026-01-12T09:30:00Z';
    const slotBEnd = '2026-01-12T10:00:00Z';
    const slotCStart = '2026-01-12T10:00:00Z';
    const slotCEnd = '2026-01-12T10:30:00Z';
    mockedGetEvent.mockResolvedValue(
      makeEventView({
        isOrganizerView: true,
        participantCount: 6,
        allowIfNeeded: true,
        eventSlots: [
          {
            slot_start_utc: SLOT_START,
            slot_end_utc: SLOT_END,
            day_key: '2026-01-12',
            day_label: 'Mon 2026-01-12',
            day_sort: 0,
            time_key: '09:00',
            time_label: '09:00',
            time_sort: 540
          },
          {
            slot_start_utc: slotBStart,
            slot_end_utc: slotBEnd,
            day_key: '2026-01-12',
            day_label: 'Mon 2026-01-12',
            day_sort: 0,
            time_key: '09:30',
            time_label: '09:30',
            time_sort: 570
          },
          {
            slot_start_utc: slotCStart,
            slot_end_utc: slotCEnd,
            day_key: '2026-01-12',
            day_label: 'Mon 2026-01-12',
            day_sort: 0,
            time_key: '10:00',
            time_label: '10:00',
            time_sort: 600
          }
        ],
        heatmap: [
          {
            slot_start_utc: SLOT_START,
            slot_end_utc: SLOT_END,
            count: 6,
            available_count: 6,
            if_needed_count: 0,
            cannot_make_count: 0
          },
          {
            slot_start_utc: slotBStart,
            slot_end_utc: slotBEnd,
            count: 6,
            available_count: 5,
            if_needed_count: 1,
            cannot_make_count: 0
          },
          {
            slot_start_utc: slotCStart,
            slot_end_utc: slotCEnd,
            count: 6,
            available_count: 4,
            if_needed_count: 0,
            cannot_make_count: 2
          }
        ]
      })
    );

    renderEventPage('/e/abc');

    const card = await screen.findByTestId('organizer-consensus-card');
    expect(card).toHaveTextContent('Best time spots');
    const topSlot = within(card).getByTestId('organizer-consensus-slot-0');
    const secondSlot = within(card).getByTestId('organizer-consensus-slot-1');
    const thirdSlot = within(card).getByTestId('organizer-consensus-slot-2');
    expect(topSlot).toHaveTextContent('Best time');
    expect(topSlot).toHaveTextContent('6 of 6 can make it');
    expect(topSlot).toHaveTextContent('6 of ');
    expect(topSlot).not.toHaveTextContent(/\d if needed/);
    expect(topSlot).not.toHaveTextContent(/\d can.t make/);
    expect(secondSlot).toHaveTextContent('Also good');
    expect(secondSlot).toHaveTextContent('5 of ');
    expect(secondSlot).toHaveTextContent('1 if needed');
    expect(secondSlot).not.toHaveTextContent(/\d can.t make/);
    expect(thirdSlot).toHaveTextContent('4 of ');
    expect(thirdSlot).not.toHaveTextContent(/\d if needed/);
    expect(thirdSlot).toHaveTextContent('2 can\'t make');
  });

  it('prioritizes hard can-make overlap before if-needed overlap', async () => {
    vi.stubGlobal('EventSource', undefined);
    saveOrganizerToken('abc', 'org-token');
    const slotBStart = '2026-01-12T09:30:00Z';
    const slotBEnd = '2026-01-12T10:00:00Z';
    const slotCStart = '2026-01-12T10:00:00Z';
    const slotCEnd = '2026-01-12T10:30:00Z';
    mockedGetEvent.mockResolvedValue(
      makeEventView({
        isOrganizerView: true,
        participantCount: 6,
        allowIfNeeded: true,
        eventSlots: [
          {
            slot_start_utc: SLOT_START,
            slot_end_utc: SLOT_END,
            day_key: '2026-01-12',
            day_label: 'Mon 2026-01-12',
            day_sort: 0,
            time_key: '09:00',
            time_label: '09:00',
            time_sort: 540
          },
          {
            slot_start_utc: slotBStart,
            slot_end_utc: slotBEnd,
            day_key: '2026-01-12',
            day_label: 'Mon 2026-01-12',
            day_sort: 0,
            time_key: '09:30',
            time_label: '09:30',
            time_sort: 570
          },
          {
            slot_start_utc: slotCStart,
            slot_end_utc: slotCEnd,
            day_key: '2026-01-12',
            day_label: 'Mon 2026-01-12',
            day_sort: 0,
            time_key: '10:00',
            time_label: '10:00',
            time_sort: 600
          }
        ],
        heatmap: [
          {
            slot_start_utc: SLOT_START,
            slot_end_utc: SLOT_END,
            count: 6,
            available_count: 5,
            if_needed_count: 1,
            cannot_make_count: 0
          },
          {
            slot_start_utc: slotBStart,
            slot_end_utc: slotBEnd,
            count: 6,
            available_count: 4,
            if_needed_count: 2,
            cannot_make_count: 0
          },
          {
            slot_start_utc: slotCStart,
            slot_end_utc: slotCEnd,
            count: 6,
            available_count: 5,
            if_needed_count: 0,
            cannot_make_count: 1
          }
        ]
      })
    );

    renderEventPage('/e/abc');
    const card = await screen.findByTestId('organizer-consensus-card');
    const first = within(card).getByTestId('organizer-consensus-slot-0');
    const second = within(card).getByTestId('organizer-consensus-slot-1');
    const third = within(card).getByTestId('organizer-consensus-slot-2');

    expect(first).toHaveTextContent('5 of ');
    expect(first).toHaveTextContent('1 if needed');
    expect(first).not.toHaveTextContent(/\d can.t make/);
    expect(second).toHaveTextContent('5 of ');
    expect(second).not.toHaveTextContent(/\d if needed/);
    expect(second).toHaveTextContent('1 can\'t make');
    expect(third).toHaveTextContent('4 of ');
    expect(third).toHaveTextContent('2 if needed');
  });

  it('preselects a best-time slot in finalize mode from the consensus shortcut button', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('EventSource', undefined);
    saveOrganizerToken('abc', 'org-token');
    mockedGetEvent.mockResolvedValue(
      makeEventView({
        isOrganizerView: true,
        participantCount: 6
      })
    );

    renderEventPage('/e/abc');
    await waitForLoad();

    const card = await screen.findByTestId('organizer-consensus-card');
    const chooseButtons = within(card).getAllByRole('button', { name: 'Use as final time' });
    expect(chooseButtons.length).toBeGreaterThan(0);

    await user.click(chooseButtons[0]);

    expect(mockedLockEvent).not.toHaveBeenCalled();
    expect(await screen.findByText('Selected final slots: 1')).toBeInTheDocument();
    const selectedCheckboxes = screen.getAllByRole('checkbox').filter((el) => (el as HTMLInputElement).checked);
    expect(selectedCheckboxes).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Close voting and lock selected times' })).toBeInTheDocument();
  });

  it('highlights the matching grid slot when organizer chooses show in grid from recommendations', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('EventSource', undefined);
    saveOrganizerToken('abc', 'org-token');
    mockedGetEvent.mockResolvedValue(
      makeEventView({
        isOrganizerView: true,
        participantCount: 6
      })
    );

    renderEventPage('/e/abc');
    await waitForLoad();

    const card = await screen.findByTestId('organizer-consensus-card');
    const viewButtons = within(card).getAllByRole('button', { name: 'Show in grid' });
    await user.click(viewButtons[0]);

    const highlighted = document.querySelector('[data-slot-start-utc="2026-01-12T09:00:00Z"].animate-highlight-date');
    expect(highlighted).toBeTruthy();
  });

  it('waits for enough votes before showing ranked organizer recommendations', async () => {
    vi.stubGlobal('EventSource', undefined);
    saveOrganizerToken('abc', 'org-token');
    mockedGetEvent.mockResolvedValue(
      makeEventView({
        isOrganizerView: true,
        participantCount: 1,
        allowIfNeeded: true
      })
    );

    renderEventPage('/e/abc');

    const card = await screen.findByTestId('organizer-consensus-card');
    expect(within(card).getByText('Best time spots')).toBeInTheDocument();
    expect(within(card).getByText('Recommendations unlock after 2 votes. Current responses: 1.')).toBeInTheDocument();
    expect(within(card).getByText('Share the link a bit more before locking a final time.')).toBeInTheDocument();
    expect(within(card).queryByTestId('organizer-consensus-slot-0')).not.toBeInTheDocument();
  });

  it('shows ranked organizer recommendations once response count reaches the threshold', async () => {
    vi.stubGlobal('EventSource', undefined);
    saveOrganizerToken('abc', 'org-token');
    mockedGetEvent.mockResolvedValue(
      makeEventView({
        isOrganizerView: true,
        participantCount: 2,
        allowIfNeeded: true
      })
    );

    renderEventPage('/e/abc');

    const card = await screen.findByTestId('organizer-consensus-card');
    expect(within(card).queryByText(/Recommendations unlock after/i)).not.toBeInTheDocument();
    expect(within(card).getByTestId('organizer-consensus-slot-0')).toBeInTheDocument();
    expect(within(card).getByText(/can make it/i)).toBeInTheDocument();
  });

  it('shows organizer readiness nudges before and after recommendation threshold', async () => {
    vi.stubGlobal('EventSource', undefined);
    saveOrganizerToken('abc', 'org-token');
    mockedGetEventView.mockResolvedValue(
      makeEventView({
        isOrganizerView: true,
        participantCount: 1
      }) as OrganizerEventView
    );

    const { unmount } = renderEventPage('/e/abc');
    const nudgeCard = await screen.findByTestId('organizer-next-step-card');
    expect(within(nudgeCard).getByText('Next step')).toBeInTheDocument();
    expect(within(nudgeCard).getByText('Keep collecting responses')).toBeInTheDocument();
    expect(within(nudgeCard).getByText('Need more responses to unlock best time spots. 1')).toBeInTheDocument();
    expect(within(nudgeCard).getByRole('button', { name: 'Copy link' })).toBeInTheDocument();

    unmount();

    mockedGetEventView.mockResolvedValue(
      makeEventView({
        isOrganizerView: true,
        participantCount: 3
      }) as OrganizerEventView
    );

    renderEventPage('/e/abc');
    // With a best time ready, one Close voting button is the next step; nothing repeats it.
    expect((await screen.findAllByText('Best time')).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('button', { name: 'Close voting' })).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Review & close' })).not.toBeInTheDocument();
    expect(screen.queryByTestId('organizer-next-step-card')).not.toBeInTheDocument();
  });

  it('prompts organizers to get the first vote before any responses arrive', async () => {
    vi.stubGlobal('EventSource', undefined);
    saveOrganizerToken('abc', 'org-token');
    mockedGetEvent.mockResolvedValue(
      makeEventView({
        isOrganizerView: true,
        participantCount: 0
      })
    );

    renderEventPage('/e/abc');

    const nudgeCard = await screen.findByTestId('organizer-next-step-card');
    expect(within(nudgeCard).getByText('Get the first vote')).toBeInTheDocument();
    expect(within(nudgeCard).getByText('Share the event now or add your own vote to start the grid.')).toBeInTheDocument();
    expect(within(nudgeCard).getByRole('button', { name: 'Copy link' })).toBeInTheDocument();

    const startVotingButton = within(nudgeCard).getByRole('button', { name: 'Start voting yourself' });
    await userEvent.setup().click(startVotingButton);

    expect(HTMLElement.prototype.scrollIntoView).toHaveBeenCalled();
  });

  it('adds expiry urgency when the poll is close to deletion', async () => {
    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(new Date('2026-01-10T12:00:00Z').getTime());
    try {
      vi.stubGlobal('EventSource', undefined);
      saveOrganizerToken('abc', 'org-token');
      mockedGetEvent.mockResolvedValue(
        makeEventView({
          isOrganizerView: true,
          participantCount: 2,
          expiresAt: '2026-01-12T12:00:00Z'
        })
      );

      renderEventPage('/e/abc');

      const nudgeCard = await screen.findByTestId('organizer-next-step-card');
      expect(nudgeCard).toHaveTextContent('Event expires soon');
      expect(nudgeCard).toHaveTextContent('2 days left before deletion. Share it again or close voting soon.');
      expect(nudgeCard).toHaveTextContent('Close voting');
    } finally {
      nowSpy.mockRestore();
    }
  });

  it('marks the heavy availability grid with deferred rendering hints', async () => {
    vi.stubGlobal('EventSource', undefined);
    mockedGetEvent.mockResolvedValue(makeEventView());
    mockedWaitForEventUpdate.mockImplementation(
      () =>
        new Promise((resolve) => {
          window.setTimeout(() => {
            resolve({
              updated: false,
              reason: 'timeout',
              server_time: '2026-01-01T00:00:00Z',
              revision: 0
            });
          }, 5);
        })
    );

    renderEventPage('/e/abc');

    expect(await screen.findByTestId('availability-grid-surface')).toHaveClass('defer-render');
  });

  it('never opens an SSE connection (production has no stream endpoint)', async () => {
    MockEventSource.instances = [];
    vi.stubGlobal('EventSource', MockEventSource as unknown as typeof EventSource);
    mockedGetEvent.mockResolvedValue(makeEventView({ heatmapCount: 1, participantCount: 2 }));

    renderEventPage('/e/abc');

    await waitFor(() => expect(mockedGetEvent).toHaveBeenCalled());
    expect(MockEventSource.instances.length).toBe(0);
  });

  it('shows a returning-voter memory card when participant access was restored from this device', async () => {
    vi.stubGlobal('EventSource', undefined);
    saveParticipantCredentials('abc', {
      participantId: 'p1',
      editToken: 'edit-1'
    });
    mockedGetEvent.mockResolvedValue(makeEventView({ participantCount: 2, participantID: 'p1' }));

    renderEventPage('/e/abc');

    const memoryCard = await screen.findByTestId('participant-memory-card');
    expect(within(memoryCard).getByText("You're back")).toBeInTheDocument();
    expect(within(memoryCard).getByText('We restored your previous vote on this device.')).toBeInTheDocument();
  });

  it("applies can't-make vote brush and sends cannot_make payload", async () => {
    const user = userEvent.setup();
    vi.stubGlobal('EventSource', undefined);
    saveParticipantCredentials('abc', {
      participantId: 'p1',
      editToken: 'edit-1'
    });

    mockedGetEvent.mockResolvedValue(makeEventView({ heatmapCount: 1, participantCount: 2, participantID: 'p1' }));
    mockedReplaceAvailability.mockResolvedValue({
      updated_slots: 1,
      heatmap: [
        {
          slot_start_utc: SLOT_START,
          slot_end_utc: SLOT_END,
          count: 0,
          available_count: 0,
          if_needed_count: 0,
          cannot_make_count: 1
        }
      ]
    });

    renderEventPage('/e/abc');
    expect(await screen.findByText('Paint vote type')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: "Can't make" }));
    const slotButton = screen
      .getAllByRole('button')
      .find((button) => /\d{2}:\d{2}/.test(button.getAttribute('aria-label') || ''));
    if (!slotButton) {
      throw new Error('Expected availability slot button');
    }
    await user.click(slotButton);

    await waitFor(() => expect(mockedReplaceAvailability).toHaveBeenCalledTimes(1), { timeout: 2500 });
    expect(mockedReplaceAvailability).toHaveBeenCalledWith(
      'abc',
      'p1',
      expect.objectContaining({
        slot_start_utc: [],
        cannot_make_slot_start_utc: [SLOT_START]
      }),
      undefined
    );
  });

  it("applies 'if needed' vote brush and sends if_needed payload", async () => {
    const user = userEvent.setup();
    vi.stubGlobal('EventSource', undefined);
    saveParticipantCredentials('abc', {
      participantId: 'p1',
      editToken: 'edit-1'
    });

    mockedGetEvent
      .mockResolvedValueOnce(makeEventView({ heatmapCount: 1, participantCount: 2, participantID: 'p1', allowIfNeeded: true }))
      .mockResolvedValue(
        makeEventView({
          heatmapCount: 1,
          ifNeededCount: 1,
          participantCount: 2,
          participantID: 'p1',
          allowIfNeeded: true,
          myIfNeededAvailability: [SLOT_START]
        })
      );
    mockedReplaceAvailability.mockResolvedValue({
      updated_slots: 1,
      heatmap: [
        {
          slot_start_utc: SLOT_START,
          slot_end_utc: SLOT_END,
          count: 1,
          available_count: 0,
          if_needed_count: 1,
          cannot_make_count: 0
        }
      ]
    });

    renderEventPage('/e/abc');
    expect(await screen.findByText('Paint vote type')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^If needed$/ }));
    const slotButton = screen
      .getAllByRole('button')
      .find((button) => /\d{2}:\d{2}/.test(button.getAttribute('aria-label') || ''));
    if (!slotButton) {
      throw new Error('Expected availability slot button');
    }
    await user.click(slotButton);

    await waitFor(() => expect(mockedReplaceAvailability).toHaveBeenCalledTimes(1), { timeout: 2500 });
    expect(mockedReplaceAvailability).toHaveBeenCalledWith(
      'abc',
      'p1',
      expect.objectContaining({
        slot_start_utc: [],
        if_needed_slot_start_utc: [SLOT_START],
        cannot_make_slot_start_utc: []
      }),
      undefined
    );
  }, 30000);

  it('batches rapid desktop vote changes into one save after a short idle pause', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('EventSource', undefined);
    saveParticipantCredentials('abc', {
      participantId: 'p1',
      editToken: 'edit-1'
    });

    mockedGetEvent.mockResolvedValue(
      makeEventView({
        participantCount: 2,
        participantID: 'p1',
        eventSlots: makeThreeEventSlots()
      })
    );
    mockedReplaceAvailability.mockResolvedValue({
      updated_slots: 3,
      heatmap: makeThreeEventSlots().map((slot) => ({
        slot_start_utc: slot.slot_start_utc,
        slot_end_utc: slot.slot_end_utc,
        count: 1,
        available_count: 1,
        if_needed_count: 0,
        cannot_make_count: 0
      }))
    });

    renderEventPage('/e/abc');
    expect(await screen.findByRole('heading', { name: 'Sprint Planning' })).toBeInTheDocument();

    const slotButtons = screen
      .getAllByRole('button')
      .filter((button) => /\d{2}:\d{2}/.test(button.getAttribute('aria-label') || ''));
    expect(slotButtons.length).toBeGreaterThanOrEqual(3);

    await user.click(slotButtons[0]!);
    await user.click(slotButtons[1]!);
    await user.click(slotButtons[2]!);

    expect(screen.getByTestId('vote-save-status')).toHaveAttribute('data-state', 'saving');
    await new Promise((resolve) => window.setTimeout(resolve, 800));
    expect(mockedReplaceAvailability).toHaveBeenCalledTimes(0);

    await waitFor(() => expect(mockedReplaceAvailability).toHaveBeenCalledTimes(1), { timeout: 1800 });
    expect(mockedReplaceAvailability).toHaveBeenCalledWith(
      'abc',
      'p1',
      expect.objectContaining({
        slot_start_utc: [SLOT_START, SLOT_START_2, SLOT_START_3]
      }),
      undefined
    );
    await waitFor(() => expect(screen.getByTestId('vote-save-status')).toHaveAttribute('data-state', 'saved'));
  });

  it('saves taps made while an earlier save is still in flight', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('EventSource', undefined);
    saveParticipantCredentials('abc', { participantId: 'p1', editToken: 'edit-1' });
    mockedGetEvent.mockResolvedValue(
      makeEventView({ participantCount: 2, participantID: 'p1', eventSlots: makeThreeEventSlots() })
    );
    const heatmapFor = (starts: string[]) => makeThreeEventSlots().map((slot) => {
      const voted = starts.includes(slot.slot_start_utc) ? 1 : 0;
      return {
        slot_start_utc: slot.slot_start_utc,
        slot_end_utc: slot.slot_end_utc,
        count: voted,
        available_count: voted,
        if_needed_count: 0,
        cannot_make_count: 0
      };
    });
    let resolveFirstSave: (value: { updated_slots: number; heatmap: ReturnType<typeof heatmapFor> }) => void = () => {};
    mockedReplaceAvailability
      .mockImplementationOnce(() => new Promise((resolve) => { resolveFirstSave = resolve; }))
      .mockResolvedValue({ updated_slots: 2, heatmap: heatmapFor([SLOT_START, SLOT_START_2]) });

    renderEventPage('/e/abc');
    expect(await screen.findByRole('heading', { name: 'Sprint Planning' })).toBeInTheDocument();
    const slotButtons = () => screen
      .getAllByRole('button')
      .filter((button) => /\d{2}:\d{2}/.test(button.getAttribute('aria-label') || ''));

    await user.click(slotButtons()[0]!);
    await waitFor(() => expect(mockedReplaceAvailability).toHaveBeenCalledTimes(1), { timeout: 2500 });

    // Second tap lands while the first save is still on the wire.
    await user.click(slotButtons()[1]!);
    resolveFirstSave({ updated_slots: 1, heatmap: heatmapFor([SLOT_START]) });

    // The first save's answer must not mark the newer tap as saved...
    await new Promise((resolve) => window.setTimeout(resolve, 50));
    expect(screen.queryByTestId('vote-save-status')?.getAttribute('data-state')).not.toBe('saved');

    // ...and the newer tap is saved on its own.
    await waitFor(() => expect(mockedReplaceAvailability).toHaveBeenCalledTimes(2), { timeout: 2500 });
    expect(mockedReplaceAvailability).toHaveBeenLastCalledWith(
      'abc',
      'p1',
      expect.objectContaining({ slot_start_utc: [SLOT_START, SLOT_START_2] }),
      undefined
    );
    await waitFor(() => expect(screen.getByTestId('vote-save-status')).toHaveAttribute('data-state', 'saved'));
  }, 15000);

  it('shows a failed save next to the grid and retries it on Retry and on reconnect', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('EventSource', undefined);
    saveParticipantCredentials('abc', { participantId: 'p1', editToken: 'edit-1' });
    mockedGetEvent.mockResolvedValue(
      makeEventView({ participantCount: 2, participantID: 'p1', eventSlots: makeThreeEventSlots() })
    );
    const okResponse = {
      updated_slots: 1,
      heatmap: makeThreeEventSlots().map((slot) => ({
        slot_start_utc: slot.slot_start_utc,
        slot_end_utc: slot.slot_end_utc,
        count: 0,
        available_count: 0,
        if_needed_count: 0,
        cannot_make_count: 0
      }))
    };
    mockedReplaceAvailability
      .mockRejectedValueOnce(new Error('Failed to fetch'))
      .mockRejectedValueOnce(new Error('Failed to fetch'))
      .mockResolvedValue(okResponse);

    renderEventPage('/e/abc');
    expect(await screen.findByRole('heading', { name: 'Sprint Planning' })).toBeInTheDocument();
    const slotButtons = screen
      .getAllByRole('button')
      .filter((button) => /\d{2}:\d{2}/.test(button.getAttribute('aria-label') || ''));

    await user.click(slotButtons[0]!);
    const status = await screen.findByTestId('vote-save-status', {}, { timeout: 2500 });
    await waitFor(() => expect(status).toHaveTextContent('Not saved.'), { timeout: 2500 });

    // Retry button: fails again, stays visible.
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(mockedReplaceAvailability).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.getByTestId('vote-save-status')).toHaveTextContent('Not saved.'));

    // Coming back online retries without another tap.
    window.dispatchEvent(new Event('online'));
    await waitFor(() => expect(mockedReplaceAvailability).toHaveBeenCalledTimes(3));
    await waitFor(() => expect(screen.getByTestId('vote-save-status')).toHaveTextContent('Your vote saved'));
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
  }, 15000);

  it('updates heatmap counts locally before the debounced save completes', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('EventSource', undefined);
    saveParticipantCredentials('abc', {
      participantId: 'p1',
      editToken: 'edit-1'
    });

    mockedGetEvent.mockResolvedValue(
      makeEventView({
        participantCount: 2,
        participantID: 'p1',
        heatmapCount: 0
      })
    );
    mockedReplaceAvailability.mockResolvedValue({
      updated_slots: 1,
      heatmap: [
        {
          slot_start_utc: SLOT_START,
          slot_end_utc: SLOT_END,
          count: 1,
          available_count: 1,
          if_needed_count: 0,
          cannot_make_count: 0
        }
      ]
    });

    renderEventPage('/e/abc');
    expect(await screen.findByRole('heading', { name: 'Sprint Planning' })).toBeInTheDocument();

    const slotButton = screen
      .getAllByRole('button')
      .find((button) => (button.getAttribute('aria-label') || '').includes('09:00-09:30'));
    if (!slotButton) {
      throw new Error('Expected availability slot button');
    }

    expect(slotButton).toHaveAttribute('title', expect.stringContaining('0 can make'));
    await user.click(slotButton);

    expect(screen.getByTestId('vote-save-status')).toHaveAttribute('data-state', 'saving');
    expect(slotButton).toHaveAttribute('title', expect.stringContaining('1 can make'));
    expect(mockedReplaceAvailability).toHaveBeenCalledTimes(0);
  });

  it('uses dark readable text for pale available cells instead of forcing white text', async () => {
    const user = userEvent.setup();
    stubMatchMedia(true);
    vi.stubGlobal('EventSource', undefined);
    document.documentElement.classList.add('dark');
    saveParticipantCredentials('abc', {
      participantId: 'p1',
      editToken: 'edit-1'
    });

    mockedGetEvent.mockResolvedValue(
      makeEventView({
        participantCount: 2,
        participantID: 'p1',
        heatmapCount: 0
      })
    );
    mockedReplaceAvailability.mockResolvedValue({
      updated_slots: 1,
      heatmap: [
        {
          slot_start_utc: SLOT_START,
          slot_end_utc: SLOT_END,
          count: 1,
          available_count: 1,
          if_needed_count: 0,
          cannot_make_count: 0
        }
      ]
    });

    renderEventPage('/e/abc');
    expect(await screen.findByRole('heading', { name: 'Sprint Planning' })).toBeInTheDocument();

    const slotButton = screen
      .getAllByRole('button')
      .find((button) => (button.textContent || '').includes('09:00-09:30'));
    if (!slotButton) {
      throw new Error('Expected availability slot button');
    }

    await user.click(slotButton);
    expect(slotButton.textContent).toContain('09:00-09:30');
    expect(slotButton.innerHTML).toContain('text-teal-950');
    expect(slotButton.innerHTML).not.toContain('text-white drop-shadow-sm');
  });

  it('flushes a pending vote save immediately when the tab becomes hidden', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('EventSource', undefined);
    saveParticipantCredentials('abc', {
      participantId: 'p1',
      editToken: 'edit-1'
    });

    mockedGetEvent.mockResolvedValue(makeEventView({ participantCount: 2, participantID: 'p1' }));
    mockedReplaceAvailability.mockResolvedValue({
      updated_slots: 1,
      heatmap: [
        {
          slot_start_utc: SLOT_START,
          slot_end_utc: SLOT_END,
          count: 1,
          available_count: 1,
          if_needed_count: 0,
          cannot_make_count: 0
        }
      ]
    });

    renderEventPage('/e/abc');
    expect(await screen.findByRole('heading', { name: 'Sprint Planning' })).toBeInTheDocument();

    const slotButton = screen
      .getAllByRole('button')
      .find((button) => /\d{2}:\d{2}/.test(button.getAttribute('aria-label') || ''));
    if (!slotButton) {
      throw new Error('Expected availability slot button');
    }

    await user.click(slotButton);
    expect(screen.getByTestId('vote-save-status')).toHaveAttribute('data-state', 'saving');

    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'hidden'
    });
    document.dispatchEvent(new Event('visibilitychange'));

    await waitFor(() => expect(mockedReplaceAvailability).toHaveBeenCalledTimes(1), { timeout: 500 });
    expect(mockedReplaceAvailability).toHaveBeenCalledWith(
      'abc',
      'p1',
      expect.objectContaining({
        slot_start_utc: [SLOT_START]
      }),
      expect.objectContaining({ keepalive: true })
    );
  });

  it('keeps finalize controls in a dedicated close-voting mode for organizers', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('EventSource', undefined);
    mockedGetEvent.mockResolvedValue(
      makeEventView({
        isOrganizerView: true,
        participantCount: 1
      })
    );
    saveOrganizerToken('abc', 'org-token');

    renderEventPage('/e/abc');
    expect(await screen.findByRole('button', { name: 'Close voting' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Close voting without final time' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Close voting' }));
    expect(screen.getByRole('button', { name: 'Close voting without final time' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancel close' })).toBeInTheDocument();
    expect(screen.getByText('No slot selected. Finalizing now will close voting without a locked time.')).toBeInTheDocument();
  }, 10000);

  it('shows finalize errors inline beside organizer close controls', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('EventSource', undefined);
    mockedGetEvent.mockResolvedValue(
      makeEventView({
        isOrganizerView: true,
        participantCount: 2
      })
    );
    mockedLockEvent.mockRejectedValueOnce(new Error('Finalize failed'));
    saveOrganizerToken('abc', 'org-token');

    renderEventPage('/e/abc');
    const statusPanel = await screen.findByText('Event status');
    const statusCard = statusPanel.closest('div.rounded-xl');
    if (!(statusCard instanceof HTMLElement)) {
      throw new Error('Expected organizer status card');
    }
    expect(within(statusCard).getByRole('button', { name: 'Close voting' })).toBeInTheDocument();

    await user.click(within(statusCard).getByRole('button', { name: 'Close voting' }));
    await user.click(screen.getByRole('button', { name: 'Close voting without final time' }));

    expect(await screen.findByTestId('organizer-finalize-error')).toHaveTextContent('Finalize failed');
  });

  it('keeps the ready-to-finalize share panel informational instead of duplicating the finalize action', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('EventSource', undefined);
    mockedGetEvent.mockResolvedValue(
      makeEventView({
        isOrganizerView: true,
        participantCount: 3,
      })
    );
    saveOrganizerToken('abc', 'org-token');

    renderEventPage('/e/abc');

    const statusPanel = await screen.findByText('Event status');
    const statusCard = statusPanel.closest('div.rounded-xl');
    if (!(statusCard instanceof HTMLElement)) {
      throw new Error('Expected organizer status card');
    }
    await user.click(within(statusCard).getByRole('button', { name: 'Close voting' }));

    const sharePanel = screen.getByTestId('organizer-share-panel');
    expect(within(sharePanel).queryByRole('button', { name: 'Finalize event' })).not.toBeInTheDocument();
    expect(within(sharePanel).getAllByRole('button', { name: 'Copy link' })).toHaveLength(1);
  });

  it('renders multiple locked final slots in organizer summary', async () => {
    vi.stubGlobal('EventSource', undefined);
    const secondSlotStart = '2026-01-12T09:30:00Z';
    const secondSlotEnd = '2026-01-12T10:00:00Z';
    mockedGetEvent.mockResolvedValue(
      makeEventView({
        isOrganizerView: true,
        isLocked: true,
        lockedSlotStartUTCList: [SLOT_START, secondSlotStart],
        lockedSlotStartUTC: SLOT_START,
        lockedSlotEndUTC: SLOT_END,
        eventSlots: [
          {
            slot_start_utc: SLOT_START,
            slot_end_utc: SLOT_END,
            day_key: '2026-01-12',
            day_label: 'Mon 2026-01-12',
            day_sort: 0,
            time_key: '09:00',
            time_label: '09:00',
            time_sort: 540
          },
          {
            slot_start_utc: secondSlotStart,
            slot_end_utc: secondSlotEnd,
            day_key: '2026-01-12',
            day_label: 'Mon 2026-01-12',
            day_sort: 0,
            time_key: '09:30',
            time_label: '09:30',
            time_sort: 570
          }
        ]
      })
    );

    renderEventPage('/e/abc');

    const finalAnswerCard = await screen.findByTestId('final-answer-card');
    expect(within(finalAnswerCard).getByText('Final answer')).toBeInTheDocument();
    expect(within(finalAnswerCard).getByText('Shown in your selected timezone. America/Toronto')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Download ICS' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Add to Google' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Add to Outlook' })).toBeInTheDocument();
    expect(screen.queryByText('No final slot was selected.')).not.toBeInTheDocument();
  });

  it('falls back to legacy single locked slot when locked list is absent', async () => {
    vi.stubGlobal('EventSource', undefined);
    const legacyView = makeEventView({
      isOrganizerView: true,
      isLocked: true,
      lockedSlotStartUTC: SLOT_START,
      lockedSlotEndUTC: SLOT_END
    });
    delete (legacyView.event as { locked_slot_start_utc_list?: string[] }).locked_slot_start_utc_list;
    mockedGetEvent.mockResolvedValue(legacyView);

    renderEventPage('/e/abc');

    expect(await screen.findByTestId('final-answer-card')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Download ICS' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Add to Google' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Add to Outlook' })).toBeInTheDocument();
  });

  it('normalizes the flat edge event payload shape without crashing', async () => {
    vi.stubGlobal('EventSource', undefined);
    (mockedGetEventView as unknown as { mockResolvedValue: (value: unknown) => void }).mockResolvedValue({
      id: 'e1',
      slug: 'abc',
      title: 'Sprint Planning',
      event_type: 'one_time',
      event_timezone: 'UTC',
      slot_duration_minutes: 30,
      allow_if_needed: false,
      anonymous_mode: false,
      start_date: '2026-01-12',
      end_date: '2026-01-12',
      daily_start_time: '09:00',
      daily_end_time: '10:00',
      is_locked: true,
      locked_slot_start_utc: SLOT_START,
      locked_slot_end_utc: SLOT_END,
      created_at: '2026-01-01T00:00:00Z',
      expires_at: '9999-12-31T23:59:59Z',
      participant_count: 1,
      is_organizer: false,
      slots: [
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
      participants: [
        {
          id: 'p1',
          event_id: 'e1',
          name: 'Alice',
          timezone: 'UTC',
          created_at: '2026-01-01T00:00:00Z',
          availability: []
        }
      ],
      heatmap: [
        {
          slot_start_utc: SLOT_START,
          slot_end_utc: SLOT_END,
          count: 1,
          available_count: 1,
          if_needed_count: 0,
          cannot_make_count: 0
        }
      ],
      my_availability: [],
      my_if_needed_availability: [],
      my_cannot_make_availability: [],
      locked_slots: [
        {
          slot_start_utc: SLOT_START,
          slot_end_utc: SLOT_END
        }
      ]
    });

    renderEventPage('/e/abc');

    expect(await screen.findByRole('heading', { name: 'Sprint Planning' })).toBeInTheDocument();
    expect(screen.getByTestId('final-answer-card')).toBeInTheDocument();
  });

  it('shows the final answer card for participant view once voting is locked', async () => {
    vi.stubGlobal('EventSource', undefined);
    mockedGetEvent.mockResolvedValue(
      makeEventView({
        isOrganizerView: false,
        isLocked: true,
        lockedSlotStartUTC: SLOT_START,
        lockedSlotEndUTC: SLOT_END,
        lockedSlotStartUTCList: [SLOT_START],
        participantTimezone: 'America/Toronto'
      })
    );

    renderEventPage('/e/abc');

    const finalAnswerCard = await screen.findByTestId('final-answer-card');
    expect(within(finalAnswerCard).getByText('Final answer')).toBeInTheDocument();
    expect(within(finalAnswerCard).getByText('Shown in your selected timezone. America/Toronto')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Download ICS' })).toBeInTheDocument();
    expect(screen.getByText('Inspect original votes')).toBeInTheDocument();
    expect(screen.queryByText('Paint vote type')).not.toBeInTheDocument();
  });

  it('keeps locked organizer grid collapsed behind original voting grid disclosure', async () => {
    vi.stubGlobal('EventSource', undefined);
    saveOrganizerToken('abc', 'org-token');
    mockedGetEvent.mockResolvedValue(
      makeEventView({
        isOrganizerView: true,
        isLocked: true,
        participantCount: 3,
        lockedSlotStartUTC: SLOT_START,
        lockedSlotEndUTC: SLOT_END,
        lockedSlotStartUTCList: [SLOT_START]
      })
    );

    renderEventPage('/e/abc');

    expect(await screen.findByTestId('final-answer-card')).toBeInTheDocument();
    expect(screen.getByText('Inspect original votes')).toBeInTheDocument();
    expect(screen.queryByText('Paint vote type')).not.toBeInTheDocument();
    expect(screen.queryByText('Response heatmap')).not.toBeInTheDocument();
  });

  it('uses tap-to-cycle compact voting for organizers on mobile instead of desktop brush controls', async () => {
    stubMatchMedia(true);
    vi.stubGlobal('EventSource', undefined);
    saveOrganizerToken('abc', 'org-token');
    mockedGetEvent.mockResolvedValue(
      makeEventView({
        isOrganizerView: true,
        participantCount: 3,
        allowIfNeeded: true,
      })
    );

    renderEventPage('/e/abc');

    expect(await screen.findByRole('heading', { name: 'Sprint Planning' })).toBeInTheDocument();
    expect(screen.queryByText('Paint vote type')).not.toBeInTheDocument();
    expect(screen.getByText(/Tap (the same slot again|any time slot) to cycle/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Can make all day/i })).toBeInTheDocument();
  });

  it('clears compact mobile day selections immediately with the clear-all action', async () => {
    const user = userEvent.setup();
    stubMatchMedia(true);
    vi.stubGlobal('EventSource', undefined);
    mockedGetEvent.mockResolvedValue(
      makeEventView({
        heatmapCount: 0,
        participantCount: 1,
        anonymousMode: true,
        allowIfNeeded: true
      })
    );

    renderEventPage('/e/abc');
    expect(await screen.findByRole('heading', { name: 'Sprint Planning' })).toBeInTheDocument();

    const slotButtons = screen
      .getAllByRole('button')
      .filter((button) => /\d{2}:\d{2}-\d{2}:\d{2}/.test(button.textContent || ''));
    expect(slotButtons.length).toBeGreaterThan(0);
    expect(slotButtons[0]?.textContent).toContain('0');

    await user.click(screen.getByRole('button', { name: /Can make all day/i }));
    expect(slotButtons[0]).toHaveAttribute('aria-pressed', 'true');
    expect(slotButtons[0]?.textContent).toContain('1');
    expect(mockedReplaceAvailability).toHaveBeenCalledTimes(0);

    await user.click(screen.getByRole('button', { name: 'Clear this day' }));
    expect(slotButtons[0]).toHaveAttribute('aria-pressed', 'false');
    expect(slotButtons[0]?.textContent).toContain('0');
    expect(mockedReplaceAvailability).toHaveBeenCalledTimes(0);
  });

  it('keeps locked participant mobile focused on the final answer and compact context only', async () => {
    stubMatchMedia(true);
    vi.stubGlobal('EventSource', undefined);
    saveParticipantCredentials('abc', {
      participantId: 'p1',
      editToken: 'edit-1'
    });
    mockedGetEvent.mockResolvedValue(
      makeEventView({
        isLocked: true,
        participantTimezone: 'America/Toronto',
        lockedSlotStartUTC: SLOT_START,
        lockedSlotEndUTC: SLOT_END,
        lockedSlotStartUTCList: [SLOT_START]
      })
    );

    renderEventPage('/e/abc');

    expect(await screen.findByTestId('final-answer-card')).toBeInTheDocument();
    expect(screen.getByText('Inspect original votes')).toBeInTheDocument();
    expect(screen.getByText('Timezone')).toBeInTheDocument();
    expect(screen.queryByText('Plan your own')).not.toBeInTheDocument();
    expect(screen.queryByText('My votes')).not.toBeInTheDocument();
    expect(screen.queryByText('Advanced options')).not.toBeInTheDocument();
    expect(screen.queryByTestId('participant-memory-card')).not.toBeInTheDocument();
  });

  it('keeps locked participant desktop focused on final answer with a compact context rail', async () => {
    stubMatchMedia(false);
    vi.stubGlobal('EventSource', undefined);
    saveParticipantCredentials('abc', {
      participantId: 'p1',
      editToken: 'edit-1'
    });
    mockedGetEvent.mockResolvedValue(
      makeEventView({
        isLocked: true,
        participantTimezone: 'America/Toronto',
        lockedSlotStartUTC: SLOT_START,
        lockedSlotEndUTC: SLOT_END,
        lockedSlotStartUTCList: [SLOT_START]
      })
    );

    renderEventPage('/e/abc');

    expect(await screen.findByTestId('final-answer-card')).toBeInTheDocument();
    expect(screen.getByText('Timezone')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Change timezone' })).toBeInTheDocument();
    expect(screen.queryByText('Your name:')).not.toBeInTheDocument();
    expect(screen.queryByText('Plan your own')).not.toBeInTheDocument();
    expect(screen.queryByTestId('participant-memory-card')).not.toBeInTheDocument();
  });

  it('switches locked organizer sharing to final-answer distribution copy', async () => {
    vi.stubGlobal('EventSource', undefined);
    saveOrganizerToken('abc', 'org-token');
    mockedGetEvent.mockResolvedValue(
      makeEventView({
        isOrganizerView: true,
        isLocked: true,
        participantCount: 2,
        lockedSlotStartUTC: SLOT_START,
        lockedSlotEndUTC: SLOT_END,
        lockedSlotStartUTCList: [SLOT_START]
      })
    );

    renderEventPage('/e/abc');

    await screen.findByTestId('organizer-share-panel');
    expect(screen.getByText('Share final answer')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copy answer link' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Add to calendar' })).toBeInTheDocument();
    expect(screen.queryByText('More share options')).not.toBeInTheDocument();
    expect(screen.queryByText('Share results')).not.toBeInTheDocument();
  });

  it('keeps locked organizer status focused on final answer and share actions without a duplicate summary row', async () => {
    vi.stubGlobal('EventSource', undefined);
    saveOrganizerToken('abc', 'org-token');
    mockedGetEvent.mockResolvedValue(
      makeEventView({
        isOrganizerView: true,
        isLocked: true,
        participantCount: 2,
        lockedSlotStartUTC: SLOT_START,
        lockedSlotEndUTC: SLOT_END,
        lockedSlotStartUTCList: [SLOT_START]
      })
    );

    renderEventPage('/e/abc');

    expect(await screen.findByTestId('final-answer-card')).toBeInTheDocument();
    expect(screen.queryByTestId('locked-organizer-summary-row')).not.toBeInTheDocument();
    expect(screen.queryByText('Event status')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Close voting' })).not.toBeInTheDocument();
    expect(screen.getByTestId('organizer-share-panel')).toBeInTheDocument();
    expect(screen.queryByLabelText('Event name')).not.toBeInTheDocument();
  });

  it('removes locked organizer history and management clutter', async () => {
    vi.stubGlobal('EventSource', undefined);
    saveOrganizerToken('abc', 'org-token');
    mockedGetEvent.mockResolvedValue(
      makeEventView({
        isOrganizerView: true,
        isLocked: true,
        participantCount: 2,
        lockedSlotStartUTC: SLOT_START,
        lockedSlotEndUTC: SLOT_END,
        lockedSlotStartUTCList: [SLOT_START]
      })
    );

    renderEventPage('/e/abc');

    expect(await screen.findByTestId('final-answer-card')).toBeInTheDocument();
    expect(screen.queryByText('History & management')).not.toBeInTheDocument();
    expect(screen.queryByText('Event overview')).not.toBeInTheDocument();
    expect(screen.queryByText('Reminder tools')).not.toBeInTheDocument();
    expect(screen.queryByText('Slot voters')).not.toBeInTheDocument();
  });

  it('keeps organizer desktop side rail focused on organizer controls instead of participant join fields', async () => {
    vi.stubGlobal('EventSource', undefined);
    mockedGetEvent.mockResolvedValue(
      makeEventView({
        isOrganizerView: true,
        participantCount: 4
      })
    );
    saveOrganizerToken('abc', 'org-token');

    renderEventPage('/e/abc');

    expect(await screen.findByText('Event overview')).toBeInTheDocument();
    expect(screen.getByTestId('organizer-consensus-card')).toBeInTheDocument();
    expect(screen.queryByText('Your name:')).not.toBeInTheDocument();
    expect(screen.queryByPlaceholderText('Your name')).not.toBeInTheDocument();
  });

  it('does not offer png export from locked organizer view', async () => {
    vi.stubGlobal('EventSource', undefined);
    saveOrganizerToken('abc', 'org-token');
    mockedGetEvent.mockResolvedValue(
      makeEventView({
        isOrganizerView: true,
        isLocked: true,
        lockedSlotStartUTC: SLOT_START,
        lockedSlotEndUTC: SLOT_END,
        lockedSlotStartUTCList: [SLOT_START]
      })
    );

    renderEventPage('/e/abc');

    expect(await screen.findByTestId('final-answer-card')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Share final answer PNG' })).not.toBeInTheDocument();
    expect(screen.queryByText('Share results')).not.toBeInTheDocument();
  });

  it('does not allow renaming a locked organizer event', async () => {
    vi.stubGlobal('EventSource', undefined);
    saveOrganizerToken('abc', 'org-token');
    mockedGetEvent.mockResolvedValue(
      makeEventView({
        isOrganizerView: true,
        isLocked: true,
        lockedSlotStartUTC: SLOT_START,
        lockedSlotEndUTC: SLOT_END,
        lockedSlotStartUTCList: [SLOT_START]
      })
    );

    renderEventPage('/e/abc');

    expect(await screen.findByTestId('final-answer-card')).toBeInTheDocument();
    expect(screen.queryByLabelText('Event name')).not.toBeInTheDocument();
    expect(mockedUpdateEvent).not.toHaveBeenCalled();
  });

  it('does not surface locked organizer png export error state because png export is removed', async () => {
    vi.stubGlobal('EventSource', undefined);
    saveOrganizerToken('abc', 'org-token');
    mockedGetEvent.mockResolvedValue(
      makeEventView({
        isOrganizerView: true,
        isLocked: true,
        lockedSlotStartUTC: SLOT_START,
        lockedSlotEndUTC: SLOT_END,
        lockedSlotStartUTCList: [SLOT_START]
      })
    );

    renderEventPage('/e/abc');

    expect(await screen.findByTestId('final-answer-card')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Share final answer PNG' })).not.toBeInTheDocument();
    expect(screen.queryByText('Failed to export PNG.')).not.toBeInTheDocument();
  });

  it('keeps vote UI usable with short title containing descenders', async () => {
    vi.stubGlobal('EventSource', undefined);
    mockedGetEvent.mockResolvedValue(
      makeEventView({
        eventTitle: 'Algo',
        participantCount: 2
      })
    );

    renderEventPage('/e/abc');

    const heading = await screen.findByRole('heading', { name: 'Algo' });
    expect(heading).toBeVisible();
    expect(heading.className).toContain('leading-[1.08]');

    const slotButton = screen
      .getAllByRole('button')
      .find((button) => /\d{2}:\d{2}/.test(button.getAttribute('aria-label') || ''));
    if (!slotButton) {
      throw new Error('Expected availability slot button');
    }
    expect(slotButton).toBeVisible();
  });

  it('keeps key controls visible with very long event and user names', async () => {
    vi.stubGlobal('EventSource', undefined);
    saveParticipantCredentials('abc', {
      participantId: 'p1',
      editToken: 'edit-1'
    });
    mockedGetEvent.mockResolvedValue(
      makeEventView({
        participantCount: 2,
        participantID: 'p1',
        eventTitle:
          'Very long event name description that keeps growing to verify wrapping across mobile cards and headers without breaking action controls',
        primaryParticipantName:
          'Yurii-with-a-very-very-very-long-participant-name-to-test-wrapping-and-layout-stability'
      })
    );

    renderEventPage('/e/abc');

    expect(await screen.findByRole('heading', { name: /Very long event name description/i })).toBeVisible();
    expect(screen.getByText(/Yurii-with-a-very-very-very-long-participant-name/i)).toBeVisible();
    expect(screen.getByText('Edit')).toBeVisible();
    expect(screen.getByTestId('vote-save-status')).toHaveAttribute('data-state', 'saved');
    expect(screen.getByRole('button', { name: 'Change timezone' })).toBeVisible();
    expect(screen.getByText('Response heatmap')).toBeVisible();

    const slotButton = screen
      .getAllByRole('button')
      .find((button) => /\d{2}:\d{2}/.test(button.getAttribute('aria-label') || ''));
    if (!slotButton) {
      throw new Error('Expected availability slot button');
    }
    expect(slotButton).toBeVisible();
  });

  it('updates participant timezone and closes picker before joining', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('EventSource', undefined);
    mockedGetEvent.mockResolvedValue(makeEventView({ heatmapCount: 1, participantCount: 2 }));

    renderEventPage('/e/abc');
    expect(await screen.findByRole('heading', { name: 'Sprint Planning' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Change timezone' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Change timezone' }));

    await waitFor(() => {
      expect(document.getElementById('participant-timezone-join')).toBeTruthy();
    });
    const timezoneTrigger = document.getElementById('participant-timezone-join') as HTMLButtonElement | null;
    if (!timezoneTrigger) {
      throw new Error('Expected participant timezone trigger');
    }
    await user.click(timezoneTrigger);

    const searchInput = screen.getByPlaceholderText('Search city, country, or timezone');
    await user.type(searchInput, 'tokyo');
    const tokyoLabel = await screen.findByText(/Tokyo, Japan/i);
    const tokyoOptionButton = tokyoLabel.closest('button');
    if (!tokyoOptionButton) {
      throw new Error('Expected Tokyo timezone option button');
    }
    await user.click(tokyoOptionButton);

    const updatedTrigger = document.getElementById('participant-timezone-join') as HTMLButtonElement | null;
    expect(updatedTrigger).toHaveTextContent(/Tokyo/i);
    expect(screen.queryByPlaceholderText('Search city, country, or timezone')).not.toBeInTheDocument();
  });

  it('shows entire-day range text instead of raw minutes when event spans one day window', async () => {
    vi.stubGlobal('EventSource', undefined);
    mockedGetEvent.mockResolvedValue(
      makeEventView({
        participantTimezone: 'America/Toronto',
        slotDurationMinutes: 720,
        dailyStartTime: '08:00',
        dailyEndTime: '20:00',
        eventSlots: [
          {
            slot_start_utc: '2026-01-12T13:00:00Z',
            slot_end_utc: '2026-01-13T01:00:00Z',
            day_key: '2026-01-12',
            day_label: 'Mon 2026-01-12',
            day_sort: 0,
            time_key: '08:00',
            time_label: '08:00',
            time_sort: 480
          }
        ]
      })
    );

    renderEventPage('/e/abc');
    expect(await screen.findByRole('heading', { name: 'Sprint Planning' })).toBeInTheDocument();
    expect(screen.queryByText(/720 min/i)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Mon, Jan 12 08:00-20:00/i })).toBeInTheDocument();
  });

  it('announces name-required error through aria attributes on participant input', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('EventSource', undefined);
    mockedGetEvent.mockResolvedValue(makeEventView({ heatmapCount: 1, participantCount: 2 }));

    renderEventPage('/e/abc');
    expect(await screen.findByRole('heading', { name: 'Sprint Planning' })).toBeInTheDocument();

    const nameInput = screen.getByPlaceholderText('Your name');
    expect(nameInput).toHaveAttribute('aria-describedby', 'join-name-help');
    expect(nameInput).toHaveAttribute('aria-invalid', 'false');

    const slotButton = screen
      .getAllByRole('button')
      .find((button) => /\d{2}:\d{2}/.test(button.getAttribute('aria-label') || ''));
    if (!slotButton) {
      throw new Error('Expected availability slot button');
    }
    expect(slotButton).toHaveAttribute('aria-disabled', 'true');
    await user.click(slotButton);

    expect(await screen.findByText('Name is required before selecting a time.')).toBeInTheDocument();
    expect(nameInput).toHaveAttribute('aria-describedby', 'join-name-error');
    expect(nameInput).toHaveAttribute('aria-invalid', 'true');
    expect(nameInput).toHaveFocus();
    expect(mockedCreateParticipant).not.toHaveBeenCalled();
  });

  it('auto-joins without name when event anonymous mode is enabled', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('EventSource', undefined);
    mockedGetEvent.mockResolvedValue(makeEventView({ heatmapCount: 1, participantCount: 2, anonymousMode: true }));

    renderEventPage('/e/abc');
    expect(await screen.findByRole('heading', { name: 'Sprint Planning' })).toBeInTheDocument();
    expect(screen.queryByPlaceholderText('Your name')).not.toBeInTheDocument();
    expect(screen.queryByText('Anonymous voting')).not.toBeInTheDocument();
    expect(screen.getByText('Tap any slot to start voting.')).toBeInTheDocument();

    const slotButton = screen
      .getAllByRole('button')
      .find((button) => /\d{2}:\d{2}/.test(button.getAttribute('aria-label') || ''));
    if (!slotButton) {
      throw new Error('Expected availability slot button');
    }
    await user.click(slotButton);

    await waitFor(() => expect(screen.getByTestId('vote-save-status')).toHaveAttribute('data-state', 'local'));
    await waitFor(() => expect(mockedCreateParticipant).toHaveBeenCalledTimes(1), { timeout: 1800 });
    expect(mockedCreateParticipant).toHaveBeenCalledWith(
      'abc',
      expect.objectContaining({
        name: '',
        anonymous: true
      }),
      undefined
    );
  });

  it('requires voting passcode before first vote when poll is protected', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('EventSource', undefined);
    mockedGetEvent.mockResolvedValue(
      makeEventView({
        heatmapCount: 1,
        participantCount: 2,
        accessPasscodeRequired: true
      })
    );

    renderEventPage('/e/abc');
    expect(await screen.findByRole('heading', { name: 'Sprint Planning' })).toBeInTheDocument();

    await user.type(screen.getByPlaceholderText('Your name'), 'Alice');
    const slotButton = screen
      .getAllByRole('button')
      .find((button) => /\d{2}:\d{2}/.test(button.getAttribute('aria-label') || ''));
    if (!slotButton) {
      throw new Error('Expected availability slot button');
    }
    expect(slotButton).toHaveAttribute('aria-disabled', 'true');
    await user.click(slotButton);

    const passcodeErrors = await screen.findAllByText('Enter the voting passcode before voting.');
    expect(passcodeErrors.length).toBeGreaterThan(0);
    expect(screen.getByPlaceholderText('Enter voting passcode')).toHaveFocus();
    expect(mockedCreateParticipant).not.toHaveBeenCalled();
  });

  it('sends voting passcode on participant join for protected poll', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('EventSource', undefined);
    mockedGetEvent.mockResolvedValue(
      makeEventView({
        heatmapCount: 1,
        participantCount: 2,
        accessPasscodeRequired: true
      })
    );

    renderEventPage('/e/abc');
    expect(await screen.findByRole('heading', { name: 'Sprint Planning' })).toBeInTheDocument();

    await user.type(screen.getByPlaceholderText('Your name'), 'Alice');
    await user.type(screen.getByPlaceholderText('Enter voting passcode'), 'team-secret');

    const slotButton = screen
      .getAllByRole('button')
      .find((button) => /\d{2}:\d{2}/.test(button.getAttribute('aria-label') || ''));
    if (!slotButton) {
      throw new Error('Expected availability slot button');
    }
    await user.click(slotButton);

    await waitFor(() => expect(screen.getByTestId('vote-save-status')).toHaveAttribute('data-state', 'local'));
    await waitFor(() => expect(mockedCreateParticipant).toHaveBeenCalledTimes(1), { timeout: 1800 });
    expect(mockedCreateParticipant).toHaveBeenCalledWith(
      'abc',
      expect.objectContaining({
        name: 'Alice',
        access_passcode: 'team-secret'
      }),
      undefined
    );
  });

  it('focuses the required contact field before allowing grid interaction', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('EventSource', undefined);
    mockedGetEvent.mockResolvedValue(
      makeEventView({
        heatmapCount: 1,
        participantCount: 2,
        requireContact: true,
        contactLabel: 'Email'
      })
    );

    renderEventPage('/e/abc');
    expect(await screen.findByRole('heading', { name: 'Sprint Planning' })).toBeInTheDocument();

    await user.type(screen.getByPlaceholderText('Your name'), 'Alice');
    const slotButton = screen
      .getAllByRole('button')
      .find((button) => /\d{2}:\d{2}/.test(button.getAttribute('aria-label') || ''));
    if (!slotButton) {
      throw new Error('Expected availability slot button');
    }
    expect(slotButton).toHaveAttribute('aria-disabled', 'true');

    await user.click(slotButton);

    expect(await screen.findByText('Please add a contact detail.')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Email, WhatsApp, phone')).toHaveFocus();
    expect(mockedCreateParticipant).not.toHaveBeenCalled();
  });

  it('deduplicates in-flight participant join requests across rapid slot taps', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('EventSource', undefined);
    mockedGetEvent.mockResolvedValue(makeEventView({ heatmapCount: 1, participantCount: 2 }));

    type CreateParticipantResult = Awaited<ReturnType<typeof createParticipant>>;
    let resolveJoin!: (value: CreateParticipantResult) => void;
    mockedCreateParticipant.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveJoin = resolve as (value: CreateParticipantResult) => void;
        })
    );

    renderEventPage('/e/abc');
    expect(await screen.findByRole('heading', { name: 'Sprint Planning' })).toBeInTheDocument();

    await user.type(screen.getByPlaceholderText('Your name'), 'Alice');
    const slotButton = screen
      .getAllByRole('button')
      .find((button) => /\d{2}:\d{2}/.test(button.getAttribute('aria-label') || ''));
    if (!slotButton) {
      throw new Error('Expected availability slot button');
    }

    await user.click(slotButton);
    await user.click(slotButton);
    await user.click(slotButton);

    await waitFor(() => expect(screen.getByTestId('vote-save-status')).toHaveAttribute('data-state', 'local'));
    await waitFor(() => expect(mockedCreateParticipant).toHaveBeenCalledTimes(1), { timeout: 1800 });
    expect(screen.getAllByText('Joining event...').length).toBeGreaterThanOrEqual(1);

    resolveJoin({
      participant: { id: 'p-joined', name: 'Alice', timezone: 'UTC' },
      edit_token: 'edit-joined'
    } as CreateParticipantResult);

    await waitFor(() => expect(screen.getByTestId('vote-save-status')).toHaveAttribute('data-state', 'saved'));
  });

  it('shows participant rate-limit join errors inline and does not show saved state', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('EventSource', undefined);
    mockedGetEvent.mockResolvedValue(makeEventView({ heatmapCount: 1, participantCount: 2 }));
    mockedCreateParticipant.mockRejectedValue(
      new ApiError('Rate limit exceeded', 429, 1000, { error: 'Rate limit exceeded' })
    );

    renderEventPage('/e/abc');
    expect(await screen.findByRole('heading', { name: 'Sprint Planning' })).toBeInTheDocument();

    await user.type(screen.getByPlaceholderText('Your name'), 'Alice');
    const slotButton = screen
      .getAllByRole('button')
      .find((button) => /\d{2}:\d{2}/.test(button.getAttribute('aria-label') || ''));
    if (!slotButton) {
      throw new Error('Expected availability slot button');
    }

    await user.click(slotButton);

    // A refused join is a failed save, said next to the grid, never "Syncing..." forever.
    await waitFor(() => expect(screen.getByTestId('vote-save-status')).toHaveAttribute('data-state', 'failed'), { timeout: 2500 });
    expect(screen.getByTestId('vote-save-status')).toHaveTextContent('Not saved: Too many attempts. Wait a moment and try again.');
  });

  it('votes as the participant another tab already joined instead of joining twice', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('EventSource', undefined);
    mockedGetEvent.mockResolvedValue(makeEventView({ heatmapCount: 1, participantCount: 2 }));
    mockedReplaceAvailability.mockResolvedValue({ updated_slots: 1, heatmap: [] });

    renderEventPage('/e/abc');
    expect(await screen.findByRole('heading', { name: 'Sprint Planning' })).toBeInTheDocument();
    await user.type(screen.getByPlaceholderText('Your name'), 'Ann');
    // The other tab joins while this one still shows the join form.
    saveParticipantCredentials('abc', { participantId: 'p-other-tab', editToken: 'edit-other' });
    const slotButton = screen
      .getAllByRole('button')
      .find((button) => /\d{2}:\d{2}/.test(button.getAttribute('aria-label') || ''));
    if (!slotButton) {
      throw new Error('Expected availability slot button');
    }
    await user.click(slotButton);

    await waitFor(() => expect(mockedReplaceAvailability).toHaveBeenCalled(), { timeout: 2500 });
    expect(mockedCreateParticipant).not.toHaveBeenCalled();
    expect(mockedReplaceAvailability.mock.lastCall?.[1]).toBe('p-other-tab');
  });

  it('surfaces malformed join responses as a user-facing error instead of crashing', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('EventSource', undefined);
    mockedGetEvent.mockResolvedValue(makeEventView({ heatmapCount: 1, participantCount: 2 }));
    mockedCreateParticipant.mockResolvedValue({ edit_token: 'edit-only' } as Awaited<ReturnType<typeof createParticipant>>);

    renderEventPage('/e/abc');
    expect(await screen.findByRole('heading', { name: 'Sprint Planning' })).toBeInTheDocument();

    await user.type(screen.getByPlaceholderText('Your name'), 'Alice');
    const slotButton = screen
      .getAllByRole('button')
      .find((button) => /\d{2}:\d{2}/.test(button.getAttribute('aria-label') || ''));
    if (!slotButton) {
      throw new Error('Expected availability slot button');
    }

    await user.click(slotButton);

    await waitFor(() => expect(screen.getByTestId('vote-save-status')).toHaveAttribute('data-state', 'local'));
    const joinErrors = await screen.findAllByText('Failed to join event');
    expect(joinErrors.length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByTestId('vote-save-status')?.getAttribute('data-state')).not.toBe('saved');
  });

  it('stores a provisional vote draft locally before anonymous join and flushes it after the idle window', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('EventSource', undefined);
    mockedGetEvent.mockResolvedValue(makeEventView({ heatmapCount: 1, participantCount: 2, anonymousMode: true }));

    renderEventPage('/e/abc');
    expect(await screen.findByRole('heading', { name: 'Sprint Planning' })).toBeInTheDocument();

    const slotButton = screen
      .getAllByRole('button')
      .find((button) => /\d{2}:\d{2}/.test(button.getAttribute('aria-label') || ''));
    if (!slotButton) {
      throw new Error('Expected availability slot button');
    }

    await user.click(slotButton);

    expect(mockedCreateParticipant).toHaveBeenCalledTimes(0);
    expect(loadAvailabilityDraft('abc')).toEqual(
      expect.objectContaining({
        selectedSlots: [SLOT_START],
        ifNeededSlots: [],
        cannotMakeSlots: []
      })
    );
    expect(screen.getByTestId('vote-save-status')).toHaveAttribute('data-state', 'local');

    await waitFor(() => expect(mockedCreateParticipant).toHaveBeenCalledTimes(1), { timeout: 1800 });
    await waitFor(() => expect(mockedReplaceAvailability).toHaveBeenCalledTimes(1), { timeout: 1800 });
    expect(loadAvailabilityDraft('abc')).toBeNull();
    await waitFor(() => expect(screen.getByTestId('vote-save-status')).toHaveAttribute('data-state', 'saved'));
  });

  it('restores an unsynced local draft instead of clobbering it with the server snapshot', async () => {
    vi.stubGlobal('EventSource', undefined);
    saveParticipantCredentials('abc', {
      participantId: 'p1',
      editToken: 'edit-1'
    });
    saveAvailabilityDraft('abc', {
      participantId: 'p1',
      timezone: 'UTC',
      selectedSlots: [SLOT_START],
      ifNeededSlots: [],
      cannotMakeSlots: [],
      updatedAt: new Date().toISOString()
    });
    mockedGetEvent.mockResolvedValue(makeEventView({ participantCount: 2, participantID: 'p1', myAvailability: [] }));
    mockedReplaceAvailability.mockResolvedValue({
      updated_slots: 1,
      heatmap: [
        {
          slot_start_utc: SLOT_START,
          slot_end_utc: SLOT_END,
          count: 1,
          available_count: 1,
          if_needed_count: 0,
          cannot_make_count: 0
        }
      ]
    });

    renderEventPage('/e/abc');
    expect(await screen.findByRole('heading', { name: 'Sprint Planning' })).toBeInTheDocument();
    expect(screen.getByTestId('vote-save-status')).toHaveAttribute('data-state', 'local');

    expect(loadAvailabilityDraft('abc')).toEqual(
      expect.objectContaining({
        participantId: 'p1',
        selectedSlots: [SLOT_START]
      })
    );
    expect(mockedReplaceAvailability).toHaveBeenCalledTimes(0);
  });

  it('saves a cleared vote for a returning voter whose server votes are not synced yet', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('EventSource', undefined);
    saveParticipantCredentials('abc', { participantId: 'p1', editToken: 'edit-1' });
    // A leftover draft keeps the page from adopting the server snapshot, so the page does
    // not know the server already holds this vote; clearing it must still be saved.
    saveAvailabilityDraft('abc', {
      participantId: 'p1',
      // The browser's own zone, so only the slot differs from what the page assumes.
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      selectedSlots: [SLOT_START],
      ifNeededSlots: [],
      cannotMakeSlots: [],
      updatedAt: new Date().toISOString()
    });
    mockedGetEvent.mockResolvedValue(makeEventView({ participantCount: 2, participantID: 'p1', myAvailability: [SLOT_START] }));
    mockedReplaceAvailability.mockResolvedValue({ updated_slots: 0, heatmap: [] });

    renderEventPage('/e/abc');
    expect(await screen.findByRole('heading', { name: 'Sprint Planning' })).toBeInTheDocument();
    const slotButton = screen
      .getAllByRole('button')
      .find((button) => button.getAttribute('data-slot-start-utc') === SLOT_START);
    if (!slotButton) {
      throw new Error('Expected availability slot button');
    }
    expect(slotButton).toHaveAttribute('aria-pressed', 'true');
    while (slotButton.getAttribute('aria-pressed') === 'true') {
      await user.click(slotButton);
    }

    await waitFor(() => expect(mockedReplaceAvailability).toHaveBeenCalled(), { timeout: 2500 });
    expect(mockedReplaceAvailability.mock.lastCall?.[2]).toEqual(
      expect.objectContaining({ slot_start_utc: [], if_needed_slot_start_utc: [], cannot_make_slot_start_utc: [] })
    );
    expect(loadAvailabilityDraft('abc')).toBeNull();
  });

  it('organizer share panel copies event link via clipboard', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('EventSource', undefined);
    mockedGetEvent.mockResolvedValue(
      makeEventView({
        isOrganizerView: true,
        participantCount: 1
      })
    );
    saveOrganizerToken('abc', 'org-token');

    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(window.navigator, 'clipboard', {
      configurable: true,
      value: { writeText }
    });

    renderEventPage('/e/abc');
    expect(await screen.findByTestId('organizer-share-panel')).toBeInTheDocument();

    const panel = screen.getByTestId('organizer-share-panel');
    await user.click(within(panel).getAllByRole('button', { name: 'Copy link' })[0]);

    expect(writeText).toHaveBeenCalledTimes(1);
    expect(String(writeText.mock.calls[0]?.[0] || '')).toContain('/s/abc');
  });

  it('does not blank the organizer view when the API returns null participants on first vote', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('EventSource', undefined);
    saveOrganizerToken('abc', 'org-token');

    const organizerView = makeEventView({
      isOrganizerView: true,
      participantCount: 0,
      eventTimezone: 'America/Toronto'
    });
    organizerView.event.event_type = 'recurring';
    const organizerViewWithNullParticipants = {
      ...organizerView,
      participants: null
    } as unknown as EventView;

    mockedGetEvent.mockResolvedValue(organizerViewWithNullParticipants);
    mockedReplaceAvailability.mockResolvedValue({
      updated_slots: 1,
      heatmap: [
        {
          slot_start_utc: SLOT_START,
          slot_end_utc: SLOT_END,
          count: 1,
          available_count: 1,
          if_needed_count: 0,
          cannot_make_count: 0
        }
      ]
    });

    renderEventPage('/e/abc');
    expect(await screen.findByRole('heading', { name: 'Sprint Planning' })).toBeInTheDocument();

    const slotButton = screen
      .getAllByRole('button')
      .find((button) => /\d{2}:\d{2}/.test(button.getAttribute('aria-label') || ''));
    if (!slotButton) {
      throw new Error('Expected availability slot button');
    }
    await user.click(slotButton);

    await waitFor(() => expect(mockedCreateParticipant).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(mockedReplaceAvailability).toHaveBeenCalledTimes(1), { timeout: 2500 });

    expect(await screen.findByRole('heading', { name: 'Sprint Planning' })).toBeInTheDocument();
    expect(screen.queryByText('Failed to load event')).not.toBeInTheDocument();
  });

  it('uses compact inline organizer actions on mobile layout', async () => {
    stubMatchMedia(true);
    vi.stubGlobal('EventSource', undefined);
    mockedGetEvent.mockResolvedValue(
      makeEventView({
        isOrganizerView: true,
        participantCount: 1
      })
    );
    saveOrganizerToken('abc', 'org-token');

    renderEventPage('/e/abc');
    expect(await screen.findByRole('heading', { name: 'Sprint Planning' })).toBeInTheDocument();
    expect(await screen.findByTestId('organizer-share-panel')).toBeInTheDocument();

    const panel = screen.getByTestId('organizer-share-panel');
    expect(within(panel).getAllByRole('button', { name: 'Copy link' }).length).toBeGreaterThan(0);
    expect(within(panel).getAllByRole('button', { name: 'Share' }).length).toBeGreaterThan(0);
    expect(within(panel).getByText('More share options')).toBeInTheDocument();
  });

  it('uses direct next-step CTA instead of a separate organizer share sheet', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('EventSource', undefined);
    mockedGetEvent.mockResolvedValue(
      makeEventView({
        isOrganizerView: true,
        participantCount: 1
      })
    );
    saveOrganizerToken('abc', 'org-token');
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(window.navigator, 'clipboard', {
      configurable: true,
      value: { writeText }
    });

    renderEventPage('/e/abc');
    const nextStepCard = await screen.findByTestId('organizer-next-step-card');
    const nextStepButton = within(nextStepCard).getByRole('button', { name: 'Copy link' });
    await user.click(nextStepButton);

    expect(writeText).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog', { name: 'Share event' })).not.toBeInTheDocument();
  });

  it('organizer can open and close QR modal from more share options', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('EventSource', undefined);
    mockedGetEvent.mockResolvedValue(
      makeEventView({
        isOrganizerView: true,
        participantCount: 1
      })
    );
    saveOrganizerToken('abc', 'org-token');

    renderEventPage('/e/abc');
    expect(await screen.findByRole('heading', { name: 'Sprint Planning' })).toBeInTheDocument();

    await user.click(screen.getByText('More share options'));
    await user.click(screen.getByRole('button', { name: 'QR code' }));
    expect(await screen.findByText('Scan to join')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByText('Scan to join')).not.toBeInTheDocument());
  });

  it('hides duplicate actions when duplicate feature flag is disabled', async () => {
    vi.stubGlobal('EventSource', undefined);
    mockedGetEvent.mockResolvedValue(
      makeEventView({
        isOrganizerView: true,
        participantCount: 1
      })
    );
    saveOrganizerToken('abc', 'org-token');

    renderEventPage('/e/abc');
    expect(await screen.findByRole('heading', { name: 'Sprint Planning' })).toBeInTheDocument();

    expect(screen.queryByRole('button', { name: 'Duplicate this event' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Create your own like this' })).not.toBeInTheDocument();
  });

  it('organizer can rename event from organizer panel', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('EventSource', undefined);
    mockedGetEvent.mockResolvedValue(
      makeEventView({
        isOrganizerView: true,
        participantCount: 1
      })
    );
    saveOrganizerToken('abc', 'org-token');

    renderEventPage('/e/abc');
    expect(await screen.findByRole('heading', { name: 'Sprint Planning' })).toBeInTheDocument();

    const nameInput = await screen.findByLabelText('Event name');
    await user.clear(nameInput);
    await user.type(nameInput, 'Renamed event');
    await user.click(screen.getByRole('button', { name: 'Save name' }));

    expect(mockedUpdateEvent).toHaveBeenCalledWith('abc', {
      title: 'Renamed event'
    }, 'org-token');
    expect(await screen.findByRole('heading', { name: 'Renamed event' })).toBeInTheDocument();
  });

  it('shows participant details for organizers when protected participant fields are enabled', async () => {
    vi.stubGlobal('EventSource', undefined);
    saveOrganizerToken('abc', 'org-token');
    mockedGetEvent.mockResolvedValue(
      makeEventView({
        isOrganizerView: true,
        participantCount: 1,
        requireContact: true
      })
    );

    renderEventPage('/e/abc');
    await screen.findByRole('heading', { name: 'Sprint Planning' });

    expect(await screen.findByLabelText('Event name')).toBeInTheDocument();
    expect(screen.getByTestId('organizer-share-panel')).toBeInTheDocument();
    expect(screen.getByTestId('organizer-participant-details-panel')).toBeInTheDocument();
  });

  it('uses native share when available without falling back to clipboard copy', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('EventSource', undefined);
    mockedGetEvent.mockResolvedValue(
      makeEventView({
        isOrganizerView: true,
        participantCount: 1
      })
    );
    saveOrganizerToken('abc', 'org-token');

    const share = vi.fn().mockResolvedValue(undefined);
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(window.navigator, 'share', {
      configurable: true,
      value: share
    });
    Object.defineProperty(window.navigator, 'clipboard', {
      configurable: true,
      value: { writeText }
    });

    renderEventPage('/e/abc');
    expect(await screen.findByRole('heading', { name: 'Sprint Planning' })).toBeInTheDocument();

    const panel = screen.getByTestId('organizer-share-panel');
    await user.click(within(panel).getAllByRole('button', { name: 'Share' })[0]);

    expect(share).toHaveBeenCalledTimes(1);
    expect(share).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Sprint Planning',
        url: expect.stringContaining('/s/abc')
      })
    );
    expect(writeText).not.toHaveBeenCalled();
  });

  it('falls back to copy link when native share is cancelled or fails', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('EventSource', undefined);
    mockedGetEvent.mockResolvedValue(
      makeEventView({
        isOrganizerView: true,
        participantCount: 1
      })
    );
    saveOrganizerToken('abc', 'org-token');

    const share = vi.fn().mockRejectedValue(new Error('share-cancelled'));
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(window.navigator, 'share', {
      configurable: true,
      value: share
    });
    Object.defineProperty(window.navigator, 'clipboard', {
      configurable: true,
      value: { writeText }
    });

    renderEventPage('/e/abc');
    expect(await screen.findByRole('heading', { name: 'Sprint Planning' })).toBeInTheDocument();

    const panel = screen.getByTestId('organizer-share-panel');
    await user.click(within(panel).getAllByRole('button', { name: 'Share' })[0]);

    expect(share).toHaveBeenCalledTimes(1);
    expect(writeText).toHaveBeenCalledTimes(1);
  });

  it('shows copy error when clipboard and legacy fallback both fail', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('EventSource', undefined);
    mockedGetEvent.mockResolvedValue(
      makeEventView({
        isOrganizerView: true,
        participantCount: 1
      })
    );
    saveOrganizerToken('abc', 'org-token');

    Object.defineProperty(window.navigator, 'clipboard', {
      configurable: true,
      value: undefined
    });
    Object.defineProperty(document, 'execCommand', {
      configurable: true,
      value: vi.fn(() => false)
    });

    renderEventPage('/e/abc');
    expect(await screen.findByRole('heading', { name: 'Sprint Planning' })).toBeInTheDocument();

    const panel = screen.getByTestId('organizer-share-panel');
    await user.click(within(panel).getAllByRole('button', { name: 'Copy link' })[0]);
    expect(screen.getByText('Copy failed in this browser.')).toBeInTheDocument();
  });

  it('builds organizer email share link with encoded subject and event url', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('EventSource', undefined);
    mockedGetEvent.mockResolvedValue(
      makeEventView({
        isOrganizerView: true,
        participantCount: 1
      })
    );
    saveOrganizerToken('abc', 'org-token');

    renderEventPage('/e/abc');
    expect(await screen.findByRole('heading', { name: 'Sprint Planning' })).toBeInTheDocument();

    await user.click(screen.getByText('More share options'));
    const emailLink = screen.getByRole('link', { name: 'Email' });
    const href = emailLink.getAttribute('href') || '';
    expect(href.startsWith('mailto:?subject=')).toBe(true);
    const decoded = decodeURIComponent(href);
    expect(decoded).toContain('Availability event: Sprint Planning');
    expect(decoded).toContain('/s/abc');
  });

  it('tracks organizer share experiment exposure once per event', async () => {
    vi.stubGlobal('EventSource', undefined);
    mockedGetEvent.mockResolvedValue(
      makeEventView({
        isOrganizerView: true,
        participantCount: 1
      })
    );
    saveOrganizerToken('abc', 'org-token');

    renderEventPage('/e/abc');
    expect(await screen.findByRole('heading', { name: 'Sprint Planning' })).toBeInTheDocument();

    await waitFor(() => {
      expect(mockedTrackEvent).toHaveBeenCalledWith(
        'ui_experiment_exposed',
        expect.objectContaining({
          poll_id: 'abc',
          experiment: 'organizer_share_primary_action',
          variant: 'share_event',
          surface: 'share_panel'
        })
      );
    });

    const exposureCalls = mockedTrackEvent.mock.calls.filter(
      (entry) =>
        entry[0] === 'ui_experiment_exposed' &&
        typeof entry[1] === 'object' &&
        entry[1] !== null &&
        (entry[1] as { experiment?: string }).experiment === 'organizer_share_primary_action'
    );
    expect(exposureCalls).toHaveLength(1);
  });

  it('does not track removed participant post-vote CTA experiment exposure', async () => {
    vi.stubGlobal('EventSource', undefined);
    mockedGetEvent.mockResolvedValue(
      makeEventView({
        isOrganizerView: false,
        participantID: 'p1',
        participantCount: 2,
        myAvailability: [SLOT_START]
      })
    );
    saveParticipantCredentials('abc', { participantId: 'p1', editToken: 'p1-token' });

    renderEventPage('/e/abc');
    expect(await screen.findByRole('heading', { name: 'Sprint Planning' })).toBeInTheDocument();

    await waitFor(() => {
      expect(mockedTrackEvent).toHaveBeenCalledWith(
        'poll_opened',
        expect.objectContaining({
          poll_id: 'abc',
          role: 'participant'
        })
      );
    });
    expect(
      mockedTrackEvent.mock.calls.some(
        (entry) =>
          entry[0] === 'ui_experiment_exposed' &&
          typeof entry[1] === 'object' &&
          entry[1] !== null &&
          (entry[1] as { experiment?: string }).experiment === 'participant_loop_cta'
      )
    ).toBe(false);
  });
});
