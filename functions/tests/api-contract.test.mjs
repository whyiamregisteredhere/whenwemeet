// Contract test: sends the requests frontend/src/api/client.ts sends (same headers, same bodies)
// to the real handlers on the real schema, and checks status and the response keys the client
// reads (frontend/src/types/api.ts). The mocked Playwright API (frontend/e2e/support/mockApi.ts)
// must return the same shapes.
import test from 'node:test';
import assert from 'node:assert/strict';

import { onRequest as createEvent } from '../api/events.js';
import { onRequest as eventHandler } from '../api/events/[slug].js';
import { onRequest as joinHandler } from '../api/events/[slug]/participants.js';
import { onRequest as participantHandler } from '../api/events/[slug]/participants/[participant_id].js';
import { onRequest as availabilityHandler } from '../api/events/[slug]/participants/[participant_id]/availability.js';
import { onRequest as restoreHandler } from '../api/events/[slug]/restore-organizer.js';
import { onRequest as duplicateHandler } from '../api/events/[slug]/duplicate.js';
import { getOrganizerToken } from '../api/_helpers.js';
import { createEnv, createJsonRequest, readJson } from './_workerTestUtils.mjs';
import { SqliteD1, hasSqlite } from './_sqliteD1.mjs';

const skip = !hasSqlite() && 'sqlite3 CLI not installed';
const ORIGIN = 'https://whenwemeet.io';

// EventRecord in frontend/src/types/api.ts
const EVENT_RECORD_KEYS = [
  'id', 'slug', 'title', 'event_type', 'event_timezone', 'slot_duration_minutes', 'allow_if_needed',
  'anonymous_mode', 'start_date', 'end_date', 'daily_start_time', 'daily_end_time', 'is_locked',
  'locked_slot_start_utc', 'locked_slot_end_utc', 'locked_slot_start_utc_list', 'created_at', 'expires_at',
];
// CreateEventResponse.event
const CREATED_EVENT_KEYS = ['id', 'slug', 'title', 'event_type', 'event_timezone', 'created_at'];

function assertKeys(object, keys, label) {
  assert.ok(object && typeof object === 'object', `${label}: expected an object, got ${JSON.stringify(object)}`);
  const missing = keys.filter((key) => !(key in object));
  assert.deepEqual(missing, [], `${label}: missing keys`);
}

let ipCounter = 0;
const nextIp = () => `198.51.100.${(ipCounter += 1)}`;

function call(handler, env, method, path, { body, headers = {}, params = {} } = {}) {
  const request = createJsonRequest(`${ORIGIN}${path}`, method, body, {
    headers: { 'CF-Connecting-IP': nextIp(), ...headers },
  });
  return handler({ request, env, params, waitUntil: () => {} });
}

async function setup({ anonymous = false } = {}) {
  const env = createEnv({ DB: new SqliteD1() });
  const created = await call(createEvent, env, 'POST', '/api/events', {
    body: {
      title: 'Team sync',
      event_type: 'one_time',
      event_timezone: 'UTC',
      slot_duration_minutes: 30,
      anonymous_mode: anonymous,
      proposed_slots: [{ date: '2027-06-15', time: '09:00' }, { date: '2027-06-15', time: '09:30' }],
    },
  });
  assert.equal(created.status, 201);
  const event = await readJson(created);
  const slug = event.slug;
  const org = { 'X-Organizer-Token': event.organizer_token };

  const joined = await call(joinHandler, env, 'POST', `/api/events/${slug}/participants`, {
    params: { slug },
    body: { name: 'Alice', timezone: 'UTC' },
  });
  assert.equal(joined.status, 201);
  const alice = await readJson(joined);
  const aliceHeaders = { 'X-Participant-Id': alice.id, 'X-Edit-Token': alice.edit_token };
  return { env, slug, event, org, alice, aliceHeaders };
}

test('POST /api/events and POST participants return what the client reads', { skip }, async () => {
  const { event, alice } = await setup();
  assertKeys(event, ['id', 'slug', 'organizer_token', 'url', 'event'], 'create');
  assertKeys(event.event, CREATED_EVENT_KEYS, 'create.event');
  assertKeys(alice, ['id', 'name', 'timezone', 'edit_token'], 'join');
});

