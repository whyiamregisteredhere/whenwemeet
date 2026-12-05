import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';

import { onRequest as webhook } from '../api/telegram.js';
import { onRequest as setupHandler } from '../api/telegram/setup.js';
import { onRequest as createHandler, overCreateLimit } from '../api/telegram/create.js';
import { onRequest as lockHandler } from '../api/events/[slug]/lock.js';
import { onRequest as joinHandler } from '../api/events/[slug]/participants.js';
import { onRequest as availabilityHandler } from '../api/events/[slug]/participants/[participant_id]/availability.js';
import { verifyInitData } from '../api/_telegram.js';
import { createEnv } from './_workerTestUtils.mjs';
import { SqliteD1, hasSqlite } from './_sqliteD1.mjs';

const skip = !hasSqlite() && 'sqlite3 CLI not installed';
const TOKEN = '123456:test-token';
const SECRET = 'test-webhook-secret';
const GROUP = { id: -1001, type: 'supergroup', title: 'Friends' };
const ANN = { id: 7, first_name: 'Ann', language_code: 'en' };
const BOB = { id: 8, first_name: 'Bob' };

/** Signs initData the way Telegram does, for a given user. */
function initDataFor(user, { authDate = Math.floor(Date.now() / 1000), startParam = '' } = {}) {
  const params = new URLSearchParams({ auth_date: String(authDate), query_id: 'q1', user: JSON.stringify(user) });
  if (startParam) params.set('start_param', startParam);
  const checkString = [...params.entries()].map(([k, v]) => `${k}=${v}`).sort().join('\n');
  const secret = createHmac('sha256', 'WebAppData').update(TOKEN).digest();
  params.set('hash', createHmac('sha256', secret).update(checkString).digest('hex'));
  return params.toString();
}

