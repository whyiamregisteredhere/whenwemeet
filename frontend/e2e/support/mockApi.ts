import type { BrowserContext, Route } from '@playwright/test';
import { formatInTimeZone, fromZonedTime } from 'date-fns-tz';

type EventType = 'one_time' | 'recurring';
type CalendarOverlayProvider = 'google' | 'outlook';

type EventRecord = {
  id: string;
  slug: string;
  title: string;
  event_type: EventType;
  event_timezone: string;
  slot_duration_minutes: number;
  allow_if_needed: boolean;
  anonymous_mode: boolean;
  access_passcode_required: boolean;
  start_date: string;
  end_date: string;
  daily_start_time: string;
  daily_end_time: string;
  is_locked: boolean;
  locked_slot_start_utc: string | null;
  locked_slot_end_utc: string | null;
  locked_slot_start_utc_list: string[];
  created_at: string;
  expires_at: string;
};

type EventSlot = {
  slot_start_utc: string;
  slot_end_utc: string;
  day_key: string;
  day_label: string;
  day_sort: number;
  time_key: string;
  time_label: string;
  time_sort: number;
};

type Participant = {
  id: string;
  event_id: string;
  name: string;
  timezone: string;
  anonymous: boolean;
  created_at: string;
};

type SlotVote = {
  participant_id: string;
  name: string;
  anonymous: boolean;
};

type HeatmapSlot = {
  slot_start_utc: string;
  slot_end_utc: string;
  count: number;
  available_count: number;
  if_needed_count: number;
  cannot_make_count: number;
};

type EventView = {
  event: EventRecord;
  event_slots: EventSlot[];
  participants: Participant[];
  heatmap: HeatmapSlot[];
  my_availability: string[];
  my_if_needed_availability: string[];
  my_cannot_make_availability: string[];
  slot_votes: Record<string, SlotVote[]>;
  is_organizer_view: boolean;
};

type CreateEventPayload = {
  title?: string;
  event_type?: EventType;
  event_timezone?: string;
  slot_duration_minutes?: number;
  allow_if_needed?: boolean;
  anonymous_mode?: boolean;
  access_passcode?: string;
  proposed_slots?: Array<{
    date?: string;
    weekday?: number;
    time?: string;
  }>;
};

type ParticipantInput = {
  name?: string;
  timezone?: string;
  anonymous?: boolean;
  access_passcode?: string;
};

type AvailabilityInput = {
  timezone?: string;
  edit_token?: string;
  slot_start_utc?: string[];
  if_needed_slot_start_utc?: string[];
  cannot_make_slot_start_utc?: string[];
};

type CalendarProviderStatus = {
  enabled: boolean;
  status: 'ready' | 'not_configured' | 'error';
  display_name: string;
  setup_hint: string;
  missing_required_env: string[];
};

type CalendarConnectionCalendar = {
  id: string;
  name: string;
  is_primary: boolean;
  selected_for_conflicts: boolean;
  selected_for_writeback: boolean;
};

type CalendarConnectionState = {
  provider: CalendarOverlayProvider;
  status: 'active' | 'revoked' | 'error';
  account_email: string;
  connected_at: string;
  updated_at: string;
  token_expires_at: string | null;
  scopes: string[];
  calendars: CalendarConnectionCalendar[];
};

type CalendarWritebackAttempt = {
  provider: string;
  provider_calendar_id: string;
  provider_event_id: string;
  status: 'pending' | 'success' | 'failed';
  error: string;
  trigger: string;
  slot_start_utc: string;
  slot_end_utc: string;
  created_at: string;
  updated_at: string;
};

type CalendarWritebackState = {
  feature_enabled: boolean;
  writeback_enabled: boolean;
  auto_writeback_on_finalize: boolean;
  preferred_provider: 'auto' | CalendarOverlayProvider;
  updated_at: string;
  last_writeback: CalendarWritebackAttempt | null;
};

type EventState = {
  event: EventRecord;
  accessPasscode: string;
  organizerToken: string;
  eventSlots: EventSlot[];
  participants: Map<string, { participant: Participant; editToken: string }>;
  availabilityByParticipant: Map<string, string[]>;
  cannotMakeByParticipant: Map<string, string[]>;
  hiddenParticipants: Set<string>;
  reminders: {
    deadline_utc: string;
    cadence: string;
    enabled: boolean;
    last_sent_at: string | null;
    sent_count: number;
  } | null;
  webhook: {
    url: string;
    enabled: boolean;
    delivery_count: number;
    last_event: string;
    last_status: string;
    last_http_status: number;
    last_error: string;
    last_delivered_at: string | null;
  } | null;
  calendarConnections: Map<CalendarOverlayProvider, CalendarConnectionState>;
  calendarWriteback: CalendarWritebackState;
};

type GroupRecord = {
  slug: string;
  name: string;
  description: string;
  default_event_type: EventType;
  event_timezone: string;
  slot_duration_minutes: number;
  allow_if_needed: boolean;
  proposed_slots: Array<{
    date?: string;
    weekday?: number;
    time: string;
  }>;
  event_count: number;
  last_event_slug: string;
  created_at: string;
  eventSlugs: string[];
};

type SeedSlot = {
  date: string;
  time: string;
};

type SeedOneTimeEventInput = {
  slug?: string;
  title: string;
  timezone: string;
  slotDurationMinutes: number;
  slots: SeedSlot[];
  accessPasscode?: string;
};

const DEFAULT_DURATION_MINUTES = 30;
const RECURRING_BASE_MONDAY = '2026-01-05';
const MOCK_OG_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9WfQf3sAAAAASUVORK5CYII=',
  'base64'
);
const MOCK_TEMPLATES = [
  {
    id: 'study-group',
    name: 'Study group',
    description: 'Evening recurring sessions for classmates.',
    suggested_title: 'Study Group Session',
    event_type: 'recurring',
    event_timezone: 'UTC',
    slot_duration_minutes: 60,
    proposed_slots: [
      { weekday: 2, time: '18:00' },
      { weekday: 2, time: '19:00' },
      { weekday: 4, time: '18:00' },
      { weekday: 4, time: '19:00' }
    ]
  },
  {
    id: 'standup',
    name: 'Standup',
    description: 'Weekday morning quick sync for teams.',
    suggested_title: 'Team Standup',
    event_type: 'recurring',
    event_timezone: 'UTC',
    slot_duration_minutes: 15,
    proposed_slots: [
      { weekday: 1, time: '09:30' },
      { weekday: 2, time: '09:30' },
      { weekday: 3, time: '09:30' },
      { weekday: 4, time: '09:30' },
      { weekday: 5, time: '09:30' }
    ]
  },
  {
    id: 'dnd-night',
    name: 'D&D night',
    description: 'One-time weekend session planning.',
    suggested_title: 'D&D Session',
    event_type: 'one_time',
    event_timezone: 'UTC',
    slot_duration_minutes: 180,
    proposed_slots: [
      { date: '2026-01-16', time: '18:00' },
      { date: '2026-01-17', time: '18:00' },
      { date: '2026-01-18', time: '18:00' }
    ]
  },
  {
    id: 'interview-loop',
    name: 'Interview loop',
    description: 'One-time hiring panel blocks.',
    suggested_title: 'Interview Loop',
    event_type: 'one_time',
    event_timezone: 'UTC',
    slot_duration_minutes: 60,
    proposed_slots: [
      { date: '2026-01-13', time: '10:00' },
      { date: '2026-01-13', time: '11:00' },
      { date: '2026-01-14', time: '10:00' },
      { date: '2026-01-14', time: '11:00' }
    ]
  }
];

function twoDigits(value: number): string {
  return String(value).padStart(2, '0');
}

function parseTimeToMinutes(value: string): number {
  const [hRaw, mRaw] = value.split(':');
  const h = Number.parseInt(hRaw || '', 10);
  const m = Number.parseInt(mRaw || '', 10);
  if (Number.isNaN(h) || Number.isNaN(m)) {
    return 0;
  }
  return Math.max(0, Math.min(23, h)) * 60 + Math.max(0, Math.min(59, m));
}

function formatMinutes(minutes: number): string {
  const normalized = Math.max(0, Math.min(24 * 60, minutes));
  const hours = Math.floor(normalized / 60);
  const mins = normalized % 60;
  return `${twoDigits(hours)}:${twoDigits(mins)}`;
}

function toISOWithoutMs(date: Date): string {
  return date.toISOString().replace('.000Z', 'Z');
}

function normalizeDurationMinutes(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return DEFAULT_DURATION_MINUTES;
  }
  const rounded = Math.round(value / 15) * 15;
  return Math.max(15, Math.min(24 * 60, rounded));
}

function weekdayToSeedDate(weekday: number): string {
  const normalized = ((weekday % 7) + 7) % 7;
  const offsetFromMonday = normalized === 0 ? 6 : normalized - 1;
  const base = new Date(`${RECURRING_BASE_MONDAY}T00:00:00Z`);
  base.setUTCDate(base.getUTCDate() + offsetFromMonday);
  return base.toISOString().slice(0, 10);
}

function toSeedSlots(payload: CreateEventPayload): SeedSlot[] {
  const type = payload.event_type === 'recurring' ? 'recurring' : 'one_time';
  const rawSlots = Array.isArray(payload.proposed_slots) ? payload.proposed_slots : [];
  const entries: SeedSlot[] = [];

  for (const slot of rawSlots) {
    const time = typeof slot.time === 'string' ? slot.time : '';
    if (!/^\d{2}:\d{2}$/.test(time)) {
      continue;
    }
    if (type === 'one_time') {
      if (typeof slot.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(slot.date)) {
        continue;
      }
      entries.push({ date: slot.date, time });
      continue;
    }
    if (typeof slot.weekday !== 'number' || !Number.isInteger(slot.weekday)) {
      continue;
    }
    entries.push({ date: weekdayToSeedDate(slot.weekday), time });
  }

  const deduped = new Map<string, SeedSlot>();
  for (const slot of entries) {
    deduped.set(`${slot.date}|${slot.time}`, slot);
  }
  return [...deduped.values()].sort((a, b) => {
    if (a.date === b.date) {
      return a.time.localeCompare(b.time);
    }
    return a.date.localeCompare(b.date);
  });
}

