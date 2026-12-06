// PUT /api/events/:slug/days — Change which days a poll offers (organizer only)
//
// Body: { one_time_dates: ['YYYY-MM-DD', ...] } for a one-time poll, or
//       { recurring_weekdays: [0..6, ...] } (0 = Sunday) for a weekly one.
//
// An organizer who picked the wrong dates fixes them here instead of making a new event and
// re-sharing the link. Days that stay keep their slots and votes untouched; removed days lose
// their slots and the votes on them; added days get the same times of day as the poll already
// has. Only changed rows are written.
import {
  handleOptions, jsonResponse, errorResponse, uuid,
  getOrganizerToken, verifyOrganizerToken, parseJSON, checkRateLimits,
} from '../../_helpers.js';
import { retentionDeadline } from '../../_retention.js';
import { LIMITS, isValidDay, todayIn } from '../../_validate.js';
import { buildDateTimeUTC, formatDayLabel, nextWeekdayDates } from '../../_utils.js';
import { eventChanged } from '../../_platforms.js';

export const DAYS_RATE_LIMIT_WINDOWS = [
  { maxRequests: 10, windowMs: 10 * 60_000 },
  { maxRequests: 40, windowMs: 24 * 60 * 60_000 },
];

export async function onRequest(context) {
  const { request, env, params } = context;
  if (request.method === 'OPTIONS') return handleOptions(request);
  if (request.method !== 'PUT') return errorResponse('Method not allowed', 405, request);

  const slug = params.slug;
  const orgToken = getOrganizerToken(request, slug);
  if (!(await verifyOrganizerToken(env, slug, orgToken)))
    return errorResponse('Unauthorized', 401, request);

  const event = await env.DB.prepare('SELECT * FROM events WHERE slug = ?').bind(slug).first();
  if (!event) return errorResponse('Event not found', 404, request);
  if (Number(event.is_locked)) return errorResponse('Reopen voting before changing the days', 409, request);

  let body;
  try { body = await parseJSON(request); }
  catch { return errorResponse('Invalid request body', 400, request); }

  const recurring = event.event_type === 'recurring';
  const wanted = recurring ? parseWeekdays(body.recurring_weekdays) : parseDates(body.one_time_dates);
  if (wanted.error) return errorResponse(wanted.error, 400, request);

  const { results: slots } = await env.DB.prepare(
    'SELECT * FROM event_slots WHERE event_id = ? ORDER BY day_sort, time_sort'
  ).bind(event.id).all();

  const plan = planDays(event, slots, wanted.value);
  if (plan.error) return errorResponse(plan.error, 400, request);

  const statements = buildStatements(env, event, plan);
  if (statements.length > 0) {
    if (!(await checkRateLimits(env, `days:${slug}`, DAYS_RATE_LIMIT_WINDOWS)))
      return errorResponse('Too many changes, try again later', 429, request);
    await env.DB.batch(statements);
    // The card's "best so far" may have been on a removed day.
    eventChanged(context, event.id, { force: true });
  }

  return jsonResponse({
    ok: true,
    one_time_dates: recurring ? [] : plan.days,
    recurring_weekdays: recurring ? plan.days : [],
    added_slots: plan.added.length,
    removed_slots: plan.removed.length,
  }, 200, request);
}

function parseDates(value) {
  if (!Array.isArray(value) || value.length === 0) return { error: 'Pick at least one date' };
  if (value.length > LIMITS.MAX_DATES * 2 || !value.every(isValidDay)) return { error: 'Invalid date' };
  const dates = [...new Set(value)].sort();
  if (dates.length > LIMITS.MAX_DATES) return { error: `Too many dates (max ${LIMITS.MAX_DATES})` };
  return { value: dates };
}

function parseWeekdays(value) {
  if (!Array.isArray(value) || value.length === 0) return { error: 'Pick at least one day' };
  if (value.length > 14 || !value.every((d) => Number.isInteger(d) && d >= 0 && d <= 6)) return { error: 'Invalid weekday' };
  return { value: [...new Set(value)].sort((a, b) => a - b) };
}

// The calendar date (YYYY-MM-DD) of an instant in the event's timezone.
function localDate(iso, timezone) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' })
    .format(new Date(iso));
}

const weekdayOf = (date) => new Date(`${date}T00:00:00Z`).getUTCDay();

/**
 * Works out which slots to keep, add and remove. Days are keyed by date for a one-time poll
 * and by weekday for a weekly one, read from each slot's start in the event's timezone, so
 * this works for every way a poll could have been created.
 */
