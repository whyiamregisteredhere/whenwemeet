// Data retention: when an event and everything attached to it is deleted.
//
// Policy (also stated in PRIVACY.md and on the create page):
//   - one-time events: 14 days after the last proposed date
//   - recurring events (no last date): after 60 days without anyone opening them
// Deleting an event row cascades to slots, participants, votes, locks, hides,
// calendar connections and group links (foreign keys are enforced in D1).

export const ONE_TIME_GRACE_DAYS = 14;
export const RECURRING_IDLE_DAYS = 60;
const DAY_MS = 24 * 60 * 60 * 1000;

const ISO_NOW_MINUS_IDLE = `strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-${RECURRING_IDLE_DAYS} days')`;

// SQL predicate over an `events` row; true when the event is past retention.
export const EXPIRED_EVENT_SQL = `(
  (event_type <> 'recurring' AND date(end_date) IS NOT NULL
     AND date(end_date, '+${ONE_TIME_GRACE_DAYS + 1} days') <= date('now'))
  OR (event_type <> 'recurring' AND date(end_date) IS NULL AND last_accessed_at < ${ISO_NOW_MINUS_IDLE})
  OR (event_type = 'recurring' AND last_accessed_at < ${ISO_NOW_MINUS_IDLE})
)`;

function validDay(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
}

/** When this event will be deleted (ISO string), given its current row. */
export function retentionDeadline(event) {
  if (event.event_type !== 'recurring' && validDay(event.end_date)) {
    return new Date(Date.parse(`${event.end_date}T00:00:00Z`) + (ONE_TIME_GRACE_DAYS + 1) * DAY_MS).toISOString();
  }
  const lastActivity = Date.parse(event.last_accessed_at || event.created_at || '') || Date.now();
  return new Date(lastActivity + RECURRING_IDLE_DAYS * DAY_MS).toISOString();
}

export function isPastRetention(event, nowMs = Date.now()) {
  return Date.parse(retentionDeadline(event)) <= nowMs;
}

/** Deletes up to `limit` expired events. Returns how many were deleted. */
export async function purgeExpiredEvents(env, limit = 50) {
  const result = await env.DB.prepare(
    `DELETE FROM events WHERE id IN (SELECT id FROM events WHERE ${EXPIRED_EVENT_SQL} LIMIT ?)`
  ).bind(limit).run();
  return result?.meta?.changes ?? 0;
}

/** Runs the purge after the response is sent, without failing the request. */
export function schedulePurge(context, probability = 1) {
  if (!context?.env?.DB || Math.random() >= probability) return;
  const task = purgeExpiredEvents(context.env).catch((err) => console.error('retention purge failed', err));
  if (typeof context.waitUntil === 'function') context.waitUntil(task);
}