function extractSlugFromPath(pathname: string): string | null {
  const match = pathname.match(/^\/api\/events\/([^/]+)/);
  if (!match) {
    return null;
  }
  return decodeURIComponent(match[1]);
}

function extractParticipantId(pathname: string): string | null {
  const match = pathname.match(/^\/api\/events\/[^/]+\/participants\/([^/]+)\/availability$/);
  if (!match) {
    return null;
  }
  return decodeURIComponent(match[1]);
}

function extractGroupSlugFromPath(pathname: string): string | null {
  const match = pathname.match(/^\/api\/groups\/([^/]+)/);
  if (!match) {
    return null;
  }
  return decodeURIComponent(match[1]);
}

function extractCalendarProviderFromPath(pathname: string): CalendarOverlayProvider | null {
  const match = pathname.match(/\/(google|outlook)(?:\/|$)/);
  if (!match) {
    return null;
  }
  return match[1] === 'outlook' ? 'outlook' : 'google';
}

export class MockApiServer {
  private readonly events = new Map<string, EventState>();
  private readonly groups = new Map<string, GroupRecord>();
  private readonly nowMs: () => number;
  private readonly trafficUniqueVisitors30d: number;
  private readonly adsMinUniqueVisitors30d: number;
  private readonly overlayProviders: Record<CalendarOverlayProvider, CalendarProviderStatus>;
  private readonly calendarWritebackFeatureEnabled: boolean;
  private eventCounter = 0;
  private groupCounter = 0;
  private participantCounter = 0;

  constructor(
    options: {
      nowMs?: number;
      trafficUniqueVisitors30d?: number;
      adsMinUniqueVisitors30d?: number;
      calendarWritebackFeatureEnabled?: boolean;
      overlayProviders?: Partial<Record<CalendarOverlayProvider, Partial<CalendarProviderStatus>>>;
    } = {}
  ) {
    if (typeof options.nowMs === 'number') {
      const fixedNow = options.nowMs;
      this.nowMs = () => fixedNow;
    } else {
      this.nowMs = () => Date.now();
    }
    this.trafficUniqueVisitors30d = typeof options.trafficUniqueVisitors30d === 'number' ? options.trafficUniqueVisitors30d : 5200;
    this.adsMinUniqueVisitors30d = typeof options.adsMinUniqueVisitors30d === 'number' ? options.adsMinUniqueVisitors30d : 100000;
    this.calendarWritebackFeatureEnabled = options.calendarWritebackFeatureEnabled !== false;
    this.overlayProviders = {
      google: {
        enabled: true,
        status: 'ready',
        display_name: 'Google Calendar',
        setup_hint: 'OAuth configured. Connect to import busy/free blocks.',
        missing_required_env: []
      },
      outlook: {
        enabled: true,
        status: 'ready',
        display_name: 'Outlook Calendar',
        setup_hint: 'OAuth configured. Connect to import busy/free blocks.',
        missing_required_env: []
      }
    };
    if (options.overlayProviders) {
      for (const provider of ['google', 'outlook'] as CalendarOverlayProvider[]) {
        const partial = options.overlayProviders[provider];
        if (!partial) {
          continue;
        }
        this.overlayProviders[provider] = {
          ...this.overlayProviders[provider],
          ...partial,
          missing_required_env: partial.missing_required_env ? [...partial.missing_required_env] : [...this.overlayProviders[provider].missing_required_env]
        };
      }
    }
  }

  private nowDate(): Date {
    return new Date(this.nowMs());
  }

  private nowISO(): string {
    return this.nowDate().toISOString();
  }

  async install(context: BrowserContext): Promise<void> {
    await context.route('**/*', async (route) => {
      const pathname = new URL(route.request().url()).pathname;
      if (!pathname.startsWith('/api/') && !pathname.startsWith('/og/events/')) {
        await route.continue();
        return;
      }
      await this.handle(route);
    });
  }

  seedOneTimeEvent(input: SeedOneTimeEventInput): string {
    const slug = input.slug || this.nextSlug();
    const state = this.createEventState({
      slug,
      title: input.title,
      eventType: 'one_time',
      eventTimezone: input.timezone,
      slotDurationMinutes: input.slotDurationMinutes,
      slots: input.slots,
      allowIfNeeded: false,
      accessPasscode: input.accessPasscode
    });
    this.events.set(slug, state);
    return slug;
  }

  setOverlayProviderStatus(provider: CalendarOverlayProvider, status: Partial<CalendarProviderStatus>): void {
    this.overlayProviders[provider] = {
      ...this.overlayProviders[provider],
      ...status,
      missing_required_env: status.missing_required_env ? [...status.missing_required_env] : [...this.overlayProviders[provider].missing_required_env]
    };
  }

  seedCalendarConnection(
    slug: string,
    input: {
      provider: CalendarOverlayProvider;
      status?: 'active' | 'revoked' | 'error';
      accountEmail?: string;
      calendars?: CalendarConnectionCalendar[];
      scopes?: string[];
    }
  ): void {
    const state = this.events.get(slug);
    if (!state) {
      return;
    }
    const now = this.nowISO();
    const calendars = input.calendars && input.calendars.length > 0 ? input.calendars.map((calendar) => ({ ...calendar })) : this.defaultCalendars(input.provider);
    state.calendarConnections.set(input.provider, {
      provider: input.provider,
      status: input.status || 'active',
      account_email: input.accountEmail || `owner@${input.provider}.example`,
      connected_at: now,
      updated_at: now,
      token_expires_at: null,
      scopes: input.scopes ? [...input.scopes] : ['Calendars.Read'],
      calendars
    });
  }

  setCalendarWritebackState(
    slug: string,
    input: Partial<Pick<CalendarWritebackState, 'feature_enabled' | 'writeback_enabled' | 'auto_writeback_on_finalize' | 'preferred_provider'>> & {
      last_writeback?: CalendarWritebackAttempt | null;
    }
  ): void {
    const state = this.events.get(slug);
    if (!state) {
      return;
    }
    state.calendarWriteback = {
      ...state.calendarWriteback,
      ...input,
      last_writeback: input.last_writeback === undefined ? state.calendarWriteback.last_writeback : input.last_writeback,
      updated_at: this.nowISO()
    };
  }

  private defaultCalendars(provider: CalendarOverlayProvider): CalendarConnectionCalendar[] {
    if (provider === 'google') {
      return [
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
      ];
    }
    return [
      {
        id: 'default',
        name: 'Default',
        is_primary: true,
        selected_for_conflicts: true,
        selected_for_writeback: true
      }
    ];
  }

  private calendarConnectionSummary(connection: CalendarConnectionState) {
    return {
      provider: connection.provider,
      status: connection.status,
      account_email: connection.account_email,
      connected_at: connection.connected_at,
      updated_at: connection.updated_at,
      token_expires_at: connection.token_expires_at,
      scopes: [...connection.scopes],
      calendar_count: connection.calendars.length,
      selected_conflict_calendar_count: connection.calendars.filter((calendar) => calendar.selected_for_conflicts).length,
      selected_writeback_calendar_id: connection.calendars.find((calendar) => calendar.selected_for_writeback)?.id || ''
    };
  }

  private calendarWritebackPayload(slug: string, state: EventState) {
    return {
      slug,
      feature_enabled: state.calendarWriteback.feature_enabled,
      event_locked: state.event.is_locked,
      writeback_enabled: state.calendarWriteback.writeback_enabled,
      auto_writeback_on_finalize: state.calendarWriteback.auto_writeback_on_finalize,
      preferred_provider: state.calendarWriteback.preferred_provider,
      updated_at: state.calendarWriteback.updated_at,
      last_writeback: state.calendarWriteback.last_writeback
    };
  }

  private nextSlug(): string {
    this.eventCounter += 1;
    return `e2e-${this.eventCounter.toString(36)}-${this.nowMs().toString(36)}`;
  }

  private nextId(prefix: string): string {
    if (prefix === 'p') {
      this.participantCounter += 1;
      return `${prefix}-${this.participantCounter.toString(36)}`;
    }
    return `${prefix}-${Math.random().toString(36).slice(2, 10)}`;
  }

  private createEventState(input: {
    slug: string;
    title: string;
    eventType: EventType;
    eventTimezone: string;
    slotDurationMinutes: number;
    slots: SeedSlot[];
    allowIfNeeded: boolean;
    anonymousMode?: boolean;
    accessPasscode?: string;
  }): EventState {
    const createdAt = this.nowISO();
    const expiresAt = new Date(this.nowMs() + 365 * 24 * 60 * 60 * 1000).toISOString();
    const slotDurationMinutes = normalizeDurationMinutes(input.slotDurationMinutes);

    const slots = input.slots;
    const eventSlots: EventSlot[] = slots.map((slot) => {
      const startDate = fromZonedTime(`${slot.date}T${slot.time}:00`, input.eventTimezone);
      const endDate = new Date(startDate.getTime() + slotDurationMinutes * 60_000);
      const slotStartUTC = toISOWithoutMs(startDate);
      const slotEndUTC = toISOWithoutMs(endDate);
      return {
        slot_start_utc: slotStartUTC,
        slot_end_utc: slotEndUTC,
        day_key: formatInTimeZone(startDate, input.eventTimezone, 'yyyy-MM-dd'),
        day_label: formatInTimeZone(startDate, input.eventTimezone, 'EEE yyyy-MM-dd'),
        day_sort: Number.parseInt(formatInTimeZone(startDate, input.eventTimezone, 'yyyyMMdd'), 10),
        time_key: formatInTimeZone(startDate, input.eventTimezone, 'HH:mm'),
        time_label: formatInTimeZone(startDate, input.eventTimezone, 'HH:mm'),
        time_sort: parseTimeToMinutes(formatInTimeZone(startDate, input.eventTimezone, 'HH:mm'))
      };
    });

    eventSlots.sort((a, b) => a.slot_start_utc.localeCompare(b.slot_start_utc));

    const startDate = eventSlots[0]?.day_key || this.nowISO().slice(0, 10);
    const endDate = eventSlots[eventSlots.length - 1]?.day_key || startDate;

    const startMinutes = eventSlots.map((slot) => slot.time_sort);
    const endMinutes = eventSlots.map((slot) => {
      const end = new Date(slot.slot_end_utc);
      return parseTimeToMinutes(formatInTimeZone(end, input.eventTimezone, 'HH:mm'));
    });

    const dailyStartTime = startMinutes.length > 0 ? formatMinutes(Math.min(...startMinutes)) : '09:00';
    const dailyEndTime = endMinutes.length > 0 ? formatMinutes(Math.max(...endMinutes)) : '10:00';

    const normalizedAccessPasscode = (input.accessPasscode || '').trim();
    const eventRecord: EventRecord = {
      id: this.nextId('event'),
      slug: input.slug,
      title: input.title,
      event_type: input.eventType,
      event_timezone: input.eventTimezone,
      slot_duration_minutes: slotDurationMinutes,
      allow_if_needed: input.allowIfNeeded,
      anonymous_mode: Boolean(input.anonymousMode),
      access_passcode_required: normalizedAccessPasscode.length > 0,
      start_date: startDate,
      end_date: endDate,
      daily_start_time: dailyStartTime,
      daily_end_time: dailyEndTime,
      is_locked: false,
      locked_slot_start_utc: null,
      locked_slot_end_utc: null,
      locked_slot_start_utc_list: [],
      created_at: createdAt,
      expires_at: expiresAt
    };

    return {
      event: eventRecord,
      accessPasscode: normalizedAccessPasscode,
      organizerToken: this.nextId('org-token'),
      eventSlots,
      participants: new Map(),
      availabilityByParticipant: new Map(),
      cannotMakeByParticipant: new Map(),
      hiddenParticipants: new Set(),
      reminders: null,
      webhook: null,
      calendarConnections: new Map(),
      calendarWriteback: {
        feature_enabled: this.calendarWritebackFeatureEnabled,
        writeback_enabled: false,
        auto_writeback_on_finalize: false,
        preferred_provider: 'auto',
        updated_at: this.nowISO(),
        last_writeback: null
      }
    };
  }

