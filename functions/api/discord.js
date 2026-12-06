// POST /api/discord — Discord Interactions endpoint (HTTP only: no gateway, no always-on bot).
//
// /whenwemeet [title] in a server channel: the bot posts a card in the channel, and only the
// person who ran the command gets a "Set up" link to the website's create form. The setup id in
// that link is the capability; whoever creates the event with it turns the card into the event
// card (functions/api/events.js). See docs/DISCORD_BOT.md.
import { errorResponse, now } from './_helpers.js';
import { discordApi, discordEnabled, setupCard, verifyDiscordRequest } from './_discord.js';

const PING = 1;
const APPLICATION_COMMAND = 2;
const PONG = 1;
const CHANNEL_MESSAGE = 4;
const EPHEMERAL = 64;
const SETUP_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_BODY = 64 * 1024;

const reply = (data) => new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json' } });
const privately = (content, components) => reply({
  type: CHANNEL_MESSAGE,
  data: { content, flags: EPHEMERAL, allowed_mentions: { parse: [] }, ...(components ? { components } : {}) },
});

function newSetupId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function onRequest(context) {
  const { request, env } = context;
  if (!discordEnabled(env)) return errorResponse('Not found', 404, request);
  if (request.method !== 'POST') return errorResponse('Method not allowed', 405, request);

  const raw = await request.text();
  if (raw.length > MAX_BODY) return errorResponse('Request too large', 413, request);
  const signed = await verifyDiscordRequest(
    env.DISCORD_PUBLIC_KEY,
    request.headers.get('X-Signature-Ed25519'),
    request.headers.get('X-Signature-Timestamp'),
    raw,
  );
  if (!signed) return new Response('Bad signature', { status: 401 });

  let interaction;
  try { interaction = JSON.parse(raw); } catch { return errorResponse('Invalid body', 400, request); }
  if (interaction.type === PING) return reply({ type: PONG });
  if (interaction.type !== APPLICATION_COMMAND || interaction.data?.name !== 'whenwemeet') {
    return privately('Unknown command.');
  }

  const origin = env.APP_ORIGIN || 'https://whenwemeet.io';
  const user = interaction.member?.user || interaction.user;
  const titleOption = (interaction.data.options || []).find((o) => o.name === 'title');
  const title = String(titleOption?.value || '').trim().slice(0, 100) || 'Meeting';

  // Outside a server channel there is no group card to keep: plan on the website.
  if (!interaction.guild_id || !interaction.channel_id || !user?.id) {
    return privately('Plan it on the website and share the link:', [
      { type: 1, components: [{ type: 2, style: 5, label: 'Create event', url: origin }] },
    ]);
  }

  // Setups nobody finished within a week are dropped (cheap: indexed, usually nothing to do).
  await env.DB.prepare('DELETE FROM discord_setups WHERE created_at < ?')
    .bind(new Date(Date.now() - SETUP_TTL_MS).toISOString()).run();

  const posted = await discordApi(env, 'POST', `/channels/${interaction.channel_id}/messages`, setupCard(title, user.id));
  if (!posted?.id) {
    return privately('I cannot post in this channel. Give the whenwemeet app "View Channel" and "Send Messages" here, then try again.');
  }

  const setupId = newSetupId();
  await env.DB.prepare(
    'INSERT INTO discord_setups (id, guild_id, channel_id, message_id, creator_id, title, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
  ).bind(setupId, interaction.guild_id, interaction.channel_id, posted.id, user.id, title, now()).run();

  const setupUrl = `${origin}/?discord_setup=${setupId}&title=${encodeURIComponent(title)}`;
  return privately(
    'Pick the dates and times. When you tap Create, the card in the channel becomes the vote.',
    [{ type: 1, components: [{ type: 2, style: 5, label: 'Set up', url: setupUrl }] }],
  );
}
