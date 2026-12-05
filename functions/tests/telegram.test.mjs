import test from 'node:test';
import assert from 'node:assert/strict';

import { onRequest, datesFor, allowCreate } from '../api/telegram.js';
import { createEnv } from './_workerTestUtils.mjs';
import { SqliteD1, hasSqlite } from './_sqliteD1.mjs';

const skip = !hasSqlite() && 'sqlite3 CLI not installed';
const SECRET = 'test-webhook-secret';

// Captures every Bot API call instead of sending it.
function botHarness() {
  const env = createEnv({
    DB: new SqliteD1(),
    TELEGRAM_BOT_TOKEN: '123:abc',
    TELEGRAM_WEBHOOK_SECRET: SECRET,
    TELEGRAM_BOT_USERNAME: 'whenwemeet_bot',
    APP_ORIGIN: 'https://whenwemeet.io',
  });
  const calls = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const method = String(url).split('/').pop();
    calls.push({ method, body: JSON.parse(init.body) });
    return new Response('{"ok":true}');
  };
  let nextUpdate = 1;
  const post = async (update, secret = SECRET) => {
    const request = new Request('https://whenwemeet.io/api/telegram', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': secret },
      body: JSON.stringify({ update_id: nextUpdate++, ...update }),
    });
    return onRequest({ request, env, waitUntil: () => {} });
  };
  const user = { id: 42, language_code: 'uk' };
  const chat = { id: 42, type: 'private' };
  const say = (text, chatOverride = chat) => post({ message: { message_id: 1, from: user, chat: chatOverride, text } });
  const tap = (data) => post({ callback_query: { id: 'cb', from: user, data, message: { message_id: 2, chat } } });
  const sent = () => calls.filter((c) => c.method === 'sendMessage').map((c) => c.body);
  const lastSent = () => sent().at(-1);
  const restore = () => { globalThis.fetch = realFetch; };
  return { env, calls, post, say, tap, sent, lastSent, restore };
}

test('the webhook is off until configured and rejects a wrong secret', { skip }, async () => {
  const off = await onRequest({ request: new Request('https://x/api/telegram', { method: 'POST', body: '{}' }), env: createEnv() });
  assert.equal(off.status, 404);

  const bot = botHarness();
  try {
    assert.equal((await bot.post({}, 'wrong')).status, 403);
    assert.equal(bot.calls.length, 0);
  } finally {
    bot.restore();
  }
});

test('private chat: title, timezone, days and times create an event and return both links', { skip }, async () => {
  const bot = botHarness();
  try {
    await bot.say('/new');
    assert.match(bot.lastSent().text, /What is the event/);

    await bot.say('Team lunch');
    const tzQuestion = bot.lastSent();
    assert.match(tzQuestion.text, /timezone/);
    assert.equal(tzQuestion.reply_markup.inline_keyboard[0][0].callback_data, 'z:Europe/Kyiv', 'app language suggests a zone first');

    await bot.tap('z:Europe/Kyiv');
    assert.equal(bot.lastSent().text, 'Which days?');
    await bot.tap('d:next7');
    assert.equal(bot.lastSent().text, 'What times?');
    const createdResponse = await bot.tap('t:evening');
    assert.equal(createdResponse.status, 200);

    const done = bot.lastSent();
    const slug = done.text.match(/whenwemeet\.io\/e\/([\w-]+)/)?.[1];
    assert.ok(slug, done.text);
    assert.match(done.text, new RegExp(`/restore/${slug}#token=\\w+`));
    const buttons = done.reply_markup.inline_keyboard.flat();
    assert.ok(buttons[0].url.startsWith('https://t.me/share/url?url='), 'share button');

    const event = await bot.env.DB.prepare('SELECT title, event_timezone, daily_start_time, daily_end_time, any_time FROM events WHERE slug = ?').bind(slug).first();
    assert.deepEqual(
      { ...event },
      { title: 'Team lunch', event_timezone: 'Europe/Kyiv', daily_start_time: '17:00', daily_end_time: '21:00', any_time: 1 },
    );
    const slots = await bot.env.DB.prepare('SELECT COUNT(*) AS n FROM event_slots s JOIN events e ON e.id = s.event_id WHERE e.slug = ?').bind(slug).first();
    assert.ok(slots.n > 0, 'event has slots');

    // The timezone is remembered: the next event skips that question.
    await bot.say('/new');
    await bot.say('Board games');
    assert.equal(bot.lastSent().text, 'Which days?');
  } finally {
    bot.restore();
  }
});