function harness() {
  const env = createEnv({
    DB: new SqliteD1(),
    TELEGRAM_BOT_TOKEN: TOKEN,
    TELEGRAM_WEBHOOK_SECRET: SECRET,
    TELEGRAM_BOT_USERNAME: 'whenwemeetbot',
    APP_ORIGIN: 'https://whenwemeet.io',
  });
  const calls = [];
  let nextMessageId = 100;
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const method = String(url).split('/').pop();
    calls.push({ method, body: JSON.parse(init.body) });
    const result = method === 'sendMessage' ? { message_id: nextMessageId++ } : true;
    return new Response(JSON.stringify({ ok: true, result }));
  };
  const pending = [];
  const ctx = (request, params = {}) => ({ request, env, params, waitUntil: (p) => pending.push(p) });
  const settle = async () => { while (pending.length) await pending.shift(); };
  const json = (url, body, headers = {}) =>
    new Request(`https://whenwemeet.io${url}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
  let updateId = 1;
  const say = (from, chat, text) => webhook(ctx(json('/api/telegram', {
    update_id: updateId++, message: { message_id: updateId, from, chat, text },
  }, { 'X-Telegram-Bot-Api-Secret-Token': SECRET })));
  const sent = (method = 'sendMessage') => calls.filter((c) => c.method === method).map((c) => c.body);
  const setupIdFrom = (message) => message.reply_markup.inline_keyboard[0][0].url.match(/startapp=s_(\w+)/)[1];
  const create = async (user, setupId, overrides = {}) => {
    const day = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
    const response = await createHandler(ctx(json('/api/telegram/create', {
      init_data: initDataFor(user), setup_id: setupId, title: 'Friday dinner', event_type: 'one_time',
      event_timezone: 'Europe/Kyiv', slot_duration_minutes: 30, allow_if_needed: true, any_time: true,
      one_time_dates: [day], start_date: day, end_date: day, daily_start_time: '18:00', daily_end_time: '21:00', ...overrides,
    })));
    await settle();
    return response;
  };
  return { env, calls, ctx, json, say, sent, settle, setupIdFrom, create, restore: () => { globalThis.fetch = realFetch; } };
}

test('initData: valid signature passes, tampering, another token and old dates fail', async () => {
  const good = initDataFor(ANN);
  assert.equal((await verifyInitData(good, TOKEN))?.user.id, 7);
  assert.equal(await verifyInitData(good.replace('Ann', 'Eve'), TOKEN), null, 'tampered user');
  assert.equal(await verifyInitData(good, '999:other'), null, 'other bot');
  assert.equal(await verifyInitData(initDataFor(ANN, { authDate: Math.floor(Date.now() / 1000) - 2 * 86_400 }), TOKEN), null, 'stale');
  assert.equal(await verifyInitData('', TOKEN), null);
});

test('the webhook is off until configured and rejects a wrong secret', { skip }, async () => {
  const off = await webhook({ request: new Request('https://x/api/telegram', { method: 'POST', body: '{}' }), env: createEnv() });
  assert.equal(off.status, 404);
  const h = harness();
  try {
    const wrong = await webhook(h.ctx(h.json('/api/telegram', {}, { 'X-Telegram-Bot-Api-Secret-Token': 'nope' })));
    assert.equal(wrong.status, 403);
  } finally {
    h.restore();
  }
});

test('group: /whenwemeet card → creator sets it up → card becomes the event card → votes → final time', { skip }, async () => {
  const h = harness();
  try {
    await h.say(ANN, GROUP, '/whenwemeet@whenwemeetbot Friday dinner');
    const card = h.sent().at(-1);
    assert.equal(card.chat_id, GROUP.id);
    assert.match(card.text, /Friday dinner\nAnn, tap Set up/);
    const setupId = h.setupIdFrom(card);

    // The form asks what the card is for; only Ann may set it up.
    const asBob = await setupHandler(h.ctx(h.json('/api/telegram/setup', { init_data: initDataFor(BOB), setup_id: setupId })));
    assert.equal(asBob.status, 403);
    const asAnn = await setupHandler(h.ctx(h.json('/api/telegram/setup', { init_data: initDataFor(ANN), setup_id: setupId })));
    assert.deepEqual(await asAnn.json(), { title: 'Friday dinner', in_group: true });
    assert.equal((await h.create(BOB, setupId)).status, 403);

    const created = await h.create(ANN, setupId);
    assert.equal(created.status, 201);
    const { slug, organizer_token: organizerToken, posted_to_group: posted } = await created.json();
    assert.ok(slug && organizerToken && posted);
    assert.equal((await h.create(ANN, setupId)).status, 404, 'a used card cannot be set up twice');

    // The same group message is edited into the event card.
    const edit = h.sent('editMessageText').at(-1);
    assert.equal(edit.chat_id, GROUP.id);
    assert.equal(edit.message_id, 100);
    assert.match(edit.text, /📅 Friday dinner[\s\S]*0 voted[\s\S]*Times in Europe\/Kyiv/);
    assert.equal(edit.reply_markup.inline_keyboard[0][0].url, `https://t.me/whenwemeetbot?startapp=e_${slug}`);

    // A vote updates the card with the best time so far.
    const join = await joinHandler(h.ctx(h.json(`/api/events/${slug}/participants`, { name: 'Bob', timezone: 'Europe/Kyiv' }), { slug }));
    const { id: pid, edit_token: editToken } = await join.json();
    const { results: slots } = await h.env.DB.prepare(
      'SELECT s.slot_start_utc, s.slot_end_utc FROM event_slots s JOIN events e ON e.id = s.event_id WHERE e.slug = ? ORDER BY s.slot_start_utc',
    ).bind(slug).all();
    // Cards refresh at most every 10 s; let this one through.
    await h.env.DB.prepare('UPDATE telegram_events SET card_updated_at = NULL').run();
    const voteResponse = await availabilityHandler(h.ctx(new Request(`https://whenwemeet.io/api/events/${slug}/participants/${pid}/availability`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'X-Participant-Id': pid, 'X-Edit-Token': editToken },
      body: JSON.stringify({ availability: [{ slot_start_utc: slots[2].slot_start_utc, slot_end_utc: slots[2].slot_end_utc, vote_type: 'available' }] }),
    }), { slug, participant_id: pid }));
    assert.equal(voteResponse.status, 200, await voteResponse.clone().text());
    await h.settle();
    assert.match(h.sent('editMessageText').at(-1).text, /1 voted · best so far: \w{3} \d+ \w{3}, 19:00/);

    // Closing voting edits the card and announces the final time in the group.
    await lockHandler(h.ctx(new Request(`https://whenwemeet.io/api/events/${slug}/lock`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Organizer-Token': organizerToken },
      body: JSON.stringify({ slot_start_utc_list: [slots[2].slot_start_utc] }),
    }), { slug }));
    await h.settle();
    assert.match(h.sent('editMessageText').at(-1).text, /✅ Friday dinner\nFinal time: \w{3} \d+ \w{3}, 19:00/);
    const announcement = h.sent().at(-1);
    assert.match(announcement.text, /^✅ Friday dinner: .*19:00 \(Europe\/Kyiv\)$/);
    assert.match(announcement.reply_markup.inline_keyboard[0][0].url, new RegExp(`/api/events/${slug}/ics$`));

    // /events lists the group's events with their state.
    await h.say(BOB, GROUP, '/events');
    assert.match(h.sent().at(-1).text, /✅ Friday dinner\nFinal time:/);
  } finally {
    h.restore();
  }
});

