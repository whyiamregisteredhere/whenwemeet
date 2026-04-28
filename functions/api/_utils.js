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
export function proposedSlotsToDbSlots(proposedSlots, timezone, durationMin = 30, eventType = 'one_time') {
  const slots = [];
  // Group by day for day_sort ordering
  const dayMap = new Map(); // dayKey -> day_sort
  let nextDaySort = 0;

  // For recurring events, build weekday-to-date map for the next occurrence
  const weekdayDates = new Map();
  if (eventType === 'recurring') {
    const today = new Date();
    for (let d = 0; d < 28; d++) {
      const date = new Date(today);
      date.setDate(date.getDate() + d);
      const dow = date.getDay();
      if (!weekdayDates.has(dow)) {
        weekdayDates.set(dow, date.toISOString().slice(0, 10));
      }
    }
  }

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
    const dayLabel = formatDayLabel(new Date(dateStr + 'T00:00:00'));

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
  let current = new Date(startDate + 'T00:00:00');
  const end = new Date(endDate + 'T00:00:00');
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

    current.setDate(current.getDate() + 1);
    daySort++;
  }

  return slots;
}

/**
 * Generate any-time slots from specific dates or weekdays
 */
export function generateAnyTimeSlots(oneTimeDates, recurringWeekdays, dailyStart, dailyEnd, timezone, durationMin = 30) {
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

  // For recurring weekdays, generate slots for next 4 weeks
  if (recurringWeekdays && recurringWeekdays.length > 0) {
    const allSlots = [];
    const today = new Date();
    let daySort = 0;
    for (let d = 0; d < 28; d++) {
      const date = new Date(today);
      date.setDate(date.getDate() + d);
      const dow = date.getDay(); // 0=Sun
      if (recurringWeekdays.includes(dow)) {
        const dateStr = date.toISOString().slice(0, 10);
        const dateSlots = generateSlots(dateStr, dateStr, dailyStart, dailyEnd, timezone, durationMin);
        for (const s of dateSlots) { s.day_sort = daySort; }
        allSlots.push(...dateSlots);
        daySort++;
      }
    }
    return allSlots;
  }

  return [];
}

// ============================================================
// Internal helpers
// ============================================================

function buildDateTimeUTC(dateStr, minutesFromMidnight, timezone) {
  const h = Math.floor(minutesFromMidnight / 60);
  const m = minutesFromMidnight % 60;
  const localStr = `${dateStr}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00`;

  // Convert local time in the given timezone to UTC.
  // Use the actual target time as the reference point to handle DST correctly.
  try {
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
      hour12: false,
    });
    // Use the actual target time as reference to get the correct offset during DST transitions
    const refDate = new Date(localStr + 'Z');
    const parts = Object.fromEntries(
      formatter.formatToParts(refDate).map(p => [p.type, p.value])
    );
    const refUTCMinutes = refDate.getUTCHours() * 60 + refDate.getUTCMinutes();
    const localMinutes = parseInt(parts.hour, 10) * 60 + parseInt(parts.minute, 10);
    let offsetMinutes = localMinutes - refUTCMinutes;
    // Handle day boundary wraparound
    if (offsetMinutes > 720) offsetMinutes -= 1440;
    if (offsetMinutes < -720) offsetMinutes += 1440;
    const utcDate = new Date(localStr + 'Z');
    utcDate.setMinutes(utcDate.getMinutes() - offsetMinutes);
    return utcDate.toISOString();
  } catch {
    // Fallback: treat as UTC
    return new Date(localStr + 'Z').toISOString();
  }
}

function formatDayLabel(date) {
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${days[date.getDay()]}, ${months[date.getMonth()]} ${date.getDate()}`;
}

function formatTimeLabel(minutesFromMidnight) {
  const h = Math.floor(minutesFromMidnight / 60);
  const m = minutesFromMidnight % 60;
  const period = h >= 12 ? 'PM' : 'AM';
  const displayH = h === 0 ? 12 : h > 12 ? h - 12 : h;
  return `${displayH}:${String(m).padStart(2, '0')} ${period}`;
}

/**
 * Build ICS calendar data for finalized events
 */
export function buildICS(title, slug, lockedSlots) {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//WhenWeMeet//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
  ];

  for (const slot of lockedSlots) {
    const start = new Date(slot.slot_start_utc);
    const end = new Date(slot.slot_end_utc);
    const uid = `${slug}-${start.getTime()}@whenwemeet.io`;
    lines.push(
      'BEGIN:VEVENT',
      `UID:${uid}`,
      `DTSTART:${formatICSDate(start)}`,
      `DTEND:${formatICSDate(end)}`,
      `SUMMARY:${escapeICS(title)}`,
      `URL:https://whenwemeet.io/e/${slug}`,
      'END:VEVENT',
    );
  }

  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

function formatICSDate(date) {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

function escapeICS(text) {
  return text.replace(/[\\;,\n]/g, (c) => `\\${c}`);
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