  private async handle(route: Route): Promise<void> {
    const req = route.request();
    const url = new URL(req.url());
    const method = req.method().toUpperCase();
    const path = url.pathname;

    if (method === 'POST' && path === '/api/events') {
      await this.handleCreateEvent(route);
      return;
    }

    if (method === 'GET' && path === '/api/admin/traffic/rolling-30d') {
      await this.handleTrafficGate(route);
      return;
    }

    if (method === 'POST' && path === '/api/groups') {
      await this.handleCreateGroup(route);
      return;
    }

    if (method === 'GET' && /^\/api\/groups\/[^/]+$/.test(path)) {
      await this.handleGetGroup(route);
      return;
    }

    if (method === 'POST' && /^\/api\/groups\/[^/]+\/events$/.test(path)) {
      await this.handleCreateGroupEvent(route);
      return;
    }

    if (method === 'GET' && /^\/api\/groups\/[^/]+\/history$/.test(path)) {
      await this.handleGroupHistory(route);
      return;
    }

    if (method === 'GET' && path === '/api/templates') {
      await this.json(route, 200, { templates: MOCK_TEMPLATES });
      return;
    }

    if (method === 'GET' && path === '/api/calendar/overlay/providers') {
      await this.handleCalendarOverlayProviders(route);
      return;
    }

    if (method === 'POST' && /^\/api\/calendar\/overlay\/oauth\/(google|outlook)\/start$/.test(path)) {
      await this.handleCalendarOverlayOAuthStart(route);
      return;
    }

    if (method === 'POST' && path === '/api/calendar/overlay/ics') {
      await this.handleCalendarOverlay(route);
      return;
    }

    if (method === 'GET' && /^\/api\/events\/[^/]+$/.test(path)) {
      await this.handleGetEvent(route);
      return;
    }

    if (method === 'GET' && /^\/api\/events\/[^/]+\/view$/.test(path)) {
      await this.handleGetEvent(route);
      return;
    }

    if (method === 'GET' && /^\/api\/events\/[^/]+\/long-poll$/.test(path)) {
      await this.handleLongPoll(route);
      return;
    }

    if (method === 'POST' && /^\/api\/events\/[^/]+\/duplicate$/.test(path)) {
      await this.handleDuplicateEvent(route);
      return;
    }

    if (method === 'PATCH' && /^\/api\/events\/[^/]+\/reminders$/.test(path)) {
      await this.handleUpdateReminders(route);
      return;
    }

    if (method === 'GET' && /^\/api\/events\/[^/]+\/reminders\/status$/.test(path)) {
      await this.handleReminderStatus(route);
      return;
    }

    if (method === 'POST' && /^\/api\/events\/[^/]+\/reminders\/send$/.test(path)) {
      await this.handleSendReminders(route);
      return;
    }

    if (method === 'PATCH' && /^\/api\/events\/[^/]+\/integrations\/webhook$/.test(path)) {
      await this.handleUpdateWebhookIntegration(route);
      return;
    }

    if (method === 'GET' && /^\/api\/events\/[^/]+\/integrations\/calendar\/connections$/.test(path)) {
      await this.handleGetCalendarConnections(route);
      return;
    }

    if (method === 'GET' && /^\/api\/events\/[^/]+\/integrations\/calendar\/connections\/(google|outlook)\/calendars$/.test(path)) {
      await this.handleGetCalendarConnectionCalendars(route);
      return;
    }

    if (method === 'PATCH' && /^\/api\/events\/[^/]+\/integrations\/calendar\/connections\/(google|outlook)\/config$/.test(path)) {
      await this.handleUpdateCalendarConnectionConfig(route);
      return;
    }

    if (method === 'DELETE' && /^\/api\/events\/[^/]+\/integrations\/calendar\/connections\/(google|outlook)$/.test(path)) {
      await this.handleDeleteCalendarConnection(route);
      return;
    }

    if (method === 'PATCH' && /^\/api\/events\/[^/]+\/integrations\/calendar$/.test(path)) {
      await this.handleUpdateCalendarWritebackIntegration(route);
      return;
    }

    if (method === 'GET' && /^\/api\/events\/[^/]+\/calendar\/writeback\/status$/.test(path)) {
      await this.handleCalendarWritebackStatus(route);
      return;
    }

    if (method === 'POST' && /^\/api\/events\/[^/]+\/calendar\/writeback$/.test(path)) {
      await this.handleTriggerCalendarWriteback(route);
      return;
    }

    if (method === 'GET' && /^\/api\/events\/[^/]+\/integrations\/webhook\/status$/.test(path)) {
      await this.handleWebhookStatus(route);
      return;
    }

    if (method === 'POST' && /^\/api\/events\/[^/]+\/integrations\/webhook\/test$/.test(path)) {
      await this.handleWebhookTest(route);
      return;
    }

    if (method === 'POST' && /^\/api\/events\/[^/]+\/participants$/.test(path)) {
      await this.handleCreateParticipant(route);
      return;
    }

    if (method === 'PATCH' && /^\/api\/events\/[^/]+\/participants\/[^/]+$/.test(path)) {
      await this.handleUpdateParticipant(route);
      return;
    }

    if (method === 'PUT' && /^\/api\/events\/[^/]+\/participants\/[^/]+\/availability$/.test(path)) {
      await this.handleReplaceAvailability(route);
      return;
    }

    if (method === 'POST' && /^\/api\/events\/[^/]+\/participants\/[^/]+\/hide$/.test(path)) {
      await this.handleHideParticipant(route);
      return;
    }

    if (method === 'POST' && /^\/api\/events\/[^/]+\/lock$/.test(path)) {
      await this.handleLockEvent(route);
      return;
    }

    if (method === 'GET' && /^\/api\/events\/[^/]+\/ics$/.test(path)) {
      await this.handleICS(route);
      return;
    }

    if (method === 'GET' && /^\/api\/events\/[^/]+\/results\.png$/.test(path)) {
      await this.handleResultsImage(route);
      return;
    }

    if (method === 'GET' && /^\/api\/events\/[^/]+\/stream$/.test(path)) {
      await route.fulfill({
        status: 200,
        headers: {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache'
        },
        body: 'event: ready\ndata: {}\n\n'
      });
      return;
    }

    if (method === 'GET' && /^\/og\/events\/[^/]+\.png$/.test(path)) {
      await route.fulfill({
        status: 200,
        headers: {
          'Content-Type': 'image/png',
          'Cache-Control': 'public, max-age=300, s-maxage=86400, stale-while-revalidate=600'
        },
        body: MOCK_OG_PNG
      });
      return;
    }

    if (method === 'POST' && path === '/api/feedback') {
      await this.json(route, 200, { accepted: true, submitted_at: this.nowISO() });
      return;
    }

    await this.error(route, 404, `Unhandled route: ${method} ${path}`);
  }

  private async handleCreateEvent(route: Route): Promise<void> {
    const payload = this.parseJson<CreateEventPayload>(route);
    const slots = toSeedSlots(payload);
    if (slots.length === 0) {
      await this.error(route, 400, 'At least one proposed slot is required');
      return;
    }

    const slug = this.nextSlug();
    const state = this.createEventState({
      slug,
      title: (payload.title || '').trim() || 'Untitled event',
      eventType: payload.event_type === 'recurring' ? 'recurring' : 'one_time',
      eventTimezone: (payload.event_timezone || '').trim() || 'UTC',
      slotDurationMinutes: payload.slot_duration_minutes ?? DEFAULT_DURATION_MINUTES,
      slots,
      allowIfNeeded: Boolean(payload.allow_if_needed),
      anonymousMode: Boolean(payload.anonymous_mode),
      accessPasscode: payload.access_passcode
    });

    this.events.set(slug, state);

    const eventUrl = new URL(route.request().url());
    const shareURL = `${eventUrl.origin}/s/${slug}`;

    await this.json(route, 201, {
      slug,
      organizer_token: state.organizerToken,
      share_url: shareURL,
      event: state.event
    });
  }

