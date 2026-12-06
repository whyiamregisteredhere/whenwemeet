import test from 'node:test';
import assert from 'node:assert/strict';

import { checkRateLimit } from '../api/_helpers.js';
import { onRequest as createEventHandler } from '../api/events.js';
import { onRequest as createParticipantHandler } from '../api/events/[slug]/participants.js';
import { onRequest as replaceAvailabilityHandler } from '../api/events/[slug]/participants/[participant_id]/availability.js';
import {
  createEnv,
  createEventThroughHandler,
  createParticipantThroughHandler,
  replaceAvailabilityPayloadThroughHandler,
  replaceAvailabilityThroughHandler,
  readJson,
} from './_workerTestUtils.mjs';

function withFakeNow(nowMs, fn) {
  const originalNow = Date.now;
  Date.now = () => nowMs;
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      Date.now = originalNow;
    });
}

test('rate helper clamps TTLs to Cloudflare KV minimums', async () => {
  const env = createEnv();

  await withFakeNow(0, async () => {
    const allowed = await checkRateLimit(env, 'create:203.0.113.1', 2, 30_000);
    assert.equal(allowed, true);
  });

  assert.equal(env.RATE_LIMIT_KV.putCalls.length, 1);
  assert.equal(env.RATE_LIMIT_KV.putCalls[0].options.expirationTtl, 60);
});

test('create handler returns 429 on the third request in the 30 second window', async () => {
  const env = createEnv();

  await withFakeNow(0, async () => {
    const first = await createEventThroughHandler(createEventHandler, env, { ip: '198.51.100.10', title: 'Event A' });
    const second = await createEventThroughHandler(createEventHandler, env, { ip: '198.51.100.10', title: 'Event B' });
    const third = await createEventThroughHandler(createEventHandler, env, { ip: '198.51.100.10', title: 'Event C' });

    assert.equal(first.status, 201);
    assert.equal(second.status, 201);
    assert.equal(third.status, 429);
    assert.deepEqual(await readJson(third), { error: 'Rate limit exceeded' });
  });
});

test('join handler returns 429 on the sixth request in the 30 second window', async () => {
  const env = createEnv();

  let slug;
  await withFakeNow(0, async () => {
    const createResponse = await createEventThroughHandler(createEventHandler, env, {
      ip: '198.51.100.20',
      title: 'Join limit event',
    });
    slug = (await readJson(createResponse)).slug;
  });

  await withFakeNow(0, async () => {
    for (let index = 0; index < 5; index += 1) {
      const response = await createParticipantThroughHandler(createParticipantHandler, env, slug, {
        ip: '198.51.100.21',
        name: `Guest ${index + 1}`,
      });
      assert.equal(response.status, 201);
    }

    const blocked = await createParticipantThroughHandler(createParticipantHandler, env, slug, {
      ip: '198.51.100.21',
      name: 'Guest 6',
    });
    assert.equal(blocked.status, 429);
    assert.deepEqual(await readJson(blocked), { error: 'Rate limit exceeded' });
  });
});

test('join handler lets organizer auth bypass participant passcode requirements', async () => {
  const env = createEnv();

  let slug;
  let organizerToken;
  await withFakeNow(0, async () => {
    const createResponse = await createEventThroughHandler(createEventHandler, env, {
      ip: '198.51.100.26',
      title: 'Organizer bypass event',
    });
    const created = await readJson(createResponse);
    slug = created.slug;
    organizerToken = created.organizer_token;
    const event = env.DB.events.find((entry) => entry.slug === slug);
    event.access_passcode_hash = 'hash:team-secret';
  });

  await withFakeNow(0, async () => {
    const response = await createParticipantThroughHandler(createParticipantHandler, env, slug, {
      ip: '198.51.100.27',
      name: 'Organizer',
      organizerToken,
    });
    assert.equal(response.status, 201);
    const body = await readJson(response);
    assert.equal(body.name, 'Organizer');
    assert.ok(body.edit_token);
  });
});

test('availability handler returns 429 on the sixteenth request for one participant in one minute', async () => {
  const env = createEnv();

  let slug;
  let participantId;
  let editToken;

  await withFakeNow(0, async () => {
    const createResponse = await createEventThroughHandler(createEventHandler, env, {
      ip: '198.51.100.30',
      title: 'Availability limit event',
    });
    slug = (await readJson(createResponse)).slug;

    const participantResponse = await createParticipantThroughHandler(createParticipantHandler, env, slug, {
      ip: '198.51.100.31',
      name: 'Voter 1',
    });
    const participantBody = await readJson(participantResponse);
    participantId = participantBody.id;
    editToken = participantBody.edit_token;
  });

  await withFakeNow(0, async () => {
    for (let index = 0; index < 15; index += 1) {
      const response = await replaceAvailabilityThroughHandler(
        replaceAvailabilityHandler,
        env,
        slug,
        participantId,
        editToken,
        [{
          slot_start_utc: `2027-06-15T${String(index).padStart(2, '0')}:00:00Z`,
          slot_end_utc: `2027-06-15T${String(index).padStart(2, '0')}:30:00Z`,
          vote_type: index % 2 === 0 ? 'available' : 'if_needed',
        }],
        { ip: '198.51.100.32' },
      );
      assert.equal(response.status, 200);
    }

    const blocked = await replaceAvailabilityThroughHandler(
      replaceAvailabilityHandler,
      env,
      slug,
      participantId,
      editToken,
      [{
        slot_start_utc: '2027-06-15T09:00:00Z',
        slot_end_utc: '2027-06-15T09:30:00Z',
        vote_type: 'available',
      }],
      { ip: '198.51.100.32' },
    );
    assert.equal(blocked.status, 429);
    assert.deepEqual(await readJson(blocked), { error: 'Rate limit exceeded' });
  });
});