export function planDays(event, slots, wantedDays, nowMs = Date.now()) {
  const timezone = event.event_timezone;
  const recurring = event.event_type === 'recurring';
  const dayOfSlot = (slot) => {
    const date = localDate(slot.slot_start_utc, timezone);
    return recurring ? weekdayOf(date) : date;
  };

  // Times of day the poll offers, from its existing slots (minutes after local midnight).
  const times = new Map();
  for (const slot of slots) {
    if (times.has(slot.time_key)) continue;
    const match = /^(\d{2}):(\d{2})$/.exec(slot.time_key || '');
    if (!match) continue;
    times.set(slot.time_key, {
      minutes: Number(match[1]) * 60 + Number(match[2]),
      time_label: slot.time_label,
      time_sort: slot.time_sort,
    });
  }
  if (times.size === 0) return { error: 'This poll cannot change its days' };

  const wanted = new Set(wantedDays);
  const kept = slots.filter((slot) => wanted.has(dayOfSlot(slot)));
  const removed = slots.filter((slot) => !wanted.has(dayOfSlot(slot)));
  const existingDays = new Set(kept.map(dayOfSlot));

  // Weekly polls key a day by its date or by its weekday, depending on how they were made;
  // new days follow the poll's own style.
  const weekdayKeys = recurring && slots.some((slot) => /^\d$/.test(slot.day_key));
  const nextDates = recurring ? nextWeekdayDates(timezone, nowMs) : null;
  const today = todayIn(timezone, nowMs);
  const duration = Number(event.slot_duration_minutes) || 30;

  const added = [];
  for (const day of wantedDays) {
    if (existingDays.has(day)) continue;
    const date = recurring ? nextDates.get(day) : day;
    if (!recurring && date < today) continue;
    for (const [timeKey, time] of times) {
      const start = buildDateTimeUTC(date, time.minutes, timezone);
      const end = buildDateTimeUTC(date, time.minutes + duration, timezone);
      // A one-time poll offers only times that have not ended, as on create.
      if (!recurring && Date.parse(end) <= nowMs) continue;
      added.push({
        slot_start_utc: start,
        slot_end_utc: end,
        day_key: recurring && weekdayKeys ? String(day) : date,
        day_label: formatDayLabel(new Date(`${date}T00:00:00Z`)),
        day: day,
        time_key: timeKey,
        time_label: time.time_label,
        time_sort: time.time_sort,
      });
    }
  }

  const all = [...kept.map((slot) => ({ slot, day: dayOfSlot(slot) })), ...added.map((slot) => ({ slot, day: slot.day }))];
  if (all.length === 0) return { error: 'All chosen times are in the past' };
  if (all.length > LIMITS.MAX_SLOTS) return { error: `Too many times (max ${LIMITS.MAX_SLOTS})` };

  // Columns in order: dates by date; weekdays by their next date, as a new weekly poll is.
  const nextDate = (day) => (recurring ? nextDates.get(day) : day);
  const days = [...new Set(all.map((entry) => entry.day))]
    .sort((a, b) => (nextDate(a) < nextDate(b) ? -1 : nextDate(a) > nextDate(b) ? 1 : 0));
  const daySort = new Map(days.map((day, index) => [day, index]));
  const resorted = kept.filter((slot) => slot.day_sort !== daySort.get(dayOfSlot(slot)))
    .map((slot) => ({ id: slot.id, day_sort: daySort.get(dayOfSlot(slot)) }));
  for (const slot of added) slot.day_sort = daySort.get(slot.day);

  return { days, kept, added, removed, resorted };
}

function buildStatements(env, event, plan) {
  const statements = [];
  if (plan.removed.length > 0) {
    const starts = plan.removed.map((slot) => slot.slot_start_utc);
    for (let i = 0; i < starts.length; i += 50) {
      const chunk = starts.slice(i, i + 50);
      const marks = chunk.map(() => '?').join(', ');
      statements.push(env.DB.prepare(
        `DELETE FROM availability WHERE participant_id IN (SELECT id FROM participants WHERE event_id = ?) AND slot_start_utc IN (${marks})`
      ).bind(event.id, ...chunk));
      statements.push(env.DB.prepare(
        `DELETE FROM event_slots WHERE event_id = ? AND slot_start_utc IN (${marks})`
      ).bind(event.id, ...chunk));
    }
  }
  for (const slot of plan.resorted) {
    statements.push(env.DB.prepare('UPDATE event_slots SET day_sort = ? WHERE id = ?').bind(slot.day_sort, slot.id));
  }
  for (const s of plan.added) {
    statements.push(env.DB.prepare(`
      INSERT INTO event_slots (id, event_id, slot_start_utc, slot_end_utc, day_key, day_label, day_sort, time_key, time_label, time_sort)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(uuid(), event.id, s.slot_start_utc, s.slot_end_utc, s.day_key, s.day_label, s.day_sort, s.time_key, s.time_label, s.time_sort));
  }
  if (statements.length === 0) return statements;

  // The event's own day list, and for a one-time poll its date range and deletion date.
  const recurring = event.event_type === 'recurring';
  if (recurring) {
    statements.push(env.DB.prepare('UPDATE events SET recurring_weekdays = ? WHERE id = ?')
      .bind(JSON.stringify(plan.days), event.id));
  } else {
    const startDate = plan.days[0];
    const endDate = plan.days[plan.days.length - 1];
    const expiresAt = retentionDeadline({ ...event, end_date: endDate });
    statements.push(env.DB.prepare(
      'UPDATE events SET one_time_dates = ?, start_date = ?, end_date = ?, expires_at = ? WHERE id = ?'
    ).bind(JSON.stringify(plan.days), startDate, endDate, expiresAt, event.id));
  }
  return statements;
}
