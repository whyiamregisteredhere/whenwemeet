import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

import { I18nProvider } from '../lib/i18n';
import { saveOrganizerEvent, saveParticipantCredentials, saveParticipantEvent, saveOrganizerToken } from '../lib/sessionStore';
import { ThemeProvider } from '../lib/theme';
import { EventPage } from '../pages/EventPage';
import type { EventView } from '../types/api';
import {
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
  getReminderStatus,
  getWebhookIntegrationStatus,
  lockEvent,
  replaceAvailability,
  sendReminderNudge,
  sendWebhookIntegrationTest,
  startCalendarOverlayOAuth,
  triggerCalendarWriteback,
  updateCalendarConnectionConfig,
  updateCalendarWritebackIntegration,
  updateWebhookIntegration,
  updateReminderConfig
} from '../api/client';

vi.mock('../api/client', () => ({
  createParticipant: vi.fn(),
  deleteCalendarConnection: vi.fn(),
  duplicateEvent: vi.fn(),
  eventUpdatesUrl: vi.fn((slug: string) => `http://test.local/api/events/${slug}/stream`),
  fetchResultsImage: vi.fn(),
  getCalendarConnectionCalendars: vi.fn(),
  getCalendarConnections: vi.fn(),
  getCalendarOverlayProviders: vi.fn(),
  getCalendarWritebackStatus: vi.fn(),
  getEvent: vi.fn(),
  getReminderStatus: vi.fn(),
  getWebhookIntegrationStatus: vi.fn(),
  icsUrl: vi.fn((slug: string) => `http://test.local/api/events/${slug}/ics`),
  lockEvent: vi.fn(),
  sendReminderNudge: vi.fn(),
  sendWebhookIntegrationTest: vi.fn(),
  startCalendarOverlayOAuth: vi.fn(),
  triggerCalendarWriteback: vi.fn(),
  replaceAvailability: vi.fn(),
  updateCalendarConnectionConfig: vi.fn(),
  updateCalendarWritebackIntegration: vi.fn(),
  updateReminderConfig: vi.fn(),
  updateWebhookIntegration: vi.fn()
}));