test('commands for another bot are ignored, and a group gets help on /start', { skip }, async () => {
  const h = harness();
  try {
    await h.say(ANN, GROUP, '/whenwemeet@otherbot Lunch');
    assert.equal(h.sent().length, 0);
    await h.say(ANN, GROUP, '/start@whenwemeetbot');
    assert.match(h.sent().at(-1).text, /\/whenwemeet Friday dinner/);
  } finally {
    h.restore();
  }
});

test('private chat: Create event opens the form; events made there post nowhere', { skip }, async () => {
  const h = harness();
  try {
    await h.say(ANN, { id: 7, type: 'private' }, '/start');
    const buttons = h.sent().at(-1).reply_markup.inline_keyboard.flat();
    assert.equal(buttons[0].web_app.url, 'https://whenwemeet.io/?tg=private');
    assert.equal(buttons[1].url, 'https://t.me/whenwemeetbot?startgroup=start');

    const created = await h.create(ANN, undefined);
    assert.equal(created.status, 201);
    assert.equal((await created.json()).posted_to_group, false);
    assert.equal(h.sent('editMessageText').length, 0);
    assert.equal((await h.create(ANN, undefined, { init_data: 'forged' })).status, 401);
  } finally {
    h.restore();
  }
});

test('creates are rate limited per Telegram user without KV writes', { skip }, async () => {
  const h = harness();
  try {
    assert.equal((await h.create(ANN)).status, 201);
    assert.equal((await h.create(ANN)).status, 201);
    assert.equal((await h.create(ANN)).status, 429, 'third within 30 s');
    assert.equal((await h.create(BOB)).status, 201, 'other users unaffected');
    assert.equal(h.env.RATE_LIMIT_KV.putCalls.length, 0);
  } finally {
    h.restore();
  }
});

test('overCreateLimit applies every window', () => {
  const t = Date.parse('2026-12-05T12:00:00Z');
  const ago = (ms) => new Date(t - ms).toISOString();
  assert.equal(overCreateLimit([], t), false);
  assert.equal(overCreateLimit([ago(1_000), ago(2_000)], t), true, '2 per 30 s');
  const hourly = Array.from({ length: 19 }, (_, i) => ago((i + 1) * 70 * 60_000));
  assert.equal(overCreateLimit(hourly, t), false);
  assert.equal(overCreateLimit([...hourly, ago(23 * 3_600_000)], t), true, '20 per day');
});

test('/deletemydata unlinks the user from events and setups', { skip }, async () => {
  const h = harness();
  try {
    await h.say(ANN, GROUP, '/whenwemeet Lunch');
    await h.create(ANN);
    await h.say(ANN, { id: 7, type: 'private' }, '/deletemydata');
    const linked = await h.env.DB.prepare('SELECT COUNT(*) AS n FROM telegram_events WHERE creator_id = 7').first();
    const setups = await h.env.DB.prepare('SELECT COUNT(*) AS n FROM telegram_setups WHERE creator_id = 7').first();
    assert.equal(linked.n + setups.n, 0);
  } finally {
    h.restore();
  }
});
