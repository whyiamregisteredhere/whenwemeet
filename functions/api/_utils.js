// Slot generation utilities — ported from Go backend utils/time.go
// Generates time slots for event grids

/**
 * Generate a random URL-safe slug (22 chars, base64url from 16 random bytes)
 */
export function newSlug() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  // base64url encode
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
}

/**
 * Convert frontend proposed_slots to DB slot format.
 * proposed_slots: Array<{ date?: string, weekday?: number, time: string }>
 * time is "HH:MM"
 */
/**
 * The date (YYYY-MM-DD) of each weekday (0 = Sunday) in the 7 days starting today in
 * `timezone`. A weekly poll stores one occurrence per weekday: its first one.
 */
export function nextWeekdayDates(timezone, nowMs = Date.now()) {
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date(nowMs));
  const base = Date.parse(`${today}T00:00:00Z`);
  const dates = new Map();
  for (let d = 0; d < 7; d++) {
    const date = new Date(base + d * 86_400_000);
    dates.set(date.getUTCDay(), date.toISOString().slice(0, 10));
  }
  return dates;
}

export function proposedSlotsToDbSlots(proposedSlots, timezone, durationMin = 30, eventType = 'one_time', nowMs = Date.now()) {
  const slots = [];
  // Group by day for day_sort ordering
  const dayMap = new Map(); // dayKey -> day_sort
  let nextDaySort = 0;

  // For recurring events: the next occurrence of each weekday in the event's timezone
  const weekdayDates = eventType === 'recurring' ? nextWeekdayDates(timezone, nowMs) : new Map();

  for (const ps of proposedSlots) {
    let dateStr, dayKey;
    if (ps.date) {
      dateStr = ps.date;
      dayKey = ps.date;
    } else if (ps.weekday !== undefined) {
      dateStr = weekdayDates.get(ps.weekday) || new Date().toISOString().slice(0, 10);
      dayKey = String(ps.weekday);
    } else {
      continue;
    }

    if (!dayMap.has(dayKey)) {
      dayMap.set(dayKey, nextDaySort++);
    }
    const daySortVal = dayMap.get(dayKey);

    const [h, m] = ps.time.split(':').map(Number);
    const timeMin = h * 60 + m;
    const slotStart = buildDateTimeUTC(dateStr, timeMin, timezone);
    const slotEnd = buildDateTimeUTC(dateStr, timeMin + durationMin, timezone);
    const timeLabel = formatTimeLabel(timeMin) + ' – ' + formatTimeLabel(timeMin + durationMin);
    const timeKey = ps.time;
    const dayLabel = formatDayLabel(new Date(dateStr + 'T00:00:00Z'));

    slots.push({
      slot_start_utc: slotStart,
      slot_end_utc: slotEnd,
      day_key: dayKey,
      day_label: dayLabel,
      day_sort: daySortVal,
      time_key: timeKey,
      time_label: timeLabel,
      time_sort: timeMin,
    });
  }

  return slots;
}

/**
 * Generate time slots for an event
 * @param {string} startDate - YYYY-MM-DD
 * @param {string} endDate - YYYY-MM-DD
 * @param {string} dailyStart - HH:MM
 * @param {string} dailyEnd - HH:MM
 * @param {string} timezone - IANA timezone
 * @param {number} durationMin - slot duration in minutes (default 30)
 * @returns {Array<{slot_start_utc, slot_end_utc, day_key, day_label, day_sort, time_key, time_label, time_sort}>}
 */