test('a double tap on the last button creates only one event', { skip }, async () => {
  const bot = botHarness();
  try {
    await bot.say('/new');
    await bot.say('Standup');
    await bot.tap('z:Europe/Berlin');
    await bot.tap('d:workweek');
    await bot.tap('t:morning');
    await bot.tap('t:morning');
    const count = await bot.env.DB.prepare("SELECT COUNT(*) AS n FROM events WHERE title = 'Standup'").first();
    assert.equal(count.n, 1);
    assert.match(bot.lastSent().text, /expired/);
  } finally {
    bot.restore();
  }
});

test('group chats get a private-chat link and never an organizer link', { skip }, async () => {
  const bot = botHarness();
  try {
    await bot.say('/new@whenwemeet_bot', { id: -100, type: 'supergroup' });
    const reply = bot.lastSent();
    assert.equal(reply.chat_id, -100);
    assert.doesNotMatch(reply.text, /restore|token/);
    assert.equal(reply.reply_markup.inline_keyboard[0][0].url, 'https://t.me/whenwemeet_bot?start=new');

    await bot.say('just chatting', { id: -100, type: 'supergroup' });
    assert.equal(bot.sent().length, 1, 'ordinary group messages are ignored');
  } finally {
    bot.restore();
  }
});

test('typed timezone is validated, and stray text points to /new', { skip }, async () => {
  const bot = botHarness();
  try {
    await bot.say('hello');
    assert.match(bot.lastSent().text, /\/new/);
    await bot.say('/timezone');
    await bot.say('Mars/Olympus');
    assert.match(bot.lastSent().text, /do not know that timezone/);
    await bot.say('America/Toronto');
    assert.match(bot.lastSent().text, /Timezone set to America\/Toronto/);
  } finally {
    bot.restore();
  }
});

test('day choices are computed in the organizer timezone', () => {
  // Friday 2026-12-04 23:30 UTC is already Saturday 01:30 in Kyiv.
  const nowMs = Date.parse('2026-12-04T23:30:00Z');
  assert.deepEqual(datesFor('weekend', 'Europe/Kyiv', nowMs), ['2026-12-05', '2026-12-06']);
  assert.deepEqual(datesFor('weekend', 'America/New_York', nowMs), ['2026-12-05', '2026-12-06']);
  assert.deepEqual(datesFor('next7', 'America/New_York', nowMs), [
    '2026-12-04', '2026-12-05', '2026-12-06', '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10',
  ]);
  assert.deepEqual(datesFor('workweek', 'Europe/Kyiv', nowMs), ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11']);
  // On a Sunday, "this weekend" is just today.
  assert.deepEqual(datesFor('weekend', 'UTC', Date.parse('2026-12-06T10:00:00Z')), ['2026-12-06']);
});

test('bot creates are rate limited in D1, without KV writes', { skip }, async () => {
  const bot = botHarness();
  try {
    await bot.say('/new');
    await bot.say('One');
    await bot.tap('z:UTC');
    for (const title of ['Two', 'Three']) {
      await bot.tap('d:next7');
      await bot.tap('t:allday');
      await bot.say('/new');
      await bot.say(title);
    }
    await bot.tap('d:next7');
    await bot.tap('t:allday');
    assert.match(bot.lastSent().text, /too quickly/, 'third create within 30 s is refused');
    const count = await bot.env.DB.prepare('SELECT COUNT(*) AS n FROM events').first();
    assert.equal(count.n, 2);
    assert.equal(bot.env.RATE_LIMIT_KV.putCalls.length, 0, 'no KV writes');
  } finally {
    bot.restore();
  }
});

test('allowCreate applies every create window', () => {
  const t = Date.parse('2026-12-05T12:00:00Z');
  assert.ok(allowCreate('[]', t));
  assert.equal(allowCreate(JSON.stringify([t - 1_000, t - 2_000]), t), null, '2 per 30 s');
  const spread = Array.from({ length: 20 }, (_, i) => t - (i + 1) * 70 * 60_000);
  assert.equal(allowCreate(JSON.stringify(spread.slice(0, 19)), t)?.length, 20);
  assert.equal(allowCreate(JSON.stringify(spread.slice(0, 20).map((ms) => ms + 1)), t), null, '20 per day');
  assert.equal(allowCreate('not json', t)?.length, 1);
});

test('/deletemydata removes the stored timezone', { skip }, async () => {
  const bot = botHarness();
  try {
    await bot.say('/timezone');
    await bot.say('Europe/Warsaw');
    await bot.say('/deletemydata');
    assert.match(bot.lastSent().text, /deleted/);
    const row = await bot.env.DB.prepare('SELECT * FROM telegram_drafts WHERE user_id = 42').first();
    assert.equal(row, null);
  } finally {
    bot.restore();
  }
});
