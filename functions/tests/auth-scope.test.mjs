// Security and input validation for the event API, run against real SQLite:
// tokens only work for their own event, malformed bodies are 400s (not 500s),
// lock only accepts the event's slots, and event creation is atomic.
import test from 'node:test';
import assert from 'node:assert/strict';

import { onRequest as createEvent } from '../api/events.js';
import { onRequest as joinEvent } from '../api/events/[slug]/participants.js';
import { onRequest as patchParticipant } from '../api/events/[slug]/participants/[participant_id].js';
import { onRequest as putAvailability } from '../api/events/[slug]/participants/[participant_id]/availability.js';
import { onRequest as hideEvent } from '../api/events/[slug]/participants/[participant_id]/hide.js';
import { onRequest as lockRoute } from '../api/events/[slug]/lock.js';
import { onRequest as icsRoute } from '../api/events/[slug]/ics.js';
import { onRequest as eventRoute } from '../api/events/[slug].js';
import { buildICS } from '../api/_utils.js';
import { createJsonRequest, readJson } from './_workerTestUtils.mjs';
import { SqliteD1, hasSqlite } from './_sqliteD1.mjs';

const skip = !hasSqlite() && 'sqlite3 CLI not installed';
const BASE = 'https://whenwemeet.io';
let ipCounter = 0;
const nextIp = () => `198.51.100.${(ipCounter++ % 250) + 1}`;

function newEnv() {
  // No KV binding: rate limits are skipped, so tests can create as many events as they need.
  return { DB: new SqliteD1(), APP_ORIGIN: BASE, TURNSTILE_ENABLED: 'false' };
}