test('GET event: flat view; slot_votes names per slot for the organizer only', { skip }, async () => {
  const { env, slug, org, alice, aliceHeaders } = await setup();
  const params = { slug, participant_id: alice.id };
  const voted = await call(availabilityHandler, env, 'PUT', `/api/events/${slug}/participants/${alice.id}/availability`, {
    params,
    headers: aliceHeaders,
    body: { timezone: 'UTC', slot_start_utc: ['2027-06-15T09:00:00Z'], if_needed_slot_start_utc: [], cannot_make_slot_start_utc: [] },
  });
  assert.equal(voted.status, 200, await voted.clone().text());

  const asOrganizer = await readJson(await call(eventHandler, env, 'GET', `/api/events/${slug}`, { params: { slug }, headers: org }));
  // normalizeEventView (frontend/src/pages/eventPageUtils.ts) reads these flat keys.
  assertKeys(asOrganizer, [...EVENT_RECORD_KEYS, 'is_organizer', 'slots', 'participants', 'heatmap', 'my_availability', 'slot_votes'], 'GET organizer');
  assert.equal(asOrganizer.is_organizer, true);
  const [slotStart] = Object.keys(asOrganizer.slot_votes);
  assert.equal(Object.keys(asOrganizer.slot_votes).length, 1);
  assert.equal(new Date(slotStart).toISOString(), '2027-06-15T09:00:00.000Z');
  assert.deepEqual(asOrganizer.slot_votes[slotStart], [{ participant_id: alice.id, name: 'Alice', anonymous: false }]);

  const asVoter = await readJson(await call(eventHandler, env, 'GET', `/api/events/${slug}`, { params: { slug }, headers: aliceHeaders }));
  assert.equal(asVoter.is_organizer, false);
  assert.equal(asVoter.current_participant_id, alice.id);
  assert.equal('slot_votes' in asVoter, false);
});

test('PATCH event (rename) returns { event } with the full record', { skip }, async () => {
  const { env, slug, org } = await setup();
  const res = await call(eventHandler, env, 'PATCH', `/api/events/${slug}`, {
    params: { slug },
    headers: org,
    body: { title: 'Renamed sync' },
  });
  assert.equal(res.status, 200);
  const body = await readJson(res);
  assertKeys(body, ['event'], 'PATCH event');
  assertKeys(body.event, EVENT_RECORD_KEYS, 'PATCH event.event');
  assert.equal(body.event.title, 'Renamed sync');
  assert.equal(body.event.slug, slug);

  const denied = await call(eventHandler, env, 'PATCH', `/api/events/${slug}`, { params: { slug }, body: { title: 'x' } });
  assert.equal(denied.status, 401);
});

test('PATCH participant (rename) with the edit headers returns { participant }', { skip }, async () => {
  const { env, slug, alice, aliceHeaders } = await setup();
  const params = { slug, participant_id: alice.id };
  const res = await call(participantHandler, env, 'PATCH', `/api/events/${slug}/participants/${alice.id}`, {
    params,
    headers: aliceHeaders,
    body: { name: 'Alicia' },
  });
  assert.equal(res.status, 200);
  const body = await readJson(res);
  assertKeys(body.participant, ['id', 'event_id', 'name', 'timezone', 'created_at'], 'PATCH participant');
  assert.equal(body.participant.id, alice.id);
  assert.equal(body.participant.name, 'Alicia');
  assert.equal('organizer_note' in body.participant, false);

  const withoutHeaders = await call(participantHandler, env, 'PATCH', `/api/events/${slug}/participants/${alice.id}`, {
    params,
    body: { name: 'Mallory', edit_token: alice.edit_token },
  });
  assert.equal(withoutHeaders.status, 401, 'the body token is not read; the client must send headers');
});