  private async handleGetEvent(route: Route): Promise<void> {
    const requestUrl = new URL(route.request().url());
    const slug = extractSlugFromPath(requestUrl.pathname);
    if (!slug) {
      await this.error(route, 400, 'Invalid slug');
      return;
    }
    const state = this.events.get(slug);
    if (!state) {
      await this.error(route, 404, 'Event not found');
      return;
    }

    const reqHeaders = route.request().headers();
    const participantId = reqHeaders['x-participant-id'] || requestUrl.searchParams.get('participant_id');
    const editToken = reqHeaders['x-edit-token'] || requestUrl.searchParams.get('edit_token');
    const organizerToken = reqHeaders['x-organizer-token'] || requestUrl.searchParams.get('organizer_token');
    const isOrganizerView = organizerToken === state.organizerToken;
    let authorizedParticipantId: string | null = null;

    let myAvailability: string[] = [];
    let myCannotMakeAvailability: string[] = [];
    if (participantId || editToken) {
      if (!participantId || !editToken) {
        await this.error(route, 401, 'participant_id and edit_token are required together');
        return;
      }
      if (state.hiddenParticipants.has(participantId)) {
        await this.error(route, 404, 'not found');
        return;
      }
      const record = state.participants.get(participantId);
      if (!record || record.editToken !== editToken) {
        await this.error(route, 401, 'Invalid participant credentials');
        return;
      }
      authorizedParticipantId = participantId;
      myAvailability = state.availabilityByParticipant.get(participantId) || [];
      myCannotMakeAvailability = state.cannotMakeByParticipant.get(participantId) || [];
    }

    const participants = [...state.participants.entries()]
      .filter(([participantId]) => !state.hiddenParticipants.has(participantId))
      .map(([participantId, entry]) => {
        if (isOrganizerView) {
          return entry.participant;
        }
        if (authorizedParticipantId && participantId === authorizedParticipantId) {
          return entry.participant;
        }
        return {
          ...entry.participant,
          name: ''
        };
      });

    const payload: EventView = {
      event: state.event,
      event_slots: state.eventSlots,
      participants,
      heatmap: this.buildHeatmap(state),
      my_availability: myAvailability,
      my_if_needed_availability: [],
      my_cannot_make_availability: myCannotMakeAvailability,
      slot_votes: isOrganizerView ? this.buildSlotVotes(state) : undefined,
      is_organizer_view: isOrganizerView
    };

    await this.json(route, 200, payload);
  }

  private async handleLongPoll(route: Route): Promise<void> {
    const requestUrl = new URL(route.request().url());
    const slug = extractSlugFromPath(requestUrl.pathname);
    if (!slug) {
      await this.error(route, 400, 'Invalid slug');
      return;
    }
    if (!this.events.has(slug)) {
      await this.error(route, 404, 'Event not found');
      return;
    }
    const sinceRevision = Number.parseInt(requestUrl.searchParams.get('since_revision') || '0', 10);
    await this.json(route, 200, {
      updated: false,
      revision: Number.isFinite(sinceRevision) && sinceRevision >= 0 ? sinceRevision : 0,
      client_hint_timeout_ms: 25000,
      client_hint_retry_ms: 2500,
      degraded_mode_recommended: false
    });
  }

  private async handleTrafficGate(route: Route): Promise<void> {
    const adsEnabled = this.trafficUniqueVisitors30d >= this.adsMinUniqueVisitors30d;
    await this.json(route, 200, {
      rolling_30d_unique_visitors: this.trafficUniqueVisitors30d,
      ads_min_unique_visitors_30d: this.adsMinUniqueVisitors30d,
      ads_enabled: adsEnabled,
      pricing_experiment_variant: adsEnabled ? 'founder_plus' : 'control',
      as_of: this.nowISO()
    });
  }

  private nextGroupSlug(name: string): string {
    const normalized = name
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
    const base = normalized || 'group';
    if (!this.groups.has(base)) {
      return base;
    }
    this.groupCounter += 1;
    return `${base}-${this.groupCounter}`;
  }

  private defaultGroupSlots(type: EventType): Array<{ date?: string; weekday?: number; time: string }> {
    if (type === 'one_time') {
      return [
        { date: '2026-01-20', time: '18:00' },
        { date: '2026-01-21', time: '18:00' }
      ];
    }
    return [
      { weekday: 2, time: '18:00' },
      { weekday: 4, time: '18:00' }
    ];
  }

  private async handleCreateGroup(route: Route): Promise<void> {
    const payload = this.parseJson<{
      name?: string;
      description?: string;
      default_event_type?: EventType;
      event_timezone?: string;
      slot_duration_minutes?: number;
      allow_if_needed?: boolean;
      proposed_slots?: Array<{ date?: string; weekday?: number; time?: string }>;
    }>(route);

    const name = (payload.name || '').trim();
    if (!name) {
      await this.error(route, 400, 'name is required');
      return;
    }
    const defaultEventType: EventType = payload.default_event_type === 'one_time' ? 'one_time' : 'recurring';
    const proposedSlots = Array.isArray(payload.proposed_slots)
      ? payload.proposed_slots
          .filter((slot) => typeof slot?.time === 'string' && /^\d{2}:\d{2}$/.test(slot.time))
          .map((slot) => ({
            date: typeof slot.date === 'string' ? slot.date : undefined,
            weekday: typeof slot.weekday === 'number' ? slot.weekday : undefined,
            time: slot.time as string
          }))
      : this.defaultGroupSlots(defaultEventType);

    const group: GroupRecord = {
      slug: this.nextGroupSlug(name),
      name,
      description: (payload.description || '').trim(),
      default_event_type: defaultEventType,
      event_timezone: (payload.event_timezone || '').trim() || 'UTC',
      slot_duration_minutes: normalizeDurationMinutes(payload.slot_duration_minutes),
      allow_if_needed: Boolean(payload.allow_if_needed),
      proposed_slots: proposedSlots.length > 0 ? proposedSlots : this.defaultGroupSlots(defaultEventType),
      event_count: 0,
      last_event_slug: '',
      created_at: this.nowISO(),
      eventSlugs: []
    };
    this.groups.set(group.slug, group);
    await this.json(route, 201, { group: this.groupPayload(group) });
  }

  private groupPayload(group: GroupRecord) {
    return {
      slug: group.slug,
      name: group.name,
      description: group.description,
      default_event_type: group.default_event_type,
      event_timezone: group.event_timezone,
      slot_duration_minutes: group.slot_duration_minutes,
      allow_if_needed: group.allow_if_needed,
      proposed_slots: group.proposed_slots,
      event_count: group.event_count,
      last_event_slug: group.last_event_slug,
      created_at: group.created_at
    };
  }

  private groupHistoryPayload(group: GroupRecord, eventType?: EventType): Array<{
    slug: string;
    title: string;
    event_type: EventType;
    is_locked: boolean;
    participant_count: number;
    created_at: string;
    last_accessed_at: string;
  }> {
    const events = [...group.eventSlugs]
      .reverse()
      .map((slug) => this.events.get(slug))
      .filter((state): state is EventState => Boolean(state))
      .filter((state) => (eventType ? state.event.event_type === eventType : true))
      .map((state) => ({
        slug: state.event.slug,
        title: state.event.title,
        event_type: state.event.event_type,
        is_locked: state.event.is_locked,
        participant_count: [...state.participants.keys()].filter((participantId) => !state.hiddenParticipants.has(participantId)).length,
        created_at: state.event.created_at,
        last_accessed_at: state.event.created_at
      }));
    return events;
  }

  private async handleGetGroup(route: Route): Promise<void> {
    const requestUrl = new URL(route.request().url());
    const groupSlug = extractGroupSlugFromPath(requestUrl.pathname);
    if (!groupSlug) {
      await this.error(route, 400, 'Invalid group slug');
      return;
    }
    const group = this.groups.get(groupSlug);
    if (!group) {
      await this.error(route, 404, 'Group not found');
      return;
    }
    const recentEvents = this.groupHistoryPayload(group).slice(0, 5);
    await this.json(route, 200, {
      group: this.groupPayload(group),
      recent_events: recentEvents
    });
  }

  private async handleCreateGroupEvent(route: Route): Promise<void> {
    const requestUrl = new URL(route.request().url());
    const groupSlug = extractGroupSlugFromPath(requestUrl.pathname);
    if (!groupSlug) {
      await this.error(route, 400, 'Invalid group slug');
      return;
    }
    const group = this.groups.get(groupSlug);
    if (!group) {
      await this.error(route, 404, 'Group not found');
      return;
    }
    const payload = this.parseJson<{
      title?: string;
      event_type?: EventType;
      event_timezone?: string;
      slot_duration_minutes?: number;
      allow_if_needed?: boolean;
      proposed_slots?: Array<{ date?: string; weekday?: number; time?: string }>;
    }>(route);

    const eventType: EventType = payload.event_type === 'one_time' ? 'one_time' : payload.event_type === 'recurring' ? 'recurring' : group.default_event_type;
    const normalizedPayload: CreateEventPayload = {
      title: (payload.title || '').trim() || `${group.name} scheduling`,
      event_type: eventType,
      event_timezone: (payload.event_timezone || '').trim() || group.event_timezone,
      slot_duration_minutes: payload.slot_duration_minutes ?? group.slot_duration_minutes,
      allow_if_needed: payload.allow_if_needed ?? group.allow_if_needed,
      proposed_slots:
        Array.isArray(payload.proposed_slots) && payload.proposed_slots.length > 0
          ? payload.proposed_slots
          : eventType === group.default_event_type
            ? group.proposed_slots
            : this.defaultGroupSlots(eventType)
    };
    const slots = toSeedSlots(normalizedPayload);
    if (slots.length === 0) {
      await this.error(route, 400, 'At least one proposed slot is required');
      return;
    }

    const slug = this.nextSlug();
    const state = this.createEventState({
      slug,
      title: normalizedPayload.title || 'Untitled event',
      eventType,
      eventTimezone: normalizedPayload.event_timezone || 'UTC',
      slotDurationMinutes: normalizedPayload.slot_duration_minutes ?? DEFAULT_DURATION_MINUTES,
      slots,
      allowIfNeeded: Boolean(normalizedPayload.allow_if_needed)
    });
    this.events.set(slug, state);
    group.eventSlugs.push(slug);
    group.event_count = group.eventSlugs.length;
    group.last_event_slug = slug;
    this.groups.set(groupSlug, group);

    await this.json(route, 201, {
      group_slug: groupSlug,
      slug,
      organizer_token: state.organizerToken,
      share_url: `${requestUrl.origin}/s/${slug}`,
      event: state.event
    });
  }

