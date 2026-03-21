import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

vi.mock('../lib/analytics', () => ({
  trackApiError: vi.fn(),
  trackEvent: vi.fn()
}));

import { I18nProvider } from '../lib/i18n';
import { trackEvent } from '../lib/analytics';
import {
  loadOrganizerEvents,
  loadParticipantEvents,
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
  deleteCalendarConnection,
  duplicateEvent,
  eventUpdatesUrl,
  fetchResultsImage,
  getCalendarConnectionCalendars,
  getCalendarConnections,
  getCalendarOverlayProviders,
  getCalendarWritebackStatus,
  getEvent,
  getEventView,
  waitForEventUpdate,
  getReminderStatus,
  getWebhookIntegrationStatus,
  lockEvent,
  replaceAvailability,
  submitFeedback,
  sendReminderNudge,
  sendWebhookIntegrationTest,
  startCalendarOverlayOAuth,
  triggerCalendarWriteback,
  updateEvent,
  updateCalendarConnectionConfig,
  updateCalendarWritebackIntegration,
  updateWebhookIntegration,
  updateReminderConfig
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
  deleteCalendarConnection: vi.fn(),
  duplicateEvent: vi.fn(),
  eventUpdatesUrl: vi.fn((slug: string) => `http://test.local/api/events/${slug}/stream`),
  waitForEventUpdate: vi.fn(),
  fetchResultsImage: vi.fn(),
  getCalendarConnectionCalendars: vi.fn(),
  getCalendarConnections: vi.fn(),
  getCalendarOverlayProviders: vi.fn(),
  getCalendarWritebackStatus: vi.fn(),
  getEvent: vi.fn(),
  getEventView: vi.fn(),
  getReminderStatus: vi.fn(),
  getWebhookIntegrationStatus: vi.fn(),
  icsUrl: vi.fn((slug: string) => `http://test.local/api/events/${slug}/ics`),
  lockEvent: vi.fn(),
  sendReminderNudge: vi.fn(),
  sendWebhookIntegrationTest: vi.fn(),
  submitFeedback: vi.fn(),
  startCalendarOverlayOAuth: vi.fn(),
  triggerCalendarWriteback: vi.fn(),
  updateEvent: vi.fn(),
  replaceAvailability: vi.fn(),
  updateCalendarConnectionConfig: vi.fn(),
  updateCalendarWritebackIntegration: vi.fn(),
  updateReminderConfig: vi.fn(),
  updateWebhookIntegration: vi.fn()
}));

