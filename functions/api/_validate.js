// Input validation for creating events. Every rule here rejects something the API used to
// accept and store as a broken poll (no slots, unknown timezone, invalid dates) or that
// crashed it (duplicate dates, malformed slots).

export const LIMITS = {
  MAX_DATES: 30,
  MAX_SLOTS: 3000,
  MAX_PROPOSED_SLOTS: 3000,
  MAX_TITLE: 200,
  MAX_LABEL: 100,
};

function optionalLabel(body, field, name) {
  const raw = body[field];
  if (raw === undefined || raw === null || raw === '') return { value: '' };
  if (typeof raw !== 'string') return { error: `${name} must be text` };
  const value = raw.trim();
  if (value.length > LIMITS.MAX_LABEL) return { error: `${name} is too long (max ${LIMITS.MAX_LABEL} characters)` };
  return { value };
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const IMAGE_DATA_URL_RE = /^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/;

export function isValidDay(value) {
  if (typeof value !== 'string' || !DAY_RE.test(value)) return false;
  const ms = Date.parse(`${value}T00:00:00Z`);
  return !Number.isNaN(ms) && new Date(ms).toISOString().slice(0, 10) === value;
}

export function isValidTime(value, { allowMidnightEnd = false } = {}) {
  return typeof value === 'string' && (TIME_RE.test(value) || (allowMidnightEnd && value === '24:00'));
}

export function minutesOf(value) {
  const [h, m] = value.split(':').map(Number);
  return h * 60 + m;
}

export function isValidTimezone(value) {
  if (typeof value !== 'string' || !value || value.length > 64) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

/** Today's date (YYYY-MM-DD) in the given IANA timezone. */
export function todayIn(timezone, nowMs = Date.now()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' })
    .format(new Date(nowMs));
}

export function shiftDay(day, offset) {
  return new Date(Date.parse(`${day}T00:00:00Z`) + offset * 86_400_000).toISOString().slice(0, 10);
}

/**
 * Validates and normalizes the create-event body. Returns { error } or { value }.
 * `value` holds the cleaned fields the handler should use instead of the raw body.
 */
export function validateCreateEvent(body, nowMs = Date.now()) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { error: 'Invalid request body' };

  const eventType = body.event_type === undefined ? 'one_time' : body.event_type;
  if (eventType !== 'one_time' && eventType !== 'recurring') return { error: 'event_type must be one_time or recurring' };

  if (!isValidTimezone(body.event_timezone)) return { error: 'Unknown timezone' };
  const timezone = body.event_timezone;

  if (body.title !== undefined && body.title !== null && typeof body.title !== 'string') return { error: 'Title must be text' };
  const title = typeof body.title === 'string' && body.title.trim() ? body.title.trim() : 'Untitled event';
  if (title.length > LIMITS.MAX_TITLE) return { error: 'Title too long' };

  const contactLabel = optionalLabel(body, 'contact_label', 'Contact label');
  if (contactLabel.error) return { error: contactLabel.error };
  const commentLabel = optionalLabel(body, 'comment_label', 'Comment label');
  if (commentLabel.error) return { error: commentLabel.error };

  let slotDuration = 30;
  if (body.slot_duration_minutes !== undefined && body.slot_duration_minutes !== null) {
    slotDuration = body.slot_duration_minutes;
    if (!Number.isInteger(slotDuration) || slotDuration < 15 || slotDuration > 1440 || slotDuration % 15 !== 0) {
      return { error: 'Invalid slot duration' };
    }
  }

  const bgImage = body.background_image_data_url || '';
  if (bgImage && (typeof bgImage !== 'string' || !IMAGE_DATA_URL_RE.test(bgImage))) {
    return { error: 'Background image must be a PNG, JPEG, WebP or GIF data URL' };
  }

  // Dates (one-time) and weekdays (recurring)
  let oneTimeDates = [];
  if (body.one_time_dates !== undefined && body.one_time_dates !== null) {
    if (!Array.isArray(body.one_time_dates)) return { error: 'one_time_dates must be a list of dates' };
    if (body.one_time_dates.length > LIMITS.MAX_DATES * 2) return { error: `Too many dates (max ${LIMITS.MAX_DATES})` };
    if (!body.one_time_dates.every(isValidDay)) return { error: 'Invalid date in one_time_dates' };
    oneTimeDates = [...new Set(body.one_time_dates)].sort();
    if (oneTimeDates.length > LIMITS.MAX_DATES) return { error: `Too many dates (max ${LIMITS.MAX_DATES})` };
  }
  let weekdays = [];
  if (body.recurring_weekdays !== undefined && body.recurring_weekdays !== null) {
    if (!Array.isArray(body.recurring_weekdays) || !body.recurring_weekdays.every((d) => Number.isInteger(d) && d >= 0 && d <= 6)) {
      return { error: 'recurring_weekdays must be numbers 0-6' };
    }
    weekdays = [...new Set(body.recurring_weekdays)].sort((a, b) => a - b);
  }

  // Proposed slots (specific times picked by the organizer)
  const proposed = body.proposed_slots;
  const anyTime = !!body.any_time;
  const hasProposed = Array.isArray(proposed) && proposed.length > 0;
  if (proposed !== undefined && proposed !== null && !Array.isArray(proposed)) return { error: 'proposed_slots must be a list' };
  if (hasProposed && !anyTime) {
    if (proposed.length > LIMITS.MAX_PROPOSED_SLOTS) return { error: `Too many time slots (max ${LIMITS.MAX_PROPOSED_SLOTS})` };
    for (const slot of proposed) {
      if (!slot || typeof slot !== 'object' || !isValidTime(slot.time)) return { error: 'Invalid proposed slot' };
      // Each slot names a date, or a weekday (recurring events and templates).
      const hasDate = slot.date !== undefined && slot.date !== null && slot.date !== '';
      const validWeekday = Number.isInteger(slot.weekday) && slot.weekday >= 0 && slot.weekday <= 6;
      if (hasDate ? !isValidDay(slot.date) : !validWeekday) return { error: 'Invalid proposed slot' };
    }
  }

  // Daily window (any-time and legacy modes)
  let startDate;
  let endDate;
  let dailyStart = body.daily_start_time;
  let dailyEnd = body.daily_end_time;
  if (!(hasProposed && !anyTime)) {
    if (!isValidTime(dailyStart) || !isValidTime(dailyEnd, { allowMidnightEnd: true })) {
      return { error: 'Daily start and end times must be HH:MM' };
    }
    if (minutesOf(dailyEnd) <= minutesOf(dailyStart)) return { error: 'End time must be after start time' };
    if (minutesOf(dailyEnd) - minutesOf(dailyStart) < slotDuration) return { error: 'The time window is shorter than one slot' };
  }

  if (anyTime || !hasProposed) {
    if (eventType === 'one_time') {
      if (anyTime) {
        if (oneTimeDates.length === 0) return { error: 'Pick at least one date' };
        startDate = oneTimeDates[0];
        endDate = oneTimeDates[oneTimeDates.length - 1];
      } else {
        // Legacy range mode
        if (!isValidDay(body.start_date) || !isValidDay(body.end_date)) return { error: 'Missing required fields' };
        startDate = body.start_date;
        endDate = body.end_date;
        if (endDate < startDate) return { error: 'End date must not be before start date' };
        if (Date.parse(`${endDate}T00:00:00Z`) - Date.parse(`${startDate}T00:00:00Z`) >= LIMITS.MAX_DATES * 86_400_000) {
          return { error: `Too many dates (max ${LIMITS.MAX_DATES})` };
        }
      }
    } else {
      if (anyTime && weekdays.length === 0) return { error: 'Pick at least one weekday' };
      startDate = body.start_date && isValidDay(body.start_date) ? body.start_date : todayIn(timezone, nowMs);
      endDate = body.end_date && isValidDay(body.end_date) ? body.end_date : shiftDay(startDate, 27);
    }
  } else {
    const dates = [...new Set(proposed.map((s) => s.date).filter(Boolean))].sort();
    if (dates.length > LIMITS.MAX_DATES) return { error: `Too many dates (max ${LIMITS.MAX_DATES})` };
    startDate = dates[0] || todayIn(timezone, nowMs);
    endDate = dates[dates.length - 1] || shiftDay(startDate, 27);
    const times = proposed.map((s) => s.time).sort();
    dailyStart = times[0];
    const endMin = Math.min(minutesOf(times[times.length - 1]) + slotDuration, 1440);
    dailyEnd = `${String(Math.floor(endMin / 60)).padStart(2, '0')}:${String(endMin % 60).padStart(2, '0')}`;
  }

  // A one-time poll entirely in the past is useless (and would be deleted on first read).
  if (eventType === 'one_time' && endDate < shiftDay(todayIn(timezone, nowMs), -1)) {
    return { error: 'All dates are in the past' };
  }

  return {
    value: {
      eventType, timezone, title, slotDuration, bgImage, anyTime, hasProposed,
      oneTimeDates, weekdays, startDate, endDate, dailyStart, dailyEnd,
      contactLabel: contactLabel.value, commentLabel: commentLabel.value,
    },
  };
}

/** Removes duplicate slots (same start) and checks the count is usable. */
export function checkGeneratedSlots(slots) {
  const seen = new Set();
  const unique = [];
  for (const slot of slots) {
    if (!slot || seen.has(slot.slot_start_utc)) continue;
    seen.add(slot.slot_start_utc);
    unique.push(slot);
  }
  if (unique.length === 0) return { error: 'No time slots fit the chosen days and hours' };
  if (unique.length > LIMITS.MAX_SLOTS) {
    return { error: `Too many time slots (${unique.length}; max ${LIMITS.MAX_SLOTS}). Choose fewer days or a shorter window.` };
  }
  return { value: unique };
}
