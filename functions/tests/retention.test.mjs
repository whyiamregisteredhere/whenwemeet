import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import {
  BACKFILL_EXPIRES_AT_SQL,
  PURGE_EXPIRED_SQL,
  ONE_TIME_GRACE_DAYS,
  RECURRING_IDLE_DAYS,
  isPastRetention,
  retentionDeadline,
  touchEvent,
} from '../api/_retention.js';

const DAY = 86_400_000;

test('one-time events are deleted 14 days after the last date', () => {
  const event = { event_type: 'one_time', end_date: '2026-12-05', last_accessed_at: '2026-12-30T00:00:00.000Z' };
  assert.equal(retentionDeadline(event), '2026-12-20T00:00:00.000Z');
  // Still kept on the 14th day after the last date, even if nobody visits.
  assert.equal(isPastRetention(event, Date.parse('2026-12-19T23:59:00.000Z')), false);
  assert.equal(isPastRetention(event, Date.parse('2026-12-20T00:00:00.000Z')), true);
});

test('visiting a one-time event does not extend it', () => {
  const event = { event_type: 'one_time', end_date: '2026-01-01', last_accessed_at: new Date().toISOString() };
  assert.equal(isPastRetention(event), true);
});

test('recurring events live while people use them', () => {
  const lastVisit = '2026-10-01T12:00:00.000Z';
  const event = { event_type: 'recurring', end_date: '2026-01-11', last_accessed_at: lastVisit };
  assert.equal(retentionDeadline(event), new Date(Date.parse(lastVisit) + RECURRING_IDLE_DAYS * DAY).toISOString());
  assert.equal(isPastRetention(event, Date.parse(lastVisit) + 59 * DAY), false);
  assert.equal(isPastRetention(event, Date.parse(lastVisit) + 60 * DAY), true);
});

test('a one-time event without a valid last date falls back to the idle rule', () => {
  const event = { event_type: 'one_time', end_date: '', last_accessed_at: '2026-10-01T00:00:00.000Z' };
  assert.equal(retentionDeadline(event), new Date(Date.parse('2026-10-01T00:00:00.000Z') + RECURRING_IDLE_DAYS * DAY).toISOString());
});

