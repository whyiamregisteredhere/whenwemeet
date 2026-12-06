import test from 'node:test';
import assert from 'node:assert/strict';

import { onRequest as createEventHandler } from '../api/events.js';
import { onRequest as createParticipantHandler } from '../api/events/[slug]/participants.js';
import { onRequest as replaceAvailabilityHandler } from '../api/events/[slug]/participants/[participant_id]/availability.js';
import {
  createEnv,
  createEventThroughHandler,
  createParticipantThroughHandler,
  replaceAvailabilityPayloadThroughHandler,
  readJson,
} from './_workerTestUtils.mjs';

const NINE = { slot_start_utc: '2027-06-15T09:00:00Z', slot_end_utc: '2027-06-15T09:30:00Z', vote_type: 'available' };
const NINE_THIRTY = { slot_start_utc: '2027-06-15T09:30:00Z', slot_end_utc: '2027-06-15T10:00:00Z', vote_type: 'available' };

async function withFakeNow(nowMs, fn) {
  const originalNow = Date.now;
  Date.now = () => nowMs;
  try {
    return await fn();
  } finally {
    Date.now = originalNow;
  }
}

async function setup() {
  const env = createEnv();
  const event = await readJson(await createEventThroughHandler(createEventHandler, env, { narrow: true }));
  const participant = await readJson(await createParticipantThroughHandler(createParticipantHandler, env, event.slug));
  const put = (availability, extra = {}) => replaceAvailabilityPayloadThroughHandler(
    replaceAvailabilityHandler, env, event.slug, participant.id, participant.edit_token, { availability, ...extra },
  );
  const stored = () => env.DB.availability
    .filter((row) => row.participant_id === participant.id)
    // Stored as the event slot's own timestamp; compare instants.
    .map((row) => new Date(row.slot_start_utc).toISOString().replace(".000Z", "Z"))
    .sort();
  return { env, slug: event.slug, participant, put, stored };
}

test('undo within a minute is written (X, X+s, X)', async () => {
  const { put, stored } = await setup();
  await withFakeNow(0, async () => {
    assert.equal((await put([NINE])).status, 200);
    assert.equal((await put([NINE, NINE_THIRTY])).status, 200);
    assert.deepEqual(stored(), [NINE.slot_start_utc, NINE_THIRTY.slot_start_utc]);

    const undo = await put([NINE]);
    assert.equal(undo.status, 200);
    assert.deepEqual(stored(), [NINE.slot_start_utc]);
    const body = await readJson(undo);
    assert.equal(body.heatmap.find((slot) => slot.slot_start_utc === '2027-06-15T09:30:00.000Z').count, 0);
  });
});

test('clearing every vote and re-adding it is written', async () => {
  const { put, stored } = await setup();
  await withFakeNow(0, async () => {
    await put([NINE]);
    await put([]);
    assert.deepEqual(stored(), []);
    await put([NINE]);
    assert.deepEqual(stored(), [NINE.slot_start_utc]);
  });
});

test('a retry after a failed write is written, not reported as saved', async () => {
  const { env, put, stored } = await setup();
  const realBatch = env.DB.batch.bind(env.DB);
  env.DB.batch = async () => { throw new Error('D1 unavailable'); };
  await withFakeNow(0, async () => {
    await assert.rejects(() => put([NINE]));
    assert.deepEqual(stored(), []);

    env.DB.batch = realBatch;
    const retry = await put([NINE]);
    assert.equal(retry.status, 200);
    assert.equal((await readJson(retry)).deduped, undefined);
    assert.deepEqual(stored(), [NINE.slot_start_utc]);
  });
});

test('a retry after a 429 is written once the window passes', async () => {
  const { put, stored } = await setup();
  let blockedAt = null;
  await withFakeNow(0, async () => {
    // Alternate two real changes until the participant budget runs out.
    for (let index = 0; index < 30 && blockedAt === null; index += 1) {
      const response = await put(index % 2 === 0 ? [NINE] : [NINE_THIRTY]);
      if (response.status === 429) blockedAt = index;
    }
  });
  assert.notEqual(blockedAt, null, 'expected the participant rate limit to trigger');
  const wanted = blockedAt % 2 === 0 ? [NINE] : [NINE_THIRTY];
  assert.notDeepEqual(stored(), [wanted[0].slot_start_utc]);

  // 10 minutes later both windows have reset.
  await withFakeNow(11 * 60_000, async () => {
    const retry = await put(wanted);
    assert.equal(retry.status, 200);
    assert.equal((await readJson(retry)).deduped, undefined);
  });
  assert.deepEqual(stored(), [wanted[0].slot_start_utc]);
});