function call(handler, env, path, method, body, { headers = {}, params = {}, raw } = {}) {
  const request = raw !== undefined
    ? new Request(`${BASE}${path}`, { method, headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': nextIp(), ...headers }, body: raw })
    : createJsonRequest(`${BASE}${path}`, method, body, { headers: { 'CF-Connecting-IP': nextIp(), ...headers } });
  return handler({ request, env, params });
}

async function makeEvent(env, extra = {}) {
  const res = await call(createEvent, env, '/api/events', 'POST', {
    title: 'Team sync',
    event_type: 'one_time',
    event_timezone: 'UTC',
    slot_duration_minutes: 30,
    proposed_slots: [{ date: '2027-06-15', time: '09:00' }, { date: '2027-06-15', time: '09:30' }],
    ...extra,
  });
  assert.equal(res.status, 201, JSON.stringify(await readJson(res.clone())));
  const data = await readJson(res);
  const slots = await env.DB.prepare('SELECT slot_start_utc, slot_end_utc FROM event_slots WHERE event_id = ? ORDER BY slot_start_utc').bind(data.id).all();
  return { slug: data.slug, id: data.id, org: data.organizer_token, slots: slots.results };
}

async function join(env, slug, body = { name: 'Ann', timezone: 'UTC' }) {
  const res = await call(joinEvent, env, `/api/events/${slug}/participants`, 'POST', body, { params: { slug } });
  return { res, data: res.status === 201 ? await readJson(res) : await readJson(res) };
}

const orgHeaders = (token) => ({ 'X-Organizer-Token': token });
const partHeaders = (p) => ({ 'X-Participant-Id': p.id, 'X-Edit-Token': p.edit_token });

function vote(env, slug, participant, body, headers = partHeaders(participant)) {
  return call(putAvailability, env, `/api/events/${slug}/participants/${participant.id}/availability`, 'PUT', body, {
    headers, params: { slug, participant_id: participant.id },
  });
}

function patch(env, slug, participantId, body, headers) {
  return call(patchParticipant, env, `/api/events/${slug}/participants/${participantId}`, 'PATCH', body, {
    headers, params: { slug, participant_id: participantId },
  });
}

function lock(env, slug, token, body, method = 'POST') {
  return call(lockRoute, env, `/api/events/${slug}/lock`, method, body, { headers: orgHeaders(token), params: { slug } });
}

const row = (env, sql, ...args) => env.DB.prepare(sql).bind(...args).first();

// ---------------------------------------------------------------------------
// 1. Organizer tokens only reach participants of their own event
// ---------------------------------------------------------------------------

test('an organizer cannot edit a participant of another event', { skip }, async () => {
  const env = newEnv();
  const a = await makeEvent(env);
  const b = await makeEvent(env);
  const { data: victim } = await join(env, a.slug, { name: 'Victim', timezone: 'UTC' });

  const res = await patch(env, b.slug, victim.id, { name: 'Pwned', organizer_note: 'gotcha' }, orgHeaders(b.org));
  assert.equal(res.status, 404);
  const stored = await row(env, 'SELECT name, organizer_note FROM participants WHERE id = ?', victim.id);
  assert.deepEqual(stored, { name: 'Victim', organizer_note: '' });

  // The real organizer still can.
  const ok = await patch(env, a.slug, victim.id, { name: 'Renamed', organizer_note: 'vip' }, orgHeaders(a.org));
  assert.equal(ok.status, 200);
  assert.deepEqual(await row(env, 'SELECT name, organizer_note FROM participants WHERE id = ?', victim.id), { name: 'Renamed', organizer_note: 'vip' });
});

// ---------------------------------------------------------------------------
// 2. Participant tokens only work on the event the participant joined
// ---------------------------------------------------------------------------

test('a participant cannot overwrite their votes through another event', { skip }, async () => {
  const env = newEnv();
  const a = await makeEvent(env);
  const b = await makeEvent(env);
  const { data: p } = await join(env, a.slug);

  const own = await vote(env, a.slug, p, { availability: [{ ...a.slots[0], vote_type: 'available' }] });
  assert.equal(own.status, 200);
  assert.equal((await lock(env, a.slug, a.org, { slot_start_utc_list: [a.slots[0].slot_start_utc] })).status, 200);

  // Event A is locked; going through event B's URL must not bypass that.
  const res = await vote(env, b.slug, p, { availability: [{ ...b.slots[1], vote_type: 'available' }] });
  assert.equal(res.status, 401);
  const votes = await env.DB.prepare('SELECT slot_start_utc FROM availability WHERE participant_id = ?').bind(p.id).all();
  assert.deepEqual(votes.results, [{ slot_start_utc: a.slots[0].slot_start_utc }]);
});

test('a participant cannot rename themselves or hide through another event', { skip }, async () => {
  const env = newEnv();
  const a = await makeEvent(env);
  const b = await makeEvent(env);
  const { data: p } = await join(env, a.slug, { name: 'Ann', timezone: 'UTC' });

  assert.equal((await patch(env, b.slug, p.id, { name: 'Other' }, partHeaders(p))).status, 401);
  assert.equal((await row(env, 'SELECT name FROM participants WHERE id = ?', p.id)).name, 'Ann');

  const hide = await call(hideEvent, env, `/api/events/${b.slug}/participants/${p.id}/hide`, 'POST', {}, {
    headers: partHeaders(p), params: { slug: b.slug, participant_id: p.id },
  });
  assert.equal(hide.status, 401);

  // On their own event everything still works.
  assert.equal((await patch(env, a.slug, p.id, { name: 'Ann B' }, partHeaders(p))).status, 200);
});

test('GET only recognizes a participant on their own event', { skip }, async () => {
  const env = newEnv();
  const a = await makeEvent(env);
  const b = await makeEvent(env);
  const { data: p } = await join(env, a.slug);

  const get = (slug) => call(eventRoute, env, `/api/events/${slug}`, 'GET', null, { headers: partHeaders(p), params: { slug } });
  assert.equal((await readJson(await get(a.slug))).current_participant_id, p.id);
  assert.equal((await readJson(await get(b.slug))).current_participant_id ?? null, null);
});

// ---------------------------------------------------------------------------
// 3. Malformed but valid JSON is a 400, not a 500
// ---------------------------------------------------------------------------

test('malformed join bodies are rejected with 400', { skip }, async () => {
  const env = newEnv();
  const a = await makeEvent(env);
  const cases = [
    [{ name: 123, timezone: 'UTC' }, /Name must be text/],
    [{ name: 'Ann', contact_value: { x: 1 } }, /Contact must be text/],
    [{ name: 'Ann', organizer_note: ['x'] }, /Note must be text/],
  ];
  for (const [body, message] of cases) {
    const { res, data } = await join(env, a.slug, body);
    assert.equal(res.status, 400, JSON.stringify(body));
    assert.match(data.error, message);
  }
  for (const raw of ['null', '[]', '"text"', '42']) {
    const res = await call(joinEvent, env, `/api/events/${a.slug}/participants`, 'POST', null, { raw, params: { slug: a.slug } });
    assert.equal(res.status, 400, raw);
  }
  assert.equal((await row(env, 'SELECT COUNT(*) AS n FROM participants')).n, 0);
});

test('malformed availability bodies are rejected with 400', { skip }, async () => {
  const env = newEnv();
  const a = await makeEvent(env);
  const { data: p } = await join(env, a.slug);
  const path = `/api/events/${a.slug}/participants/${p.id}/availability`;
  for (const raw of ['null', '[]', '{"availability":[null]}', '{"availability":[1]}', '{"availability":"x"}']) {
    const res = await call(putAvailability, env, path, 'PUT', null, { raw, headers: partHeaders(p), params: { slug: a.slug, participant_id: p.id } });
    assert.equal(res.status, 400, raw);
  }
});

test('malformed participant updates are rejected with 400', { skip }, async () => {
  const env = newEnv();
  const a = await makeEvent(env);
  const { data: p } = await join(env, a.slug);
  const cases = [
    { name: 123 },
    { name: '' },
    { name: 'x'.repeat(101) },
    { organizer_note: { a: 1 } },
    { organizer_note: 'n'.repeat(501) },
  ];
  for (const body of cases) {
    const res = await patch(env, a.slug, p.id, body, orgHeaders(a.org));
    assert.equal(res.status, 400, JSON.stringify(body));
  }
  const res = await call(patchParticipant, env, `/api/events/${a.slug}/participants/${p.id}`, 'PATCH', null, {
    raw: 'null', headers: orgHeaders(a.org), params: { slug: a.slug, participant_id: p.id },
  });
  assert.equal(res.status, 400);
});

test('create rejects non-text or over-long contact and comment labels', { skip }, async () => {
  const env = newEnv();
  for (const extra of [{ contact_label: { a: 1 } }, { comment_label: 5 }, { contact_label: 'x'.repeat(101) }, { custom_slug: 12345 }]) {
    const res = await call(createEvent, env, '/api/events', 'POST', {
      event_timezone: 'UTC', proposed_slots: [{ date: '2027-06-15', time: '09:00' }], ...extra,
    });
    assert.equal(res.status, 400, JSON.stringify(extra));
  }
  const ok = await makeEvent(env, { require_contact: true, contact_label: '  Phone  ' });
  assert.equal((await row(env, 'SELECT contact_label FROM events WHERE id = ?', ok.id)).contact_label, 'Phone');
});

// ---------------------------------------------------------------------------
// 4. Lock only accepts this event's slots, once each; the .ics is valid
// ---------------------------------------------------------------------------

test('lock rejects unknown and duplicate slots', { skip }, async () => {
  const env = newEnv();
  const a = await makeEvent(env);
  const [s0, s1] = a.slots;
  const bad = [
    { slot_start_utc_list: ['not-a-date'] },
    { slot_start_utc_list: ['2030-01-01T00:00:00.000Z'] },
    { slot_start_utc_list: [s0.slot_start_utc, s0.slot_start_utc] },
    { slots: [{ slot_start_utc: 'garbage', slot_end_utc: 'garbage' }] },
    { slots: [{ slot_start_utc: s0.slot_start_utc, slot_end_utc: s1.slot_end_utc }] },
    { slots: [null] },
    { slots: [s0, s0] },
    {},
  ];
  for (const body of bad) {
    const res = await lock(env, a.slug, a.org, body);
    assert.equal(res.status, 400, JSON.stringify(body));
  }
  assert.equal((await row(env, 'SELECT is_locked FROM events WHERE id = ?', a.id)).is_locked, 0);

  assert.equal((await lock(env, a.slug, a.org, { slot_start_utc_list: [s0.slot_start_utc] })).status, 200);
  // Changing the locked time is validated the same way, and a bad change keeps the old time.
  assert.equal((await lock(env, a.slug, a.org, { slot_start_utc_list: ['2030-01-01T00:00:00.000Z'] }, 'PUT')).status, 400);
  assert.equal((await lock(env, a.slug, a.org, { slots: [s1, s1] }, 'PUT')).status, 400);
  const locked = await env.DB.prepare('SELECT slot_start_utc FROM event_locked_slots WHERE event_id = ?').bind(a.id).all();
  assert.deepEqual(locked.results, [{ slot_start_utc: s0.slot_start_utc }]);

  assert.equal((await lock(env, a.slug, a.org, { slots: [s1] }, 'PUT')).status, 200);
});

test('the .ics download has DTSTAMP, CRLF endings and folded lines', { skip }, async () => {
  const env = newEnv();
  const a = await makeEvent(env, { title: `Quarterly planning ${'é'.repeat(80)}; with, commas` });
  assert.equal((await lock(env, a.slug, a.org, { slot_start_utc_list: a.slots.map((s) => s.slot_start_utc) })).status, 200);

  const res = await call(icsRoute, env, `/api/events/${a.slug}/ics`, 'GET', null, { params: { slug: a.slug } });
  assert.equal(res.status, 200);
  const ics = await res.text();
  assert.match(ics, /\r\nDTSTAMP:\d{8}T\d{6}Z\r\n/);
  assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, 2);
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
  for (const line of ics.split('\r\n')) {
    assert.ok(new TextEncoder().encode(line).length <= 75, `line too long: ${line}`);
  }
  const unfolded = ics.replace(/\r\n /g, '');
  assert.match(unfolded, /SUMMARY:Quarterly planning é+\\; with\\, commas\r\n/);
});

test('buildICS escapes newlines and skips unparsable stored slots', () => {
  const ics = buildICS('Line one\nLine two', 'x', [
    { slot_start_utc: 'garbage', slot_end_utc: 'garbage' },
    { slot_start_utc: '2027-06-15T09:00:00.000Z', slot_end_utc: '2027-06-15T09:30:00.000Z' },
  ], new Date('2027-01-01T00:00:00.000Z'));
  assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, 1);
  assert.match(ics, /SUMMARY:Line one\\nLine two\r\n/);
  assert.match(ics, /DTSTAMP:20270101T000000Z/);
  assert.doesNotMatch(ics, /Invalid Date|NaN/);
});

