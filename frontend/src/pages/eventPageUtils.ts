import { formatInTimeZone } from 'date-fns-tz';

import { ApiError } from '../api/client';
import { getDateFnsLocale, type Locale } from '../lib/i18n';
import type { EventRecord, EventSlot, EventView, HeatmapSlot, Participant } from '../types/api';

export type Credentials = {
  participantId: string;
  editToken?: string;
};

export type SlotVoteState = 'none' | 'available' | 'if_needed' | 'cannot_make';
export type LiveSyncTransport = 'sse' | 'long_poll' | 'polling' | 'manual';
export type OrganizerSharePrimaryVariant = 'share_event' | 'copy_link' | 'share';

export const LONG_POLL_TIMEOUT_MS = 25000;
export const LONG_POLL_MIN_TIMEOUT_MS = 1000;
export const LONG_POLL_MAX_TIMEOUT_MS = 45000;
export const LONG_POLL_IDLE_DELAY_MS = 500;
export const LONG_POLL_RETRY_BASE_DELAY_MS = 2500;
export const LONG_POLL_RETRY_MAX_DELAY_MS = 15000;
export const LONG_POLL_JITTER_RATIO = 0.2;
export const EXPIRY_URGENCY_DAYS = 3;

export function getDaysUntilExpiry(expiresAt: string | null | undefined): number | null {
  if (!expiresAt) {
    return null;
  }
  const expiryMs = new Date(expiresAt).getTime();
  if (!Number.isFinite(expiryMs)) {
    return null;
  }
  const diffMs = expiryMs - Date.now();
  return Math.max(0, Math.ceil(diffMs / (1000 * 60 * 60 * 24)));
}

export function isMissingEventError(error: unknown): boolean {
  if (!error) {
    return false;
  }
  if (error instanceof ApiError) {
    return error.status === 404 || error.status === 410;
  }
  if (typeof error === 'string') {
    const normalized = error.toLowerCase();
    return normalized.includes('not found') || normalized.includes('deleted') || normalized.includes('expired');
  }
  if (error instanceof Error) {
    const normalized = error.message.toLowerCase();
    return normalized.includes('not found') || normalized.includes('deleted') || normalized.includes('expired');
  }
  return false;
}

export function toSelectionKey(availableSlots: string[], ifNeededSlots: string[], cannotMakeSlots: string[]): string {
  const available = availableSlots.slice().sort().join('|');
  const ifNeeded = ifNeededSlots.slice().sort().join('|');
  const cannotMake = cannotMakeSlots.slice().sort().join('|');
  if (!available && !ifNeeded && !cannotMake) {
    return '';
  }
  return `${available}::${ifNeeded}::${cannotMake}`;
}

/** Inverse of toSelectionKey. */
export function fromSelectionKey(key: string): { available: string[]; ifNeeded: string[]; cannotMake: string[] } {
  if (!key) {
    return { available: [], ifNeeded: [], cannotMake: [] };
  }
  const [available = '', ifNeeded = '', cannotMake = ''] = key.split('::');
  const list = (value: string) => (value ? value.split('|') : []);
  return { available: list(available), ifNeeded: list(ifNeeded), cannotMake: list(cannotMake) };
}

export function withJitter(delayMs: number): number {
  if (!Number.isFinite(delayMs) || delayMs <= 0) {
    return LONG_POLL_RETRY_BASE_DELAY_MS;
  }
  const delta = Math.max(1, Math.round(delayMs * LONG_POLL_JITTER_RATIO));
  const min = Math.max(100, delayMs - delta);
  const max = delayMs + delta;
  return Math.floor(min + Math.random() * (max - min + 1));
}

export function clampPollDelay(delayMs: number, fallback: number): number {
  if (!Number.isFinite(delayMs) || delayMs <= 0) {
    return fallback;
  }
  return Math.max(100, Math.min(Math.round(delayMs), LONG_POLL_RETRY_MAX_DELAY_MS));
}

export function buildFinalizeIdempotencyKey(slug: string, slotStartsUTC: string[]): string {
  const normalized = [...slotStartsUTC].sort().join(',');
  return `lock:${slug}:${normalized || 'none'}`;
}

