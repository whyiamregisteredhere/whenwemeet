import test from 'node:test';
import assert from 'node:assert/strict';

import { periodKey, periodStart, recordUsage, usageStatements, pruneActiveStatements } from '../api/_usage.js';
import { buildUsage } from '../api/stats.js';
import { SqliteD1, hasSqlite } from './_sqliteD1.mjs';

const skip = !hasSqlite() && 'sqlite3 CLI not installed';
const at = (iso) => Date.parse(iso);

test('period keys follow UTC days, ISO weeks, months and years', () => {
  assert.equal(periodKey('day', at('2026-12-04T23:59:59Z')), '2026-12-04');
  assert.equal(periodKey('week', at('2026-11-30T00:00:00Z')), '2026-W49', 'weeks start on Monday');
  assert.equal(periodKey('week', at('2026-11-29T23:59:59Z')), '2026-W48');
  assert.equal(periodKey('week', at('2027-01-01T12:00:00Z')), '2026-W53', 'ISO year can differ from calendar year');
  assert.equal(periodKey('month', at('2026-12-04T00:00:00Z')), '2026-12');
  assert.equal(periodKey('year', at('2026-12-04T00:00:00Z')), '2026');
  assert.equal(periodStart('week', '2026-W49'), '2026-11-30');
  assert.equal(periodStart('week', '2026-W01'), '2025-12-29');
  assert.equal(periodStart('week', periodKey('week', at('2027-01-01T00:00:00Z'))), '2026-12-28');
});

async function rows(db) {
  return (await db.prepare('SELECT period, metric, count FROM usage_counts ORDER BY period, metric').all()).results;
}

test('recordUsage adds counters and counts each active event or voter once per period', { skip }, async () => {
  const db = new SqliteD1();
  const context = { env: { DB: db } };
  await recordUsage(context, { counts: { events_created: 1 }, eventId: 'e1', title: 'Lunch' });
  await recordUsage(context, { counts: { participants_joined: 1 }, eventId: 'e1' });
  await recordUsage(context, { counts: { votes_saved: 1 }, eventId: 'e1', voterId: 'p1' });
  await recordUsage(context, { counts: { votes_saved: 1 }, eventId: 'e1', voterId: 'p1' });
  await recordUsage(context, { eventId: 'e2' });

  const now = Date.now();
  const all = await rows(db);
  const count = (period, metric) => all.find((r) => r.period === periodKey(period, now) && r.metric === metric)?.count ?? 0;
  assert.equal(count('day', 'events_created'), 1);
  assert.equal(count('day', 'participants_joined'), 1);
  assert.equal(count('day', 'votes_saved'), 2);
  for (const period of ['day', 'week', 'month', 'year']) {
    assert.equal(count(period, 'active_events'), 2, `${period}: e1 counted once, plus e2`);
    assert.equal(count(period, 'active_voters'), 1, `${period}: p1 counted once`);
  }
});

test('recordUsage ignores production smoke events and never throws', { skip }, async () => {
  const db = new SqliteD1();
  await recordUsage({ env: { DB: db } }, { counts: { events_created: 1 }, eventId: 'x', title: 'prod-smoke-20261204T000000Z' });
  assert.deepEqual(await rows(db), []);

  // Without the tables (migration not applied yet) the write fails quietly.
  const broken = { prepare: () => ({ bind: () => ({}) }), batch: async () => { throw new Error('no such table'); } };
  await recordUsage({ env: { DB: broken } }, { counts: { events_created: 1 }, eventId: 'y' });
});

test('pruning drops finished periods from the dedupe table and keeps the counts', { skip }, async () => {
  const db = new SqliteD1();
  const old = at('2025-06-10T12:00:00Z');
  await db.batch(usageStatements(db, { eventId: 'e1', voterId: 'p1' }, old));
  const now = at('2026-12-04T12:00:00Z');
  await db.batch(usageStatements(db, { eventId: 'e2' }, now));
  await db.batch(pruneActiveStatements(db, now));

  const active = (await db.prepare('SELECT period, kind FROM usage_active ORDER BY kind, period').all()).results;
  assert.deepEqual(active.map((r) => r.period).sort(), ['2026', '2026-12', '2026-12-04', '2026-W49'], 'only current periods remain');
  const counts = await rows(db);
  assert.ok(counts.some((r) => r.period === '2025-06' && r.metric === 'active_events' && r.count === 1), 'old counts stay');
});

test('buildUsage sums daily counters per bucket and fills gaps', () => {
  const data = [
    { period: '2026-11-30', metric: 'events_created', count: 2 },
    { period: '2026-12-03', metric: 'events_created', count: 1 },
    { period: '2026-12-03', metric: 'participants_joined', count: 4 },
    { period: '2026-W49', metric: 'active_events', count: 3 },
    { period: '2026-12-03', metric: 'active_events', count: 2 },
    { period: '2026-12', metric: 'active_voters', count: 5 },
    { period: '2026-12-03', metric: 'unknown_metric', count: 9 },
  ];
  const now = at('2026-12-04T10:00:00Z');

  const day = buildUsage(data, { bucket: 'day' }, now);
  assert.deepEqual(day.series.map((r) => r.period), ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04']);
  assert.equal(day.series[3].active_events, 2);
  assert.equal(day.series[1].events_created, 0, 'empty days are present with zeros');

  const week = buildUsage(data, { bucket: 'week' }, now);
  assert.deepEqual(week.series, [{
    period: '2026-W49', start: '2026-11-30T00:00:00Z', events_created: 3, participants_joined: 4,
    votes_saved: 0, events_closed: 0, events_duplicated: 0, events_created_telegram: 0, active_events: 3, active_voters: 0,
  }]);

  const month = buildUsage(data, { bucket: 'month' }, now);
  assert.deepEqual(month.series.map((r) => [r.period, r.events_created, r.active_voters]), [['2026-11', 2, 0], ['2026-12', 1, 5]]);

  assert.equal(buildUsage(data, { bucket: 'year' }, now).series[0].events_created, 3);
  assert.equal(buildUsage(data, { bucket: 'nonsense' }, now).bucket, 'week');
  assert.equal(week.current.month.active_voters, 5);
  assert.equal(week.current.day.period, '2026-12-04');

  const ranged = buildUsage(data, { bucket: 'day', fromMs: at('2026-12-02T00:00:00Z'), toMs: at('2026-12-03T12:00:00Z') }, now);
  assert.deepEqual(ranged.series.map((r) => r.period), ['2026-12-02', '2026-12-03']);
  assert.deepEqual(buildUsage([], { bucket: 'day' }, now).series.map((r) => r.period), ['2026-12-04']);
});
