import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import {
  EXPIRED_EVENT_SQL,
  ONE_TIME_GRACE_DAYS,
  RECURRING_IDLE_DAYS,
  isPastRetention,
  retentionDeadline,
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

test('purge SQL deletes exactly the expired events and everything attached to them', { skip: !hasSqlite() && 'sqlite3 CLI not installed' }, () => {
  const schema = readFileSync(fileURLToPath(new URL('../../db/schema_d1.sql', import.meta.url)), 'utf8');
  const day = (offset) => new Date(Date.now() + offset * DAY).toISOString().slice(0, 10);
  const iso = (offset) => new Date(Date.now() + offset * DAY).toISOString();
  const ev = (id, type, end, lastVisit) =>
    `('${id}','${id}','t','UTC','${type}','${end}','${end}','09:00','17:00','h','${iso(-200)}','${iso(-200)}','${lastVisit}')`;
  const seed = `
    PRAGMA foreign_keys = ON;
    INSERT INTO events (id, slug, title, event_timezone, event_type, start_date, end_date, daily_start_time, daily_end_time,
      organizer_token_hash, created_at, expires_at, last_accessed_at) VALUES
      ${ev('old_once', 'one_time', day(-(ONE_TIME_GRACE_DAYS + 2)), iso(0))},
      ${ev('recent_once', 'one_time', day(-(ONE_TIME_GRACE_DAYS - 2)), iso(-100))},
      ${ev('future_once', 'one_time', day(5), iso(-100))},
      ${ev('idle_weekly', 'recurring', '2026-01-11', iso(-(RECURRING_IDLE_DAYS + 1)))},
      ${ev('busy_weekly', 'recurring', '2026-01-11', iso(-3))};
    INSERT INTO participants (id, event_id, name, timezone, edit_token_hash, created_at) VALUES
      ('p_old','old_once','A','UTC','h','${iso(-30)}'),
      ('p_keep','future_once','B','UTC','h','${iso(-1)}');
    INSERT INTO availability (id, participant_id, slot_start_utc, slot_end_utc) VALUES
      ('a_old','p_old','s','e'), ('a_keep','p_keep','s','e');
    INSERT INTO event_slots (id, event_id, slot_start_utc, slot_end_utc, day_key, day_label, day_sort, time_key, time_label, time_sort)
      VALUES ('s_old','old_once','s','e','d','d',0,'t','t',0);
    DELETE FROM events WHERE id IN (SELECT id FROM events WHERE ${EXPIRED_EVENT_SQL});
  `;
  const query = (sql) => JSON.parse(execFileSync('sqlite3', ['-json', ':memory:'], {
    input: `${schema}\n${seed}\n${sql};`,
    encoding: 'utf8',
  }) || '[]');

  assert.deepEqual(query('SELECT id FROM events ORDER BY id').map((r) => r.id), ['busy_weekly', 'future_once', 'recent_once']);
  assert.deepEqual(query('SELECT id FROM participants').map((r) => r.id), ['p_keep'], 'voters of deleted events are gone');
  assert.deepEqual(query('SELECT id FROM availability').map((r) => r.id), ['a_keep'], 'votes of deleted events are gone');
  assert.deepEqual(query('SELECT id FROM event_slots'), [], 'slots of deleted events are gone');
});