type FlatEdgeEventView = Partial<EventRecord> & {
  event_slots?: EventSlot[];
  slots?: EventSlot[];
  participants?: Participant[];
  heatmap?: HeatmapSlot[];
  my_availability?: string[];
  my_if_needed_availability?: string[];
  my_cannot_make_availability?: string[];
  slot_votes?: EventView['slot_votes'];
  participant_count?: number;
  is_organizer?: boolean;
  is_organizer_view?: boolean;
};

export function normalizeEventView(data: EventView | FlatEdgeEventView): EventView {
  if ('event' in data && data.event) {
    return {
      ...data,
      event: {
        ...data.event,
        locked_slot_start_utc_list: data.event.locked_slot_start_utc_list ?? []
      },
      event_slots: data.event_slots ?? [],
      participants: data.participants ?? [],
      heatmap: data.heatmap ?? [],
      my_availability: data.my_availability ?? [],
      my_if_needed_availability: data.my_if_needed_availability ?? [],
      my_cannot_make_availability: data.my_cannot_make_availability ?? [],
      slot_votes: data.slot_votes ?? {}
    };
  }

  const flat = data as FlatEdgeEventView;
  return {
    event: {
      id: flat.id ?? '',
      slug: flat.slug ?? '',
      title: typeof flat.title === 'string' && flat.title.trim() ? flat.title : 'Untitled event',
      background_image_data_url: flat.background_image_data_url,
      event_type: flat.event_type ?? 'one_time',
      event_timezone: flat.event_timezone ?? 'UTC',
      slot_duration_minutes: flat.slot_duration_minutes ?? 30,
      allow_if_needed: flat.allow_if_needed ?? false,
      anonymous_mode: flat.anonymous_mode ?? false,
      require_contact: flat.require_contact ?? false,
      contact_label: flat.contact_label,
      require_comment: flat.require_comment ?? false,
      comment_label: flat.comment_label,
      access_passcode_required: flat.access_passcode_required ?? false,
      start_date: flat.start_date ?? '',
      end_date: flat.end_date ?? '',
      daily_start_time: flat.daily_start_time ?? '08:00',
      daily_end_time: flat.daily_end_time ?? '20:00',
      is_locked: flat.is_locked ?? false,
      locked_slot_start_utc: flat.locked_slot_start_utc ?? null,
      locked_slot_end_utc: flat.locked_slot_end_utc ?? null,
      locked_slot_start_utc_list: flat.locked_slot_start_utc_list ?? [],
      created_at: flat.created_at ?? '',
      expires_at: flat.expires_at ?? ''
    },
    event_slots: flat.event_slots ?? flat.slots ?? [],
    participants: flat.participants ?? [],
    participant_count: flat.participant_count,
    heatmap: flat.heatmap ?? [],
    my_availability: flat.my_availability ?? [],
    my_if_needed_availability: flat.my_if_needed_availability ?? [],
    my_cannot_make_availability: flat.my_cannot_make_availability ?? [],
    slot_votes: flat.slot_votes ?? {},
    is_organizer_view: flat.is_organizer_view ?? flat.is_organizer ?? false
  };
}

export function formatSlotChoice(
  slot: EventSlot,
  counts: HeatmapSlot | undefined,
  timezone: string,
  locale: Locale,
  pick: (en: string, uk: string) => string
): string {
  const startDate = new Date(slot.slot_start_utc);
  const endDate = new Date(slot.slot_end_utc);
  const dayLabel = formatInTimeZone(startDate, timezone, 'EEE d MMM', {
    locale: getDateFnsLocale(locale)
  });
  const startLabel = formatInTimeZone(startDate, timezone, 'HH:mm');
  const endLabel = formatInTimeZone(endDate, timezone, 'HH:mm');
  const baseLabel = `${dayLabel} ${startLabel}-${endLabel}`;
  if (!counts) {
    return baseLabel;
  }
  const ifNeeded = counts.if_needed_count ?? 0;
  const available = counts.available_count ?? Math.max(0, (counts.count ?? 0) - ifNeeded);
  const cannotMake = counts.cannot_make_count ?? 0;
  return `${baseLabel} (${available} ${pick('can make', 'можуть')}, ${ifNeeded} ${pick('if needed', 'якщо потрібно')}, ${cannotMake} ${pick("can't make", 'не можуть')})`;
}