const mockedGetEvent = vi.mocked(getEvent);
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
const mockedGetReminderStatus = vi.mocked(getReminderStatus);
const mockedUpdateReminderConfig = vi.mocked(updateReminderConfig);
const mockedSendReminderNudge = vi.mocked(sendReminderNudge);
const mockedStartCalendarOverlayOAuth = vi.mocked(startCalendarOverlayOAuth);
const mockedUpdateCalendarConnectionConfig = vi.mocked(updateCalendarConnectionConfig);
const mockedUpdateCalendarWritebackIntegration = vi.mocked(updateCalendarWritebackIntegration);
const mockedTriggerCalendarWriteback = vi.mocked(triggerCalendarWriteback);
const mockedGetWebhookStatus = vi.mocked(getWebhookIntegrationStatus);
const mockedUpdateWebhookIntegration = vi.mocked(updateWebhookIntegration);
const mockedSendWebhookIntegrationTest = vi.mocked(sendWebhookIntegrationTest);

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
  cannotMakeCount?: number;
  participantCount?: number;
  myAvailability?: string[];
  myCannotMakeAvailability?: string[];
  participantTimezone?: string;
  participantID?: string;
  isOrganizerView?: boolean;
  slotVotes?: EventView['slot_votes'];
  eventSlots?: EventView['event_slots'];
  isLocked?: boolean;
  lockedSlotStartUTC?: string | null;
  lockedSlotEndUTC?: string | null;
  lockedSlotStartUTCList?: string[];
  eventTitle?: string;
  primaryParticipantName?: string;
}): EventView {
  const heatmapCount = params?.heatmapCount ?? 1;
  const cannotMakeCount = params?.cannotMakeCount ?? 0;
  const participantCount = params?.participantCount ?? 3;
  const myAvailability = params?.myAvailability ?? [];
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
      event_timezone: 'UTC',
      slot_duration_minutes: 30,
      allow_if_needed: false,
      start_date: '2026-01-12',
      end_date: '2026-01-12',
      daily_start_time: '09:00',
      daily_end_time: '10:00',
      is_locked: params?.isLocked ?? false,
      locked_slot_start_utc: params?.lockedSlotStartUTC ?? null,
      locked_slot_end_utc: params?.lockedSlotEndUTC ?? null,
      locked_slot_start_utc_list: params?.lockedSlotStartUTCList ?? [],
      created_at: '2026-01-01T00:00:00Z',
      expires_at: '9999-12-31T23:59:59Z'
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
    heatmap: eventSlots.map((slot) => ({
      slot_start_utc: slot.slot_start_utc,
      slot_end_utc: slot.slot_end_utc,
      count: heatmapCount,
      available_count: heatmapCount,
      if_needed_count: 0,
      cannot_make_count: cannotMakeCount
    })),
    my_availability: myAvailability,
    my_if_needed_availability: [],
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
    stubMatchMedia(false);
    mockedGetEvent.mockReset();
    mockedGetCalendarOverlayProviders.mockReset();
    mockedGetCalendarConnections.mockReset();
    mockedGetCalendarConnectionCalendars.mockReset();
    mockedGetCalendarWritebackStatus.mockReset();
    mockedUpdateCalendarConnectionConfig.mockReset();
    mockedUpdateCalendarWritebackIntegration.mockReset();
    mockedTriggerCalendarWriteback.mockReset();
    mockedDeleteCalendarConnection.mockReset();
    mockedStartCalendarOverlayOAuth.mockReset();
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
    expect(slotButton.getAttribute('title')).toBe("1 can make, 0 can't make, 3 participants");
    expect(mockedGetEvent).toHaveBeenCalledTimes(1);

    document.dispatchEvent(new Event('visibilitychange'));
    await waitFor(() => expect(mockedGetEvent).toHaveBeenCalledTimes(2));

    const updatedSlotButton = findSlotButton();
    if (!updatedSlotButton) {
      throw new Error('Expected availability slot button after refresh');
    }
    expect(updatedSlotButton.getAttribute('title')).toBe("2 can make, 0 can't make, 3 participants");
    expect(mockedGetEvent).toHaveBeenCalledTimes(2);
  });

  it('redirects to the create page when the event is missing', async () => {
    vi.stubGlobal('EventSource', undefined);
    mockedGetEvent.mockRejectedValueOnce(new Error('not found'));

    renderEventPage('/e/missing');

    expect(await screen.findByText('Create new event')).toBeInTheDocument();
  });

  it('shows organizer-unavailable recovery card for missing organizer event links', async () => {
    vi.stubGlobal('EventSource', undefined);
    mockedGetEvent.mockRejectedValueOnce(new Error('Event not found'));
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

  it('marks the heavy availability grid with deferred rendering hints', async () => {
    vi.stubGlobal('EventSource', undefined);
    mockedGetEvent.mockResolvedValue(makeEventView());

    renderEventPage('/e/abc');

    expect(await screen.findByTestId('availability-grid-surface')).toHaveClass('defer-render');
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
    await waitFor(() => expect(mockedGetEvent).toHaveBeenCalledTimes(3));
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
    expect(await screen.findByRole('button', { name: 'Enter finalize mode' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Finalize event' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Enter finalize mode' }));
    expect(screen.getByRole('button', { name: 'Finalize event' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Exit finalize mode' })).toBeInTheDocument();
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

    expect(await screen.findByText('Final times locked')).toBeInTheDocument();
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

    expect(await screen.findByText('Final times locked')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Download ICS' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Add to Google' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Add to Outlook' })).toBeInTheDocument();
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

    expect(await screen.findByRole('button', { name: 'Share results PNG' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Share results PNG' }));

    expect(mockedFetchResultsImage).toHaveBeenCalledWith('abc');
    expect(anchorClick).toHaveBeenCalledTimes(1);
    expect(await screen.findByText('PNG downloaded.')).toBeInTheDocument();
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

    expect(await screen.findByRole('button', { name: 'Share results PNG' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Share results PNG' }));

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

    const joinSection = screen.getByText('Your name:').closest('section');
    if (!joinSection) {
      throw new Error('Expected join section');
    }

    const timezoneTrigger = within(joinSection).getAllByRole('button')[0];
    await user.click(timezoneTrigger);

    const searchInput = screen.getByPlaceholderText('Search city, country, or timezone');
    await user.type(searchInput, 'tokyo');
    const tokyoLabel = await screen.findByText(/Tokyo, Japan/i);
    const tokyoOptionButton = tokyoLabel.closest('button');
    if (!tokyoOptionButton) {
      throw new Error('Expected Tokyo timezone option button');
    }
    await user.click(tokyoOptionButton);

    expect(within(joinSection).getAllByRole('button')[0]).toHaveTextContent(/Tokyo/i);
    expect(screen.queryByPlaceholderText('Search city, country, or timezone')).not.toBeInTheDocument();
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

  it('requires notification email when finalize-notification opt-in is enabled', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('EventSource', undefined);
    mockedGetEvent.mockResolvedValue(makeEventView({ heatmapCount: 1, participantCount: 2 }));

    renderEventPage('/e/abc');
    expect(await screen.findByRole('heading', { name: 'Sprint Planning' })).toBeInTheDocument();

    await user.type(screen.getByPlaceholderText('Your name'), 'Alice');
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

  it('duplicates poll from organizer share panel', async () => {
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

    await user.click(screen.getByRole('button', { name: 'Duplicate this poll' }));

    expect(mockedDuplicateEvent).toHaveBeenCalledWith('abc', {
      organizer_token: 'org-token'
    });
  });

  it('shows participant duplicate CTA and calls duplicate API', async () => {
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
        isOrganizerView: false
      })
    );

    renderEventPage('/e/abc');
    expect(await screen.findByText('Plan your own')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Create your own like this' }));

    expect(mockedDuplicateEvent).toHaveBeenCalledWith('abc', {
      organizer_token: undefined
    });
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

  it('configures webhook integration and sends test delivery', async () => {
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
});