  private async handleGroupHistory(route: Route): Promise<void> {
    const requestUrl = new URL(route.request().url());
    const groupSlug = extractGroupSlugFromPath(requestUrl.pathname);
    if (!groupSlug) {
      await this.error(route, 400, 'Invalid group slug');
      return;
    }
    const group = this.groups.get(groupSlug);
    if (!group) {
      await this.error(route, 404, 'Group not found');
      return;
    }
    const eventType = requestUrl.searchParams.get('event_type');
    if (eventType && eventType !== 'one_time' && eventType !== 'recurring') {
      await this.error(route, 400, 'event_type must be one_time or recurring');
      return;
    }
    await this.json(route, 200, {
      group: this.groupPayload(group),
      events: this.groupHistoryPayload(group, eventType === 'one_time' || eventType === 'recurring' ? eventType : undefined)
    });
  }

  private async handleCreateParticipant(route: Route): Promise<void> {
    const requestUrl = new URL(route.request().url());
    const slug = extractSlugFromPath(requestUrl.pathname);
    if (!slug) {
      await this.error(route, 400, 'Invalid slug');
      return;
    }
    const state = this.events.get(slug);
    if (!state) {
      await this.error(route, 404, 'Event not found');
      return;
    }

    const payload = this.parseJson<ParticipantInput>(route);
    const requiredPasscode = (state.accessPasscode || '').trim();
    if (requiredPasscode && (payload.access_passcode || '').trim() !== requiredPasscode) {
      await this.error(route, 400, 'invalid access_passcode');
      return;
    }
    const anonymous = Boolean(payload.anonymous || state.event.anonymous_mode);
    if (!anonymous && (payload.name || '').trim() === '') {
      await this.error(route, 400, 'name is required');
      return;
    }
    const participantId = this.nextId('p');
    const editToken = this.nextId('edit');
    const participant: Participant = {
      id: participantId,
      event_id: state.event.id,
      name: anonymous ? '' : (payload.name || '').trim(),
      timezone: (payload.timezone || '').trim() || 'UTC',
      anonymous,
      created_at: this.nowISO()
    };

    state.participants.set(participantId, {
      participant,
      editToken
    });
    state.availabilityByParticipant.set(participantId, []);
    state.cannotMakeByParticipant.set(participantId, []);
    this.recordWebhookDelivery(state, 'participant.created');

    await this.json(route, 201, {
      participant,
      edit_token: editToken
    });
  }

  private async handleDuplicateEvent(route: Route): Promise<void> {
    const requestUrl = new URL(route.request().url());
    const slug = extractSlugFromPath(requestUrl.pathname);
    if (!slug) {
      await this.error(route, 400, 'Invalid slug');
      return;
    }
    const state = this.events.get(slug);
    if (!state) {
      await this.error(route, 404, 'Event not found');
      return;
    }

    const payload = this.parseJson<{ title?: string }>(route);
    const nextSlug = this.nextSlug();
    const duplicatedTitle = (payload.title || '').trim() || `${state.event.title} (copy)`;
    const sourceSlots: SeedSlot[] = state.eventSlots.map((slot) => ({
      date: slot.day_key,
      time: slot.time_key
    }));

    const duplicated = this.createEventState({
      slug: nextSlug,
      title: duplicatedTitle,
      eventType: state.event.event_type,
      eventTimezone: state.event.event_timezone,
      slotDurationMinutes: state.event.slot_duration_minutes,
      slots: sourceSlots,
      allowIfNeeded: state.event.allow_if_needed,
      anonymousMode: state.event.anonymous_mode,
      accessPasscode: state.accessPasscode
    });
    this.events.set(nextSlug, duplicated);

    const eventUrl = new URL(route.request().url());
    await this.json(route, 201, {
      slug: nextSlug,
      organizer_token: duplicated.organizerToken,
      share_url: `${eventUrl.origin}/s/${nextSlug}`,
      event: duplicated.event,
      source_slug: slug
    });
  }

  private async handleCalendarOverlay(route: Route): Promise<void> {
    const payload = this.parseJson<{
      ics_text?: string;
      event_type?: 'one_time' | 'recurring';
      day_keys?: string[];
      event_timezone?: string;
      slot_duration_minutes?: number;
      range_start?: string;
      range_end?: string;
    }>(route);

    const icsText = (payload.ics_text || '').trim();
    if (!icsText) {
      await this.error(route, 400, 'ics_text is required');
      return;
    }
    const dayKeys = Array.isArray(payload.day_keys) ? payload.day_keys.filter((value) => typeof value === 'string' && value.trim().length > 0) : [];
    if (dayKeys.length === 0) {
      await this.error(route, 400, 'day_keys is required');
      return;
    }

    const eventType = payload.event_type === 'recurring' ? 'recurring' : 'one_time';
    const duration = typeof payload.slot_duration_minutes === 'number' && Number.isFinite(payload.slot_duration_minutes) ? payload.slot_duration_minutes : 30;
    const rangeStart = this.parseRangeClock(payload.range_start || '08:00');
    const rangeEnd = this.parseRangeClock(payload.range_end || '20:00');
    if (rangeStart === null || rangeEnd === null || rangeEnd <= rangeStart) {
      await this.error(route, 400, 'invalid range');
      return;
    }

    const busyIntervals = this.parseICSBusyIntervals(icsText);
    const busyBlocks: Array<{ day_key: string; time_key: string; slot_start_utc: string; slot_end_utc: string }> = [];
    const suggestedSlots: Array<{ day_key: string; time_key: string; slot_start_utc: string; slot_end_utc: string }> = [];

    for (const dayKey of dayKeys) {
      let baseDate: Date | null = null;
      if (eventType === 'one_time') {
        const parsed = Date.parse(`${dayKey}T00:00:00Z`);
        if (Number.isNaN(parsed)) {
          continue;
        }
        baseDate = new Date(parsed);
      } else {
        const weekday = Number.parseInt(dayKey, 10);
        if (Number.isNaN(weekday) || weekday < 0 || weekday > 6) {
          continue;
        }
        baseDate = this.recurringReferenceDateUTC(weekday);
      }

      for (let minute = rangeStart; minute + duration <= rangeEnd; minute += 15) {
        const slotStart = new Date(baseDate.getTime() + minute * 60_000);
        const slotEnd = new Date(slotStart.getTime() + duration * 60_000);
        const slot = {
          day_key: dayKey,
          time_key: this.formatClock(minute),
          slot_start_utc: slotStart.toISOString(),
          slot_end_utc: slotEnd.toISOString()
        };
        if (this.overlapsBusyIntervals(busyIntervals, slotStart.getTime(), slotEnd.getTime())) {
          busyBlocks.push(slot);
        } else {
          suggestedSlots.push(slot);
        }
      }
    }

    await this.json(route, 200, {
      privacy_mode: 'busy_free_only',
      parsed_events: busyIntervals.length,
      busy_blocks: busyBlocks,
      suggested_slots: suggestedSlots
    });
  }

  private async handleCalendarOverlayProviders(route: Route): Promise<void> {
    await this.json(route, 200, {
      providers: {
        google: { ...this.overlayProviders.google, missing_required_env: [...this.overlayProviders.google.missing_required_env] },
        outlook: { ...this.overlayProviders.outlook, missing_required_env: [...this.overlayProviders.outlook.missing_required_env] }
      }
    });
  }

  private async handleCalendarOverlayOAuthStart(route: Route): Promise<void> {
    const requestUrl = new URL(route.request().url());
    const provider = extractCalendarProviderFromPath(requestUrl.pathname);
    if (!provider) {
      await this.error(route, 400, 'provider is required');
      return;
    }
    const status = this.overlayProviders[provider];
    if (!status.enabled) {
      await this.error(route, 400, status.setup_hint || 'Calendar provider is not configured on this server.');
      return;
    }
    await this.json(route, 200, {
      provider,
      authorization_url: `https://example.test/oauth/${provider}?state=${this.nextId('oauth')}`
    });
  }

  private async handleGetCalendarConnections(route: Route): Promise<void> {
    const requestUrl = new URL(route.request().url());
    const slug = extractSlugFromPath(requestUrl.pathname);
    if (!slug) {
      await this.error(route, 400, 'Invalid slug');
      return;
    }
    const state = this.events.get(slug);
    if (!state) {
      await this.error(route, 404, 'Event not found');
      return;
    }
    const organizerToken = route.request().headers()['x-organizer-token'] || requestUrl.searchParams.get('organizer_token') || '';
    if (!organizerToken || organizerToken !== state.organizerToken) {
      await this.error(route, 401, 'Invalid organizer token');
      return;
    }
    await this.json(route, 200, {
      connections: [...state.calendarConnections.values()].map((connection) => this.calendarConnectionSummary(connection))
    });
  }

  private async handleGetCalendarConnectionCalendars(route: Route): Promise<void> {
    const requestUrl = new URL(route.request().url());
    const slug = extractSlugFromPath(requestUrl.pathname);
    const provider = extractCalendarProviderFromPath(requestUrl.pathname);
    if (!slug || !provider) {
      await this.error(route, 400, 'Invalid calendar connection path');
      return;
    }
    const state = this.events.get(slug);
    if (!state) {
      await this.error(route, 404, 'Event not found');
      return;
    }
    const organizerToken = route.request().headers()['x-organizer-token'] || requestUrl.searchParams.get('organizer_token') || '';
    if (!organizerToken || organizerToken !== state.organizerToken) {
      await this.error(route, 401, 'Invalid organizer token');
      return;
    }
    const connection = state.calendarConnections.get(provider);
    if (!connection) {
      await this.error(route, 404, 'Calendar connection not found');
      return;
    }
    await this.json(route, 200, {
      provider,
      connection: this.calendarConnectionSummary(connection),
      calendars: connection.calendars.map((calendar) => ({ ...calendar }))
    });
  }