export function formatSlotRange(
  slotStartUtc: string,
  slotDurationMinutes: number,
  timezone: string,
  locale: Locale
): string {
  const startDate = new Date(slotStartUtc);
  const endDate = new Date(startDate.getTime() + slotDurationMinutes * 60_000);
  const dayLabel = formatInTimeZone(startDate, timezone, 'EEE d MMM', {
    locale: getDateFnsLocale(locale)
  });
  const startLabel = formatInTimeZone(startDate, timezone, 'HH:mm');
  const endLabel = formatInTimeZone(endDate, timezone, 'HH:mm');
  return `${dayLabel} ${startLabel}-${endLabel}`;
}

export function parseClockMinutes(value: string): number {
  const [hoursRaw, minutesRaw] = value.split(':');
  const hours = Number.parseInt(hoursRaw || '0', 10);
  const minutes = Number.parseInt(minutesRaw || '0', 10);
  const safeHours = Number.isNaN(hours) ? 0 : hours;
  const safeMinutes = Number.isNaN(minutes) ? 0 : minutes;
  return safeHours * 60 + safeMinutes;
}

export function computeDayWindowMinutes(startTime: string, endTime: string): number {
  const start = parseClockMinutes(startTime);
  const end = parseClockMinutes(endTime);
  if (end > start) {
    return end - start;
  }
  if (end === start) {
    return 24 * 60;
  }
  return end + 24 * 60 - start;
}

export function formatEventLengthText(
  event: EventView['event'],
  eventSlots: EventSlot[],
  displayTimezone: string,
  pick: (en: string, uk: string) => string
): string {
  const uniqueDayCount = new Set(eventSlots.map((slot) => slot.day_key)).size;
  const oneSlotPerDay = eventSlots.length > 0 && eventSlots.length === uniqueDayCount;
  const dayWindowMinutes = computeDayWindowMinutes(event.daily_start_time, event.daily_end_time);
  const looksEntireDay = oneSlotPerDay && dayWindowMinutes > 0 && event.slot_duration_minutes >= dayWindowMinutes;
  if (!looksEntireDay) {
    return `${event.slot_duration_minutes} ${pick('min', 'хв')}`;
  }
  const sampleSlot = [...eventSlots].sort((a, b) => a.slot_start_utc.localeCompare(b.slot_start_utc))[0];
  if (!sampleSlot) {
    return `${event.slot_duration_minutes} ${pick('min', 'хв')}`;
  }
  const startLabel = formatInTimeZone(new Date(sampleSlot.slot_start_utc), displayTimezone, 'HH:mm');
  const endLabel = formatInTimeZone(new Date(sampleSlot.slot_end_utc), displayTimezone, 'HH:mm');
  return `${pick('Entire day', 'Весь день')} ${startLabel}-${endLabel} (${displayTimezone})`;
}

export function organizerConsensusTier(available: number, ifNeeded: number, participantCount: number): number {
  if (participantCount > 0 && available === participantCount) {
    return 3;
  }
  if (participantCount > 0 && available + ifNeeded === participantCount) {
    return 2;
  }
  return 1;
}

export type BestTime = {
  /** Consecutive slots that share exactly the same voters; any of them works equally well. */
  slotStarts: string[];
  startUTC: string;
  endUTC: string;
  available: number;
  ifNeeded: number;
  cannotMake: number;
  /** Voters who did not answer "can make" or "if needed" for this window. */
  missing: string[];
};

type VoterAnswers = { id: string; name: string; availability?: Array<{ slot_start_utc: string; vote_type?: string }> };
type SlotCounts = { slotStartUTC: string; available: number; ifNeeded: number; cannotMake: number };

/**
 * The best windows to meet, best first. Neighbouring slots with the same answers (same counts
 * and, when known, the same voters) are merged into one window, so the list never shows 10:00,
 * 10:30 and 11:00 as three separate "best" times.
 */