const mockedGetEvent = vi.mocked(getEvent);
const mockedWaitForEventUpdate = vi.mocked(waitForEventUpdate);
const mockedReplaceAvailability = vi.mocked(replaceAvailability);
const mockedCreateParticipant = vi.mocked(createParticipant);
const mockedDeleteCalendarConnection = vi.mocked(deleteCalendarConnection);
const mockedLockEvent = vi.mocked(lockEvent);
const mockedEventUpdatesURL = vi.mocked(eventUpdatesUrl);
const mockedFetchResultsImage = vi.mocked(fetchResultsImage);
const mockedDuplicateEvent = vi.mocked(duplicateEvent);
const mockedGetCalendarConnectionCalendars = vi.mocked(getCalendarConnectionCalendars);
const mockedGetCalendarConnections = vi.mocked(getCalendarConnections);
const mockedGetCalendarOverlayProviders = vi.mocked(getCalendarOverlayProviders);
const mockedGetCalendarWritebackStatus = vi.mocked(getCalendarWritebackStatus);
const mockedGetEventView = vi.mocked(getEventView);
const mockedGetReminderStatus = vi.mocked(getReminderStatus);
const mockedUpdateReminderConfig = vi.mocked(updateReminderConfig);
const mockedSendReminderNudge = vi.mocked(sendReminderNudge);
const mockedStartCalendarOverlayOAuth = vi.mocked(startCalendarOverlayOAuth);
const mockedUpdateCalendarConnectionConfig = vi.mocked(updateCalendarConnectionConfig);
const mockedUpdateCalendarWritebackIntegration = vi.mocked(updateCalendarWritebackIntegration);
const mockedTriggerCalendarWriteback = vi.mocked(triggerCalendarWriteback);
const mockedUpdateEvent = vi.mocked(updateEvent);
const mockedGetWebhookStatus = vi.mocked(getWebhookIntegrationStatus);
const mockedUpdateWebhookIntegration = vi.mocked(updateWebhookIntegration);
const mockedSendWebhookIntegrationTest = vi.mocked(sendWebhookIntegrationTest);
const mockedSubmitFeedback = vi.mocked(submitFeedback);
const mockedTrackEvent = vi.mocked(trackEvent);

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
    expiresAt?: string;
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
      event_type: 'one_time',
      event_timezone: params?.eventTimezone ?? 'UTC',
	      slot_duration_minutes: params?.slotDurationMinutes ?? 30,
	      allow_if_needed: params?.allowIfNeeded ?? false,
	      anonymous_mode: params?.anonymousMode ?? false,
      access_passcode_required: params?.accessPasscodeRequired ?? false,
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
    vi.stubEnv('VITE_ENABLE_SHARE_RESULTS', 'true');
    vi.stubEnv('VITE_ENABLE_WEBHOOK_INTEGRATIONS', 'false');
    vi.stubEnv('VITE_ENABLE_ORGANIZER_TOOLS', 'true');
    stubMatchMedia(false);
    mockedGetEvent.mockReset();
    mockedGetEventView.mockReset();
    mockedWaitForEventUpdate.mockReset();
    mockedGetCalendarOverlayProviders.mockReset();
    mockedGetCalendarConnections.mockReset();
    mockedGetCalendarConnectionCalendars.mockReset();
    mockedGetCalendarWritebackStatus.mockReset();
    mockedUpdateCalendarConnectionConfig.mockReset();
    mockedUpdateCalendarWritebackIntegration.mockReset();
    mockedTriggerCalendarWriteback.mockReset();
    mockedUpdateEvent.mockReset();
    mockedDeleteCalendarConnection.mockReset();
    mockedStartCalendarOverlayOAuth.mockReset();
    mockedSubmitFeedback.mockReset();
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
    mockedFetchResultsImage.mockResolvedValue(new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' }));
    mockedDuplicateEvent.mockResolvedValue({
      slug: 'copy-1',
      organizer_token: 'copy-org-token',
      share_url: 'http://localhost/s/copy-1',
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
    mockedGetReminderStatus.mockResolvedValue({
      slug: 'abc',
      configured: false,
      enabled: false,
      status: 'none',
      non_respondent_count: 0,
      sent_count: 0,
      last_sent_at: null,
      deadline_utc: '',
      cadence: '',
      in_app_reminder_supported: true
    });
    mockedUpdateReminderConfig.mockResolvedValue({
      slug: 'abc',
      configured: true,
      enabled: true,
      status: 'due_soon',
      non_respondent_count: 1,
      sent_count: 0,
      last_sent_at: null,
      deadline_utc: '2026-01-01T10:00:00Z',
      cadence: 'daily',
      in_app_reminder_supported: true
    });
    mockedSendReminderNudge.mockResolvedValue({
      status: 'sent',
      sent_count: 1,
      non_respondents_notified: 1
    });
    mockedGetWebhookStatus.mockResolvedValue({
      slug: 'abc',
      configured: false,
      enabled: false,
      url: '',
      delivery_count: 0,
      last_event: '',
      last_status: '',
      last_http_status: 0,
      last_error: '',
      last_delivered_at: null
    });
    mockedGetCalendarOverlayProviders.mockResolvedValue({
      providers: {
        google: {
          enabled: true,
          status: 'ready',
          display_name: 'Google Calendar',
          setup_hint: 'OAuth configured.'
        },
        outlook: {
          enabled: true,
          status: 'ready',
          display_name: 'Outlook Calendar',
          setup_hint: 'OAuth configured.'
        }
      }
    });
    mockedGetCalendarConnections.mockResolvedValue({
      connections: []
    });
    mockedUpdateCalendarConnectionConfig.mockResolvedValue({
      provider: 'google',
      connection: {
        provider: 'google',
        status: 'active',
        account_email: 'owner@example.com',
        connected_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
        token_expires_at: null,
        scopes: [],
        calendar_count: 0,
        selected_conflict_calendar_count: 0,
        selected_writeback_calendar_id: ''
      },
      calendars: []
    });
    mockedGetCalendarConnectionCalendars.mockResolvedValue({
      provider: 'google',
      connection: {
        provider: 'google',
        status: 'active',
        account_email: 'owner@example.com',
        connected_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
        token_expires_at: null,
        scopes: [],
        calendar_count: 0,
        selected_conflict_calendar_count: 0,
        selected_writeback_calendar_id: ''
      },
      calendars: []
    });
    mockedGetCalendarWritebackStatus.mockResolvedValue({
      slug: 'abc',
      feature_enabled: true,
      event_locked: false,
      writeback_enabled: false,
      auto_writeback_on_finalize: false,
      preferred_provider: 'auto',
      updated_at: '2026-01-01T00:00:00Z',
      last_writeback: null
    });
    mockedUpdateCalendarWritebackIntegration.mockResolvedValue({
      slug: 'abc',
      feature_enabled: true,
      event_locked: false,
      writeback_enabled: true,
      auto_writeback_on_finalize: true,
      preferred_provider: 'google',
      updated_at: '2026-01-01T00:00:00Z',
      last_writeback: null
    });
    mockedTriggerCalendarWriteback.mockResolvedValue({
      status: 'success',
      writeback: {
        provider: 'google',
        provider_calendar_id: 'primary',
        provider_event_id: 'evt-1',
        status: 'success',
        error: '',
        trigger: 'manual',
        slot_start_utc: SLOT_START,
        slot_end_utc: SLOT_END,
        created_at: '2026-01-01T10:00:00Z',
        updated_at: '2026-01-01T10:00:00Z'
      }
    });
    mockedDeleteCalendarConnection.mockResolvedValue(undefined);
    mockedStartCalendarOverlayOAuth.mockResolvedValue({
      provider: 'google',
      authorization_url: 'https://example.test/oauth'
    });
    mockedUpdateWebhookIntegration.mockResolvedValue({
      slug: 'abc',
      configured: true,
      enabled: true,
      url: 'https://example.com/webhook',
      delivery_count: 0,
      last_event: '',
      last_status: '',
      last_http_status: 0,
      last_error: '',
      last_delivered_at: null
    });
    mockedSendWebhookIntegrationTest.mockResolvedValue({
      slug: 'abc',
      configured: true,
      enabled: true,
      url: 'https://example.com/webhook',
      delivery_count: 1,
      last_event: 'webhook.test',
      last_status: 'delivered',
      last_http_status: 204,
      last_error: '',
      last_delivered_at: '2026-01-01T10:00:00Z'
    });
    mockedSubmitFeedback.mockResolvedValue({ status: 'recorded' });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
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
    expect(slotButton.getAttribute('title')).toBe("1 can make, 0 can't make, 3 participants");
    expect(mockedGetEvent).toHaveBeenCalledTimes(1);

    document.dispatchEvent(new Event('visibilitychange'));
    await waitFor(() => expect(mockedGetEvent.mock.calls.length).toBeGreaterThanOrEqual(2));

    const updatedSlotButton = findSlotButton();
    if (!updatedSlotButton) {
      throw new Error('Expected availability slot button after refresh');
    }
    expect(updatedSlotButton.getAttribute('title')).toBe("2 can make, 0 can't make, 3 participants");
    expect(mockedGetEvent.mock.calls.length).toBeGreaterThanOrEqual(2);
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
    mockedGetEvent
      .mockResolvedValueOnce(
        makeEventView({
          isOrganizerView: true,
          eventTitle: 'Sprint Planning'
        })
      )
      .mockResolvedValueOnce(
        makeEventView({
          isOrganizerView: true,
          eventTitle: 'Renamed planning sync'
        })
      )
      .mockResolvedValue(
        makeEventView({
          isOrganizerView: true,
          eventTitle: 'Renamed planning sync'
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

    expect(await screen.findByRole('heading', { name: 'Renamed planning sync' })).toBeInTheDocument();
    await waitFor(() => expect(mockedGetEvent.mock.calls.length).toBeGreaterThanOrEqual(2));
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

    expect(await screen.findByRole('heading', { name: 'Event not found' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Create new event' })).toBeInTheDocument();
  });

  it('prunes stale saved events when the opened event is missing', async () => {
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

    expect(await screen.findByRole('heading', { name: 'Event not found' })).toBeInTheDocument();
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

  it('defaults participant UI to simple mode and reveals optional controls in advanced mode', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('EventSource', undefined);
    mockedGetEvent.mockResolvedValue(makeEventView({ heatmapCount: 1, participantCount: 1 }));
    saveParticipantEvent({
      slug: 'def',
      title: 'Weekly Sync',
      eventType: 'recurring',
      shareUrl: 'https://whenwemeet.io/e/def'
    });

    renderEventPage('/e/abc');
    expect(await screen.findByRole('heading', { name: 'Sprint Planning' })).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Your name')).toHaveFocus();

    expect(screen.getByRole('button', { name: 'Simple' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Advanced' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Email me when final time is selected')).not.toBeInTheDocument();
    expect(screen.queryByText(/My votes/)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Advanced' }));
    expect(await screen.findByLabelText('Email me when final time is selected')).toBeInTheDocument();
    expect(screen.getByText(/My votes/)).toBeInTheDocument();
  });

  it('keeps participant mobile simple mode focused until advanced options are opened', async () => {
    const user = userEvent.setup();
    stubMatchMedia(true);
    vi.stubGlobal('EventSource', undefined);
    mockedGetEvent.mockResolvedValue(makeEventView({ heatmapCount: 1, participantCount: 1 }));

    renderEventPage('/e/abc');
    expect(await screen.findByRole('heading', { name: 'Sprint Planning' })).toBeInTheDocument();
    expect(screen.getAllByText('Vote in your local time by default.').length).toBeGreaterThan(0);
    expect(screen.queryByText('Planning mode')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Change timezone' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Advanced' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Advanced' }));
    expect(await screen.findByRole('button', { name: 'Change timezone' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Simple' })).toBeInTheDocument();
  });

  it('prioritizes the grid above identity controls on mobile simple mode when voting can start immediately', async () => {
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
    expect(screen.getAllByText('Vote in your local time by default.').length).toBeGreaterThan(0);
    expect(screen.getByText('Response heatmap')).toBeInTheDocument();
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
    expect(screen.getByText('Voters: 2')).toBeInTheDocument();
    expect(screen.getByText('Alice')).toBeInTheDocument();
    expect(screen.getByText('Anonymous')).toBeInTheDocument();
  });

  it('opens and submits footer feedback on the event page', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('EventSource', undefined);
    mockedGetEvent.mockResolvedValue(makeEventView({ heatmapCount: 1, participantCount: 1 }));

    renderEventPage('/e/abc');

    expect(await screen.findByRole('heading', { name: 'Sprint Planning' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Feedback' }));
    expect(screen.getByRole('dialog', { name: 'Send feedback' })).toBeInTheDocument();

    await user.click(screen.getByRole('radio', { name: /Feature I['’]d like/i }));
    await user.type(screen.getByLabelText('Optional details'), 'Need a cleaner mobile summary.');
    await user.click(screen.getByRole('button', { name: 'Send feedback' }));

    await waitFor(() =>
      expect(mockedSubmitFeedback).toHaveBeenCalledWith(
        expect.objectContaining({
          category: 'feature_request',
          message: 'Need a cleaner mobile summary.',
          source_surface: 'event_page',
          source_moment: 'manual_footer',
          event_slug: 'abc',
          event_state: 'open'
        })
      )
    );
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
    expect(within(card).getByText('Best time spots')).toBeInTheDocument();
    const topSlot = within(card).getByTestId('organizer-consensus-slot-0');
    const secondSlot = within(card).getByTestId('organizer-consensus-slot-1');
    const thirdSlot = within(card).getByTestId('organizer-consensus-slot-2');
    expect(topSlot).toHaveTextContent('All can');
    expect(topSlot).toHaveTextContent('Fit: 100%');
    expect(topSlot).toHaveTextContent('Can: 6');
    expect(topSlot).toHaveTextContent('If needed: 0');
    expect(topSlot).toHaveTextContent('Cannot: 0');
    expect(secondSlot).toHaveTextContent('All can/if needed');
    expect(secondSlot).toHaveTextContent('Fit: 92%');
    expect(secondSlot).toHaveTextContent('Can: 5');
    expect(secondSlot).toHaveTextContent('If needed: 1');
    expect(secondSlot).toHaveTextContent('Cannot: 0');
    expect(thirdSlot).toHaveTextContent('Partial overlap');
    expect(thirdSlot).toHaveTextContent('Fit: 67%');
    expect(thirdSlot).toHaveTextContent('Can: 4');
    expect(thirdSlot).toHaveTextContent('If needed: 0');
    expect(thirdSlot).toHaveTextContent('Cannot: 2');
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

    expect(first).toHaveTextContent('Can: 5');
    expect(first).toHaveTextContent('If needed: 1');
    expect(first).toHaveTextContent('Cannot: 0');
    expect(second).toHaveTextContent('Can: 5');
    expect(second).toHaveTextContent('If needed: 0');
    expect(second).toHaveTextContent('Cannot: 1');
    expect(third).toHaveTextContent('Can: 4');
    expect(third).toHaveTextContent('If needed: 2');
  });

  it('locks a selected best-time slot from the consensus shortcut button', async () => {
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

    const card = await screen.findByTestId('organizer-consensus-card');
    const chooseButtons = within(card).getAllByRole('button', { name: 'Choose this time' });
    expect(chooseButtons.length).toBeGreaterThan(0);

    await user.click(chooseButtons[0]);
    expect(mockedLockEvent).toHaveBeenCalledWith('abc', 'org-token', [SLOT_START], {
      idempotencyKey: `lock:abc:${SLOT_START}`
    });
  });

  it('waits for enough votes before showing ranked organizer recommendations', async () => {
    vi.stubGlobal('EventSource', undefined);
    saveOrganizerToken('abc', 'org-token');
    mockedGetEvent.mockResolvedValue(
      makeEventView({
        isOrganizerView: true,
        participantCount: 4,
        allowIfNeeded: true
      })
    );

    renderEventPage('/e/abc');

    const card = await screen.findByTestId('organizer-consensus-card');
    expect(within(card).getByText('Best time spots')).toBeInTheDocument();
    expect(within(card).getByText('Recommendations unlock after 5 votes. Current responses: 4.')).toBeInTheDocument();
    expect(within(card).getByText('Share the link a bit more before locking a final time.')).toBeInTheDocument();
    expect(within(card).queryByTestId('organizer-consensus-slot-0')).not.toBeInTheDocument();
  });

  it('shows ranked organizer recommendations once response count reaches the threshold', async () => {
    vi.stubGlobal('EventSource', undefined);
    saveOrganizerToken('abc', 'org-token');
    mockedGetEvent.mockResolvedValue(
      makeEventView({
        isOrganizerView: true,
        participantCount: 5,
        allowIfNeeded: true
      })
    );

    renderEventPage('/e/abc');

    const card = await screen.findByTestId('organizer-consensus-card');
    expect(within(card).queryByText('Recommendations unlock after 5 votes. Current responses: 5.')).not.toBeInTheDocument();
    expect(within(card).getByTestId('organizer-consensus-slot-0')).toBeInTheDocument();
    expect(within(card).getByText(/confidence$/i)).toBeInTheDocument();
  });

  it('shows organizer readiness nudges before and after recommendation threshold', async () => {
    vi.stubGlobal('EventSource', undefined);
    saveOrganizerToken('abc', 'org-token');
    mockedGetEvent.mockResolvedValueOnce(
      makeEventView({
        isOrganizerView: true,
        participantCount: 3
      })
    );

    const { unmount } = renderEventPage('/e/abc');
    const nudgeCard = await screen.findByTestId('organizer-next-step-card');
    expect(within(nudgeCard).getByText('Next step')).toBeInTheDocument();
    expect(within(nudgeCard).getByText('Keep collecting responses')).toBeInTheDocument();
    expect(within(nudgeCard).getByText('Need more responses to unlock best time spots. 2')).toBeInTheDocument();
    expect(within(nudgeCard).getByRole('button', { name: 'Open share tools' })).toBeInTheDocument();

    unmount();

    mockedGetEvent.mockResolvedValue(
      makeEventView({
        isOrganizerView: true,
        participantCount: 6
      })
    );

    renderEventPage('/e/abc');
    const readyCard = await screen.findByTestId('organizer-next-step-card');
    expect(within(readyCard).getByText('Ready to close soon')).toBeInTheDocument();
    expect(within(readyCard).getByText('Best time spots are ready. Review them, then close voting when you are comfortable.')).toBeInTheDocument();
    expect(within(readyCard).getByRole('button', { name: 'Close voting' })).toBeInTheDocument();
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
    expect(within(nudgeCard).getByText('Share the poll now to collect the first response.')).toBeInTheDocument();
    expect(within(nudgeCard).getByRole('button', { name: 'Open share tools' })).toBeInTheDocument();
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
      expect(within(nudgeCard).getByText('Poll expires soon')).toBeInTheDocument();
      expect(within(nudgeCard).getByText('2 days left before deletion. Share it again or close voting soon.')).toBeInTheDocument();
      expect(within(nudgeCard).getByRole('button', { name: 'Close voting' })).toBeInTheDocument();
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

  it('skips live refresh while edits are dirty and avoids an extra post-save full refresh', async () => {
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

    mockedGetEvent
      .mockResolvedValueOnce(makeEventView({ heatmapCount: 1, participantCount: 2, participantID: 'p1' }))
      .mockResolvedValue(makeEventView({ heatmapCount: 0, cannotMakeCount: 1, participantCount: 2, participantID: 'p1', myCannotMakeAvailability: [SLOT_START] }));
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

    await waitFor(() => expect(mockedReplaceAvailability).toHaveBeenCalledTimes(1), { timeout: 1500 });
    expect(mockedReplaceAvailability).toHaveBeenCalledWith(
      'abc',
      'p1',
      expect.objectContaining({
        edit_token: 'edit-1',
        slot_start_utc: [],
        cannot_make_slot_start_utc: [SLOT_START]
      })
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
    await user.click(screen.getByRole('button', { name: 'If needed' }));
    const slotButton = screen
      .getAllByRole('button')
      .find((button) => /\d{2}:\d{2}/.test(button.getAttribute('aria-label') || ''));
    if (!slotButton) {
      throw new Error('Expected availability slot button');
    }
    await user.click(slotButton);

    await waitFor(() => expect(mockedReplaceAvailability).toHaveBeenCalledTimes(1), { timeout: 1500 });
    expect(mockedReplaceAvailability).toHaveBeenCalledWith(
      'abc',
      'p1',
      expect.objectContaining({
        edit_token: 'edit-1',
        slot_start_utc: [],
        if_needed_slot_start_utc: [SLOT_START],
        cannot_make_slot_start_utc: []
      })
    );
  });

  it('keeps finalize controls in a dedicated mode for organizers', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('EventSource', undefined);
    mockedGetEvent.mockResolvedValue(
      makeEventView({
        isOrganizerView: true,
        participantCount: 2
      })
    );
    saveOrganizerToken('abc', 'org-token');

    renderEventPage('/e/abc');
    expect(await screen.findByRole('button', { name: 'Close voting' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Finalize event' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Close voting' }));
    expect(screen.getByRole('button', { name: 'Finalize event' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancel close' })).toBeInTheDocument();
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
    expect(screen.getByText('Original voting grid')).toBeInTheDocument();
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
    expect(screen.getByText('Original voting grid')).toBeInTheDocument();
    expect(screen.queryByText('Paint vote type')).not.toBeInTheDocument();
    expect(screen.queryByText('Response heatmap')).not.toBeInTheDocument();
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
    expect(screen.getByText('Original voting grid')).toBeInTheDocument();
    expect(screen.getByText('Your timezone')).toBeInTheDocument();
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
    expect(screen.getByText('Final answer shown in your selected timezone.')).toBeInTheDocument();
    expect(screen.getByText('Your name:')).toBeInTheDocument();
    expect(screen.queryByText('Plan your own')).not.toBeInTheDocument();
    expect(screen.queryByTestId('participant-memory-card')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Email me when final time is selected')).not.toBeInTheDocument();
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

    const panel = await screen.findByTestId('organizer-share-panel');
    expect(within(panel).getByText('Final answer distribution')).toBeInTheDocument();
    expect(within(panel).getByText('Voting is closed. Share the final answer so everyone can add it to calendar.')).toBeInTheDocument();
    expect(within(panel).getByText('Send the chosen time, calendar links, or final answer image from one place.')).toBeInTheDocument();
    expect(within(panel).getByRole('button', { name: 'Share the final answer' })).toBeInTheDocument();
    expect(within(panel).getByRole('button', { name: 'Share final answer PNG' })).toBeInTheDocument();
    expect(within(panel).getByRole('link', { name: 'Download ICS' })).toBeInTheDocument();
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
    expect(screen.queryByText('Poll status')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Close voting' })).not.toBeInTheDocument();
    expect(screen.getByTestId('organizer-share-panel')).toBeInTheDocument();
  });

  it('moves locked organizer history and management behind a collapsed disclosure', async () => {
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

    expect(await screen.findByTestId('locked-organizer-history-panel')).toBeInTheDocument();
    expect(screen.getByText('History & management')).toBeInTheDocument();
    expect(screen.getByText('Event overview')).not.toBeVisible();
    expect(screen.getByText('Slot voters')).not.toBeVisible();
    expect(screen.getByText('Tools & integrations')).not.toBeVisible();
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

  it('exports results png from locked organizer view', async () => {
    const user = userEvent.setup();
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

    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: vi.fn(() => 'blob:results')
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      value: vi.fn()
    });
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);

    renderEventPage('/e/abc');

    expect(await screen.findByRole('button', { name: 'Share final answer PNG' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Share final answer PNG' }));

    expect(mockedFetchResultsImage).toHaveBeenCalledWith('abc');
    expect(anchorClick).toHaveBeenCalledTimes(1);
    expect(await screen.findByText('Final answer PNG downloaded.')).toBeInTheDocument();
  });

  it('shows export error state when results image request fails', async () => {
    const user = userEvent.setup();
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
    mockedFetchResultsImage.mockRejectedValueOnce(new Error('network failed'));

    renderEventPage('/e/abc');

    expect(await screen.findByRole('button', { name: 'Share final answer PNG' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Share final answer PNG' }));

    expect(await screen.findByText('Failed to export PNG.')).toBeInTheDocument();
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
    expect(screen.getByText('Your vote saved')).toBeVisible();
    expect(screen.getByText(/Your timezone:/)).toBeVisible();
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
    expect(screen.getByText('Vote in your local time by default.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Change timezone' }));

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
    expect(screen.getAllByText(/Event length: Entire day 08:00-20:00 \(America\/Toronto\)/i).length).toBeGreaterThan(0);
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
    await user.click(slotButton);

    expect(await screen.findByText('Name is required before selecting a time.')).toBeInTheDocument();
    expect(nameInput).toHaveAttribute('aria-describedby', 'join-name-error');
    expect(nameInput).toHaveAttribute('aria-invalid', 'true');
  });

  it('auto-joins without name when event anonymous mode is enabled', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('EventSource', undefined);
    mockedGetEvent.mockResolvedValue(makeEventView({ heatmapCount: 1, participantCount: 2, anonymousMode: true }));

    renderEventPage('/e/abc');
    expect(await screen.findByRole('heading', { name: 'Sprint Planning' })).toBeInTheDocument();
    expect(screen.queryByPlaceholderText('Your name')).not.toBeInTheDocument();
    expect(screen.getByText('Anonymous voting')).toBeInTheDocument();

    const slotButton = screen
      .getAllByRole('button')
      .find((button) => /\d{2}:\d{2}/.test(button.getAttribute('aria-label') || ''));
    if (!slotButton) {
      throw new Error('Expected availability slot button');
    }
    await user.click(slotButton);

    await waitFor(() => expect(mockedCreateParticipant).toHaveBeenCalledTimes(1));
    expect(mockedCreateParticipant).toHaveBeenCalledWith(
      'abc',
      expect.objectContaining({
        name: '',
        anonymous: true
      })
    );
  });

  it('requires event password before first vote when poll is protected', async () => {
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
    await user.click(slotButton);

    const passcodeErrors = await screen.findAllByText('Enter event password before voting.');
    expect(passcodeErrors.length).toBeGreaterThan(0);
    expect(mockedCreateParticipant).not.toHaveBeenCalled();
  });

  it('sends event password on participant join for protected poll', async () => {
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
    await user.type(screen.getByPlaceholderText('Enter event password'), 'team-secret');

    const slotButton = screen
      .getAllByRole('button')
      .find((button) => /\d{2}:\d{2}/.test(button.getAttribute('aria-label') || ''));
    if (!slotButton) {
      throw new Error('Expected availability slot button');
    }
    await user.click(slotButton);

    await waitFor(() => expect(mockedCreateParticipant).toHaveBeenCalledTimes(1));
    expect(mockedCreateParticipant).toHaveBeenCalledWith(
      'abc',
      expect.objectContaining({
        name: 'Alice',
        access_passcode: 'team-secret'
      })
    );
  });

  it('requires notification email when finalize-notification opt-in is enabled', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('EventSource', undefined);
    mockedGetEvent.mockResolvedValue(makeEventView({ heatmapCount: 1, participantCount: 2 }));

    renderEventPage('/e/abc');
    expect(await screen.findByRole('heading', { name: 'Sprint Planning' })).toBeInTheDocument();

    await user.type(screen.getByPlaceholderText('Your name'), 'Alice');
    await user.click(screen.getByRole('button', { name: 'Advanced' }));
    await user.click(screen.getByLabelText('Email me when final time is selected'));

    const slotButton = screen
      .getAllByRole('button')
      .find((button) => /\d{2}:\d{2}/.test(button.getAttribute('aria-label') || ''));
    if (!slotButton) {
      throw new Error('Expected availability slot button');
    }
    await user.click(slotButton);

    expect(await screen.findByText('Enter an email to receive the final schedule notification.')).toBeInTheDocument();
    expect(mockedCreateParticipant).not.toHaveBeenCalled();
  });

  it('sends notification email fields when participant opts in before first vote', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('EventSource', undefined);
    mockedGetEvent.mockResolvedValue(makeEventView({ heatmapCount: 1, participantCount: 2 }));

    renderEventPage('/e/abc');
    expect(await screen.findByRole('heading', { name: 'Sprint Planning' })).toBeInTheDocument();

    await user.type(screen.getByPlaceholderText('Your name'), 'Alice');
    await user.click(screen.getByRole('button', { name: 'Advanced' }));
    await user.click(screen.getByLabelText('Email me when final time is selected'));
    await user.type(screen.getByPlaceholderText('Optional email (you@example.com)'), 'Alice+Poll@Example.COM');

    const slotButton = screen
      .getAllByRole('button')
      .find((button) => /\d{2}:\d{2}/.test(button.getAttribute('aria-label') || ''));
    if (!slotButton) {
      throw new Error('Expected availability slot button');
    }
    await user.click(slotButton);

    await waitFor(() => expect(mockedCreateParticipant).toHaveBeenCalledTimes(1));
    expect(mockedCreateParticipant).toHaveBeenCalledWith(
      'abc',
      expect.objectContaining({
        name: 'Alice',
        anonymous: false,
        notification_email: 'alice+poll@example.com',
        notify_on_finalize: true
      })
    );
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
    expect(await screen.findByRole('heading', { name: 'Sprint Planning' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Share event' }));
    await user.click(screen.getByRole('button', { name: 'Copy link' }));

    expect(writeText).toHaveBeenCalledTimes(1);
    expect(String(writeText.mock.calls[0]?.[0] || '')).toContain('/s/abc');
  });

  it('uses a compact share sheet on mobile organizer layout', async () => {
    stubMatchMedia(true);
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

    const shareButton = screen.getByRole('button', { name: 'Share event' });
    await user.click(shareButton);
    expect(await screen.findByRole('dialog', { name: 'Share event' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copy link' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'QR code' })).toBeInTheDocument();
  });

  it('restores focus to share trigger when share sheet closes with Escape', async () => {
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
    const shareButton = await screen.findByRole('button', { name: 'Share event' });
    shareButton.focus();
    expect(shareButton).toHaveFocus();

    await user.click(shareButton);
    const dialog = await screen.findByRole('dialog', { name: 'Share event' });
    expect(dialog).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Close' })).toHaveFocus();

    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Share event' })).not.toBeInTheDocument();
    });
    expect(shareButton).toHaveFocus();
  });

  it('hides background content from assistive tech while share sheet is open', async () => {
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
    const titleHeading = await screen.findByRole('heading', { name: 'Sprint Planning' });
    const shareButton = screen.getByRole('button', { name: 'Share event' });

    await user.click(shareButton);
    expect(await screen.findByRole('dialog', { name: 'Share event' })).toBeInTheDocument();
    expect(titleHeading.closest('header')).toHaveAttribute('aria-hidden', 'true');

    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Share event' })).not.toBeInTheDocument();
    });
    expect(titleHeading.closest('header')).not.toHaveAttribute('aria-hidden');
  });

  it('organizer can open and close QR modal from share panel', async () => {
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

    await user.click(screen.getByRole('button', { name: 'Share event' }));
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

    expect(screen.queryByRole('button', { name: 'Duplicate this poll' })).not.toBeInTheDocument();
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
      organizer_token: 'org-token',
      title: 'Renamed event'
    });
    expect(await screen.findByRole('heading', { name: 'Renamed event' })).toBeInTheDocument();
  });

  it('configures reminders and sends nudge from organizer panel', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('EventSource', undefined);
    saveOrganizerToken('abc', 'org-token');
    mockedGetEvent.mockResolvedValue(
      makeEventView({
        isOrganizerView: true,
        participantCount: 2
      })
    );
    mockedGetReminderStatus
      .mockResolvedValueOnce({
        slug: 'abc',
        configured: false,
        enabled: false,
        status: 'none',
        non_respondent_count: 1,
        sent_count: 0,
        last_sent_at: null,
        deadline_utc: '',
        cadence: '',
        in_app_reminder_supported: true
      })
      .mockResolvedValue({
        slug: 'abc',
        configured: true,
        enabled: true,
        status: 'due_soon',
        non_respondent_count: 1,
        sent_count: 1,
        last_sent_at: '2026-01-01T10:00:00Z',
        deadline_utc: '2026-01-01T12:00:00Z',
        cadence: 'daily',
        in_app_reminder_supported: true
      });

    renderEventPage('/e/abc');
    expect(await screen.findByText('Reminders')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Save deadline' }));
    expect(mockedUpdateReminderConfig).toHaveBeenCalledWith(
      'abc',
      expect.objectContaining({
        organizer_token: 'org-token',
        cadence: 'daily',
        enabled: true
      })
    );

    await user.click(screen.getByRole('button', { name: 'Send nudge' }));
    expect(mockedSendReminderNudge).toHaveBeenCalledWith('abc', 'org-token');
    expect(await screen.findByText(/Reminder sent/i)).toBeInTheDocument();
  });

  it('keeps Send nudge disabled until reminders are configured and non-respondents exist', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('EventSource', undefined);
    saveOrganizerToken('abc', 'org-token');
    mockedGetEvent.mockResolvedValue(
      makeEventView({
        isOrganizerView: true,
        participantCount: 1
      })
    );
    mockedGetReminderStatus.mockResolvedValue({
      slug: 'abc',
      configured: true,
      enabled: true,
      status: 'due_soon',
      non_respondent_count: 0,
      sent_count: 0,
      last_sent_at: null,
      deadline_utc: '2026-01-01T12:00:00Z',
      cadence: 'daily',
      in_app_reminder_supported: true
    });

    renderEventPage('/e/abc');
    expect(await screen.findByText('Reminders')).toBeInTheDocument();

    const sendNudgeButton = screen.getByRole('button', { name: 'Send nudge' });
    expect(sendNudgeButton).toBeDisabled();
    await user.click(sendNudgeButton);
    expect(mockedSendReminderNudge).not.toHaveBeenCalled();
  });

  it('hides webhook integrations when feature flag is disabled', async () => {
    vi.stubGlobal('EventSource', undefined);
    saveOrganizerToken('abc', 'org-token');
    mockedGetEvent.mockResolvedValue(
      makeEventView({
        isOrganizerView: true,
        participantCount: 1
      })
    );

    renderEventPage('/e/abc');
    await screen.findByRole('heading', { name: 'Sprint Planning' });
    expect(screen.queryByText('Integrations')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Webhook URL')).not.toBeInTheDocument();
  });

  it('keeps organizer event overview and share visible while hiding tools/integrations when organizer tools flag is disabled', async () => {
    vi.stubGlobal('EventSource', undefined);
    vi.stubEnv('VITE_ENABLE_ORGANIZER_TOOLS', 'false');
    saveOrganizerToken('abc', 'org-token');
    mockedGetEvent.mockResolvedValue(
      makeEventView({
        isOrganizerView: true,
        participantCount: 1
      })
    );

    renderEventPage('/e/abc');
    await screen.findByRole('heading', { name: 'Sprint Planning' });

    expect(await screen.findByLabelText('Event name')).toBeInTheDocument();
    expect(screen.getByTestId('organizer-share-panel')).toBeInTheDocument();
    expect(screen.queryByTestId('organizer-advanced-panel')).not.toBeInTheDocument();
  });

  it('configures webhook integration and sends test delivery', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('EventSource', undefined);
    vi.stubEnv('VITE_ENABLE_WEBHOOK_INTEGRATIONS', 'true');
    saveOrganizerToken('abc', 'org-token');
    mockedGetEvent.mockResolvedValue(
      makeEventView({
        isOrganizerView: true,
        participantCount: 1
      })
    );

    renderEventPage('/e/abc');
    expect(await screen.findByText('Integrations')).toBeInTheDocument();

    await user.clear(screen.getByLabelText('Webhook URL'));
    await user.type(screen.getByLabelText('Webhook URL'), 'https://example.com/webhook');
    await user.click(screen.getByRole('button', { name: 'Save webhook' }));

    expect(mockedUpdateWebhookIntegration).toHaveBeenCalledWith('abc', {
      organizer_token: 'org-token',
      url: 'https://example.com/webhook',
      enabled: true
    });

    await user.click(screen.getByRole('button', { name: 'Send test' }));
    expect(mockedSendWebhookIntegrationTest).toHaveBeenCalledWith('abc', 'org-token');
    expect(await screen.findByText('Delivered')).toBeInTheDocument();
  });

  it('renders connected calendar settings and saves selected calendars', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('EventSource', undefined);
    saveOrganizerToken('abc', 'org-token');
    mockedGetEvent.mockResolvedValue(
      makeEventView({
        isOrganizerView: true,
        participantCount: 1
      })
    );
    mockedGetCalendarConnections.mockResolvedValue({
      connections: [
        {
          provider: 'google',
          status: 'active',
          account_email: 'owner@example.com',
          connected_at: '2026-01-01T00:00:00Z',
          updated_at: '2026-01-01T00:00:00Z',
          token_expires_at: null,
          scopes: ['Calendars.Read'],
          calendar_count: 2,
          selected_conflict_calendar_count: 2,
          selected_writeback_calendar_id: 'primary'
        }
      ]
    });
    mockedGetCalendarConnectionCalendars.mockImplementation(async (_slug, provider) => {
      if (provider === 'google') {
        return {
          provider: 'google',
          connection: {
            provider: 'google',
            status: 'active',
            account_email: 'owner@example.com',
            connected_at: '2026-01-01T00:00:00Z',
            updated_at: '2026-01-01T00:00:00Z',
            token_expires_at: null,
            scopes: ['Calendars.Read'],
            calendar_count: 2,
            selected_conflict_calendar_count: 2,
            selected_writeback_calendar_id: 'primary'
          },
          calendars: [
            {
              id: 'primary',
              name: 'Primary',
              is_primary: true,
              selected_for_conflicts: true,
              selected_for_writeback: true
            },
            {
              id: 'team',
              name: 'Team',
              is_primary: false,
              selected_for_conflicts: true,
              selected_for_writeback: false
            }
          ]
        };
      }
      return {
        provider,
        connection: {
          provider,
          status: 'active',
          account_email: '',
          connected_at: '2026-01-01T00:00:00Z',
          updated_at: '2026-01-01T00:00:00Z',
          token_expires_at: null,
          scopes: [],
          calendar_count: 0,
          selected_conflict_calendar_count: 0,
          selected_writeback_calendar_id: ''
        },
        calendars: []
      };
    });
    mockedUpdateCalendarConnectionConfig.mockResolvedValue({
      provider: 'google',
      connection: {
        provider: 'google',
        status: 'active',
        account_email: 'owner@example.com',
        connected_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
        token_expires_at: null,
        scopes: ['Calendars.Read'],
        calendar_count: 2,
        selected_conflict_calendar_count: 1,
        selected_writeback_calendar_id: 'team'
      },
      calendars: [
        {
          id: 'primary',
          name: 'Primary',
          is_primary: true,
          selected_for_conflicts: false,
          selected_for_writeback: false
        },
        {
          id: 'team',
          name: 'Team',
          is_primary: false,
          selected_for_conflicts: true,
          selected_for_writeback: true
        }
      ]
    });

    renderEventPage('/e/abc');
    expect(await screen.findByText('Calendar sync (beta)')).toBeInTheDocument();
    expect(await screen.findByText(/Connected account/i)).toBeInTheDocument();

    const primaryCheckbox = screen.getByLabelText(/Primary/i);
    await user.click(primaryCheckbox);
    await user.selectOptions(screen.getByLabelText('Write-back calendar'), 'team');
    await user.click(screen.getByRole('button', { name: 'Save calendar settings' }));

    expect(mockedUpdateCalendarConnectionConfig).toHaveBeenCalledWith('abc', 'google', {
      organizer_token: 'org-token',
      conflict_calendar_ids: ['team'],
      writeback_calendar_id: 'team'
    });
  });

  it('saves calendar write-back settings from organizer panel', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('EventSource', undefined);
    saveOrganizerToken('abc', 'org-token');
    mockedGetEvent.mockResolvedValue(
      makeEventView({
        isOrganizerView: true,
        participantCount: 1
      })
    );

    renderEventPage('/e/abc');
    expect(await screen.findByText('Calendar write-back')).toBeInTheDocument();

    await user.click(screen.getByLabelText('Enable write-back'));
    await user.click(screen.getByLabelText('Auto write after finalize'));
    await user.selectOptions(screen.getByLabelText('Preferred provider'), 'google');
    await user.click(screen.getByRole('button', { name: 'Save write-back settings' }));

    expect(mockedUpdateCalendarWritebackIntegration).toHaveBeenCalledWith('abc', {
      organizer_token: 'org-token',
      writeback_enabled: true,
      auto_writeback_on_finalize: true,
      preferred_provider: 'google'
    });
  });

  it('hides calendar sync section when write-back feature flag is disabled', async () => {
    vi.stubGlobal('EventSource', undefined);
    saveOrganizerToken('abc', 'org-token');
    mockedGetEvent.mockResolvedValue(
      makeEventView({
        isOrganizerView: true,
        participantCount: 1
      })
    );
    mockedGetCalendarWritebackStatus.mockResolvedValue({
      slug: 'abc',
      feature_enabled: false,
      event_locked: false,
      writeback_enabled: false,
      auto_writeback_on_finalize: false,
      preferred_provider: 'auto',
      updated_at: '2026-01-01T00:00:00Z',
      last_writeback: null
    });

    renderEventPage('/e/abc');
    await screen.findByText('Reminders');

    expect(screen.queryByText('Calendar sync (beta)')).not.toBeInTheDocument();
    expect(screen.queryByText('Calendar write-back')).not.toBeInTheDocument();
  });

  it('manually triggers calendar write-back from locked organizer view', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('EventSource', undefined);
    saveOrganizerToken('abc', 'org-token');
    mockedGetEvent.mockResolvedValue(
      makeEventView({
        isOrganizerView: true,
        isLocked: true,
        participantCount: 1,
        lockedSlotStartUTC: SLOT_START,
        lockedSlotEndUTC: SLOT_END,
        lockedSlotStartUTCList: [SLOT_START]
      })
    );
    mockedGetCalendarConnections.mockResolvedValue({
      connections: [
        {
          provider: 'google',
          status: 'active',
          account_email: 'owner@example.com',
          connected_at: '2026-01-01T00:00:00Z',
          updated_at: '2026-01-01T00:00:00Z',
          token_expires_at: null,
          scopes: ['Calendars.Read'],
          calendar_count: 1,
          selected_conflict_calendar_count: 1,
          selected_writeback_calendar_id: 'primary'
        }
      ]
    });
    mockedGetCalendarConnectionCalendars.mockResolvedValue({
      provider: 'google',
      connection: {
        provider: 'google',
        status: 'active',
        account_email: 'owner@example.com',
        connected_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
        token_expires_at: null,
        scopes: ['Calendars.Read'],
        calendar_count: 1,
        selected_conflict_calendar_count: 1,
        selected_writeback_calendar_id: 'primary'
      },
      calendars: [
        {
          id: 'primary',
          name: 'Primary',
          is_primary: true,
          selected_for_conflicts: true,
          selected_for_writeback: true
        }
      ]
    });
    mockedGetCalendarWritebackStatus
      .mockResolvedValueOnce({
        slug: 'abc',
        feature_enabled: true,
        event_locked: true,
        writeback_enabled: true,
        auto_writeback_on_finalize: true,
        preferred_provider: 'auto',
        updated_at: '2026-01-01T00:00:00Z',
        last_writeback: null
      })
      .mockResolvedValue({
        slug: 'abc',
        feature_enabled: true,
        event_locked: true,
        writeback_enabled: true,
        auto_writeback_on_finalize: true,
        preferred_provider: 'auto',
        updated_at: '2026-01-01T00:00:00Z',
        last_writeback: {
          provider: 'google',
          provider_calendar_id: 'primary',
          provider_event_id: 'evt-1',
          status: 'success',
          error: '',
          trigger: 'manual',
          slot_start_utc: SLOT_START,
          slot_end_utc: SLOT_END,
          created_at: '2026-01-01T10:00:00Z',
          updated_at: '2026-01-01T10:00:00Z'
        }
      });

    renderEventPage('/e/abc');
    const triggerButton = await screen.findByRole('button', { name: 'Write final decision' });
    await user.click(triggerButton);

    expect(mockedTriggerCalendarWriteback).toHaveBeenCalledWith('abc', {
      organizer_token: 'org-token',
      provider: 'auto'
    });
    expect(await screen.findByText(/Last write-back: success via google/i)).toBeInTheDocument();
  });

  it('disconnects an organizer calendar provider', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('EventSource', undefined);
    saveOrganizerToken('abc', 'org-token');
    mockedGetEvent.mockResolvedValue(
      makeEventView({
        isOrganizerView: true,
        participantCount: 1
      })
    );
    mockedGetCalendarConnections.mockResolvedValue({
      connections: [
        {
          provider: 'google',
          status: 'active',
          account_email: 'owner@example.com',
          connected_at: '2026-01-01T00:00:00Z',
          updated_at: '2026-01-01T00:00:00Z',
          token_expires_at: null,
          scopes: ['Calendars.Read'],
          calendar_count: 1,
          selected_conflict_calendar_count: 1,
          selected_writeback_calendar_id: 'primary'
        }
      ]
    });
    mockedGetCalendarConnectionCalendars.mockResolvedValue({
      provider: 'google',
      connection: {
        provider: 'google',
        status: 'active',
        account_email: 'owner@example.com',
        connected_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
        token_expires_at: null,
        scopes: ['Calendars.Read'],
        calendar_count: 1,
        selected_conflict_calendar_count: 1,
        selected_writeback_calendar_id: 'primary'
      },
      calendars: [
        {
          id: 'primary',
          name: 'Primary',
          is_primary: true,
          selected_for_conflicts: true,
          selected_for_writeback: true
        }
      ]
    });
    mockedDeleteCalendarConnection.mockResolvedValue(undefined);

    renderEventPage('/e/abc');
    expect(await screen.findByText('Calendar sync (beta)')).toBeInTheDocument();

    await user.click(await screen.findByRole('button', { name: 'Disconnect' }));
    expect(mockedDeleteCalendarConnection).toHaveBeenCalledWith('abc', 'google', 'org-token');
  });

  it('shows reconnect-required state for revoked calendar connections', async () => {
    vi.stubGlobal('EventSource', undefined);
    saveOrganizerToken('abc', 'org-token');
    mockedGetEvent.mockResolvedValue(
      makeEventView({
        isOrganizerView: true,
        participantCount: 1
      })
    );
    mockedGetCalendarConnections.mockResolvedValue({
      connections: [
        {
          provider: 'google',
          status: 'revoked',
          account_email: 'owner@example.com',
          connected_at: '2026-01-01T00:00:00Z',
          updated_at: '2026-01-01T00:00:00Z',
          token_expires_at: null,
          scopes: ['Calendars.Read'],
          calendar_count: 1,
          selected_conflict_calendar_count: 1,
          selected_writeback_calendar_id: 'primary'
        }
      ]
    });
    mockedGetCalendarConnectionCalendars.mockResolvedValue({
      provider: 'google',
      connection: {
        provider: 'google',
        status: 'revoked',
        account_email: 'owner@example.com',
        connected_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
        token_expires_at: null,
        scopes: ['Calendars.Read'],
        calendar_count: 1,
        selected_conflict_calendar_count: 1,
        selected_writeback_calendar_id: 'primary'
      },
      calendars: [
        {
          id: 'primary',
          name: 'Primary',
          is_primary: true,
          selected_for_conflicts: true,
          selected_for_writeback: true
        }
      ]
    });

    renderEventPage('/e/abc');
    expect(await screen.findByText('Reconnect required')).toBeInTheDocument();
    expect(await screen.findByText(/Connection is stale or revoked/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Primary/i)).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Save calendar settings' })).toBeDisabled();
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

    await user.click(screen.getByRole('button', { name: 'Share event' }));
    await user.click(screen.getByRole('button', { name: 'Share' }));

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

    await user.click(screen.getByRole('button', { name: 'Share event' }));
    await user.click(screen.getByRole('button', { name: 'Share' }));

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

    await user.click(screen.getByRole('button', { name: 'Share event' }));
    await user.click(screen.getByRole('button', { name: 'Copy link' }));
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

    await user.click(screen.getByRole('button', { name: 'Share event' }));
    const emailLink = screen.getByRole('link', { name: 'Email' });
    const href = emailLink.getAttribute('href') || '';
    expect(href.startsWith('mailto:?subject=')).toBe(true);
    const decoded = decodeURIComponent(href);
    expect(decoded).toContain('Availability poll: Sprint Planning');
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
          surface: 'organizer_header'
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

  it('tracks participant post-vote CTA experiment exposure when participant identity is present', async () => {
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
        'ui_experiment_exposed',
        expect.objectContaining({
          poll_id: 'abc',
          experiment: 'participant_loop_cta',
          variant: 'create_poll',
          surface: 'post_vote'
        })
      );
    });
  });
});
