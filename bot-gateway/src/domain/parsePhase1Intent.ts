import { DEFAULT_DURATION_MINUTES } from './defaults.js';
import type { BotDraft, BotProposedSlot, MissingField } from './types.js';

const timezoneAliases: Record<string, string> = {
  utc: 'UTC',
  'london time': 'Europe/London'
};

function extractTitle(text: string): string | undefined {
  const quoted = text.match(/["“](.{1,200}?)["”]/);
  if (quoted) return quoted[1].trim();
  const named = text.match(/\b(?:called|named|title)\s+([A-Za-z0-9][A-Za-z0-9 '\-_/]{1,120})/i);
  if (named) return named[1].trim().replace(/[.,;:]$/, '');
  const forClause = text.match(/\bfor\s+(.+?)(?=\s+(?:next week|today|tomorrow|this weekend|weekdays|weekends|every|recurring|\d{4}-\d{2}-\d{2}|\d{1,2}:\d{2}|morning|afternoon|evening|America\/|Europe\/|Asia\/|Australia\/|Pacific\/|Atlantic\/|Indian\/|Africa\/)|$)/i);
  if (forClause) {
    const candidate = forClause[1].trim().replace(/[.,;:]$/, '');
    if (candidate.length >= 3) {
      return candidate;
    }
  }
  return undefined;
}

function stripLeadMentions(text: string): string {
  return text.replace(/^\s*@\w+\s+/, '').trim();
}

function extractTimezone(text: string): string | undefined {
  const canonical = text.match(/\b(?:Africa|America|Antarctica|Asia|Atlantic|Australia|Europe|Indian|Pacific)\/[A-Za-z_]+\b/);
  if (canonical) return canonical[0];
  for (const [needle, timezone] of Object.entries(timezoneAliases)) {
    if (text.toLowerCase().includes(needle)) return timezone;
  }
  return undefined;
}

function extractDuration(text: string): number | undefined {
  const minutes = text.match(/\b(\d{1,3})\s*(?:min|mins|minute|minutes)\b/i);
  if (minutes) return Number(minutes[1]);
  const hours = text.match(/\b(\d{1,2})\s*(?:hour|hours|hr|hrs)\b/i);
  if (hours) return Number(hours[1]) * 60;
  if (/\b60\b/.test(text) && /duration/i.test(text)) return 60;
  return undefined;
}

function extractAccessPasscode(text: string): string | undefined {
  const match = text.match(/\b(?:passcode|password)\s+([A-Za-z0-9!@#$%^&*._-]{4,128})\b/i);
  return match?.[1];
}

function extractCustomSlug(text: string): string | undefined {
  const match = text.match(/\bslug\s+([a-z0-9]+(?:-[a-z0-9]+)*)\b/i);
  return match?.[1]?.toLowerCase();
}

function extractExpirationDays(text: string): number | undefined {
  const match = text.match(/\bexpire(?:s|)\s+in\s+(\d{1,2})\s+days?\b/i);
  return match ? Number(match[1]) : undefined;
}

function extractAdvancedFlags(text: string): Pick<BotDraft, 'anonymousMode' | 'requireContact' | 'contactLabel' | 'requireComment' | 'commentLabel'> {
  const lowered = text.toLowerCase();
  const anonymousMode = /\banonymous\b/.test(lowered) || /\bno names\b/.test(lowered);
  let requireContact = false;
  let contactLabel: string | undefined;
  if (/\brequire\s+email\b/.test(lowered)) {
    requireContact = true;
    contactLabel = 'Email';
  } else if (/\brequire\s+slack\b/.test(lowered)) {
    requireContact = true;
    contactLabel = 'Slack handle';
  } else if (/\brequire\s+phone\b/.test(lowered)) {
    requireContact = true;
    contactLabel = 'Phone';
  } else if (/\brequire\s+contact\b/.test(lowered)) {
    requireContact = true;
    contactLabel = 'Contact';
  }
  let requireComment = false;
  let commentLabel: string | undefined;
  if (/\brequire\s+note\b/.test(lowered)) {
    requireComment = true;
    commentLabel = 'Note';
  } else if (/\brequire\s+agenda\b/.test(lowered)) {
    requireComment = true;
    commentLabel = 'Agenda';
  } else if (/\brequire\s+comment\b/.test(lowered)) {
    requireComment = true;
    commentLabel = 'Comment';
  }
  return { anonymousMode, requireContact, contactLabel, requireComment, commentLabel };
}

function iso(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function startOfDay(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

function nextWeekday(base: Date, weekday: number): Date {
  const current = base.getUTCDay();
  let delta = (weekday - current + 7) % 7;
  if (delta === 0) delta = 7;
  const out = new Date(base);
  out.setUTCDate(out.getUTCDate() + delta);
  return startOfDay(out);
}

const weekdayPatterns = [
  { names: ['monday', 'mon'], value: 1 },
  { names: ['tuesday', 'tue', 'tues'], value: 2 },
  { names: ['wednesday', 'wed'], value: 3 },
  { names: ['thursday', 'thu', 'thurs'], value: 4 },
  { names: ['friday', 'fri'], value: 5 },
  { names: ['saturday', 'sat'], value: 6 },
  { names: ['sunday', 'sun'], value: 0 }
] as const;

function extractRecurringWeekdays(text: string): number[] | undefined {
  const lowered = text.toLowerCase();
  if (lowered.includes('weekdays')) return [1, 2, 3, 4, 5];
  if (lowered.includes('weekends')) return [0, 6];
  const found: number[] = [];
  for (const weekday of weekdayPatterns) {
    if (weekday.names.some((name) => new RegExp(`\\b${name}\\b`, 'i').test(text))) {
      found.push(weekday.value);
    }
  }
  if (found.length === 0) return undefined;
  return [...new Set(found)].sort((a, b) => a - b);
}

function extractOneTimeDates(text: string, now: Date): string[] | undefined {
  const lowered = text.toLowerCase();
  const today = startOfDay(now);
  if (lowered.includes('today')) return [iso(today)];
  if (lowered.includes('tomorrow')) {
    const out = new Date(today);
    out.setUTCDate(out.getUTCDate() + 1);
    return [iso(out)];
  }
  if (lowered.includes('this weekend')) {
    return [iso(nextWeekday(today, 6)), iso(nextWeekday(today, 0))];
  }
  if (lowered.includes('next week')) {
    const monday = nextWeekday(today, 1);
    return Array.from({ length: 7 }, (_, index) => {
      const d = new Date(monday);
      d.setUTCDate(d.getUTCDate() + index);
      return iso(d);
    });
  }
  const explicit = [...text.matchAll(/\b(20\d{2}-\d{2}-\d{2})\b/g)].map((m) => m[1]);
  if (explicit.length > 0) return [...new Set(explicit)].sort();
  const found: number[] = [];
  for (const weekday of weekdayPatterns) {
    if (weekday.names.some((name) => new RegExp(`\\b${name}\\b`, 'i').test(text))) {
      found.push(weekday.value);
    }
  }
  if (found.length > 0) {
    return found.map((weekday) => iso(nextWeekday(today, weekday))).sort();
  }
  return undefined;
}

function extractTimeWindow(text: string): { dailyStartTime?: string; dailyEndTime?: string; timeMode?: 'any_time' } {
  const lowered = text.toLowerCase();
  if (lowered.includes('morning')) return { dailyStartTime: '09:00', dailyEndTime: '12:00', timeMode: 'any_time' };
  if (lowered.includes('afternoon')) return { dailyStartTime: '12:00', dailyEndTime: '17:00', timeMode: 'any_time' };
  if (lowered.includes('evening') || lowered.includes('after work')) return { dailyStartTime: '18:00', dailyEndTime: '21:00', timeMode: 'any_time' };
  const explicitWindow = lowered.match(/\bfrom\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s+(?:to|until|through)\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/i)
    ?? lowered.match(/\bstart(?:s|ing)?\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s+end(?:s|ing)?\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/i)
    ?? lowered.match(/\b(\d{1,2})(?::(\d{2}))\s*(am|pm)?\s*(?:-|–|to)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/i);
  if (explicitWindow) {
    const start = to24Hour(explicitWindow[1], explicitWindow[2], explicitWindow[3]);
    const end = to24Hour(explicitWindow[4], explicitWindow[5], explicitWindow[6] || explicitWindow[3]);
    if (start && end) return { dailyStartTime: start, dailyEndTime: end, timeMode: 'any_time' };
  }
  return { timeMode: 'any_time' };
}

function extractSpecificSlots(text: string, eventType: 'one_time' | 'recurring'): BotProposedSlot[] | undefined {
  if (eventType === 'one_time') {
    const matches = [...text.matchAll(/\b(20\d{2}-\d{2}-\d{2})\s*(?:at\s*)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/gi)];
    if (matches.length === 0) return undefined;
    const out: BotProposedSlot[] = [];
    for (const match of matches) {
      const time = to24Hour(match[2], match[3], match[4]);
      if (!time) continue;
      out.push({ date: match[1], time });
    }
    return out.length > 0 ? out : undefined;
  }

  const out: BotProposedSlot[] = [];
  for (const weekday of weekdayPatterns) {
    const pattern = new RegExp(`\\b(?:every\\s+)?(?:${weekday.names.join('|')})\\b[^\\n,;]*?\\b(\\d{1,2})(?::(\\d{2}))?\\s*(am|pm)?\\b`, 'gi');
    for (const match of text.matchAll(pattern)) {
      const afterTime = text.slice((match.index ?? 0) + match[0].length).trimStart();
      if (/^(?:-|–|to\b|until\b|through\b)/i.test(afterTime)) continue;
      const time = to24Hour(match[1], match[2], match[3]);
      if (!time) continue;
      out.push({ weekday: weekday.value, time });
    }
  }
  if (out.length === 0) return undefined;
  return out.sort((a, b) => (a.weekday ?? 0) - (b.weekday ?? 0) || a.time.localeCompare(b.time));
}

function to24Hour(hourRaw: string, minuteRaw?: string, suffixRaw?: string): string | undefined {
  let hour = Number(hourRaw);
  const minute = Number(minuteRaw ?? '0');
  const suffix = (suffixRaw ?? '').toLowerCase();
  if (!Number.isFinite(hour) || !Number.isFinite(minute)) return undefined;
  if (suffix === 'pm' && hour < 12) hour += 12;
  if (suffix === 'am' && hour === 12) hour = 0;
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return undefined;
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

export function parsePhase1Intent(text: string, now: Date = new Date()): Partial<BotDraft> {
  const cleaned = stripLeadMentions(text);
  const lowered = cleaned.toLowerCase();
  const eventType = /\b(every|weekdays|weekends|recurring)\b/.test(lowered) ? 'recurring' : 'one_time';
  const title = extractTitle(cleaned);
  const duration = extractDuration(cleaned);
  const timezone = extractTimezone(cleaned);
  const accessPasscode = extractAccessPasscode(cleaned);
  const customSlug = extractCustomSlug(cleaned);
  const expirationDays = extractExpirationDays(cleaned);
  const advanced = extractAdvancedFlags(cleaned);
  const oneTimeDates = eventType === 'one_time' ? extractOneTimeDates(cleaned, now) : undefined;
  const recurringWeekdays = eventType === 'recurring' ? extractRecurringWeekdays(cleaned) : undefined;
  const proposedSlots = extractSpecificSlots(cleaned, eventType);
  const timeWindow: { dailyStartTime?: string; dailyEndTime?: string; timeMode?: 'any_time' | 'specific_slots' } = proposedSlots
    ? { timeMode: 'specific_slots' }
    : extractTimeWindow(cleaned);
  return {
    title: title ?? (cleaned.length > 200 ? cleaned.slice(0, 200) : undefined),
    eventType,
    timezone,
    durationMinutes: duration,
    anonymousMode: advanced.anonymousMode,
    requireContact: advanced.requireContact,
    contactLabel: advanced.contactLabel,
    requireComment: advanced.requireComment,
    commentLabel: advanced.commentLabel,
    accessPasscode,
    customSlug,
    expirationDays,
    oneTimeDates,
    recurringWeekdays,
    proposedSlots,
    timeMode: timeWindow.timeMode,
    dailyStartTime: timeWindow.dailyStartTime,
    dailyEndTime: timeWindow.dailyEndTime,
    allowIfNeeded: true
  };
}

export function listMissingFields(draft: Partial<BotDraft>): MissingField[] {
  const missing: MissingField[] = [];
  if (!draft.timezone) missing.push('timezone');
  if (!draft.eventType || draft.eventType === 'one_time') {
    if (!draft.oneTimeDates || draft.oneTimeDates.length === 0) missing.push('dates');
  } else if (!draft.recurringWeekdays || draft.recurringWeekdays.length === 0) {
    missing.push('recurring_weekdays');
  }
  if (!draft.durationMinutes) missing.push('duration');
  if (!draft.timeMode) missing.push('time_mode');
  if (draft.timeMode === 'specific_slots' && (!draft.proposedSlots || draft.proposedSlots.length === 0)) missing.push('time_window');
  if (draft.timeMode === 'any_time' && (!draft.dailyStartTime || !draft.dailyEndTime)) missing.push('time_window');
  return missing;
}

export function applyDefaults(draft: Partial<BotDraft>): BotDraft {
  return {
    title: draft.title,
    eventType: draft.eventType ?? 'one_time',
    timezone: draft.timezone,
    durationMinutes: draft.durationMinutes ?? DEFAULT_DURATION_MINUTES,
    anonymousMode: draft.anonymousMode ?? false,
    requireContact: draft.requireContact ?? false,
    contactLabel: draft.contactLabel,
    requireComment: draft.requireComment ?? false,
    commentLabel: draft.commentLabel,
    accessPasscode: draft.accessPasscode,
    customSlug: draft.customSlug,
    expirationDays: draft.expirationDays,
    oneTimeDates: draft.oneTimeDates ?? [],
    recurringWeekdays: draft.recurringWeekdays ?? [],
    timeMode: draft.timeMode ?? 'any_time',
    proposedSlots: draft.proposedSlots ?? [],
    dailyStartTime: draft.dailyStartTime,
    dailyEndTime: draft.dailyEndTime,
    allowIfNeeded: true
  };
}
