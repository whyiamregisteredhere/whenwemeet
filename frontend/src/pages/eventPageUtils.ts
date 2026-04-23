import { formatInTimeZone } from 'date-fns-tz';

import { ApiError } from '../api/client';
import { getDateFnsLocale, type Locale } from '../lib/i18n';
import type { EventSlot, EventView, HeatmapSlot } from '../types/api';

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

export function normalizeEventView(data: EventView): EventView {
  return {
    ...data,
    event_slots: data.event_slots ?? [],
    participants: data.participants ?? [],
    heatmap: data.heatmap ?? [],
    my_availability: data.my_availability ?? [],
    my_if_needed_availability: data.my_if_needed_availability ?? [],
    my_cannot_make_availability: data.my_cannot_make_availability ?? [],
    slot_votes: data.slot_votes ?? {}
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

export function getRecommendationVoteThreshold(participantCount: number): number {
  if (participantCount <= 3) {
    return 2;
  }
  if (participantCount <= 6) {
    return 3;
  }
  return 5;
}

export function googleCalendarAddUrl(title: string, slotStartUtc: string, slotDurationMinutes: number, timezone: string): string {
  const startDate = new Date(slotStartUtc);
  const endDate = new Date(startDate.getTime() + slotDurationMinutes * 60_000);
  const startUtc = formatInTimeZone(startDate, 'UTC', "yyyyMMdd'T'HHmmss'Z'");
  const endUtc = formatInTimeZone(endDate, 'UTC', "yyyyMMdd'T'HHmmss'Z'");
  const url = new URL('https://calendar.google.com/calendar/render');
  url.searchParams.set('action', 'TEMPLATE');
  url.searchParams.set('text', title);
  url.searchParams.set('dates', `${startUtc}/${endUtc}`);
  url.searchParams.set('ctz', timezone);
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
