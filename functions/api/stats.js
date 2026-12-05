// GET /api/stats — aggregate product metrics for the operator dashboard (Grafana).
//
// Returns totals only: no titles, slugs, names, emails or tokens ever leave this endpoint.
// Disabled (404) unless the STATS_TOKEN secret is set; callers must send
// `Authorization: Bearer <STATS_TOKEN>`.
import { constantTimeEqual } from './_helpers.js';
import { PERIODS, periodKey, periodStart } from './_usage.js';

// Production smoke tests create events with this title prefix; keep them out of product metrics.
const NOT_SMOKE = "e.title NOT GLOB 'prod-smoke-*'";
// Same ISO-8601 shape as stored created_at values, so string comparison is exact.
const SINCE_30D = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-30 days')";

export const STATS_QUERIES = {
  events: `
    SELECT
      e.created_at,
      e.last_accessed_at,
      e.is_locked,
      e.event_type,
      e.any_time,
      e.allow_if_needed,
      e.anonymous_mode,
      e.require_contact,
      e.require_comment,
      CASE WHEN e.access_passcode_hash <> '' THEN 1 ELSE 0 END AS has_passcode,
      (SELECT COUNT(*) FROM participants p WHERE p.event_id = e.id) AS participants,
      (SELECT COUNT(*) FROM participants p
         WHERE p.event_id = e.id
           AND EXISTS (SELECT 1 FROM availability a WHERE a.participant_id = p.id)) AS voters,
      (SELECT p.created_at FROM participants p
         WHERE p.event_id = e.id ORDER BY p.created_at LIMIT 1) AS first_participant_at,
      (SELECT p.created_at FROM participants p
         WHERE p.event_id = e.id ORDER BY p.created_at LIMIT 1 OFFSET 1) AS second_participant_at
    FROM events e
    WHERE ${NOT_SMOKE}`,

  participantsByMonth: `
    SELECT
      substr(p.created_at, 1, 7) AS month,
      COUNT(*) AS participants,
      SUM(CASE WHEN COALESCE(v.n, 0) > 0 THEN 1 ELSE 0 END) AS voters,
      COALESCE(SUM(v.n), 0) AS votes
    FROM participants p
    JOIN events e ON e.id = p.event_id
    LEFT JOIN (
      SELECT participant_id, COUNT(*) AS n FROM availability GROUP BY participant_id
    ) v ON v.participant_id = p.id
    WHERE ${NOT_SMOKE}
    GROUP BY month
    ORDER BY month`,

  voteTypes: `
    SELECT a.vote_type, COUNT(*) AS votes
    FROM availability a
    JOIN participants p ON p.id = a.participant_id
    JOIN events e ON e.id = p.event_id
    WHERE ${NOT_SMOKE}
    GROUP BY a.vote_type
    ORDER BY votes DESC`,

  counts: `
    SELECT
      (SELECT COUNT(*) FROM participants p JOIN events e ON e.id = p.event_id
         WHERE ${NOT_SMOKE} AND p.created_at >= ${SINCE_30D}) AS participants_last_30d,
      (SELECT COUNT(*) FROM participants p JOIN events e ON e.id = p.event_id
         WHERE ${NOT_SMOKE} AND p.created_at >= ${SINCE_30D}
           AND EXISTS (SELECT 1 FROM availability a WHERE a.participant_id = p.id)) AS voters_last_30d`,

  usage: 'SELECT period, metric, count FROM usage_counts',
};

// Counters are stored per day and summed into the requested bucket; active_* metrics are
// stored per bucket already (a distinct count cannot be summed from days).
export const USAGE_COUNTERS = ['events_created', 'participants_joined', 'votes_saved', 'events_closed', 'events_duplicated', 'events_created_telegram'];
export const USAGE_ACTIVE = ['active_events', 'active_voters'];
const KEY_SHAPE = { day: /^\d{4}-\d{2}-\d{2}$/, week: /^\d{4}-W\d{2}$/, month: /^\d{4}-\d{2}$/, year: /^\d{4}$/ };

