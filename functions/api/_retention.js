// Data retention: when an event and everything attached to it is deleted.
//
// Policy (also stated in PRIVACY.md and on the create page):
//   - one-time events: 14 days after the last proposed date
//   - recurring events (no last date): after 60 days without anyone opening them
// Deleting an event row cascades to slots, participants, votes, locks, hides,
// calendar connections and group links (foreign keys are enforced in D1).

import { pruneActiveStatements } from './_usage.js';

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

// Recomputes expires_at for every row from the policy above (one-off repair of rows written
// before retention existed; see db/migrations/). Same values as retentionDeadline().
export const BACKFILL_EXPIRES_AT_SQL = `UPDATE events SET expires_at = CASE
  WHEN event_type <> 'recurring' AND date(end_date) IS NOT NULL
    THEN strftime('%Y-%m-%dT%H:%M:%fZ', end_date, '+${ONE_TIME_GRACE_DAYS + 1} days')
  ELSE strftime('%Y-%m-%dT%H:%M:%fZ', COALESCE(last_accessed_at, created_at), '+${RECURRING_IDLE_DAYS} days')
END`;

// Candidates come from the expires_at index, so a purge reads only rows that are due instead
// of the whole events table; the policy predicate is re-checked so a stale expires_at can
// never delete a live event.
export const PURGE_EXPIRED_SQL = `DELETE FROM events WHERE id IN (
  SELECT id FROM events WHERE expires_at <= ? AND ${EXPIRED_EVENT_SQL} ORDER BY expires_at LIMIT ?
)`;

/** Deletes up to `limit` expired events. Returns how many were deleted. */
export async function purgeExpiredEvents(env, limit = 50, nowMs = Date.now()) {
  const result = await env.DB.prepare(PURGE_EXPIRED_SQL).bind(new Date(nowMs).toISOString(), limit).run();
  return result?.meta?.changes ?? 0;
}

/** Runs the purge after the response is sent, without failing the request. */
export function schedulePurge(context, probability = 1) {
  if (!context?.env?.DB || Math.random() >= probability) return;
  const task = purgeExpiredEvents(context.env)
    .then(() => context.env.DB.batch(pruneActiveStatements(context.env.DB)))
    // Rate-limit counters whose window has ended.
    .then(() => context.env.DB.prepare('DELETE FROM rate_limits WHERE CAST("window" AS INTEGER) < ?').bind(Date.now()).run())
    .catch((err) => console.error('retention purge failed', err));
  if (typeof context.waitUntil === 'function') context.waitUntil(task);
}

// Visits move a recurring event's deletion date, but 60 days of retention do not need
// per-request precision: write the row at most once an hour per event.
export const TOUCH_INTERVAL_MS = 60 * 60 * 1000;

/**
 * Records a visit. Skips the write when the event was touched within the last hour and its
 * stored expires_at is already correct. Returns the event's deletion date.
 */
export async function touchEvent(env, event, nowMs = Date.now()) {
  const lastVisit = Date.parse(event.last_accessed_at || '');
  if (nowMs - lastVisit < TOUCH_INTERVAL_MS && event.expires_at === retentionDeadline(event)) {
    return event.expires_at;
  }
  const touchedAt = new Date(nowMs).toISOString();
  const deletionAt = retentionDeadline({ ...event, last_accessed_at: touchedAt });
  await env.DB.prepare('UPDATE events SET last_accessed_at = ?, expires_at = ? WHERE id = ?')
    .bind(touchedAt, deletionAt, event.id).run();
  return deletionAt;
}
