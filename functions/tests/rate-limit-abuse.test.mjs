import test from 'node:test';
import assert from 'node:assert/strict';

import { onRequest as createEventHandler } from '../api/events.js';
import { onRequest as createParticipantHandler } from '../api/events/[slug]/participants.js';
import { onRequest as replaceAvailabilityHandler } from '../api/events/[slug]/participants/[participant_id]/availability.js';
import {
  createEnv,
  createEventThroughHandler,
  createParticipantThroughHandler,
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

test('legitimate create, join, and vote flow stays under rate limits', async () => {
  const env = createEnv();

  let slug;
  let participantA;
  let participantB;
  let participantC;

  await withFakeNow(0, async () => {
    const createResponse = await createEventThroughHandler(createEventHandler, env, { ip: '203.0.113.1', title: 'Legit flow' });
    assert.equal(createResponse.status, 201);
    slug = (await readJson(createResponse)).slug;
  });

  await withFakeNow(0, async () => {
    participantA = await readJson(await createParticipantThroughHandler(createParticipantHandler, env, slug, { ip: '203.0.113.2', name: 'Alice' }));
    participantB = await readJson(await createParticipantThroughHandler(createParticipantHandler, env, slug, { ip: '203.0.113.3', name: 'Bob' }));
    participantC = await readJson(await createParticipantThroughHandler(createParticipantHandler, env, slug, { ip: '203.0.113.4', name: 'Cara' }));
  });

  await withFakeNow(0, async () => {
    const responses = await Promise.all([
      replaceAvailabilityThroughHandler(replaceAvailabilityHandler, env, slug, participantA.id, participantA.edit_token, [{ slot_start_utc: '2027-06-15T09:00:00Z', slot_end_utc: '2027-06-15T09:30:00Z', vote_type: 'available' }], { ip: '203.0.113.2' }),
      replaceAvailabilityThroughHandler(replaceAvailabilityHandler, env, slug, participantB.id, participantB.edit_token, [{ slot_start_utc: '2027-06-15T09:30:00Z', slot_end_utc: '2027-06-15T10:00:00Z', vote_type: 'if_needed' }], { ip: '203.0.113.3' }),
      replaceAvailabilityThroughHandler(replaceAvailabilityHandler, env, slug, participantC.id, participantC.edit_token, [{ slot_start_utc: '2027-06-15T10:00:00Z', slot_end_utc: '2027-06-15T10:30:00Z', vote_type: 'cannot_make' }], { ip: '203.0.113.4' }),
    ]);

    for (const response of responses) {
      assert.equal(response.status, 200);
    }
  });

  assert.equal(env.DB.participants.length, 3);
  assert.equal(env.DB.availability.length, 3);
});

test('create spam is blocked cleanly and does not prevent other IPs from creating', async () => {
  const env = createEnv();

  await withFakeNow(0, async () => {
    const statuses = [];
    for (let index = 0; index < 4; index += 1) {
      const response = await createEventThroughHandler(createEventHandler, env, {
        ip: '198.51.100.50',
        title: `Spam ${index + 1}`,
      });
      statuses.push(response.status);
    }
    assert.deepEqual(statuses, [201, 201, 429, 429]);
  });

  await withFakeNow(0, async () => {
    const legit = await createEventThroughHandler(createEventHandler, env, {
      ip: '198.51.100.51',
      title: 'Fresh IP create',
    });
    assert.equal(legit.status, 201);
  });
});

test('join spam is blocked cleanly and a different IP can still join', async () => {
  const env = createEnv();
  let slug;

  await withFakeNow(0, async () => {
    const createResponse = await createEventThroughHandler(createEventHandler, env, {
      ip: '198.51.100.60',
      title: 'Join spam target',
    });
    slug = (await readJson(createResponse)).slug;
  });

  await withFakeNow(0, async () => {
    const statuses = [];
    for (let index = 0; index < 6; index += 1) {
      const response = await createParticipantThroughHandler(createParticipantHandler, env, slug, {
        ip: '198.51.100.61',
        name: `Burst ${index + 1}`,
      });
      statuses.push(response.status);
    }
    assert.deepEqual(statuses, [201, 201, 201, 201, 201, 429]);
  });

  await withFakeNow(0, async () => {
    const legit = await createParticipantThroughHandler(createParticipantHandler, env, slug, {
      ip: '198.51.100.62',
      name: 'Unaffected joiner',
    });
    assert.equal(legit.status, 201);
  });
});

test('availability spam returns 429 cleanly and preserves last successful state', async () => {
  const env = createEnv();
  let slug;
  let participant;

  await withFakeNow(0, async () => {
    const createResponse = await createEventThroughHandler(createEventHandler, env, { ip: '198.51.100.70', title: 'Availability spam target' });
    slug = (await readJson(createResponse)).slug;
    participant = await readJson(await createParticipantThroughHandler(createParticipantHandler, env, slug, { ip: '198.51.100.71', name: 'Hammered voter' }));
  });

  await withFakeNow(0, async () => {
    for (let index = 0; index < 14; index += 1) {
      const response = await replaceAvailabilityThroughHandler(
        replaceAvailabilityHandler,
        env,
        slug,
        participant.id,
        participant.edit_token,
        [{
          slot_start_utc: `2027-06-15T${String(index).padStart(2, '0')}:00:00Z`,
          slot_end_utc: `2027-06-15T${String(index).padStart(2, '0')}:30:00Z`,
          vote_type: 'available',
        }],
        { ip: '198.51.100.72' },
      );
      assert.equal(response.status, 200);
    }

    const fifteenth = await replaceAvailabilityThroughHandler(
      replaceAvailabilityHandler,
      env,
      slug,
      participant.id,
      participant.edit_token,
      [{ slot_start_utc: '2027-06-15T15:00:00Z', slot_end_utc: '2027-06-15T15:30:00Z', vote_type: 'available' }],
      { ip: '198.51.100.72' },
    );
    assert.equal(fifteenth.status, 200);

    const blocked = await replaceAvailabilityThroughHandler(
      replaceAvailabilityHandler,
      env,
      slug,
      participant.id,
      participant.edit_token,
      [{ slot_start_utc: '2027-06-15T16:00:00Z', slot_end_utc: '2027-06-15T16:30:00Z', vote_type: 'available' }],
      { ip: '198.51.100.72' },
    );
    assert.equal(blocked.status, 429);
    assert.deepEqual(await readJson(blocked), { error: 'Rate limit exceeded' });
  });

  assert.equal(env.DB.availability.length, 1);
  assert.equal(Date.parse(env.DB.availability[0].slot_start_utc), Date.parse('2027-06-15T15:00:00Z'));
});

test('legitimate vote exploration can make many distinct changes before hitting limits', async () => {
  const env = createEnv();
  let slug;
  let participant;

  await withFakeNow(0, async () => {
    const createResponse = await createEventThroughHandler(createEventHandler, env, {
      ip: '198.51.100.80',
      title: 'Legitimate exploration',
    });
    slug = (await readJson(createResponse)).slug;
    participant = await readJson(await createParticipantThroughHandler(createParticipantHandler, env, slug, { ip: '198.51.100.81', name: 'Explorer' }));
  });

  await withFakeNow(0, async () => {
    for (let index = 0; index < 12; index += 1) {
      const response = await replaceAvailabilityThroughHandler(
        replaceAvailabilityHandler,
        env,
        slug,
        participant.id,
        participant.edit_token,
        [{
          slot_start_utc: `2027-06-16T${String(index).padStart(2, '0')}:00:00Z`,
          slot_end_utc: `2027-06-16T${String(index).padStart(2, '0')}:30:00Z`,
          vote_type: index % 3 === 0 ? 'available' : index % 3 === 1 ? 'if_needed' : 'cannot_make',
        }],
        { ip: '198.51.100.82' },
      );
      assert.equal(response.status, 200);
    }
  });
});