export function generateSlots(startDate, endDate, dailyStart, dailyEnd, timezone, durationMin = 30) {
  const slots = [];
  const [startH, startM] = dailyStart.split(':').map(Number);
  const [endH, endM] = dailyEnd.split(':').map(Number);
  const dailyStartMinutes = startH * 60 + startM;
  const dailyEndMinutes = endH * 60 + endM;

  // Iterate each day
  // Calendar dates as UTC midnights, so the runtime's own timezone can't shift them.
  let current = new Date(startDate + 'T00:00:00Z');
  const end = new Date(endDate + 'T00:00:00Z');
  let daySort = 0;

  while (current <= end) {
    const dateStr = current.toISOString().slice(0, 10);
    const dayLabel = formatDayLabel(current);
    const dayKey = dateStr;

    // Iterate time slots in this day
    let timeMin = dailyStartMinutes;
    let timeSort = 0;

    while (timeMin + durationMin <= dailyEndMinutes) {
      const slotStart = buildDateTimeUTC(dateStr, timeMin, timezone);
      const slotEnd = buildDateTimeUTC(dateStr, timeMin + durationMin, timezone);
      const timeLabel = formatTimeLabel(timeMin) + ' – ' + formatTimeLabel(timeMin + durationMin);
      const timeKey = `${String(Math.floor(timeMin / 60)).padStart(2, '0')}:${String(timeMin % 60).padStart(2, '0')}`;

      slots.push({
        slot_start_utc: slotStart,
        slot_end_utc: slotEnd,
        day_key: dayKey,
        day_label: dayLabel,
        day_sort: daySort,
        time_key: timeKey,
        time_label: timeLabel,
        time_sort: timeSort,
      });

      timeMin += durationMin;
      timeSort++;
    }

    current.setUTCDate(current.getUTCDate() + 1);
    daySort++;
  }

  return slots;
}

/**
 * Generate any-time slots from specific dates or weekdays
 */
export function generateAnyTimeSlots(oneTimeDates, recurringWeekdays, dailyStart, dailyEnd, timezone, durationMin = 30, nowMs = Date.now()) {
  // For one-time dates, generate slots for each specified date
  if (oneTimeDates && oneTimeDates.length > 0) {
    const allSlots = [];
    const sorted = [...oneTimeDates].sort();
    for (let i = 0; i < sorted.length; i++) {
      const dateSlots = generateSlots(sorted[i], sorted[i], dailyStart, dailyEnd, timezone, durationMin);
      // Fix day_sort to be sequential
      for (const s of dateSlots) { s.day_sort = i; }
      allSlots.push(...dateSlots);
    }
    return allSlots;
  }

  // For recurring weekdays: one occurrence of each weekday (the next one). The grid shows a
  // weekly poll as one column per weekday, so more weeks would only hide later copies of
  // the same slot, and votes, the final time and calendar invites would land on them.
  if (recurringWeekdays && recurringWeekdays.length > 0) {
    const allSlots = [];
    const dates = [...nextWeekdayDates(timezone, nowMs).entries()]
      .filter(([dow]) => recurringWeekdays.includes(dow))
      .map(([, date]) => date)
      .sort();
    dates.forEach((dateStr, daySort) => {
      const dateSlots = generateSlots(dateStr, dateStr, dailyStart, dailyEnd, timezone, durationMin);
      for (const s of dateSlots) { s.day_sort = daySort; }
      allSlots.push(...dateSlots);
    });
    return allSlots;
  }

  return [];
}

// ============================================================
// Internal helpers
// ============================================================

// Offset (minutes) of `timezone` from UTC at the instant `date`, using the full local
// date and time so offsets beyond +/-12h (e.g. Pacific/Auckland +13, Pacific/Kiritimati +14)
// are correct.
function timezoneOffsetMinutes(date, timezone) {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
    hourCycle: 'h23',
  });
  const parts = Object.fromEntries(formatter.formatToParts(date).map((p) => [p.type, p.value]));
  const asUTC = Date.UTC(
    Number(parts.year), Number(parts.month) - 1, Number(parts.day),
    Number(parts.hour) % 24, Number(parts.minute), Number(parts.second),
  );
  return Math.round((asUTC - date.getTime()) / 60000);
}

export function buildDateTimeUTC(dateStr, minutesFromMidnight, timezone) {
  const [year, month, day] = dateStr.split('-').map(Number);
  const h = Math.floor(minutesFromMidnight / 60);
  const m = minutesFromMidnight % 60;
  const wallClockAsUTC = Date.UTC(year, month - 1, day, h, m, 0);

  try {
    // Two passes so the offset is the one in effect at the target instant (DST changes).
    const firstOffset = timezoneOffsetMinutes(new Date(wallClockAsUTC), timezone);
    const firstGuess = wallClockAsUTC - firstOffset * 60000;
    const settledOffset = timezoneOffsetMinutes(new Date(firstGuess), timezone);
    if (settledOffset === firstOffset) return new Date(firstGuess).toISOString();
    const secondGuess = wallClockAsUTC - settledOffset * 60000;
    if (timezoneOffsetMinutes(new Date(secondGuess), timezone) === settledOffset) {
      return new Date(secondGuess).toISOString();
    }
    // The wall-clock time does not exist (spring-forward gap). Use the pre-transition
    // offset, which lands just after the gap (02:30 -> 03:30), like common calendar apps.
    const preTransitionOffset = Math.min(firstOffset, settledOffset);
    return new Date(wallClockAsUTC - preTransitionOffset * 60000).toISOString();
  } catch {
    // Unknown timezone: treat as UTC.
    return new Date(wallClockAsUTC).toISOString();
  }
}