test('restore-organizer accepts the link token in the body on a device without cookies', { skip }, async () => {
  const { env, slug, event } = await setup();
  const res = await call(restoreHandler, env, 'POST', `/api/events/${slug}/restore-organizer`, {
    params: { slug },
    body: { token: event.organizer_token },
  });
  assert.equal(res.status, 200);
  assert.deepEqual(await readJson(res), { status: 'restored', slug });
  assert.match(res.headers.get('Set-Cookie') || '', new RegExp(`^whenwemeet_org_${slug}=`));

  // Cookies from before the rename keep working.
  const legacyCookie = `when2plan_org_${slug}=${btoa(event.organizer_token)}`;
  assert.equal(getOrganizerToken(new Request('https://x.test/', { headers: { Cookie: legacyCookie } }), slug), event.organizer_token);

  const wrong = await call(restoreHandler, env, 'POST', `/api/events/${slug}/restore-organizer`, {
    params: { slug },
    body: { token: 'not-the-token' },
  });
  assert.equal(wrong.status, 401);
  assert.equal(wrong.headers.get('Set-Cookie'), null);

  const empty = await call(restoreHandler, env, 'POST', `/api/events/${slug}/restore-organizer`, { params: { slug }, body: {} });
  assert.equal(empty.status, 400);
});

test('duplicate takes the header token, returns the create shape, and is create-rate-limited', { skip }, async () => {
  const { env, slug, org } = await setup();
  const res = await call(duplicateHandler, env, 'POST', `/api/events/${slug}/duplicate`, { params: { slug }, headers: org, body: {} });
  assert.equal(res.status, 201);
  const copy = await readJson(res);
  assertKeys(copy, ['id', 'slug', 'organizer_token', 'url', 'source_slug', 'event'], 'duplicate');
  assertKeys(copy.event, CREATED_EVENT_KEYS, 'duplicate.event');
  assert.equal(copy.source_slug, slug);
  assert.equal(copy.event.title, 'Team sync (copy)');
  assert.notEqual(copy.slug, slug);

  const copyView = await readJson(await call(eventHandler, env, 'GET', `/api/events/${copy.slug}`, {
    params: { slug: copy.slug },
    headers: { 'X-Organizer-Token': copy.organizer_token },
  }));
  assert.equal(copyView.is_organizer, true);
  assert.equal(copyView.slots.length, 2);

  // Same per-IP limits as POST /api/events (2 per 30 s). The limiter uses fixed windows,
  // so pin the clock: three calls straddling a window boundary would otherwise all pass.
  const ip = { 'CF-Connecting-IP': '192.0.2.200' };
  const statuses = [];
  const realNow = Date.now;
  Date.now = () => 1_800_000_000_000;
  try {
    for (let i = 0; i < 3; i += 1) {
      const r = await call(duplicateHandler, env, 'POST', `/api/events/${slug}/duplicate`, { params: { slug }, headers: { ...org, ...ip }, body: {} });
      statuses.push(r.status);
    }
  } finally {
    Date.now = realNow;
  }
  assert.deepEqual(statuses, [201, 201, 429]);
});

test('Turnstile token is read from the X-Turnstile-Token header', { skip }, async (t) => {
  const env = createEnv({
    DB: new SqliteD1(),
    TURNSTILE_ENABLED: 'true',
    TURNSTILE_REQUIRE_ON_CREATE: 'true',
    TURNSTILE_SECRET: 'secret',
  });
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (_url, init) => {
    const { response } = JSON.parse(init.body);
    return new Response(JSON.stringify({ success: response === 'good-token' }));
  };
  t.after(() => { globalThis.fetch = realFetch; });

  const event = {
    title: 'Turnstile', event_type: 'one_time', event_timezone: 'UTC', slot_duration_minutes: 30,
    proposed_slots: [{ date: '2027-06-15', time: '09:00' }],
  };
  const withHeader = await call(createEvent, env, 'POST', '/api/events', {
    headers: { 'X-Turnstile-Token': 'good-token' },
    body: event,
  });
  assert.equal(withHeader.status, 201);

  const bodyOnly = await call(createEvent, env, 'POST', '/api/events', {
    body: { ...event, turnstile_token: 'good-token' },
  });
  assert.equal(bodyOnly.status, 403);
});