  private async handleUpdateCalendarConnectionConfig(route: Route): Promise<void> {
    const requestUrl = new URL(route.request().url());
    const slug = extractSlugFromPath(requestUrl.pathname);
    const provider = extractCalendarProviderFromPath(requestUrl.pathname);
    if (!slug || !provider) {
      await this.error(route, 400, 'Invalid calendar connection path');
      return;
    }
    const state = this.events.get(slug);
    if (!state) {
      await this.error(route, 404, 'Event not found');
      return;
    }
    const payload = this.parseJson<{
      organizer_token?: string;
      conflict_calendar_ids?: string[];
      writeback_calendar_id?: string;
    }>(route);
    if (!payload.organizer_token || payload.organizer_token !== state.organizerToken) {
      await this.error(route, 401, 'Invalid organizer token');
      return;
    }
    const connection = state.calendarConnections.get(provider);
    if (!connection) {
      await this.error(route, 404, 'Calendar connection not found');
      return;
    }
    const conflictIDs = new Set(Array.isArray(payload.conflict_calendar_ids) ? payload.conflict_calendar_ids.filter((id) => typeof id === 'string') : []);
    const writebackID = typeof payload.writeback_calendar_id === 'string' ? payload.writeback_calendar_id : '';
    let writebackFound = false;
    connection.calendars = connection.calendars.map((calendar) => {
      const selectedForWriteback = writebackID.length > 0 && calendar.id === writebackID;
      if (selectedForWriteback) {
        writebackFound = true;
      }
      return {
        ...calendar,
        selected_for_conflicts: conflictIDs.has(calendar.id),
        selected_for_writeback: selectedForWriteback
      };
    });
    if (!writebackFound && writebackID.length > 0) {
      await this.error(route, 400, 'writeback calendar not found');
      return;
    }
    connection.updated_at = this.nowISO();
    state.calendarConnections.set(provider, connection);
    await this.json(route, 200, {
      provider,
      connection: this.calendarConnectionSummary(connection),
      calendars: connection.calendars.map((calendar) => ({ ...calendar }))
    });
  }

  private async handleDeleteCalendarConnection(route: Route): Promise<void> {
    const requestUrl = new URL(route.request().url());
    const slug = extractSlugFromPath(requestUrl.pathname);
    const provider = extractCalendarProviderFromPath(requestUrl.pathname);
    if (!slug || !provider) {
      await this.error(route, 400, 'Invalid calendar connection path');
      return;
    }
    const state = this.events.get(slug);
    if (!state) {
      await this.error(route, 404, 'Event not found');
      return;
    }
    const payload = this.parseJson<{ organizer_token?: string }>(route);
    if (!payload.organizer_token || payload.organizer_token !== state.organizerToken) {
      await this.error(route, 401, 'Invalid organizer token');
      return;
    }
    state.calendarConnections.delete(provider);
    await this.json(route, 200, {});
  }

  private async handleUpdateCalendarWritebackIntegration(route: Route): Promise<void> {
    const requestUrl = new URL(route.request().url());
    const slug = extractSlugFromPath(requestUrl.pathname);
    if (!slug) {
      await this.error(route, 400, 'Invalid slug');
      return;
    }
    const state = this.events.get(slug);
    if (!state) {
      await this.error(route, 404, 'Event not found');
      return;
    }
    const payload = this.parseJson<{
      organizer_token?: string;
      writeback_enabled?: boolean;
      auto_writeback_on_finalize?: boolean;
      preferred_provider?: 'auto' | CalendarOverlayProvider;
    }>(route);
    if (!payload.organizer_token || payload.organizer_token !== state.organizerToken) {
      await this.error(route, 401, 'Invalid organizer token');
      return;
    }
    state.calendarWriteback = {
      ...state.calendarWriteback,
      writeback_enabled: payload.writeback_enabled ?? state.calendarWriteback.writeback_enabled,
      auto_writeback_on_finalize: payload.auto_writeback_on_finalize ?? state.calendarWriteback.auto_writeback_on_finalize,
      preferred_provider: payload.preferred_provider || state.calendarWriteback.preferred_provider,
      updated_at: this.nowISO()
    };
    await this.json(route, 200, this.calendarWritebackPayload(slug, state));
  }

  private async handleCalendarWritebackStatus(route: Route): Promise<void> {
    const requestUrl = new URL(route.request().url());
    const slug = extractSlugFromPath(requestUrl.pathname);
    if (!slug) {
      await this.error(route, 400, 'Invalid slug');
      return;
    }
    const state = this.events.get(slug);
    if (!state) {
      await this.error(route, 404, 'Event not found');
      return;
    }
    const organizerToken = route.request().headers()['x-organizer-token'] || requestUrl.searchParams.get('organizer_token') || '';
    if (!organizerToken || organizerToken !== state.organizerToken) {
      await this.error(route, 401, 'Invalid organizer token');
      return;
    }
    await this.json(route, 200, this.calendarWritebackPayload(slug, state));
  }

  private async handleTriggerCalendarWriteback(route: Route): Promise<void> {
    const requestUrl = new URL(route.request().url());
    const slug = extractSlugFromPath(requestUrl.pathname);
    if (!slug) {
      await this.error(route, 400, 'Invalid slug');
      return;
    }
    const state = this.events.get(slug);
    if (!state) {
      await this.error(route, 404, 'Event not found');
      return;
    }
    const payload = this.parseJson<{
      organizer_token?: string;
      provider?: 'auto' | CalendarOverlayProvider;
    }>(route);
    if (!payload.organizer_token || payload.organizer_token !== state.organizerToken) {
      await this.error(route, 401, 'Invalid organizer token');
      return;
    }
    if (!state.event.is_locked || !state.event.locked_slot_start_utc || !state.event.locked_slot_end_utc) {
      await this.error(route, 400, 'event must be locked before writeback');
      return;
    }
    if (!state.calendarWriteback.feature_enabled || !state.calendarWriteback.writeback_enabled) {
      await this.error(route, 400, 'calendar writeback is disabled');
      return;
    }

    const activeConnections = [...state.calendarConnections.values()].filter((connection) => connection.status === 'active');
    if (activeConnections.length === 0) {
      await this.error(route, 400, 'no active calendar connections');
      return;
    }

    const requestedProvider = payload.provider || state.calendarWriteback.preferred_provider;
    const resolvedProvider =
      requestedProvider && requestedProvider !== 'auto'
        ? requestedProvider
        : state.calendarWriteback.preferred_provider !== 'auto'
          ? state.calendarWriteback.preferred_provider
          : activeConnections[0].provider;
    const connection = state.calendarConnections.get(resolvedProvider);
    if (!connection || connection.status !== 'active') {
      await this.error(route, 400, 'selected provider is not active');
      return;
    }
    const writebackCalendar = connection.calendars.find((calendar) => calendar.selected_for_writeback) || connection.calendars[0];
    if (!writebackCalendar) {
      await this.error(route, 400, 'no writeback calendar configured');
      return;
    }

    const now = this.nowISO();
    const writeback: CalendarWritebackAttempt = {
      provider: resolvedProvider,
      provider_calendar_id: writebackCalendar.id,
      provider_event_id: `evt-${this.nextId('wb')}`,
      status: 'success',
      error: '',
      trigger: 'manual',
      slot_start_utc: state.event.locked_slot_start_utc,
      slot_end_utc: state.event.locked_slot_end_utc,
      created_at: now,
      updated_at: now
    };
    state.calendarWriteback = {
      ...state.calendarWriteback,
      last_writeback: writeback,
      updated_at: now
    };
    await this.json(route, 200, {
      status: 'success',
      writeback
    });
  }

  private parseICSBusyIntervals(icsText: string): Array<{ startMs: number; endMs: number }> {
    const content = icsText.replace(/\r\n/g, '\n');
    const eventBlocks = content
      .split('BEGIN:VEVENT')
      .slice(1)
      .map((block) => block.split('END:VEVENT')[0] || '');
    const intervals: Array<{ startMs: number; endMs: number }> = [];

    for (const block of eventBlocks) {
      const startMatch = block.match(/DTSTART[^:]*:([^\n]+)/i);
      const endMatch = block.match(/DTEND[^:]*:([^\n]+)/i);
      if (!startMatch || !endMatch) {
        continue;
      }
      const start = this.parseICSDateTime(startMatch[1].trim());
      const end = this.parseICSDateTime(endMatch[1].trim());
      if (!start || !end) {
        continue;
      }
      if (end.getTime() <= start.getTime()) {
        continue;
      }
      intervals.push({ startMs: start.getTime(), endMs: end.getTime() });
    }
    return intervals;
  }

