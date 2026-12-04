// Usage counters for the operator dashboard (/api/stats -> Grafana).
//
// Events are deleted by retention (see _retention.js), so history is kept as aggregate counts
// that never expire: usage_counts(period, metric, count). Nothing personal is stored there.
//
// "Active" metrics count distinct events / participants per day, ISO week, month and year.
// Deduplication needs the random ids for the current period only (usage_active); those rows
// are pruned once their period is over, leaving just the counts.
//
// Writes are best-effort: they run after the response and a failure never affects the user.

const SMOKE_TITLE = /^prod-smoke-/;

export const PERIODS = ['day', 'week', 'month', 'year'];

const pad = (n) => String(n).padStart(2, '0');

/** ISO-8601 week key, e.g. 2026-W49 (weeks start on Monday; the year is the ISO year). */
function isoWeekKey(date) {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const weekday = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - weekday);
  const yearStart = Date.UTC(d.getUTCFullYear(), 0, 1);
  const week = Math.ceil(((d.getTime() - yearStart) / 86_400_000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${pad(week)}`;
}

/** Period key for a UTC timestamp. */
export function periodKey(period, ms) {
  const d = new Date(ms);
  switch (period) {
    case 'day': return d.toISOString().slice(0, 10);
    case 'week': return isoWeekKey(d);
    case 'month': return d.toISOString().slice(0, 7);
    case 'year': return String(d.getUTCFullYear());
    default: throw new Error(`unknown period ${period}`);
  }
}

/** First day (UTC, YYYY-MM-DD) of the period with this key. */
export function periodStart(period, key) {
  switch (period) {
    case 'day': return key;
    case 'month': return `${key}-01`;
    case 'year': return `${key}-01-01`;
    case 'week': {
      const [year, week] = key.split('-W').map(Number);
      const jan4 = new Date(Date.UTC(year, 0, 4));
      const monday = new Date(jan4.getTime() - ((jan4.getUTCDay() || 7) - 1) * 86_400_000);
      return new Date(monday.getTime() + (week - 1) * 7 * 86_400_000).toISOString().slice(0, 10);
    }
    default: throw new Error(`unknown period ${period}`);
  }
}

const ADD_COUNT_SQL = `INSERT INTO usage_counts (period, metric, count) VALUES (?, ?, ?)
  ON CONFLICT(period, metric) DO UPDATE SET count = count + excluded.count`;
const MARK_ACTIVE_SQL = 'INSERT OR IGNORE INTO usage_active (period, kind, subject) VALUES (?, ?, ?)';
// Runs right after MARK_ACTIVE_SQL in the same batch: counts the subject only when it was new.
const COUNT_IF_NEW_SQL = `INSERT INTO usage_counts (period, metric, count) SELECT ?, ?, 1 WHERE changes() = 1
  ON CONFLICT(period, metric) DO UPDATE SET count = count + 1`;

/** Statements that record one usage moment. Exported for tests. */
export function usageStatements(db, { counts = {}, eventId, voterId }, nowMs = Date.now()) {
  const statements = [];
  const day = periodKey('day', nowMs);
  for (const [metric, n] of Object.entries(counts)) {
    if (n > 0) statements.push(db.prepare(ADD_COUNT_SQL).bind(day, metric, n));
  }
  for (const [kind, subject] of [['event', eventId], ['voter', voterId]]) {
    if (!subject) continue;
    for (const period of PERIODS) {
      const key = periodKey(period, nowMs);
      statements.push(db.prepare(MARK_ACTIVE_SQL).bind(key, `${kind}:${period}`, subject));
      statements.push(db.prepare(COUNT_IF_NEW_SQL).bind(key, `active_${kind}s`));
    }
  }
  return statements;
}

/**
 * Records usage after the response is sent. `title` lets production smoke events opt out.
 * Returns the write promise (resolved even on failure) for tests.
 */
export function recordUsage(context, { counts, eventId, voterId, title } = {}) {
  const db = context?.env?.DB;
  if (!db || (typeof title === 'string' && SMOKE_TITLE.test(title))) return Promise.resolve();
  const statements = usageStatements(db, { counts, eventId, voterId });
  if (statements.length === 0) return Promise.resolve();
  const task = db.batch(statements).catch((err) => console.warn('usage write skipped', err?.message || err));
  if (typeof context.waitUntil === 'function') context.waitUntil(task);
  return task;
}

/** Drops dedupe ids whose period is over; the counts stay. */
export function pruneActiveStatements(db, nowMs = Date.now()) {
  // A period is over once it is before the period of "now"; two days of slack covers clock
  // skew and late writes around midnight.
  const cutoffMs = nowMs - 2 * 86_400_000;
  return PERIODS.map((period) => db.prepare(
    'DELETE FROM usage_active WHERE kind IN (?, ?) AND period < ?',
  ).bind(`event:${period}`, `voter:${period}`, periodKey(period, cutoffMs)));
}