export function formatDayLabel(date) {
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${days[date.getUTCDay()]}, ${months[date.getUTCMonth()]} ${date.getUTCDate()}`;
}

function formatTimeLabel(minutesFromMidnight) {
  const h = Math.floor(minutesFromMidnight / 60);
  const m = minutesFromMidnight % 60;
  const period = h >= 12 ? 'PM' : 'AM';
  const displayH = h === 0 ? 12 : h > 12 ? h - 12 : h;
  return `${displayH}:${String(m).padStart(2, '0')} ${period}`;
}

/**
 * Build ICS calendar data for finalized events (RFC 5545).
 * Slots whose times do not parse are skipped rather than written as "Invalid Date".
 */
export function buildICS(title, slug, lockedSlots, stamp = new Date(), { weeklyIn = null } = {}) {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//whenwemeet.io//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
  ];
  const dtstamp = formatICSDate(stamp);

  for (const slot of lockedSlots) {
    const start = new Date(slot.slot_start_utc);
    const end = new Date(slot.slot_end_utc);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) continue;
    const uid = `${slug}-${start.getTime()}@whenwemeet.io`;
    lines.push(
      'BEGIN:VEVENT',
      `UID:${uid}`,
      `DTSTAMP:${dtstamp}`,
      // A weekly poll's final time repeats every week. Local wall-clock time with the event's
      // zone keeps it at the same hour across daylight-saving changes.
      ...(weeklyIn
        ? [
          `DTSTART;TZID=${weeklyIn}:${formatICSLocal(start, weeklyIn)}`,
          `DTEND;TZID=${weeklyIn}:${formatICSLocal(end, weeklyIn)}`,
          'RRULE:FREQ=WEEKLY',
        ]
        : [`DTSTART:${formatICSDate(start)}`, `DTEND:${formatICSDate(end)}`]),
      `SUMMARY:${escapeICS(title)}`,
      `URL:https://whenwemeet.io/e/${slug}`,
      'END:VEVENT',
    );
  }

  lines.push('END:VCALENDAR');
  return lines.map(foldICSLine).join('\r\n') + '\r\n';
}

function formatICSLocal(date, timeZone) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(date).map((p) => [p.type, p.value]));
  return `${parts.year}${parts.month}${parts.day}T${parts.hour}${parts.minute}${parts.second}`;
}

function formatICSDate(date) {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

function escapeICS(text) {
  return String(text ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[\\;,]/g, (c) => `\\${c}`)
    .replace(/\n/g, '\\n');
}

// RFC 5545 3.1: lines longer than 75 octets are folded with CRLF + one space,
// never splitting a multi-byte UTF-8 character.
function foldICSLine(line) {
  const encoder = new TextEncoder();
  const parts = [];
  let current = '';
  let currentBytes = 0;
  for (const char of line) {
    const bytes = encoder.encode(char).length;
    const limit = parts.length === 0 ? 75 : 74; // continuation lines start with a space
    if (currentBytes + bytes > limit) {
      parts.push(current);
      current = '';
      currentBytes = 0;
    }
    current += char;
    currentBytes += bytes;
  }
  parts.push(current);
  return parts.join('\r\n ');
}

/**
 * Validate slug format
 */
const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const RESERVED_SLUGS = ['api', 'app', 'admin', 'e', 'g', 's', 'og', 'healthz', 'about', 'why-whenwemeet', 'restore'];

export function isValidCustomSlug(slug) {
  if (!slug || slug.length < 3 || slug.length > 64) return false;
  if (!SLUG_REGEX.test(slug)) return false;
  if (RESERVED_SLUGS.includes(slug)) return false;
  return true;
}