test('re-sending what is already stored does not write again', async () => {
  const { env, put } = await setup();
  await withFakeNow(0, async () => {
    await put([NINE]);
    let batches = 0;
    const realBatch = env.DB.batch.bind(env.DB);
    env.DB.batch = async (statements) => { batches += 1; return realBatch(statements); };
    const again = await put([{ ...NINE, slot_start_utc: '2027-06-15T09:00:00.000Z' }]);
    assert.equal(again.status, 200);
    assert.equal((await readJson(again)).deduped, true);
    assert.equal(batches, 0);
  });
});

test('the participant timezone sent with votes is stored', async () => {
  const { env, put, participant } = await setup();
  const me = () => env.DB.participants.find((entry) => entry.id === participant.id);
  assert.equal(me().timezone, 'UTC');

  await withFakeNow(0, async () => {
    assert.equal((await put([NINE], { timezone: 'Europe/Kyiv' })).status, 200);
    assert.equal(me().timezone, 'Europe/Kyiv');

    // Same votes, new zone: still written.
    assert.equal((await put([NINE], { timezone: 'America/New_York' })).status, 200);
    assert.equal(me().timezone, 'America/New_York');

    // Unknown or missing zone keeps the stored one.
    assert.equal((await put([NINE_THIRTY], { timezone: 'Nowhere/Land' })).status, 200);
    assert.equal((await put([NINE])).status, 200);
    assert.equal(me().timezone, 'America/New_York');
  });
});

test('two tabs of one person merge their changes when each sends its base', async () => {
  const { put, stored } = await setup();
  await withFakeNow(0, async () => {
    // Both tabs last saw nothing on the server.
    const base = { slot_start_utc: [], if_needed_slot_start_utc: [], cannot_make_slot_start_utc: [] };
    assert.equal((await put([NINE], { base })).status, 200); // tab A adds 09:00
    const tabB = await put([NINE_THIRTY], { base }); // tab B adds 09:30 from the same base
    assert.equal(tabB.status, 200);
    assert.deepEqual(stored(), [NINE.slot_start_utc, NINE_THIRTY.slot_start_utc]);
    // The response tells tab B what is stored now, so it can show tab A's vote too.
    assert.deepEqual((await readJson(tabB)).my_availability, ['2027-06-15T09:00:00.000Z', '2027-06-15T09:30:00.000Z']);

    // Removing a vote with a base removes only that vote.
    const both = { ...base, slot_start_utc: ['2027-06-15T09:00:00.000Z', '2027-06-15T09:30:00.000Z'] };
    assert.equal((await put([NINE_THIRTY], { base: both })).status, 200);
    assert.deepEqual(stored(), [NINE_THIRTY.slot_start_utc]);

    // Changing a vote's answer applies the new answer.
    const onlyNineThirty = { ...base, slot_start_utc: ['2027-06-15T09:30:00.000Z'] };
    assert.equal((await put([{ ...NINE_THIRTY, vote_type: 'if_needed' }], { base: onlyNineThirty })).status, 200);
    assert.deepEqual(stored(), [NINE_THIRTY.slot_start_utc]);
  });
});

test('without a base a save still replaces the whole selection', async () => {
  const { put, stored } = await setup();
  await withFakeNow(0, async () => {
    assert.equal((await put([NINE])).status, 200);
    assert.equal((await put([NINE_THIRTY])).status, 200);
    assert.deepEqual(stored(), [NINE_THIRTY.slot_start_utc]);
  });
});

test('a save rewrites only the votes that changed', async () => {
  const { env, put, participant } = await setup();
  await withFakeNow(0, async () => {
    assert.equal((await put([NINE, NINE_THIRTY])).status, 200);
    const idOf = (start) => env.DB.availability.find((row) => row.participant_id === participant.id
      && new Date(row.slot_start_utc).toISOString() === new Date(start).toISOString())?.id;
    const nineId = idOf(NINE.slot_start_utc);
    assert.ok(nineId);
    // Dropping 09:30 and turning 09:00 into "if needed" keeps the 09:00 row (updated, not reinserted).
    assert.equal((await put([{ ...NINE, vote_type: 'if_needed' }])).status, 200);
    assert.equal(idOf(NINE.slot_start_utc), nineId);
    assert.equal(idOf(NINE_THIRTY.slot_start_utc), undefined);
    assert.equal(env.DB.availability.find((row) => row.id === nineId).vote_type, 'if_needed');
  });
});
