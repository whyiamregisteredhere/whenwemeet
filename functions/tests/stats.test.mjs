import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { onRequest as statsHandler, buildStats, STATS_QUERIES } from '../api/stats.js';

const NOW = Date.parse('2026-11-30T12:00:00.000Z');
const daysAgo = (d) => new Date(NOW - d * 86_400_000).toISOString();

function eventRow(overrides = {}) {
  return {
    created_at: daysAgo(10),
    last_accessed_at: daysAgo(10),
    is_locked: 0,
    event_type: 'one_time',
    any_time: 0,
    allow_if_needed: 0,
    anonymous_mode: 0,
    require_contact: 0,
    require_comment: 0,
    has_passcode: 0,
    participants: 0,
    voters: 0,
    first_participant_at: null,
    second_participant_at: null,
    ...overrides,
  };
}

const SAMPLE = {
  events: [
    eventRow({ created_at: '2026-09-15T10:00:00.000Z', last_accessed_at: '2026-09-16T10:00:00.000Z' }),
    eventRow({
      created_at: daysAgo(10), last_accessed_at: daysAgo(1), is_locked: 1,
      participants: 3, voters: 3,
      first_participant_at: new Date(Date.parse(daysAgo(10)) + 3_600_000).toISOString(),
      second_participant_at: new Date(Date.parse(daysAgo(10)) + 5 * 3_600_000).toISOString(),
      allow_if_needed: 1,
    }),
    eventRow({
      created_at: daysAgo(5), event_type: 'recurring', has_passcode: 1,
      participants: 1, voters: 1,
      first_participant_at: new Date(Date.parse(daysAgo(5)) + 3 * 3_600_000).toISOString(),
    }),
  ],
  participantsByMonth: [
    { month: '2026-11', participants: 4, voters: 4, votes: 40 },
  ],
  voteTypes: [
    { vote_type: 'available', votes: 30 },
    { vote_type: 'if_needed', votes: 10 },
  ],
  counts: { participants_last_30d: 4, voters_last_30d: 4 },
};

test('buildStats computes totals, funnel and quality', () => {
  const s = buildStats(SAMPLE, NOW);

  assert.equal(s.totals.events, 3);
  assert.equal(s.totals.participants, 4);
  assert.equal(s.totals.voters, 4);
  assert.equal(s.totals.votes, 40);
  assert.equal(s.totals.closed_events, 1);
  assert.equal(s.totals.events_last_30d, 2);
  assert.equal(s.totals.voters_last_30d, 4);
  assert.equal(s.totals.active_events_last_7d, 1);
  assert.equal(s.totals.abandoned_events, 1);

  assert.deepEqual(s.funnel.map((f) => [f.stage, f.events]), [
    ['Created', 3], ['1+ voter', 2], ['2+ voters', 1], ['3+ voters', 1], ['Closed', 1],
  ]);
  assert.equal(s.funnel[1].pct_of_created, 66.7);

  assert.equal(s.quality.median_participants_per_event, 1);
  assert.equal(s.quality.median_hours_to_first_participant, 2);
  assert.equal(s.quality.median_hours_to_second_participant, 5);
  assert.equal(s.quality.close_rate_when_2plus_voters_pct, 100);

  assert.equal(s.features.find((f) => f.feature === 'Recurring').events, 1);
  assert.equal(s.features.find((f) => f.feature === 'Passcode').events, 1);
  assert.equal(s.vote_types.find((v) => v.vote_type === 'if_needed').pct_of_votes, 25);
});

test('buildStats fills empty months through the current month', () => {
  const s = buildStats(SAMPLE, NOW);
  assert.deepEqual(s.monthly.map((m) => m.month), ['2026-09', '2026-10', '2026-11']);
  assert.deepEqual(s.monthly[1], { month: '2026-10', events: 0, closed_events: 0, participants: 0, voters: 0, votes: 0 });
  assert.equal(s.monthly[2].events, 2);
  assert.equal(s.monthly[2].closed_events, 1);
  assert.equal(s.monthly[2].votes, 40);
});

test('buildStats handles an empty database', () => {
  const s = buildStats({ events: [], participantsByMonth: [], voteTypes: [], counts: {} }, NOW);
  assert.equal(s.totals.events, 0);
  assert.deepEqual(s.monthly, []);
  assert.equal(s.funnel[0].pct_of_created, 0);
  assert.equal(s.quality.median_hours_to_first_participant, null);
});

function fakeStatsDB() {
  const bySql = new Map([
    [STATS_QUERIES.events, SAMPLE.events],
    [STATS_QUERIES.participantsByMonth, SAMPLE.participantsByMonth],
    [STATS_QUERIES.voteTypes, SAMPLE.voteTypes],
  ]);
  return {
    prepare(sql) {
      return {
        all: async () => ({ results: bySql.get(sql) || [] }),
        first: async () => (sql === STATS_QUERIES.counts ? SAMPLE.counts : null),
      };
    },
  };
}

function call(env, { method = 'GET', auth } = {}) {
  const headers = auth ? { Authorization: auth } : {};
  const request = new Request('https://whenwemeet.io/api/stats', { method, headers });
  return statsHandler({ request, env });
}

