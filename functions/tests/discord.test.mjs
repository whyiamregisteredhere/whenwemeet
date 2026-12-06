import test from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';

import { onRequest as discordHandler } from '../api/discord.js';
import { onRequest as createHandler } from '../api/events.js';
import { onRequest as eventHandler } from '../api/events/[slug].js';
import { onRequest as joinHandler } from '../api/events/[slug]/participants.js';
import { onRequest as availabilityHandler } from '../api/events/[slug]/participants/[participant_id]/availability.js';
import { onRequest as lockHandler } from '../api/events/[slug]/lock.js';
import { escapeMarkdown, verifyDiscordRequest } from '../api/_discord.js';
import { createEnv } from './_workerTestUtils.mjs';
import { SqliteD1, hasSqlite } from './_sqliteD1.mjs';

const skip = !hasSqlite() && 'sqlite3 CLI not installed';
const GUILD = '111111111111111111';
const CHANNEL = '222222222222222222';
const ANN = { id: '333333333333333333', username: 'ann' };
const toHex = (bytes) => Buffer.from(bytes).toString('hex');

async function keys() {
  const pair = await webcrypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
  const publicHex = toHex(new Uint8Array(await webcrypto.subtle.exportKey('raw', pair.publicKey)));
  const sign = async (timestamp, body) =>
    toHex(new Uint8Array(await webcrypto.subtle.sign({ name: 'Ed25519' }, pair.privateKey, new TextEncoder().encode(timestamp + body))));
  return { publicHex, sign };
}

async function harness() {
  const { publicHex, sign } = await keys();
  const env = createEnv({
    DB: new SqliteD1(),
    DISCORD_APP_ID: '1579',
    DISCORD_PUBLIC_KEY: publicHex,
    DISCORD_BOT_TOKEN: 'test-bot-token',
    APP_ORIGIN: 'https://whenwemeet.io',
  });
  const calls = [];
  let nextMessageId = 900000000000000000n;
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const path = String(url).replace('https://discord.com/api/v10', '');
    calls.push({ method: init.method, path, body: init.body ? JSON.parse(init.body) : undefined, auth: init.headers.Authorization });
    const result = init.method === 'POST' ? { id: String(nextMessageId++) } : { id: path.split('/').pop() };
    return new Response(JSON.stringify(result), { status: 200 });
  };
  const pending = [];
  const ctx = (request, params = {}) => ({ request, env, params, waitUntil: (p) => pending.push(p) });
  const settle = async () => { while (pending.length) await pending.shift(); };
  const interact = async (interaction, { badSignature = false } = {}) => {
    const body = JSON.stringify(interaction);
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = badSignature ? '00'.repeat(64) : await sign(timestamp, body);
    return discordHandler(ctx(new Request('https://whenwemeet.io/api/discord', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Signature-Ed25519': signature, 'X-Signature-Timestamp': timestamp },
      body,
    })));
  };
  const command = (title, extra = {}) => interact({
    type: 2, guild_id: GUILD, channel_id: CHANNEL, member: { user: ANN },
    data: { name: 'whenwemeet', options: title ? [{ type: 3, name: 'title', value: title }] : [] }, ...extra,
  });
  const json = (url, method, body, headers = {}) => new Request(`https://whenwemeet.io${url}`, {
    method, headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '198.51.100.120', ...headers }, body: JSON.stringify(body),
  });
  let ip = 0;
  const createFrom = async (setupId) => {
    const day = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
    const response = await createHandler(ctx(json('/api/events', 'POST', {
      title: 'Game night', event_type: 'one_time', event_timezone: 'Europe/Kyiv', slot_duration_minutes: 30, any_time: true,
      one_time_dates: [day], daily_start_time: '18:00', daily_end_time: '21:00', discord_setup: setupId,
    }, { 'CF-Connecting-IP': `198.51.100.${++ip}` })));
    await settle();
    return response;
  };
  const sent = (method) => calls.filter((c) => c.method === method);
  return { env, calls, sent, ctx, json, settle, interact, command, createFrom, restore: () => { globalThis.fetch = realFetch; } };
}

const setupIdFrom = async (response) => {
  const body = await response.json();
  const url = body.data.components[0].components[0].url;
  return { body, url, id: new URL(url).searchParams.get('discord_setup') };
};

test('signatures: Discord-signed requests pass; tampering, old timestamps and garbage fail', async () => {
  const { publicHex, sign } = await keys();
  const now = Date.now();
  const ts = String(Math.floor(now / 1000));
  const signature = await sign(ts, '{"type":1}');
  assert.equal(await verifyDiscordRequest(publicHex, signature, ts, '{"type":1}', now), true);
  assert.equal(await verifyDiscordRequest(publicHex, signature, ts, '{"type":2}', now), false);
  assert.equal(await verifyDiscordRequest(publicHex, signature, ts, '{"type":1}', now + 10 * 60_000), false);
  assert.equal(await verifyDiscordRequest(publicHex, 'zz', ts, '{"type":1}', now), false);
  assert.equal(await verifyDiscordRequest('', signature, ts, '{"type":1}', now), false);
});

test('the endpoint is off until configured, rejects bad signatures and answers PING', { skip }, async () => {
  const off = await discordHandler({ request: new Request('https://whenwemeet.io/api/discord', { method: 'POST', body: '{}' }), env: createEnv({}) });
  assert.equal(off.status, 404);
  const h = await harness();
  try {
    assert.equal((await h.interact({ type: 1 }, { badSignature: true })).status, 401);
    assert.deepEqual(await (await h.interact({ type: 1 })).json(), { type: 1 });
  } finally {
    h.restore();
  }
});