// ---------------------------------------------------------------------------
// 5. Event creation is atomic; slug races are 409; the participant cap holds
// ---------------------------------------------------------------------------

test('a custom slug taken in a race is a 409 and leaves nothing behind', { skip }, async () => {
  const env = newEnv();
  const first = await makeEvent(env, { custom_slug: 'team-sync' });
  // Make the up-front "is it taken?" check miss, as if another create won the race after it.
  const realPrepare = env.DB.prepare.bind(env.DB);
  env.DB.prepare = (sql) => (sql === 'SELECT id FROM events WHERE slug = ?' ? realPrepare('SELECT NULL AS id WHERE 0 AND ? IS NOT NULL') : realPrepare(sql));

  const res = await call(createEvent, env, '/api/events', 'POST', {
    event_timezone: 'UTC', custom_slug: 'team-sync', proposed_slots: [{ date: '2027-06-15', time: '10:00' }],
  });
  assert.equal(res.status, 409);
  assert.equal((await readJson(res)).error, 'Slug already taken');
  env.DB.prepare = realPrepare;
  assert.equal((await row(env, 'SELECT COUNT(*) AS n FROM events')).n, 1);
  assert.equal((await row(env, 'SELECT COUNT(*) AS n FROM event_slots WHERE event_id <> ?', first.id)).n, 0);
});