test('stats endpoint is disabled without STATS_TOKEN', async () => {
  const res = await call({ DB: fakeStatsDB() }, { auth: 'Bearer anything' });
  assert.equal(res.status, 404);
});

test('stats endpoint rejects missing or wrong tokens', async () => {
  const env = { DB: fakeStatsDB(), STATS_TOKEN: 'secret-token-123' };
  assert.equal((await call(env)).status, 401);
  assert.equal((await call(env, { auth: 'Bearer wrong-token-xyz' })).status, 401);
  assert.equal((await call(env, { auth: 'secret-token-123' })).status, 401);
  assert.equal((await call(env, { method: 'POST', auth: 'Bearer secret-token-123' })).status, 405);
});

test('stats endpoint returns aggregates with no-store and no identifying fields', async () => {
  const env = { DB: fakeStatsDB(), STATS_TOKEN: 'secret-token-123' };
  const res = await call(env, { auth: 'Bearer secret-token-123' });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('Cache-Control'), 'no-store');
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), null);
  const body = await res.json();
  assert.equal(body.totals.events, 3);
  assert.equal(body.usage.bucket, 'week');
  assert.ok(Array.isArray(body.usage.series) && body.usage.current.year, 'usage series is present even before the migration');
  const text = JSON.stringify(body);
  for (const field of ['title', 'slug', 'name', 'email', 'token', 'contact']) {
    assert.ok(!text.includes(`"${field}"`), `response must not expose ${field}`);
  }
});

// Runs the real SQL against SQLite with the production schema, when the sqlite3 CLI is available.
function hasSqlite() {
  try {
    execFileSync('sqlite3', ['-version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

test('stats SQL runs against the D1 schema', { skip: !hasSqlite() && 'sqlite3 CLI not installed' }, () => {
  const schema = readFileSync(fileURLToPath(new URL('../../db/schema_d1.sql', import.meta.url)), 'utf8');
  const recent = new Date(Date.now() - 2 * 86_400_000).toISOString();
  const seed = `
    INSERT INTO events (id, slug, title, event_timezone, start_date, end_date, daily_start_time, daily_end_time,
      organizer_token_hash, created_at, expires_at, last_accessed_at, is_locked, access_passcode_hash)
    VALUES
      ('e1','a','Team lunch','UTC','2026-01-01','2026-01-02','09:00','17:00','h','${recent}','2099-01-01','${recent}',1,''),
      ('e2','b','prod-smoke-20261130T000000Z','UTC','2026-01-01','2026-01-02','09:00','17:00','h','${recent}','2099-01-01','${recent}',0,''),
      ('e3','c','Book club','UTC','2026-01-01','2026-01-02','09:00','17:00','h','2026-03-01T10:00:00.000Z','2099-01-01','2026-03-01T10:00:00.000Z',0,'x');
    INSERT INTO participants (id, event_id, name, timezone, edit_token_hash, created_at) VALUES
      ('p1','e1','Ann','UTC','h','${recent}'),
      ('p2','e1','Bob','UTC','h','${recent}'),
      ('p3','e2','Smoke','UTC','h','${recent}'),
      ('p4','e3','Cy','UTC','h','2026-03-02T10:00:00.000Z');
    INSERT INTO availability (id, participant_id, slot_start_utc, slot_end_utc, vote_type) VALUES
      ('a1','p1','s1','e1','available'),
      ('a2','p1','s2','e2','if_needed'),
      ('a3','p2','s1','e1','available'),
      ('a4','p3','s1','e1','available');
  `;
  const run = (sql) => JSON.parse(execFileSync('sqlite3', ['-json', ':memory:'], {
    input: `${schema}\n${seed}\n${sql};`,
    encoding: 'utf8',
  }) || '[]');

  const events = run(STATS_QUERIES.events);
  assert.equal(events.length, 2, 'smoke-test events are excluded');
  const lunch = events.find((e) => e.is_locked === 1);
  assert.equal(lunch.participants, 2);
  assert.equal(lunch.voters, 2);
  assert.ok(lunch.second_participant_at);
  assert.equal(events.find((e) => e.has_passcode === 1).voters, 0, 'participant without votes is not a voter');

  const months = run(STATS_QUERIES.participantsByMonth);
  assert.deepEqual(months.find((m) => m.month === '2026-03'), { month: '2026-03', participants: 1, voters: 0, votes: 0 });
  assert.equal(months.reduce((n, m) => n + m.votes, 0), 3);

  const voteTypes = run(STATS_QUERIES.voteTypes);
  assert.deepEqual(voteTypes, [{ vote_type: 'available', votes: 2 }, { vote_type: 'if_needed', votes: 1 }]);

  const [counts] = run(STATS_QUERIES.counts);
  assert.equal(counts.participants_last_30d, 2);
  assert.equal(counts.voters_last_30d, 2);

  const usage = run(`
    INSERT INTO usage_counts (period, metric, count) VALUES ('2026-12-04', 'events_created', 2), ('2026-W49', 'active_events', 1);
    ${STATS_QUERIES.usage}`);
  assert.equal(usage.length, 2);
});