test('channel: /whenwemeet card → creator sets it up on the web → card becomes the vote → votes → final time', { skip }, async () => {
  const h = await harness();
  try {
    const response = await h.command('Game night');
    const { body, url, id } = await setupIdFrom(response);
    assert.equal(body.data.flags, 64, 'only the creator sees the Set up link');
    assert.match(url, /^https:\/\/whenwemeet\.io\/\?discord_setup=[\w-]+&title=Game%20night$/);

    const card = h.sent('POST')[0];
    assert.equal(card.path, `/channels/${CHANNEL}/messages`);
    assert.equal(card.auth, 'Bot test-bot-token');
    assert.match(card.body.content, /Game night\*\*\n<@333333333333333333> is choosing the times/);
    assert.deepEqual(card.body.allowed_mentions, { parse: [] }, 'the card never pings');

    const created = await h.createFrom(id);
    assert.equal(created.status, 201);
    const { slug, organizer_token: organizerToken, posted_to_discord: posted } = await created.json();
    assert.equal(posted, true);
    assert.equal((await h.createFrom(id)).status, 409, 'a used setup link cannot make a second event');

    const edit = h.sent('PATCH').at(-1);
    assert.equal(edit.path, `/channels/${CHANNEL}/messages/900000000000000000`);
    assert.match(edit.body.content, /📅 Game night[\s\S]*0 voted[\s\S]*Times in Europe\/Kyiv/);
    assert.equal(edit.body.components[0].components[0].url, `https://whenwemeet.io/e/${slug}`);

    // A vote on the website updates the channel card.
    const join = await joinHandler(h.ctx(h.json(`/api/events/${slug}/participants`, 'POST', { name: 'Bob', timezone: 'Europe/Kyiv' }), { slug }));
    const { id: pid, edit_token: editToken } = await join.json();
    const { results: slots } = await h.env.DB.prepare(
      'SELECT s.slot_start_utc FROM event_slots s JOIN events e ON e.id = s.event_id WHERE e.slug = ? ORDER BY s.slot_start_utc',
    ).bind(slug).all();
    await h.env.DB.prepare('UPDATE discord_events SET card_updated_at = NULL').run();
    const vote = await availabilityHandler(h.ctx(h.json(`/api/events/${slug}/participants/${pid}/availability`, 'PUT',
      { slot_start_utc: [slots[2].slot_start_utc] }, { 'X-Participant-Id': pid, 'X-Edit-Token': editToken }), { slug, participant_id: pid }));
    assert.equal(vote.status, 200);
    await h.settle();
    assert.match(h.sent('PATCH').at(-1).body.content, /1 voted · best so far: \w{3} \d+ \w{3}, 19:00\nVoted: Bob\n/);

    // Renaming on the website reaches the channel too.
    const renamed = await eventHandler(h.ctx(h.json(`/api/events/${slug}`, 'PATCH', { title: 'Board games' }, { 'X-Organizer-Token': organizerToken }), { slug }));
    assert.equal(renamed.status, 200);
    await h.settle();
    assert.match(h.sent('PATCH').at(-1).body.content, /^\*\*📅 Board games\*\*/);

    // Closing voting edits the card and announces the final time once.
    await lockHandler(h.ctx(h.json(`/api/events/${slug}/lock`, 'POST', { slot_start_utc_list: [slots[2].slot_start_utc] }, { 'X-Organizer-Token': organizerToken }), { slug }));
    await h.settle();
    assert.match(h.sent('PATCH').at(-1).body.content, /✅ Board games\*\*\nFinal time: \w{3} \d+ \w{3}, 19:00/);
    const announcement = h.sent('POST').at(-1);
    assert.match(announcement.body.content, /✅ Board games\*\*\nFinal time: .*19:00 \(Europe\/Kyiv\)$/);
    assert.equal(announcement.body.message_reference.message_id, '900000000000000000');
  } finally {
    h.restore();
  }
});

test('outside a server channel the command points to the website and stores nothing', { skip }, async () => {
  const h = await harness();
  try {
    const response = await h.command('Solo', { guild_id: undefined, member: undefined, user: ANN });
    const body = await response.json();
    assert.equal(body.data.flags, 64);
    assert.equal(body.data.components[0].components[0].url, 'https://whenwemeet.io');
    assert.equal(h.calls.length, 0);
    assert.equal((await h.env.DB.prepare('SELECT COUNT(*) AS n FROM discord_setups').first()).n, 0);
  } finally {
    h.restore();
  }
});

test('when the bot cannot post in the channel, the creator is told how to fix it', { skip }, async () => {
  const h = await harness();
  globalThis.fetch = async () => new Response('{"message":"Missing Access"}', { status: 403 });
  try {
    const body = await (await h.command('Locked channel')).json();
    assert.match(body.data.content, /Send Messages/);
    assert.equal((await h.env.DB.prepare('SELECT COUNT(*) AS n FROM discord_setups').first()).n, 0);
  } finally {
    h.restore();
  }
});

test('web creates without a Discord link are unchanged; a bad link is refused before anything is stored', { skip }, async () => {
  const h = await harness();
  try {
    const plain = await h.createFrom(undefined);
    assert.equal(plain.status, 201);
    assert.equal((await plain.json()).posted_to_discord, undefined);
    assert.equal((await h.createFrom('not a valid id!')).status, 400);
    assert.equal((await h.createFrom('AAAAAAAAAAAAAAAAAAAAAA')).status, 409);
    assert.equal((await h.env.DB.prepare('SELECT COUNT(*) AS n FROM events').first()).n, 1);
  } finally {
    h.restore();
  }
});

test('user text cannot add links, headings or mentions to a card', () => {
  assert.equal(escapeMarkdown('[free](https://evil.example) @everyone # big'),
    '\\[free\\]\\(https\\://evil.example\\) \\@everyone \\# big');
});