  private parseICSDateTime(value: string): Date | null {
    const trimmed = value.trim();
    const longZulu = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/;
    const shortZulu = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})Z$/;
    const longLocal = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})$/;
    const shortLocal = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})$/;
    const dateOnly = /^(\d{4})(\d{2})(\d{2})$/;

    const parseParts = (match: RegExpMatchArray, hasSeconds: boolean, isZulu: boolean): Date => {
      const year = Number.parseInt(match[1], 10);
      const month = Number.parseInt(match[2], 10) - 1;
      const day = Number.parseInt(match[3], 10);
      const hour = Number.parseInt(match[4], 10);
      const minute = Number.parseInt(match[5], 10);
      const second = hasSeconds ? Number.parseInt(match[6], 10) : 0;
      if (isZulu) {
        return new Date(Date.UTC(year, month, day, hour, minute, second));
      }
      return new Date(Date.UTC(year, month, day, hour, minute, second));
    };

    const longZuluMatch = trimmed.match(longZulu);
    if (longZuluMatch) {
      return parseParts(longZuluMatch, true, true);
    }
    const shortZuluMatch = trimmed.match(shortZulu);
    if (shortZuluMatch) {
      return parseParts(shortZuluMatch, false, true);
    }
    const longLocalMatch = trimmed.match(longLocal);
    if (longLocalMatch) {
      return parseParts(longLocalMatch, true, false);
    }
    const shortLocalMatch = trimmed.match(shortLocal);
    if (shortLocalMatch) {
      return parseParts(shortLocalMatch, false, false);
    }
    const dateOnlyMatch = trimmed.match(dateOnly);
    if (dateOnlyMatch) {
      const year = Number.parseInt(dateOnlyMatch[1], 10);
      const month = Number.parseInt(dateOnlyMatch[2], 10) - 1;
      const day = Number.parseInt(dateOnlyMatch[3], 10);
      return new Date(Date.UTC(year, month, day, 0, 0, 0));
    }
    const parsed = new Date(trimmed);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  private parseRangeClock(value: string): number | null {
    const match = value.trim().match(/^(\d{2}):(\d{2})$/);
    if (!match) {
      return null;
    }
    const hours = Number.parseInt(match[1], 10);
    const minutes = Number.parseInt(match[2], 10);
    if (Number.isNaN(hours) || Number.isNaN(minutes)) {
      return null;
    }
    if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) {
      return null;
    }
    return hours * 60 + minutes;
  }

  private formatClock(totalMinutes: number): string {
    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;
    return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
  }

  private recurringReferenceDateUTC(weekday: number): Date {
    const monday = new Date(Date.UTC(2026, 0, 5, 0, 0, 0, 0));
    const offset = weekday === 0 ? 6 : weekday - 1;
    return new Date(monday.getTime() + offset * 24 * 60 * 60 * 1000);
  }

  private overlapsBusyIntervals(intervals: Array<{ startMs: number; endMs: number }>, slotStartMs: number, slotEndMs: number): boolean {
    return intervals.some((interval) => slotStartMs < interval.endMs && slotEndMs > interval.startMs);
  }

  private async handleUpdateReminders(route: Route): Promise<void> {
    const requestUrl = new URL(route.request().url());
    const slug = extractSlugFromPath(requestUrl.pathname);
    if (!slug) {
      await this.error(route, 400, 'Invalid slug');
      return;
    }
    const state = this.events.get(slug);
    if (!state) {
      await this.error(route, 404, 'Event not found');
      return;
    }
    const payload = this.parseJson<{ organizer_token?: string; deadline_utc?: string; cadence?: string; enabled?: boolean }>(route);
    if (!payload.organizer_token || payload.organizer_token !== state.organizerToken) {
      await this.error(route, 401, 'Invalid organizer token');
      return;
    }
    if (!payload.deadline_utc) {
      await this.error(route, 400, 'deadline_utc is required');
      return;
    }

    state.reminders = {
      deadline_utc: payload.deadline_utc,
      cadence: payload.cadence || 'daily',
      enabled: payload.enabled !== false,
      last_sent_at: state.reminders?.last_sent_at || null,
      sent_count: state.reminders?.sent_count || 0
    };
    await this.json(route, 200, this.buildReminderStatusPayload(slug, state));
  }

  private async handleReminderStatus(route: Route): Promise<void> {
    const requestUrl = new URL(route.request().url());
    const slug = extractSlugFromPath(requestUrl.pathname);
    if (!slug) {
      await this.error(route, 400, 'Invalid slug');
      return;
    }
    const state = this.events.get(slug);
    if (!state) {
      await this.error(route, 404, 'Event not found');
      return;
    }
    const organizerToken = route.request().headers()['x-organizer-token'] || requestUrl.searchParams.get('organizer_token') || '';
    if (!organizerToken || organizerToken !== state.organizerToken) {
      await this.error(route, 401, 'Invalid organizer token');
      return;
    }
    if (!state.reminders) {
      await this.json(route, 200, {
        slug,
        configured: false,
        enabled: false,
        status: 'none',
        non_respondent_count: this.nonRespondentCount(state),
        sent_count: 0,
        last_sent_at: null,
        deadline_utc: '',
        cadence: '',
        in_app_reminder_supported: true
      });
      return;
    }
    await this.json(route, 200, this.buildReminderStatusPayload(slug, state));
  }

  private async handleSendReminders(route: Route): Promise<void> {
    const requestUrl = new URL(route.request().url());
    const slug = extractSlugFromPath(requestUrl.pathname);
    if (!slug) {
      await this.error(route, 400, 'Invalid slug');
      return;
    }
    const state = this.events.get(slug);
    if (!state) {
      await this.error(route, 404, 'Event not found');
      return;
    }
    const payload = this.parseJson<{ organizer_token?: string }>(route);
    if (!payload.organizer_token || payload.organizer_token !== state.organizerToken) {
      await this.error(route, 401, 'Invalid organizer token');
      return;
    }
    if (!state.reminders || !state.reminders.enabled) {
      await this.error(route, 400, 'reminders are not configured');
      return;
    }
    state.reminders.sent_count += 1;
    state.reminders.last_sent_at = this.nowISO();
    await this.json(route, 200, {
      status: 'sent',
      sent_count: state.reminders.sent_count,
      non_respondents_notified: this.nonRespondentCount(state),
      in_app_reminder_supported: true
    });
  }

  private async handleUpdateWebhookIntegration(route: Route): Promise<void> {
    const requestUrl = new URL(route.request().url());
    const slug = extractSlugFromPath(requestUrl.pathname);
    if (!slug) {
      await this.error(route, 400, 'Invalid slug');
      return;
    }
    const state = this.events.get(slug);
    if (!state) {
      await this.error(route, 404, 'Event not found');
      return;
    }
    const payload = this.parseJson<{ organizer_token?: string; url?: string; enabled?: boolean }>(route);
    if (!payload.organizer_token || payload.organizer_token !== state.organizerToken) {
      await this.error(route, 401, 'Invalid organizer token');
      return;
    }

    const url = (payload.url || '').trim();
    const enabled = payload.enabled !== false && url.length > 0;
    if (payload.enabled !== false && url.length === 0) {
      await this.error(route, 400, 'url is required when webhook is enabled');
      return;
    }
    if (enabled) {
      let parsed: URL;
      try {
        parsed = new URL(url);
      } catch {
        await this.error(route, 400, 'invalid webhook url');
        return;
      }
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        await this.error(route, 400, 'invalid webhook url');
        return;
      }
    }
    if (!state.webhook) {
      state.webhook = {
        url: '',
        enabled: false,
        delivery_count: 0,
        last_event: '',
        last_status: '',
        last_http_status: 0,
        last_error: '',
        last_delivered_at: null
      };
    }
    state.webhook.url = url;
    state.webhook.enabled = enabled;
    await this.json(route, 200, this.webhookStatusPayload(slug, state));
  }

  private async handleWebhookStatus(route: Route): Promise<void> {
    const requestUrl = new URL(route.request().url());
    const slug = extractSlugFromPath(requestUrl.pathname);
    if (!slug) {
      await this.error(route, 400, 'Invalid slug');
      return;
    }
    const state = this.events.get(slug);
    if (!state) {
      await this.error(route, 404, 'Event not found');
      return;
    }
    const organizerToken = route.request().headers()['x-organizer-token'] || requestUrl.searchParams.get('organizer_token') || '';
    if (!organizerToken || organizerToken !== state.organizerToken) {
      await this.error(route, 401, 'Invalid organizer token');
      return;
    }
    await this.json(route, 200, this.webhookStatusPayload(slug, state));
  }

  private async handleWebhookTest(route: Route): Promise<void> {
    const requestUrl = new URL(route.request().url());
    const slug = extractSlugFromPath(requestUrl.pathname);
    if (!slug) {
      await this.error(route, 400, 'Invalid slug');
      return;
    }
    const state = this.events.get(slug);
    if (!state) {
      await this.error(route, 404, 'Event not found');
      return;
    }
    const payload = this.parseJson<{ organizer_token?: string }>(route);
    if (!payload.organizer_token || payload.organizer_token !== state.organizerToken) {
      await this.error(route, 401, 'Invalid organizer token');
      return;
    }
    if (!state.webhook || !state.webhook.enabled || !state.webhook.url) {
      await this.error(route, 400, 'webhook is not configured');
      return;
    }
    this.recordWebhookDelivery(state, 'webhook.test');
    await this.json(route, 200, this.webhookStatusPayload(slug, state));
  }

  private recordWebhookDelivery(state: EventState, eventName: string) {
    if (!state.webhook || !state.webhook.enabled || !state.webhook.url) {
      return;
    }
    state.webhook.delivery_count += 1;
    state.webhook.last_event = eventName;
    state.webhook.last_status = 'delivered';
    state.webhook.last_http_status = 204;
    state.webhook.last_error = '';
    state.webhook.last_delivered_at = this.nowISO();
  }

  private webhookStatusPayload(slug: string, state: EventState) {
    const webhook = state.webhook;
    return {
      slug,
      configured: Boolean(webhook && webhook.url),
      enabled: webhook?.enabled ?? false,
      url: webhook?.url ?? '',
      delivery_count: webhook?.delivery_count ?? 0,
      last_event: webhook?.last_event ?? '',
      last_status: webhook?.last_status ?? '',
      last_http_status: webhook?.last_http_status ?? 0,
      last_error: webhook?.last_error ?? '',
      last_delivered_at: webhook?.last_delivered_at ?? null
    };
  }

  private buildReminderStatusPayload(slug: string, state: EventState) {
    const reminders = state.reminders;
    const deadline = reminders?.deadline_utc ? new Date(reminders.deadline_utc) : null;
    const now = this.nowDate();
    let status: 'none' | 'scheduled' | 'due_soon' | 'overdue' = 'none';
    if (deadline && !Number.isNaN(deadline.getTime())) {
      if (now.getTime() > deadline.getTime()) {
        status = 'overdue';
      } else if (deadline.getTime() - now.getTime() <= 24 * 60 * 60 * 1000) {
        status = 'due_soon';
      } else {
        status = 'scheduled';
      }
    }
    return {
      slug,
      configured: Boolean(reminders),
      enabled: reminders?.enabled ?? false,
      status,
      non_respondent_count: this.nonRespondentCount(state),
      sent_count: reminders?.sent_count ?? 0,
      last_sent_at: reminders?.last_sent_at ?? null,
      deadline_utc: reminders?.deadline_utc ?? '',
      cadence: reminders?.cadence ?? '',
      in_app_reminder_supported: true
    };
  }

  private nonRespondentCount(state: EventState): number {
    let count = 0;
    for (const [participantId] of state.participants.entries()) {
      if (state.hiddenParticipants.has(participantId)) {
        continue;
      }
      const selectedSlots = state.availabilityByParticipant.get(participantId) || [];
      const cannotMakeSlots = state.cannotMakeByParticipant.get(participantId) || [];
      if (selectedSlots.length === 0 && cannotMakeSlots.length === 0) {
        count += 1;
      }
    }
    return count;
  }

  private async handleUpdateParticipant(route: Route): Promise<void> {
    const requestUrl = new URL(route.request().url());
    const slug = extractSlugFromPath(requestUrl.pathname);
    const match = requestUrl.pathname.match(/^\/api\/events\/[^/]+\/participants\/([^/]+)$/);
    const participantId = match ? decodeURIComponent(match[1]) : '';
    if (!slug || !participantId) {
      await this.error(route, 400, 'Invalid URL');
      return;
    }
    const state = this.events.get(slug);
    if (!state) {
      await this.error(route, 404, 'Event not found');
      return;
    }
    const participantRecord = state.participants.get(participantId);
    if (!participantRecord) {
      await this.error(route, 404, 'Participant not found');
      return;
    }

    const payload = this.parseJson<{ name?: string; edit_token?: string }>(route);
    if (!payload.edit_token || payload.edit_token !== participantRecord.editToken) {
      await this.error(route, 401, 'Invalid edit token');
      return;
    }
    const trimmedName = (payload.name || '').trim();
    if (!trimmedName) {
      await this.error(route, 400, 'name is required');
      return;
    }

    participantRecord.participant.name = trimmedName;
    participantRecord.participant.anonymous = false;
    await this.json(route, 200, { participant: participantRecord.participant });
  }

  private async handleReplaceAvailability(route: Route): Promise<void> {
    const requestUrl = new URL(route.request().url());
    const slug = extractSlugFromPath(requestUrl.pathname);
    const participantId = extractParticipantId(requestUrl.pathname);
    if (!slug || !participantId) {
      await this.error(route, 400, 'Invalid URL');
      return;
    }

    const state = this.events.get(slug);
    if (!state) {
      await this.error(route, 404, 'Event not found');
      return;
    }
    const participantRecord = state.participants.get(participantId);
    if (!participantRecord) {
      await this.error(route, 404, 'Participant not found');
      return;
    }

    const payload = this.parseJson<AvailabilityInput>(route);
    if (!payload.edit_token || payload.edit_token !== participantRecord.editToken) {
      await this.error(route, 401, 'Invalid edit token');
      return;
    }
    participantRecord.participant.timezone = (payload.timezone || '').trim() || participantRecord.participant.timezone;

    const validSlots = new Set(state.eventSlots.map((slot) => slot.slot_start_utc));
    const nextSlotsRaw = Array.isArray(payload.slot_start_utc) ? payload.slot_start_utc : [];
    const nextSlots = [...new Set(nextSlotsRaw.filter((slot) => typeof slot === 'string').filter((slot) => validSlots.has(slot)))].sort((a, b) =>
      a.localeCompare(b)
    );
    const nextCannotMakeRaw = Array.isArray(payload.cannot_make_slot_start_utc) ? payload.cannot_make_slot_start_utc : [];
    const nextCannotMake = [...new Set(nextCannotMakeRaw.filter((slot) => typeof slot === 'string').filter((slot) => validSlots.has(slot)))].sort((a, b) =>
      a.localeCompare(b)
    );
    state.availabilityByParticipant.set(participantId, nextSlots);
    state.cannotMakeByParticipant.set(participantId, nextCannotMake);
    this.recordWebhookDelivery(state, 'availability.updated');

    await this.json(route, 200, {
      updated_slots: nextSlots.length,
      heatmap: this.buildHeatmap(state)
    });
  }

  private async handleHideParticipant(route: Route): Promise<void> {
    const requestUrl = new URL(route.request().url());
    const slug = extractSlugFromPath(requestUrl.pathname);
    if (!slug) {
      await this.error(route, 400, 'Invalid slug');
      return;
    }
    const match = requestUrl.pathname.match(/^\/api\/events\/[^/]+\/participants\/([^/]+)\/hide$/);
    const participantId = match ? decodeURIComponent(match[1]) : '';
    if (!participantId) {
      await this.error(route, 400, 'Invalid participant');
      return;
    }

    const state = this.events.get(slug);
    if (!state) {
      await this.error(route, 404, 'Event not found');
      return;
    }

    const payload = this.parseJson<AvailabilityInput>(route);
    const record = state.participants.get(participantId);
    if (!record || !payload.edit_token || payload.edit_token !== record.editToken) {
      await this.error(route, 401, 'Invalid edit token');
      return;
    }

    state.hiddenParticipants.add(participantId);
    await this.json(route, 200, { status: 'hidden' });
  }

  private async handleLockEvent(route: Route): Promise<void> {
    const requestUrl = new URL(route.request().url());
    const slug = extractSlugFromPath(requestUrl.pathname);
    if (!slug) {
      await this.error(route, 400, 'Invalid slug');
      return;
    }
    const state = this.events.get(slug);
    if (!state) {
      await this.error(route, 404, 'Event not found');
      return;
    }

    const payload = this.parseJson<{ organizer_token?: string; slot_start_utc?: string; slot_start_utc_list?: string[] }>(route);
    if (!payload.organizer_token || payload.organizer_token !== state.organizerToken) {
      await this.error(route, 401, 'Invalid organizer token');
      return;
    }
    const inputSlots = payload.slot_start_utc_list && payload.slot_start_utc_list.length > 0
      ? payload.slot_start_utc_list
      : payload.slot_start_utc
        ? [payload.slot_start_utc]
        : [];
    const uniqueSlots = [...new Set(inputSlots)];
    const validSlots = uniqueSlots.map((slotStartUTC) => state.eventSlots.find((item) => item.slot_start_utc === slotStartUTC));
    if (validSlots.some((slot) => !slot)) {
      await this.error(route, 404, 'Slot not found');
      return;
    }

    state.event.is_locked = true;
    state.event.locked_slot_start_utc_list = uniqueSlots;
    state.event.locked_slot_start_utc = validSlots[0]?.slot_start_utc || null;
    state.event.locked_slot_end_utc = validSlots[0]?.slot_end_utc || null;
    this.recordWebhookDelivery(state, 'poll.completed');

    await this.json(route, 200, {
      event: {
        is_locked: true,
        locked_slot_start_utc: state.event.locked_slot_start_utc,
        locked_slot_end_utc: state.event.locked_slot_end_utc,
        locked_slot_start_utc_list: uniqueSlots
      }
    });
  }

  private async handleICS(route: Route): Promise<void> {
    const requestUrl = new URL(route.request().url());
    const slug = extractSlugFromPath(requestUrl.pathname);
    if (!slug) {
      await this.error(route, 400, 'Invalid slug');
      return;
    }
    const state = this.events.get(slug);
    if (!state) {
      await this.error(route, 404, 'Event not found');
      return;
    }
    if (!state.event.is_locked || !state.event.locked_slot_start_utc || !state.event.locked_slot_end_utc) {
      await this.error(route, 404, 'ICS is only available for locked events');
      return;
    }
    const body = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//whenwemeet.io//EN',
      'BEGIN:VEVENT',
      `UID:${state.event.id}@whenwemeet.io`,
      `DTSTART:${state.event.locked_slot_start_utc.replace(/[-:]/g, '').replace('.000', '').replace('Z', 'Z')}`,
      `DTEND:${state.event.locked_slot_end_utc.replace(/[-:]/g, '').replace('.000', '').replace('Z', 'Z')}`,
      `SUMMARY:${state.event.title}`,
      'END:VEVENT',
      'END:VCALENDAR'
    ].join('\r\n');
    await route.fulfill({
      status: 200,
      headers: { 'Content-Type': 'text/calendar; charset=utf-8' },
      body
    });
  }

  private async handleResultsImage(route: Route): Promise<void> {
    const requestUrl = new URL(route.request().url());
    const slug = extractSlugFromPath(requestUrl.pathname);
    if (!slug) {
      await this.error(route, 400, 'Invalid slug');
      return;
    }
    const state = this.events.get(slug);
    if (!state) {
      await this.error(route, 404, 'Event not found');
      return;
    }
    await route.fulfill({
      status: 200,
      headers: {
        'Content-Type': 'image/png',
        'Cache-Control': 'public, max-age=60, s-maxage=600, stale-while-revalidate=300'
      },
      body: MOCK_OG_PNG
    });
  }

  private buildHeatmap(state: EventState): HeatmapSlot[] {
    const countBySlot = new Map<string, number>();
    const cannotMakeBySlot = new Map<string, number>();
    for (const slot of state.eventSlots) {
      countBySlot.set(slot.slot_start_utc, 0);
      cannotMakeBySlot.set(slot.slot_start_utc, 0);
    }

    for (const [participantId, selectedSlots] of state.availabilityByParticipant.entries()) {
      if (state.hiddenParticipants.has(participantId)) {
        continue;
      }
      for (const slot of selectedSlots) {
        if (!countBySlot.has(slot)) {
          continue;
        }
        countBySlot.set(slot, (countBySlot.get(slot) || 0) + 1);
      }
    }

    for (const [participantId, selectedSlots] of state.cannotMakeByParticipant.entries()) {
      if (state.hiddenParticipants.has(participantId)) {
        continue;
      }
      for (const slot of selectedSlots) {
        if (!cannotMakeBySlot.has(slot)) {
          continue;
        }
        cannotMakeBySlot.set(slot, (cannotMakeBySlot.get(slot) || 0) + 1);
      }
    }

    return state.eventSlots.map((slot) => {
      const count = countBySlot.get(slot.slot_start_utc) || 0;
      const cannotMakeCount = cannotMakeBySlot.get(slot.slot_start_utc) || 0;
      return {
        slot_start_utc: slot.slot_start_utc,
        slot_end_utc: slot.slot_end_utc,
        count,
        available_count: count,
        if_needed_count: 0,
        cannot_make_count: cannotMakeCount
      };
    });
  }

  private buildSlotVotes(state: EventState): Record<string, SlotVote[]> {
    const votes: Record<string, SlotVote[]> = {};
    for (const slot of state.eventSlots) {
      const voters: SlotVote[] = [];
      for (const [participantId, participantState] of state.participants.entries()) {
        if (state.hiddenParticipants.has(participantId)) {
          continue;
        }
        const selected = state.availabilityByParticipant.get(participantId) || [];
        if (!selected.includes(slot.slot_start_utc)) {
          continue;
        }
        voters.push({
          participant_id: participantId,
          name: participantState.participant.name,
          anonymous: participantState.participant.anonymous
        });
      }
      votes[slot.slot_start_utc] = voters;
    }
    return votes;
  }

  private parseJson<T>(route: Route): T {
    const body = route.request().postData() || '{}';
    try {
      return JSON.parse(body) as T;
    } catch {
      return {} as T;
    }
  }

  private async json(route: Route, status: number, payload: unknown): Promise<void> {
    await route.fulfill({
      status,
      headers: {
        'Content-Type': 'application/json; charset=utf-8'
      },
      body: JSON.stringify(payload)
    });
  }

  private async error(route: Route, status: number, message: string): Promise<void> {
    await this.json(route, status, { error: message });
  }
}