test('availability dedupe returns deduped=true without duplicating state', async () => {
  const env = createEnv();

  let slug;
  let participantId;
  let editToken;

  await withFakeNow(0, async () => {
    const createResponse = await createEventThroughHandler(createEventHandler, env, {
      ip: '198.51.100.40',
      title: 'Dedupe event',
      narrow: true,
    });
    slug = (await readJson(createResponse)).slug;

    const participantResponse = await createParticipantThroughHandler(createParticipantHandler, env, slug, {
      ip: '198.51.100.41',
      name: 'Deduper',
    });
    const participantBody = await readJson(participantResponse);
    participantId = participantBody.id;
    editToken = participantBody.edit_token;
  });

  const payload = [{
    slot_start_utc: '2027-06-15T09:00:00Z',
    slot_end_utc: '2027-06-15T09:30:00Z',
    vote_type: 'available',
  }];

  await withFakeNow(0, async () => {
    const first = await replaceAvailabilityThroughHandler(replaceAvailabilityHandler, env, slug, participantId, editToken, payload, { ip: '198.51.100.42' });
    const second = await replaceAvailabilityThroughHandler(replaceAvailabilityHandler, env, slug, participantId, editToken, payload, { ip: '198.51.100.42' });

    assert.equal(first.status, 200);
    assert.equal(second.status, 200);
    assert.equal(env.DB.availability.length, 1);
    assert.deepEqual(await readJson(second), {
      ok: true,
      count: 1,
      updated_slots: 1,
      deduped: true,
      my_availability: ['2027-06-15T09:00:00.000Z'],
      my_if_needed_availability: [],
      my_cannot_make_availability: [],
      heatmap: [
        {
          slot_start_utc: '2027-06-15T09:00:00.000Z',
          slot_end_utc: '2027-06-15T09:30:00.000Z',
          count: 1,
          available_count: 1,
          if_needed_count: 0,
          cannot_make_count: 0,
        },
        {
          slot_start_utc: '2027-06-15T09:30:00.000Z',
          slot_end_utc: '2027-06-15T10:00:00.000Z',
          count: 0,
          available_count: 0,
          if_needed_count: 0,
          cannot_make_count: 0,
        },
      ],
    });
  });
});

test('availability handler accepts legacy slot-list payloads from the app client', async () => {
  const env = createEnv();

  let slug;
  let participantId;
  let editToken;

  await withFakeNow(0, async () => {
    const createResponse = await createEventThroughHandler(createEventHandler, env, {
      ip: '198.51.100.46',
      title: 'Legacy availability payload event',
    });
    slug = (await readJson(createResponse)).slug;

    const participantResponse = await createParticipantThroughHandler(createParticipantHandler, env, slug, {
      ip: '198.51.100.47',
      name: 'Legacy payload voter',
    });
    const participantBody = await readJson(participantResponse);
    participantId = participantBody.id;
    editToken = participantBody.edit_token;
  });

  await withFakeNow(0, async () => {
    const response = await replaceAvailabilityPayloadThroughHandler(
      replaceAvailabilityHandler,
      env,
      slug,
      participantId,
      editToken,
      {
        timezone: 'UTC',
        slot_start_utc: ['2027-06-15T09:00:00Z'],
        if_needed_slot_start_utc: ['2027-06-15T09:30:00Z'],
        cannot_make_slot_start_utc: [],
      },
      { ip: '198.51.100.48' },
    );

    assert.equal(response.status, 200);
    assert.equal(env.DB.availability.length, 2);
    assert.deepEqual(
      env.DB.availability.map((entry) => ({
        slot_start_utc: entry.slot_start_utc,
        slot_end_utc: entry.slot_end_utc,
        vote_type: entry.vote_type,
      })),
      [
        {
          slot_start_utc: '2027-06-15T09:00:00.000Z',
          slot_end_utc: '2027-06-15T09:30:00.000Z',
          vote_type: 'available',
        },
        {
          slot_start_utc: '2027-06-15T09:30:00.000Z',
          slot_end_utc: '2027-06-15T10:00:00.000Z',
          vote_type: 'if_needed',
        },
      ],
    );
  });
});

