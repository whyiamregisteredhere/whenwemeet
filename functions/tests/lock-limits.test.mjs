import test from 'node:test';
import assert from 'node:assert/strict';

import { onRequest as createEvent } from '../api/events.js';
import { onRequest as lockHandler, MAX_LOCKED_SLOTS } from '../api/events/[slug]/lock.js';
import { createEnv, createJsonRequest, readJson } from './_workerTestUtils.mjs';
import { SqliteD1, hasSqlite } from './_sqliteD1.mjs';

const skip = !hasSqlite() && 'sqlite3 CLI not installed';

async function lockedEvent() {
  const env = createEnv({ DB: new SqliteD1() });
  const created = await readJson(await createEvent({
    request: createJsonRequest('https://whenwemeet.io/api/events', 'POST', {
      title: 'Lots', event_type: 'one_time', event_timezone: 'UTC', slot_duration_minutes: 30,
      any_time: true, one_time_dates: ['2027-06-15'], daily_start_time: '00:00', daily_end_time: '24:00',
    }, { headers: { 'CF-Connecting-IP': '198.51.100.70' } }),
    env, params: {}, waitUntil: () => {},
  }));
  const lock = (method, starts) => lockHandler({
    request: createJsonRequest(`https://whenwemeet.io/api/events/${created.slug}/lock`, method, { slot_start_utc_list: starts }, {
      headers: { 'X-Organizer-Token': created.organizer_token },
    }),
    env, params: { slug: created.slug }, waitUntil: () => {},
  });
  const writes = async () => (await env.DB.prepare('SELECT COUNT(*) AS n FROM event_locked_slots').first()).n;
  return { lock, writes, env };
}

test('locking more times than a final answer needs is refused', { skip }, async () => {
  const { lock } = await lockedEvent();
  const starts = Array.from({ length: MAX_LOCKED_SLOTS + 1 }, (_, i) => new Date(Date.UTC(2027, 5, 15, 0, 30 * i)).toISOString());
  const response = await lock('POST', starts);
  assert.equal(response.status, 400);
  assert.match((await readJson(response)).error, /at most/);
});

test('re-sending the same locked times does not rewrite them', { skip }, async () => {
  const { lock, env } = await lockedEvent();
  const starts = ['2027-06-15T09:00:00.000Z', '2027-06-15T09:30:00.000Z'];
  assert.equal((await lock('POST', starts)).status, 200);
  const before = await env.DB.prepare('SELECT rowid FROM event_locked_slots ORDER BY rowid').all();
  assert.equal((await lock('PUT', starts)).status, 200);
  assert.equal((await lock('POST', starts)).status, 200);
  const after = await env.DB.prepare('SELECT rowid FROM event_locked_slots ORDER BY rowid').all();
  assert.deepEqual(after.results, before.results, 'same rows: nothing was deleted and reinserted');
});