function emptyUsage(period, key) {
  const row = { period: key, start: `${periodStart(period, key)}T00:00:00Z` };
  for (const m of [...USAGE_COUNTERS, ...USAGE_ACTIVE]) row[m] = 0;
  return row;
}

/**
 * Usage series for one bucket size, gap-free from the first recorded period (or fromMs) to
 * now (or toMs), plus the current period's figures for every bucket size.
 */
export function buildUsage(rows, { bucket = 'week', fromMs = null, toMs = null } = {}, nowMs = Date.now()) {
  if (!PERIODS.includes(bucket)) bucket = 'week';
  const byKey = new Map();
  const add = (period, key, metric, n) => {
    if (!byKey.has(`${period}|${key}`)) byKey.set(`${period}|${key}`, emptyUsage(period, key));
    byKey.get(`${period}|${key}`)[metric] += n;
  };
  let firstDayMs = null;
  for (const r of rows) {
    const n = Number(r.count) || 0;
    if (USAGE_COUNTERS.includes(r.metric) && KEY_SHAPE.day.test(r.period)) {
      const dayMs = Date.parse(`${r.period}T00:00:00Z`);
      if (Number.isNaN(dayMs)) continue;
      firstDayMs = firstDayMs === null ? dayMs : Math.min(firstDayMs, dayMs);
      for (const period of PERIODS) add(period, periodKey(period, dayMs), r.metric, n);
    } else if (USAGE_ACTIVE.includes(r.metric)) {
      const period = PERIODS.find((p) => KEY_SHAPE[p].test(r.period));
      if (!period) continue;
      add(period, r.period, r.metric, n);
      const startMs = Date.parse(`${periodStart(period, r.period)}T00:00:00Z`);
      if (period === 'day') firstDayMs = firstDayMs === null ? startMs : Math.min(firstDayMs, startMs);
    }
  }

  // From the later of `from` and the first recorded day, to the earlier of `to` and now.
  const series = [];
  const endMs = Math.min(toMs ?? nowMs, nowMs);
  const startMs = Math.max(fromMs ?? -Infinity, firstDayMs ?? endMs);
  const seen = new Set();
  for (let ms = startMs; ms <= endMs + 86_399_999; ms += 86_400_000) {
    const key = periodKey(bucket, Math.min(ms, endMs));
    if (seen.has(key)) continue;
    seen.add(key);
    series.push(byKey.get(`${bucket}|${key}`) || emptyUsage(bucket, key));
  }

  const current = {};
  for (const period of PERIODS) {
    const key = periodKey(period, nowMs);
    current[period] = byKey.get(`${period}|${key}`) || emptyUsage(period, key);
  }
  return { bucket, series, current };
}

const DAY_MS = 24 * 60 * 60 * 1000;

function toMs(value) {
  if (!value) return null;
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? null : ms;
}

function median(values) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function round(value, digits = 1) {
  if (value === null || value === undefined) return null;
  const f = 10 ** digits;
  return Math.round(value * f) / f;
}

function pct(part, whole) {
  return whole > 0 ? round((part / whole) * 100) : 0;
}

function monthKey(ms) {
  return new Date(ms).toISOString().slice(0, 7);
}

// Every month from `first` to `last` inclusive, as YYYY-MM.
function monthRange(first, last) {
  const months = [];
  let [y, m] = first.split('-').map(Number);
  const [ly, lm] = last.split('-').map(Number);
  while (y < ly || (y === ly && m <= lm)) {
    months.push(`${y}-${String(m).padStart(2, '0')}`);
    m += 1;
    if (m > 12) { m = 1; y += 1; }
  }
  return months;
}

