import { expect, type BrowserContext, type Route } from '@playwright/test';
import { formatInTimeZone, fromZonedTime } from 'date-fns-tz';

type EventType = 'one_time' | 'recurring';

type EventRecord = {
  id: string;
  slug: string;
  title: string;
  event_type: EventType;
  event_timezone: string;
  slot_duration_minutes: number;
  allow_if_needed: boolean;
  anonymous_mode: boolean;
  require_contact?: boolean;
  contact_label?: string;
  require_comment?: boolean;
  comment_label?: string;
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
  contact_value?: string;
  organizer_note?: string;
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

type CreateEventPayload = {
  title?: string;
  event_type?: EventType;
  event_timezone?: string;
  slot_duration_minutes?: number;
  allow_if_needed?: boolean;
  anonymous_mode?: boolean;
  require_contact?: boolean;
  contact_label?: string;
  require_comment?: boolean;
  comment_label?: string;
  access_passcode?: string;
  any_time?: boolean;
  one_time_dates?: string[];
  recurring_weekdays?: number[];
  daily_start_time?: string;
  daily_end_time?: string;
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
  contact_value?: string;
  organizer_note?: string;
};

type AvailabilityInput = {
  timezone?: string;
  edit_token?: string;
  slot_start_utc?: string[];
  if_needed_slot_start_utc?: string[];
  cannot_make_slot_start_utc?: string[];
};


type EventState = {
  event: EventRecord;
  accessPasscode: string;
  organizerToken: string;
  eventSlots: EventSlot[];
  participants: Map<string, { participant: Participant; editToken: string }>;
  availabilityByParticipant: Map<string, string[]>;
  ifNeededByParticipant: Map<string, string[]>;
  cannotMakeByParticipant: Map<string, string[]>;
  hiddenParticipants: Set<string>;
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
  allowIfNeeded?: boolean;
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

function buildAnyTimeSeedSlots(payload: CreateEventPayload): SeedSlot[] {
  const type = payload.event_type === 'recurring' ? 'recurring' : 'one_time';
  const durationMinutes = normalizeDurationMinutes(payload.slot_duration_minutes);
  const startMinutes = parseTimeToMinutes(payload.daily_start_time || '09:00');
  const endMinutes = parseTimeToMinutes(payload.daily_end_time || '17:00');
  if (endMinutes - startMinutes < durationMinutes) {
    return [];
  }

  const dates =
    type === 'one_time'
      ? (Array.isArray(payload.one_time_dates) ? payload.one_time_dates.filter((value) => /^\d{4}-\d{2}-\d{2}$/.test(value)) : [])
      : (Array.isArray(payload.recurring_weekdays)
          ? payload.recurring_weekdays
              .filter((value) => Number.isInteger(value))
              .map((value) => weekdayToSeedDate(value))
          : []);

  const slots: SeedSlot[] = [];
  for (const date of dates) {
    for (let current = startMinutes; current + durationMinutes <= endMinutes; current += durationMinutes) {
      slots.push({
        date,
        time: formatMinutes(current)
      });
    }
  }
  return slots;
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

export class MockApiServer {
  private readonly events = new Map<string, EventState>();
  private readonly nowMs: () => number;
  private eventCounter = 0;
  private participantCounter = 0;

  constructor(
    options: {
      nowMs?: number;
    } = {}
  ) {
    if (typeof options.nowMs === 'number') {
      const fixedNow = options.nowMs;
      this.nowMs = () => fixedNow;
    } else {
      this.nowMs = () => Date.now();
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
      allowIfNeeded: Boolean(input.allowIfNeeded),
      accessPasscode: input.accessPasscode
    });
    this.events.set(slug, state);
    return slug;
  }

  getParticipantVotesByName(slug: string, name: string): {
    participantId: string;
    timezone: string;
    available: string[];
    ifNeeded: string[];
    cannotMake: string[];
  } | null {
    const state = this.events.get(slug);
    if (!state) {
      return null;
    }
    for (const [participantId, entry] of state.participants.entries()) {
      if (state.hiddenParticipants.has(participantId)) {
        continue;
      }
      if (entry.participant.name !== name) {
        continue;
      }
      return {
        participantId,
        timezone: entry.participant.timezone,
        available: [...(state.availabilityByParticipant.get(participantId) || [])].sort((a, b) => a.localeCompare(b)),
        ifNeeded: [...(state.ifNeededByParticipant.get(participantId) || [])].sort((a, b) => a.localeCompare(b)),
        cannotMake: [...(state.cannotMakeByParticipant.get(participantId) || [])].sort((a, b) => a.localeCompare(b)),
      };
    }
    return null;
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
    requireContact?: boolean;
    contactLabel?: string;
    requireComment?: boolean;
    commentLabel?: string;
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
      require_contact: Boolean(input.requireContact),
      contact_label: (input.contactLabel || '').trim(),
      require_comment: Boolean(input.requireComment),
      comment_label: (input.commentLabel || '').trim(),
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
      ifNeededByParticipant: new Map(),
      cannotMakeByParticipant: new Map(),
      hiddenParticipants: new Set()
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

    if (method === 'GET' && path === '/api/templates') {
      await this.json(route, 200, { templates: MOCK_TEMPLATES });
      return;
    }

    if (method === 'GET' && path === '/api/events/slug-availability') {
      const slug = url.searchParams.get('slug') || '';
      const valid = /^[a-z0-9][a-z0-9-]{2,63}$/.test(slug);
      await this.json(route, 200, valid ? { available: !this.events.has(slug) } : { available: false, reason: 'Invalid slug format' });
      return;
    }

    if (method === 'GET' && /^\/api\/events\/[^/]+$/.test(path)) {
      await this.handleGetEvent(route);
      return;
    }

    if (method === 'PATCH' && /^\/api\/events\/[^/]+$/.test(path)) {
      await this.handleUpdateEvent(route);
      return;
    }

    if (method === 'DELETE' && /^\/api\/events\/[^/]+$/.test(path)) {
      await this.handleDeleteEvent(route);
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

    if (method === 'POST' && /^\/api\/events\/[^/]+\/restore-organizer$/.test(path)) {
      await this.handleRestoreOrganizer(route);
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

    if ((method === 'POST' || method === 'PUT') && /^\/api\/events\/[^/]+\/lock$/.test(path)) {
      await this.handleLockEvent(route);
      return;
    }

    if (method === 'GET' && /^\/api\/events\/[^/]+\/ics$/.test(path)) {
      await this.handleICS(route);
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
      await this.json(route, 201, { ok: true });
      return;
    }

    // The app called something the mock does not implement: either a route the real API
    // (functions/api) lacks too, or a gap in this mock. Both are bugs, so fail the test.
    expect.soft(`${method} ${path}`, 'Unhandled route in e2e/support/mockApi.ts').toBe('a route the mock API handles');
    await this.error(route, 404, `Unhandled route: ${method} ${path}`);
  }

  private async handleCreateEvent(route: Route): Promise<void> {
    const payload = this.parseJson<CreateEventPayload>(route);
    const slots = payload.any_time ? buildAnyTimeSeedSlots(payload) : toSeedSlots(payload);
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
      requireContact: Boolean(payload.require_contact),
      contactLabel: payload.contact_label,
      requireComment: Boolean(payload.require_comment),
      commentLabel: payload.comment_label,
      accessPasscode: payload.access_passcode
    });

    this.events.set(slug, state);

    await this.json(route, 201, this.createdEventPayload(route, state));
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
    const participantId = reqHeaders['x-participant-id'];
    const editToken = reqHeaders['x-edit-token'];
    const isOrganizerView = this.isOrganizer(route, state);
    let authorizedParticipantId: string | null = null;

    let myAvailability: string[] = [];
    let myIfNeededAvailability: string[] = [];
    let myCannotMakeAvailability: string[] = [];
    if (participantId || editToken) {
      if (!participantId) {
        await this.error(route, 401, 'participant_id is required');
        return;
      }
      if (state.hiddenParticipants.has(participantId)) {
        await this.error(route, 404, 'not found');
        return;
      }
      const record = state.participants.get(participantId);
      if (!record || (editToken && record.editToken !== editToken)) {
        await this.error(route, 401, 'Invalid participant credentials');
        return;
      }
      authorizedParticipantId = participantId;
      myAvailability = state.availabilityByParticipant.get(participantId) || [];
      myIfNeededAvailability = state.ifNeededByParticipant.get(participantId) || [];
      myCannotMakeAvailability = state.cannotMakeByParticipant.get(participantId) || [];
    }

    // Contact and note are for the organizer only; names are visible to everyone.
    const participants = [...state.participants.entries()]
      .filter(([participantId]) => !state.hiddenParticipants.has(participantId))
      .map(([, entry]) => ({
        ...entry.participant,
        contact_value: isOrganizerView ? entry.participant.contact_value : undefined,
        organizer_note: isOrganizerView ? entry.participant.organizer_note : undefined
      }));

    // Flat, like the real GET (functions/api/events/[slug].js); the client normalizes it.
    const payload = {
      ...state.event,
      is_organizer: isOrganizerView,
      current_participant_id: authorizedParticipantId,
      my_availability: myAvailability,
      my_if_needed_availability: myIfNeededAvailability,
      my_cannot_make_availability: myCannotMakeAvailability,
      slots: state.eventSlots,
      participants,
      heatmap: this.buildHeatmap(state),
      locked_slots: state.eventSlots
        .filter((slot) => state.event.locked_slot_start_utc_list.includes(slot.slot_start_utc))
        .map((slot) => ({ event_id: state.event.id, slot_start_utc: slot.slot_start_utc, slot_end_utc: slot.slot_end_utc })),
      ...(isOrganizerView ? { slot_votes: this.buildSlotVotes(state) } : {})
    };

    await this.json(route, 200, payload);
  }

  private async handleRestoreOrganizer(route: Route): Promise<void> {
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
    const payload = this.parseJson<{ token?: string }>(route);
    if ((payload.token || '').trim() !== state.organizerToken) {
      await this.error(route, 401, 'Invalid organizer token');
      return;
    }
    await this.json(route, 200, { status: 'restored', slug });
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
    const organizerToken = (route.request().headers()['x-organizer-token'] || '').trim();
    const organizerBypass = organizerToken !== '' && organizerToken === state.organizerToken;
    const requiredPasscode = (state.accessPasscode || '').trim();
    if (!organizerBypass && requiredPasscode && (payload.access_passcode || '').trim() !== requiredPasscode) {
      await this.error(route, 400, 'invalid access_passcode');
      return;
    }
    if (!organizerBypass && state.event.require_contact && (payload.contact_value || '').trim() === '') {
      await this.error(route, 400, 'contact_value is required');
      return;
    }
    if (!organizerBypass && state.event.require_comment && (payload.organizer_note || '').trim() === '') {
      await this.error(route, 400, 'organizer_note is required');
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
      contact_value: (payload.contact_value || '').trim() || undefined,
      organizer_note: (payload.organizer_note || '').trim() || undefined,
      anonymous,
      created_at: this.nowISO()
    };

    state.participants.set(participantId, {
      participant,
      editToken
    });
    state.availabilityByParticipant.set(participantId, []);
    state.cannotMakeByParticipant.set(participantId, []);

    await this.json(route, 201, {
      id: participant.id,
      name: participant.name,
      timezone: participant.timezone,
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

    if (!this.isOrganizer(route, state)) {
      await this.error(route, 401, 'Unauthorized');
      return;
    }
    const nextSlug = this.nextSlug();
    const duplicatedTitle = `${state.event.title} (copy)`;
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
      requireContact: state.event.require_contact,
      contactLabel: state.event.contact_label,
      requireComment: state.event.require_comment,
      commentLabel: state.event.comment_label,
      accessPasscode: state.accessPasscode
    });
    this.events.set(nextSlug, duplicated);

    await this.json(route, 201, { ...this.createdEventPayload(route, duplicated), source_slug: slug });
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

    const payload = this.parseJson<{ name?: string }>(route);
    const headers = route.request().headers();
    const isSelf = headers['x-participant-id'] === participantId && headers['x-edit-token'] === participantRecord.editToken;
    if (!isSelf && !this.isOrganizer(route, state)) {
      await this.error(route, 401, 'Unauthorized');
      return;
    }
    const trimmedName = (payload.name || '').trim();
    if (!trimmedName) {
      await this.error(route, 400, 'name is required');
      return;
    }

    participantRecord.participant.name = trimmedName;
    participantRecord.participant.anonymous = false;
    const { id, event_id, name, timezone, created_at } = participantRecord.participant;
    await this.json(route, 200, { participant: { id, event_id, name, timezone, created_at } });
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
    if (!this.isParticipant(route, participantId, participantRecord.editToken)) {
      await this.error(route, 401, 'Invalid edit token');
      return;
    }
    participantRecord.participant.timezone = (payload.timezone || '').trim() || participantRecord.participant.timezone;

    const validSlots = new Set(state.eventSlots.map((slot) => slot.slot_start_utc));
    const nextSlotsRaw = Array.isArray(payload.slot_start_utc) ? payload.slot_start_utc : [];
    const nextSlots = [...new Set(nextSlotsRaw.filter((slot) => typeof slot === 'string').filter((slot) => validSlots.has(slot)))].sort((a, b) =>
      a.localeCompare(b)
    );
    const nextIfNeededRaw = Array.isArray(payload.if_needed_slot_start_utc) ? payload.if_needed_slot_start_utc : [];
    const nextIfNeeded = [...new Set(nextIfNeededRaw.filter((slot) => typeof slot === 'string').filter((slot) => validSlots.has(slot)))].sort((a, b) =>
      a.localeCompare(b)
    );
    const nextCannotMakeRaw = Array.isArray(payload.cannot_make_slot_start_utc) ? payload.cannot_make_slot_start_utc : [];
    const nextCannotMake = [...new Set(nextCannotMakeRaw.filter((slot) => typeof slot === 'string').filter((slot) => validSlots.has(slot)))].sort((a, b) =>
      a.localeCompare(b)
    );
    state.availabilityByParticipant.set(participantId, nextSlots);
    state.ifNeededByParticipant.set(participantId, nextIfNeeded);
    state.cannotMakeByParticipant.set(participantId, nextCannotMake);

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
    if (!record || !this.isParticipant(route, participantId, record.editToken)) {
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

    const payload = this.parseJson<{ slot_start_utc?: string; slot_start_utc_list?: string[] }>(route);
    if (!this.isOrganizer(route, state)) {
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

    await this.json(route, 200, {
      ok: true,
      is_locked: true,
      locked_slots: validSlots.map((slot) => ({ slot_start_utc: slot?.slot_start_utc, slot_end_utc: slot?.slot_end_utc }))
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


  private buildHeatmap(state: EventState): HeatmapSlot[] {
    const countBySlot = new Map<string, number>();
    const ifNeededBySlot = new Map<string, number>();
    const cannotMakeBySlot = new Map<string, number>();
    for (const slot of state.eventSlots) {
      countBySlot.set(slot.slot_start_utc, 0);
      ifNeededBySlot.set(slot.slot_start_utc, 0);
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

    for (const [participantId, selectedSlots] of state.ifNeededByParticipant.entries()) {
      if (state.hiddenParticipants.has(participantId)) {
        continue;
      }
      for (const slot of selectedSlots) {
        if (!ifNeededBySlot.has(slot)) {
          continue;
        }
        ifNeededBySlot.set(slot, (ifNeededBySlot.get(slot) || 0) + 1);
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
      const availableCount = countBySlot.get(slot.slot_start_utc) || 0;
      const ifNeededCount = ifNeededBySlot.get(slot.slot_start_utc) || 0;
      const cannotMakeCount = cannotMakeBySlot.get(slot.slot_start_utc) || 0;
      return {
        slot_start_utc: slot.slot_start_utc,
        slot_end_utc: slot.slot_end_utc,
        count: availableCount + ifNeededCount,
        available_count: availableCount,
        if_needed_count: ifNeededCount,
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

  // The real API reads X-Participant-Id / X-Edit-Token (or its HttpOnly cookie), never the body.
  private isParticipant(route: Route, participantId: string, editToken: string): boolean {
    const headers = route.request().headers();
    return headers['x-participant-id'] === participantId && headers['x-edit-token'] === editToken;
  }

  private isOrganizer(route: Route, state: EventState): boolean {
    const headers = route.request().headers();
    const token = headers['x-organizer-token'];
    return Boolean(token) && token === state.organizerToken;
  }

  // POST /api/events and POST /api/events/:slug/duplicate (functions/api/events.js).
  private createdEventPayload(route: Route, state: EventState) {
    const { id, slug, title, event_type, event_timezone, created_at } = state.event;
    return {
      id,
      slug,
      organizer_token: state.organizerToken,
      url: `${new URL(route.request().url()).origin}/e/${slug}`,
      event: { id, slug, title, event_type, event_timezone, created_at }
    };
  }

  private async handleUpdateEvent(route: Route): Promise<void> {
    const slug = extractSlugFromPath(new URL(route.request().url()).pathname);
    const state = slug ? this.events.get(slug) : undefined;
    if (!state) {
      await this.error(route, 404, 'Event not found');
      return;
    }
    if (!this.isOrganizer(route, state)) {
      await this.error(route, 401, 'Unauthorized');
      return;
    }
    const payload = this.parseJson<{ title?: string }>(route);
    if (payload.title !== undefined) {
      const title = typeof payload.title === 'string' ? payload.title.trim() : '';
      if (!title || title.length > 200) {
        await this.error(route, 400, 'Invalid title');
        return;
      }
      state.event.title = title;
    } else {
      await this.error(route, 400, 'No updates provided');
      return;
    }
    await this.json(route, 200, { event: state.event });
  }

  private async handleDeleteEvent(route: Route): Promise<void> {
    const slug = extractSlugFromPath(new URL(route.request().url()).pathname);
    const state = slug ? this.events.get(slug) : undefined;
    if (!slug || !state) {
      await this.error(route, 404, 'Event not found');
      return;
    }
    if (!this.isOrganizer(route, state)) {
      await this.error(route, 401, 'Unauthorized');
      return;
    }
    this.events.delete(slug);
    await this.json(route, 200, { ok: true });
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