function hasSqlite() {
  try {
    execFileSync('sqlite3', ['-version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

const schemaSql = () => readFileSync(fileURLToPath(new URL('../../db/schema_d1.sql', import.meta.url)), 'utf8');
const dayAt = (offset) => new Date(Date.now() + offset * DAY).toISOString().slice(0, 10);
const isoAt = (offset) => new Date(Date.now() + offset * DAY).toISOString();
const sqlString = (value) => `'${String(value).replace(/'/g, "''")}'`;
// The purge as the app runs it, with its two parameters inlined for the sqlite3 CLI.
const purgeSql = (limit = 50) => PURGE_EXPIRED_SQL.replace('?', sqlString(new Date().toISOString())).replace('?', String(limit));

// Five events covering every rule. expires_at is deliberately stale (200 days ago) on all of
// them, as on rows written before retention existed.
function seedEvents() {
  const ev = (id, type, end, lastVisit) =>
    `('${id}','${id}','t','UTC','${type}','${end}','${end}','09:00','17:00','h','${isoAt(-200)}','${isoAt(-200)}','${lastVisit}')`;
  return `
    PRAGMA foreign_keys = ON;
    INSERT INTO events (id, slug, title, event_timezone, event_type, start_date, end_date, daily_start_time, daily_end_time,
      organizer_token_hash, created_at, expires_at, last_accessed_at) VALUES
      ${ev('old_once', 'one_time', dayAt(-(ONE_TIME_GRACE_DAYS + 2)), isoAt(0))},
      ${ev('recent_once', 'one_time', dayAt(-(ONE_TIME_GRACE_DAYS - 2)), isoAt(-100))},
      ${ev('future_once', 'one_time', dayAt(5), isoAt(-100))},
      ${ev('idle_weekly', 'recurring', '2026-01-11', isoAt(-(RECURRING_IDLE_DAYS + 1)))},
      ${ev('busy_weekly', 'recurring', '2026-01-11', isoAt(-3))};
    INSERT INTO participants (id, event_id, name, timezone, edit_token_hash, created_at) VALUES
      ('p_old','old_once','A','UTC','h','${isoAt(-30)}'),
      ('p_keep','future_once','B','UTC','h','${isoAt(-1)}');
    INSERT INTO availability (id, participant_id, slot_start_utc, slot_end_utc) VALUES
      ('a_old','p_old','s','e'), ('a_keep','p_keep','s','e');
    INSERT INTO event_slots (id, event_id, slot_start_utc, slot_end_utc, day_key, day_label, day_sort, time_key, time_label, time_sort)
      VALUES ('s_old','old_once','s','e','d','d',0,'t','t',0);
  `;
}
const sqlite = (sql) => JSON.parse(execFileSync('sqlite3', ['-json', ':memory:'], {
  input: `${schemaSql()}\n${sql};`,
  encoding: 'utf8',
}) || '[]');
const noSqlite = !hasSqlite() && 'sqlite3 CLI not installed';

test('purge deletes exactly the expired events and everything attached to them, even with stale expires_at', { skip: noSqlite }, () => {
  const run = (sql) => sqlite(`${seedEvents()}\n${purgeSql()};\n${sql}`);
  assert.deepEqual(run('SELECT id FROM events ORDER BY id').map((r) => r.id), ['busy_weekly', 'future_once', 'recent_once']);
  assert.deepEqual(run('SELECT id FROM participants').map((r) => r.id), ['p_keep'], 'voters of deleted events are gone');
  assert.deepEqual(run('SELECT id FROM availability').map((r) => r.id), ['a_keep'], 'votes of deleted events are gone');
  assert.deepEqual(run('SELECT id FROM event_slots'), [], 'slots of deleted events are gone');
});

test('backfill writes the same deadlines as retentionDeadline(), and the purge still agrees', { skip: noSqlite }, () => {
  const rows = sqlite(`${seedEvents()}\n${BACKFILL_EXPIRES_AT_SQL};\nSELECT * FROM events`);
  for (const row of rows) assert.equal(row.expires_at, retentionDeadline(row), row.id);
  const kept = sqlite(`${seedEvents()}\n${BACKFILL_EXPIRES_AT_SQL};\n${purgeSql()};\nSELECT id FROM events ORDER BY id`);
  assert.deepEqual(kept.map((r) => r.id), ['busy_weekly', 'future_once', 'recent_once']);
});

test('purge finds candidates through the expires_at index, not a table scan', { skip: noSqlite }, () => {
  const plan = execFileSync('sqlite3', [':memory:'], { input: `${schemaSql()}\nEXPLAIN QUERY PLAN ${purgeSql()};`, encoding: 'utf8' });
  assert.match(plan, /USING INDEX idx_events_expires_at/, plan);
  assert.doesNotMatch(plan, /SCAN events(?! USING)/, plan);
});

test('purge honours its batch limit', { skip: noSqlite }, () => {
  const left = sqlite(`${seedEvents()}\n${purgeSql(1)};\nSELECT COUNT(*) AS n FROM events`);
  assert.equal(left[0].n, 4);
});

function recordingDb() {
  const writes = [];
  return { writes, DB: { prepare: (sql) => ({ bind: (...args) => ({ run: async () => { writes.push({ sql, args }); return {}; } }) }) } };
}

test('visits write the event row at most once an hour', async () => {
  const nowMs = Date.parse('2026-12-01T12:00:00.000Z');
  const recentVisit = new Date(nowMs - 10 * 60_000).toISOString();
  const weekly = { id: 'e', event_type: 'recurring', end_date: '2000-01-01', last_accessed_at: recentVisit };
  weekly.expires_at = retentionDeadline(weekly);

  const quiet = recordingDb();
  assert.equal(await touchEvent(quiet, weekly, nowMs), weekly.expires_at);
  assert.equal(quiet.writes.length, 0, 'touched 10 minutes ago: no write');

  const later = recordingDb();
  const moved = await touchEvent(later, weekly, nowMs + 2 * 3600_000);
  assert.equal(later.writes.length, 1, 'touched over an hour ago: write');
  assert.equal(moved, new Date(nowMs + 2 * 3600_000 + RECURRING_IDLE_DAYS * DAY).toISOString(), 'recurring deadline moves');

  const stale = recordingDb();
  await touchEvent(stale, { ...weekly, expires_at: '2026-06-19T20:42:35.341Z' }, nowMs);
  assert.equal(stale.writes.length, 1, 'a stale expires_at is repaired on the next visit');
});