export function rankBestTimes(
  slots: SlotCounts[],
  participants: VoterAnswers[],
  slotDurationMinutes: number,
  limit = 3
): BestTime[] {
  const key = (iso: string) => new Date(iso).getTime();
  const answers = participants.map((p) => {
    const byStart = new Map<number, string>();
    for (const a of p.availability || []) byStart.set(key(a.slot_start_utc), a.vote_type || 'available');
    return { p, byStart };
  });
  const haveAnswers = answers.some(({ byStart }) => byStart.size > 0);
  const stepMs = slotDurationMinutes * 60_000;
  const sorted = slots.slice().sort((a, b) => key(a.slotStartUTC) - key(b.slotStartUTC));

  const windows: Array<BestTime & { signature: string; lastMs: number }> = [];
  for (const slot of sorted) {
    if (slot.available + slot.ifNeeded === 0) continue;
    const ms = key(slot.slotStartUTC);
    const willing: string[] = [];
    const missing: string[] = [];
    for (const { p, byStart } of answers) {
      const vote = byStart.get(ms);
      if (vote === 'available' || vote === 'if_needed') willing.push(`${p.id}:${vote}`);
      else missing.push(p.name);
    }
    const signature = `${slot.available}|${slot.ifNeeded}|${slot.cannotMake}|${willing.join(',')}`;
    const last = windows[windows.length - 1];
    if (last && last.signature === signature && last.lastMs + stepMs === ms) {
      last.slotStarts.push(slot.slotStartUTC);
      last.lastMs = ms;
      last.endUTC = new Date(ms + stepMs).toISOString();
      continue;
    }
    windows.push({
      slotStarts: [slot.slotStartUTC],
      startUTC: slot.slotStartUTC,
      endUTC: new Date(ms + stepMs).toISOString(),
      available: slot.available,
      ifNeeded: slot.ifNeeded,
      cannotMake: slot.cannotMake,
      missing: haveAnswers ? missing : [],
      signature,
      lastMs: ms,
    });
  }

  return windows
    .sort((a, b) =>
      b.available - a.available
      || b.ifNeeded - a.ifNeeded
      || a.cannotMake - b.cannotMake
      || b.slotStarts.length - a.slotStarts.length
      || key(a.startUTC) - key(b.startUTC))
    .slice(0, limit)
    .map(({ signature: _s, lastMs: _l, ...rest }) => rest);
}

export function getRecommendationVoteThreshold(participantCount: number): number {
  if (participantCount <= 3) {
    return 2;
  }
  if (participantCount <= 6) {
    return 3;
  }
  return 5;
}

export function googleCalendarAddUrl(title: string, slotStartUtc: string, slotDurationMinutes: number, timezone: string, weekly = false): string {
  const startDate = new Date(slotStartUtc);
  const endDate = new Date(startDate.getTime() + slotDurationMinutes * 60_000);
  const startUtc = formatInTimeZone(startDate, 'UTC', "yyyyMMdd'T'HHmmss'Z'");
  const endUtc = formatInTimeZone(endDate, 'UTC', "yyyyMMdd'T'HHmmss'Z'");
  const url = new URL('https://calendar.google.com/calendar/render');
  url.searchParams.set('action', 'TEMPLATE');
  url.searchParams.set('text', title);
  url.searchParams.set('dates', `${startUtc}/${endUtc}`);
  url.searchParams.set('ctz', timezone);
  if (weekly) url.searchParams.set('recur', 'RRULE:FREQ=WEEKLY');
  return url.toString();
}

export function outlookCalendarAddUrl(title: string, slotStartUtc: string, slotDurationMinutes: number): string {
  const startDate = new Date(slotStartUtc);
  const endDate = new Date(startDate.getTime() + slotDurationMinutes * 60_000);
  const url = new URL('https://outlook.live.com/calendar/0/deeplink/compose');
  url.searchParams.set('path', '/calendar/action/compose');
  url.searchParams.set('rru', 'addevent');
  url.searchParams.set('subject', title);
  url.searchParams.set('startdt', startDate.toISOString());
  url.searchParams.set('enddt', endDate.toISOString());
  return url.toString();
}

export async function copyToClipboard(value: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch {
    // continue to legacy fallback
  }
  try {
    const area = document.createElement('textarea');
    area.value = value;
    area.style.position = 'fixed';
    area.style.left = '-9999px';
    document.body.appendChild(area);
    area.focus();
    area.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}