test('availability handler accepts legacy empty slot-list payloads for clear-all actions', async () => {
  const env = createEnv();

  let slug;
  let participantId;
  let editToken;

  await withFakeNow(0, async () => {
    const createResponse = await createEventThroughHandler(createEventHandler, env, {
      ip: '198.51.100.61',
      title: 'Legacy clear-all payload event',
      narrow: true,
    });
    slug = (await readJson(createResponse)).slug;

    const participantResponse = await createParticipantThroughHandler(createParticipantHandler, env, slug, {
      ip: '198.51.100.62',
      name: 'Clear-all voter',
    });
    const participantBody = await readJson(participantResponse);
    participantId = participantBody.id;
    editToken = participantBody.edit_token;
  });

  await withFakeNow(0, async () => {
    const seedResponse = await replaceAvailabilityPayloadThroughHandler(
      replaceAvailabilityHandler,
      env,
      slug,
      participantId,
      editToken,
      {
        timezone: 'UTC',
        slot_start_utc: ['2027-06-15T09:00:00Z'],
        if_needed_slot_start_utc: ['2027-06-15T09:30:00Z'],
        cannot_make_slot_start_utc: [],
      },
      { ip: '198.51.100.63' },
    );
    assert.equal(seedResponse.status, 200);
    assert.equal(env.DB.availability.length, 2);

    const clearResponse = await replaceAvailabilityPayloadThroughHandler(
      replaceAvailabilityHandler,
      env,
      slug,
      participantId,
      editToken,
      {
        timezone: 'UTC',
        slot_start_utc: [],
        if_needed_slot_start_utc: [],
        cannot_make_slot_start_utc: [],
      },
      { ip: '198.51.100.63' },
    );

    assert.equal(clearResponse.status, 200);
    assert.equal(env.DB.availability.length, 0);
    assert.deepEqual(await readJson(clearResponse), {
      ok: true,
      count: 0,
      updated_slots: 0,
      my_availability: [],
      my_if_needed_availability: [],
      my_cannot_make_availability: [],
      heatmap: [
        {
          slot_start_utc: '2027-06-15T09:00:00.000Z',
          slot_end_utc: '2027-06-15T09:30:00.000Z',
          count: 0,
          available_count: 0,
          if_needed_count: 0,
          cannot_make_count: 0,
        },
        {
          slot_start_utc: '2027-06-15T09:30:00.000Z',
          slot_end_utc: '2027-06-15T10:00:00.000Z',
          count: 0,
          available_count: 0,
          if_needed_count: 0,
          cannot_make_count: 0,
        },
      ],
    });
  });
});

test('duplicate availability retries do not consume participant rate-limit budget', async () => {
  const env = createEnv();

  let slug;
  let participantId;
  let editToken;

  await withFakeNow(0, async () => {
    const createResponse = await createEventThroughHandler(createEventHandler, env, {
      ip: '198.51.100.43',
      title: 'Duplicate retry budget event',
      narrow: true,
    });
    slug = (await readJson(createResponse)).slug;

    const participantResponse = await createParticipantThroughHandler(createParticipantHandler, env, slug, {
      ip: '198.51.100.44',
      name: 'Repeat voter',
    });
    const participantBody = await readJson(participantResponse);
    participantId = participantBody.id;
    editToken = participantBody.edit_token;
  });

  const payload = [{
    slot_start_utc: '2027-06-15T09:00:00Z',
    slot_end_utc: '2027-06-15T09:30:00Z',
    vote_type: 'available',
  }];

  await withFakeNow(0, async () => {
    const first = await replaceAvailabilityThroughHandler(replaceAvailabilityHandler, env, slug, participantId, editToken, payload, { ip: '198.51.100.45' });
    assert.equal(first.status, 200);

    for (let index = 0; index < 20; index += 1) {
      const duplicate = await replaceAvailabilityThroughHandler(
        replaceAvailabilityHandler,
        env,
        slug,
        participantId,
        editToken,
        payload,
        { ip: '198.51.100.45' },
      );
      assert.equal(duplicate.status, 200);
      assert.deepEqual(await readJson(duplicate), {
        ok: true,
        count: 1,
        updated_slots: 1,
        deduped: true,
        my_availability: ['2027-06-15T09:00:00.000Z'],
        my_if_needed_availability: [],
        my_cannot_make_availability: [],
        heatmap: [
          {
            slot_start_utc: '2027-06-15T09:00:00.000Z',
            slot_end_utc: '2027-06-15T09:30:00.000Z',
            count: 1,
            available_count: 1,
            if_needed_count: 0,
            cannot_make_count: 0,
          },
          {
            slot_start_utc: '2027-06-15T09:30:00.000Z',
            slot_end_utc: '2027-06-15T10:00:00.000Z',
            count: 0,
            available_count: 0,
            if_needed_count: 0,
            cannot_make_count: 0,
          },
        ],
      });
    }

    const changed = await replaceAvailabilityThroughHandler(
      replaceAvailabilityHandler,
      env,
      slug,
      participantId,
      editToken,
      [{
        slot_start_utc: '2027-06-15T09:30:00Z',
        slot_end_utc: '2027-06-15T10:00:00Z',
        vote_type: 'if_needed',
      }],
      { ip: '198.51.100.45' },
    );
    assert.equal(changed.status, 200);
  });
});