// Pure aggregation over query rows, so it can be unit tested without a database.
export function buildStats({ events, participantsByMonth, voteTypes, counts }, nowMs = Date.now()) {
  const since30 = nowMs - 30 * DAY_MS;
  const since7 = nowMs - 7 * DAY_MS;

  const evs = events.map((e) => ({
    ...e,
    createdMs: toMs(e.created_at),
    lastAccessMs: toMs(e.last_accessed_at),
    participants: Number(e.participants) || 0,
    voters: Number(e.voters) || 0,
    locked: Number(e.is_locked) === 1,
  }));
  const partMonths = participantsByMonth.map((r) => ({
    month: r.month,
    participants: Number(r.participants) || 0,
    voters: Number(r.voters) || 0,
    votes: Number(r.votes) || 0,
  }));

  const recent = evs.filter((e) => e.createdMs !== null && e.createdMs >= since30);
  const sum = (rows, key) => rows.reduce((acc, r) => acc + r[key], 0);

  const totals = {
    events: evs.length,
    participants: sum(partMonths, 'participants'),
    voters: sum(partMonths, 'voters'),
    votes: sum(partMonths, 'votes'),
    closed_events: evs.filter((e) => e.locked).length,
    events_last_30d: recent.length,
    closed_events_last_30d: recent.filter((e) => e.locked).length,
    participants_last_30d: Number(counts?.participants_last_30d) || 0,
    voters_last_30d: Number(counts?.voters_last_30d) || 0,
    active_events_last_7d: evs.filter((e) => e.lastAccessMs !== null && e.lastAccessMs >= since7).length,
    abandoned_events: evs.filter((e) => e.participants === 0).length,
  };

  // Monthly series, with empty months filled in so bar charts have no gaps.
  const byMonth = new Map();
  const bucket = (month) => {
    if (!byMonth.has(month)) {
      byMonth.set(month, { month, events: 0, closed_events: 0, participants: 0, voters: 0, votes: 0 });
    }
    return byMonth.get(month);
  };
  for (const e of evs) {
    if (e.createdMs === null) continue;
    const b = bucket(monthKey(e.createdMs));
    b.events += 1;
    if (e.locked) b.closed_events += 1;
  }
  for (const r of partMonths) {
    if (!r.month) continue;
    const b = bucket(r.month);
    b.participants += r.participants;
    b.voters += r.voters;
    b.votes += r.votes;
  }
  let monthly = [];
  if (byMonth.size > 0) {
    const keys = [...byMonth.keys()].sort();
    const last = keys.at(-1) > monthKey(nowMs) ? keys.at(-1) : monthKey(nowMs);
    monthly = monthRange(keys[0], last).map((m) => byMonth.get(m) || bucket(m));
  }

  // Funnel: did the event get shared, voted on, decided?
  const total = evs.length;
  const stage = (name, count) => ({ stage: name, events: count, pct_of_created: pct(count, total) });
  const funnel = [
    stage('Created', total),
    stage('1+ voter', evs.filter((e) => e.voters >= 1).length),
    stage('2+ voters', evs.filter((e) => e.voters >= 2).length),
    stage('3+ voters', evs.filter((e) => e.voters >= 3).length),
    stage('Closed', evs.filter((e) => e.locked).length),
  ];

  // Distribution of group size.
  const sizeBuckets = [
    ['0', (n) => n === 0],
    ['1', (n) => n === 1],
    ['2', (n) => n === 2],
    ['3-4', (n) => n >= 3 && n <= 4],
    ['5-9', (n) => n >= 5 && n <= 9],
    ['10+', (n) => n >= 10],
  ];
  const participant_distribution = sizeBuckets.map(([label, match]) => ({
    participants: label,
    events: evs.filter((e) => match(e.participants)).length,
  }));

  const hoursAfterCreate = (key) => evs
    .map((e) => {
      const t = toMs(e[key]);
      return t !== null && e.createdMs !== null ? (t - e.createdMs) / 3_600_000 : null;
    })
    .filter((h) => h !== null && h >= 0);

  const withPeople = evs.filter((e) => e.participants > 0);
  const quality = {
    avg_participants_per_event: round(total ? sum(evs, 'participants') / total : 0),
    avg_participants_when_shared: round(withPeople.length ? sum(withPeople, 'participants') / withPeople.length : 0),
    median_participants_per_event: median(evs.map((e) => e.participants)) ?? 0,
    median_hours_to_first_participant: round(median(hoursAfterCreate('first_participant_at'))),
    median_hours_to_second_participant: round(median(hoursAfterCreate('second_participant_at'))),
    close_rate_pct: pct(totals.closed_events, total),
    close_rate_when_2plus_voters_pct: pct(
      evs.filter((e) => e.locked && e.voters >= 2).length,
      evs.filter((e) => e.voters >= 2).length,
    ),
  };

  const flag = (name, test) => {
    const n = evs.filter(test).length;
    return { feature: name, events: n, pct_of_events: pct(n, total) };
  };
  const features = [
    flag('One-time', (e) => e.event_type !== 'recurring'),
    flag('Recurring', (e) => e.event_type === 'recurring'),
    flag('Any time', (e) => Number(e.any_time) === 1),
    flag('"If needed" allowed', (e) => Number(e.allow_if_needed) === 1),
    flag('Anonymous mode', (e) => Number(e.anonymous_mode) === 1),
    flag('Require contact', (e) => Number(e.require_contact) === 1),
    flag('Require comment', (e) => Number(e.require_comment) === 1),
    flag('Passcode', (e) => Number(e.has_passcode) === 1),
  ];

  const totalVotes = voteTypes.reduce((acc, r) => acc + (Number(r.votes) || 0), 0);
  const vote_types = voteTypes.map((r) => ({
    vote_type: r.vote_type,
    votes: Number(r.votes) || 0,
    pct_of_votes: pct(Number(r.votes) || 0, totalVotes),
  }));

  return {
    generated_at: new Date(nowMs).toISOString(),
    totals,
    monthly,
    funnel,
    participant_distribution,
    quality,
    features,
    vote_types,
  };
}

function statsResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex',
    },
  });
}

export async function onRequest(context) {
  const { request, env } = context;

  const expected = env.STATS_TOKEN || '';
  if (!expected) return statsResponse({ error: 'Not found' }, 404);

  if (request.method !== 'GET') return statsResponse({ error: 'Method not allowed' }, 405);

  const header = request.headers.get('Authorization') || '';
  const provided = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!provided || !constantTimeEqual(provided, expected)) {
    return statsResponse({ error: 'Unauthorized' }, 401);
  }

  // Optional: ?bucket=day|week|month|year&from=<ms|ISO>&to=<ms|ISO> for the usage series.
  const url = new URL(request.url);
  const parseTime = (v) => {
    if (!v) return null;
    const ms = /^\d+$/.test(v) ? Number(v) : Date.parse(v);
    return Number.isFinite(ms) ? ms : null;
  };
  const usageOptions = {
    bucket: url.searchParams.get('bucket') || 'week',
    fromMs: parseTime(url.searchParams.get('from')),
    toMs: parseTime(url.searchParams.get('to')),
  };

  try {
    const [events, participantsByMonth, voteTypes, counts, usage] = await Promise.all([
      env.DB.prepare(STATS_QUERIES.events).all(),
      env.DB.prepare(STATS_QUERIES.participantsByMonth).all(),
      env.DB.prepare(STATS_QUERIES.voteTypes).all(),
      env.DB.prepare(STATS_QUERIES.counts).first(),
      // Missing until db/migrations/2026-12-04-usage-counters.sql is applied.
      env.DB.prepare(STATS_QUERIES.usage).all().catch(() => ({ results: [] })),
    ]);
    return statsResponse({
      ...buildStats({
        events: events.results || [],
        participantsByMonth: participantsByMonth.results || [],
        voteTypes: voteTypes.results || [],
        counts: counts || {},
      }),
      usage: buildUsage(usage.results || [], usageOptions),
    });
  } catch (err) {
    console.error('stats query failed', err);
    return statsResponse({ error: 'Stats unavailable' }, 500);
  }
}