test('GET event stays within the D1 Free plan limit of 50 queries with 100 voters', { skip }, async () => {
  const { env, slug } = await setup();
  const ids = [];
  for (let i = 0; i < 99; i += 1) {
    const res = await call(joinHandler, env, 'POST', `/api/events/${slug}/participants`, { params: { slug }, body: { name: `Voter ${i}` } });
    assert.equal(res.status, 201);
    ids.push((await readJson(res)).id);
  }
  const event = await env.DB.prepare('SELECT id FROM events WHERE slug = ?').bind(slug).first();
  const slots = (await env.DB.prepare('SELECT slot_start_utc, slot_end_utc FROM event_slots WHERE event_id = ?').bind(event.id).all()).results;
  for (const id of ids.slice(0, 10)) {
    await env.DB.prepare('INSERT INTO availability (id, participant_id, slot_start_utc, slot_end_utc, vote_type) VALUES (?, ?, ?, ?, ?)')
      .bind(crypto.randomUUID(), id, slots[0].slot_start_utc, slots[0].slot_end_utc, 'available').run();
  }

  let queries = 0;
  const prepare = env.DB.prepare.bind(env.DB);
  env.DB.prepare = (sql) => { queries += 1; return prepare(sql); };
  const res = await call(eventHandler, env, 'GET', `/api/events/${slug}`, { params: { slug } });
  env.DB.prepare = prepare;

  assert.equal(res.status, 200);
  const body = await readJson(res);
  assert.equal(body.participants.length, 100);
  assert.equal(body.heatmap.find((h) => h.slot_start_utc === slots[0].slot_start_utc).count, 10);
  assert.equal(body.participants.find((p) => p.id === ids[0]).availability.length, 1);
  assert.ok(queries < 20, `GET used ${queries} queries`);
});

test('security: API answers are not cacheable, cookie lookups treat the slug literally, vote end times come from the slot', { skip }, async () => {
  const { env, slug, event, alice, aliceHeaders } = await setup();

  const res = await call(eventHandler, env, 'GET', `/api/events/${slug}`, { params: { slug } });
  assert.equal(res.headers.get('Cache-Control'), 'no-store');
  assert.equal(res.headers.get('X-Content-Type-Options'), 'nosniff');

  // A slug with regex characters must not pick up another event's organizer cookie.
  const cookie = `when2plan_org_${slug}=${btoa(event.organizer_token)}`;
  const req = (s) => new Request('https://x.test/', { headers: { Cookie: cookie } });
  assert.equal(getOrganizerToken(req(), slug), event.organizer_token);
  assert.equal(getOrganizerToken(req(), '.*'), null);

  const put = await call(availabilityHandler, env, 'PUT', `/api/events/${slug}/participants/${alice.id}/availability`, {
    params: { slug, participant_id: alice.id },
    headers: aliceHeaders,
    body: { availability: [{ slot_start_utc: '2027-06-15T09:00:00.000Z', slot_end_utc: '2099-01-01T00:00:00.000Z', vote_type: 'available' }] },
  });
  assert.equal(put.status, 200);
  const row = await env.DB.prepare('SELECT slot_end_utc FROM availability WHERE participant_id = ?').bind(alice.id).first();
  assert.equal(new Date(row.slot_end_utc).toISOString(), '2027-06-15T09:30:00.000Z');
});

test('POST /api/events keeps only times that have not ended and rejects an all-past poll', { skip }, async () => {
  const env = createEnv({ DB: new SqliteD1() });
  const today = new Date().toISOString().slice(0, 10);
  const nowMinutes = new Date().getUTCHours() * 60 + new Date().getUTCMinutes();
  const time = (minutes) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
  const create = (proposed) => call(createEvent, env, 'POST', '/api/events', {
    body: { title: 'Late', event_type: 'one_time', event_timezone: 'UTC', slot_duration_minutes: 30, proposed_slots: proposed },
  });

  if (nowMinutes >= 60) {
    // A slot that ended earlier today, alone: nothing left to vote on.
    const past = await create([{ date: today, time: time(nowMinutes - 60 - (nowMinutes % 30)) }]);
    assert.equal(past.status, 400);
    assert.match((await readJson(past)).error, /in the past/);

    // The same slot next to a future date: only the future one is stored.
    const mixed = await create([{ date: today, time: time(nowMinutes - 60 - (nowMinutes % 30)) }, { date: '2027-06-15', time: '09:00' }]);
    assert.equal(mixed.status, 201);
    const { slug } = await readJson(mixed);
    const view = await readJson(await call(eventHandler, env, 'GET', `/api/events/${slug}`, { params: { slug } }));
    assert.deepEqual(view.slots.map((s) => s.slot_start_utc), ['2027-06-15T09:00:00.000Z']);
  }
});
