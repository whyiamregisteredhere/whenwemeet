import type { BotDraft, BotProposedSlot, EventType, TimeMode } from '../domain/types.js';

function asString(value: unknown, maxLen: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, maxLen);
}

function asBool(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined;
}

function asInt(value: unknown, min: number, max: number): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  const rounded = Math.trunc(value);
  if (rounded < min || rounded > max) return undefined;
  return rounded;
}

function asEventType(value: unknown): EventType | undefined {
  return value === 'one_time' || value === 'recurring' ? value : undefined;
}

function asTimeMode(value: unknown): TimeMode | undefined {
  return value === 'any_time' || value === 'specific_slots' ? value : undefined;
}

function asDateList(value: unknown, maxItems: number): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const out = value
    .filter((item): item is string => typeof item === 'string' && /^20\d{2}-\d{2}-\d{2}$/.test(item.trim()))
    .map((item) => item.trim())
    .slice(0, maxItems);
  return out.length > 0 ? [...new Set(out)].sort() : undefined;
}

function asWeekdays(value: unknown): number[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const out = value
    .filter((item): item is number => typeof item === 'number' && Number.isInteger(item) && item >= 0 && item <= 6)
    .slice(0, 7);
  return out.length > 0 ? [...new Set(out)].sort((a, b) => a - b) : undefined;
}

function sanitizeSlot(raw: unknown): BotProposedSlot | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const value = raw as Record<string, unknown>;
  const time = asString(value.time, 5);
  if (!time || !/^\d{2}:\d{2}$/.test(time)) return undefined;
  const date = asString(value.date, 10);
  const weekday = asInt(value.weekday, 0, 6);
  if (!date && weekday === undefined) return undefined;
  if (date && !/^20\d{2}-\d{2}-\d{2}$/.test(date)) return undefined;
  return { date, weekday, time };
}

function asProposedSlots(value: unknown, maxItems: number): BotProposedSlot[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const out = value.map(sanitizeSlot).filter((slot): slot is BotProposedSlot => Boolean(slot)).slice(0, maxItems);
  return out.length > 0 ? out : undefined;
}

export function sanitizeExtractedIntent(raw: unknown): Partial<BotDraft> {
  const value = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
  return {
    title: asString(value.title, 200),
    eventType: asEventType(value.eventType ?? value.event_type),
    timezone: asString(value.timezone ?? value.event_timezone, 64),
    durationMinutes: asInt(value.durationMinutes ?? value.slot_duration_minutes, 15, 1440),
    anonymousMode: asBool(value.anonymousMode ?? value.anonymous_mode),
    requireContact: asBool(value.requireContact ?? value.require_contact),
    contactLabel: asString(value.contactLabel ?? value.contact_label, 64),
    requireComment: asBool(value.requireComment ?? value.require_comment),
    commentLabel: asString(value.commentLabel ?? value.comment_label, 64),
    accessPasscode: asString(value.accessPasscode ?? value.access_passcode, 128),
    customSlug: asString(value.customSlug ?? value.custom_slug, 64)?.toLowerCase(),
    expirationDays: asInt(value.expirationDays ?? value.expiration_days, 1, 30),
    oneTimeDates: asDateList(value.oneTimeDates ?? value.one_time_dates, 10),
    recurringWeekdays: asWeekdays(value.recurringWeekdays ?? value.recurring_weekdays),
    timeMode: asTimeMode(value.timeMode ?? value.time_mode),
    proposedSlots: asProposedSlots(value.proposedSlots ?? value.proposed_slots, 50),
    dailyStartTime: asString(value.dailyStartTime ?? value.daily_start_time, 5),
    dailyEndTime: asString(value.dailyEndTime ?? value.daily_end_time, 5),
    allowIfNeeded: asBool(value.allowIfNeeded ?? value.allow_if_needed) ?? true
  };
}
