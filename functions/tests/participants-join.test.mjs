import test from 'node:test';
import assert from 'node:assert/strict';

import { onRequest as joinHandler } from '../api/events/[slug]/participants.js';
import { createEnv, createJsonRequest, readJson } from './_workerTestUtils.mjs';

function seedEvent(env, overrides = {}) {
  const event = {
    id: 'evt-1',
    slug: 'team-sync',
    title: 'Team sync',
    event_timezone: 'UTC',
    is_locked: 0,
    anonymous_mode: 0,
    require_contact: 0,
    require_comment: 0,
    access_passcode_hash: '',
    ...overrides,
  };
  env.DB.events.push(event);
  return event;
}

function join(env, slug, payload) {
  const request = createJsonRequest(`https://whenwemeet.io/api/events/${slug}/participants`, 'POST', { timezone: 'UTC', ...payload });
  return joinHandler({ request, env, params: { slug } });
}

test('anonymous event accepts a join without a name', async () => {
  const env = createEnv();
  seedEvent(env, { anonymous_mode: 1 });

  const res = await join(env, 'team-sync', { name: '', anonymous: true });
  assert.equal(res.status, 201);
  const body = await readJson(res);
  assert.equal(body.name, 'Anonymous');
  assert.ok(body.id && body.edit_token);
  assert.equal(env.DB.participants.length, 1);
  assert.equal(env.DB.participants[0].name, 'Anonymous');
});

test('anonymous event keeps a name when one is given (organizer joins)', async () => {
  const env = createEnv();
  seedEvent(env, { anonymous_mode: 1 });

  const res = await join(env, 'team-sync', { name: 'Organizer' });
  assert.equal(res.status, 201);
  assert.equal((await readJson(res)).name, 'Organizer');
});

test('named event still requires a name', async () => {
  const env = createEnv();
  seedEvent(env);

  for (const name of ['', '   ', undefined]) {
    const res = await join(env, 'team-sync', { name });
    assert.equal(res.status, 400);
  }
  assert.equal(env.DB.participants.length, 0);
});

test('join stores the contact detail and note for the organizer', async () => {
  const env = createEnv();
  seedEvent(env, { require_contact: 1, require_comment: 1 });

  const res = await join(env, 'team-sync', { name: 'Ann', contact_value: ' @ann ', organizer_note: ' Prefer mornings ' });
  assert.equal(res.status, 201);
  const [stored] = env.DB.participants;
  assert.equal(stored.contact_value, '@ann');
  assert.equal(stored.organizer_note, 'Prefer mornings');
  assert.equal(stored.notification_email, '');
  assert.equal(stored.notify_on_finalize, 0);
  assert.match(stored.created_at, /^\d{4}-\d{2}-\d{2}T/);
});

test('join caps contact and note length', async () => {
  const env = createEnv();
  seedEvent(env);

  await join(env, 'team-sync', { name: 'Bo', contact_value: 'c'.repeat(300), organizer_note: 'n'.repeat(800) });
  const [stored] = env.DB.participants;
  assert.equal(stored.contact_value.length, 200);
  assert.equal(stored.organizer_note.length, 500);
});