test('a failed slot insert does not leave an event without slots', { skip }, async () => {
  const env = newEnv();
  const realPrepare = env.DB.prepare.bind(env.DB);
  env.DB.prepare = (sql) => realPrepare(sql.includes('INSERT INTO event_slots') ? sql.replace('INSERT INTO event_slots', 'INSERT INTO missing_table') : sql);
  await assert.rejects(call(createEvent, env, '/api/events', 'POST', {
    event_timezone: 'UTC', proposed_slots: [{ date: '2027-06-15', time: '10:00' }],
  }));
  env.DB.prepare = realPrepare;
  assert.equal((await row(env, 'SELECT COUNT(*) AS n FROM events')).n, 0);
});

test('the participant cap is enforced by the insert itself', { skip }, async () => {
  const env = newEnv();
  const a = await makeEvent(env);
  const values = Array.from({ length: 99 }, (_, i) => `('seed-${i}', '${a.id}', 'P${i}', 'UTC', 'h', '2026-01-01T00:00:00.000Z')`).join(',');
  env.DB.exec(`INSERT INTO participants (id, event_id, name, timezone, edit_token_hash, created_at) VALUES ${values};`);

  assert.equal((await join(env, a.slug, { name: 'Last', timezone: 'UTC' })).res.status, 201);
  const { res, data } = await join(env, a.slug, { name: 'One too many', timezone: 'UTC' });
  assert.equal(res.status, 400);
  assert.equal(data.error, 'Maximum participants reached');
  assert.equal((await row(env, 'SELECT COUNT(*) AS n FROM participants WHERE event_id = ?', a.id)).n, 100);
});

test('buildICS escapes backslashes before separators (RFC 5545)', () => {
  const ics = buildICS('a\\;b', 'x', [
    { slot_start_utc: '2027-06-15T09:00:00.000Z', slot_end_utc: '2027-06-15T09:30:00.000Z' },
  ], new Date('2027-01-01T00:00:00.000Z'));
  assert.match(ics, /SUMMARY:a\\\\\\;b\r\n/);
});

test('buildICS repeats a weekly poll every week at the same local time', () => {
  const ics = buildICS('Club night', 'x', [
    { slot_start_utc: '2027-01-12T00:00:00.000Z', slot_end_utc: '2027-01-12T01:00:00.000Z' },
  ], new Date('2027-01-01T00:00:00.000Z'), { weeklyIn: 'America/Toronto' });
  assert.match(ics, /DTSTART;TZID=America\/Toronto:20270111T190000\r\n/);
  assert.match(ics, /DTEND;TZID=America\/Toronto:20270111T200000\r\n/);
  assert.match(ics, /RRULE:FREQ=WEEKLY\r\n/);
  assert.doesNotMatch(buildICS('One-off', 'x', [
    { slot_start_utc: '2027-01-12T00:00:00.000Z', slot_end_utc: '2027-01-12T01:00:00.000Z' },
  ]), /RRULE/);
});
