// Links an event created on the website to the Discord channel card it was set up from.
// Kept apart from _discord.js so POST /api/events loads no Discord code it does not use.
import { now } from './_helpers.js';
import { discordEnabled, refreshDiscordCard } from './_discord.js';

const SETUP_ID_RE = /^[A-Za-z0-9_-]{16,32}$/;
const none = { setup: null, restore: async () => {} };

/**
 * Claims (deletes) the setup row for `setupId`, so it can be used once. Returns { setup,
 * restore } or { error, status }. No id: nothing to do.
 */
export async function claimDiscordSetup(env, setupId) {
  if (setupId === undefined || setupId === null || setupId === '') return none;
  if (!discordEnabled(env)) return none;
  if (typeof setupId !== 'string' || !SETUP_ID_RE.test(setupId)) return { error: 'Invalid Discord setup link', status: 400 };
  const setup = await env.DB.prepare('DELETE FROM discord_setups WHERE id = ? RETURNING *').bind(setupId).first();
  if (!setup) return { error: 'This Discord setup link was already used or has expired. Run /whenwemeet again.', status: 409 };
  const restore = () => env.DB.prepare(
    'INSERT OR IGNORE INTO discord_setups (id, guild_id, channel_id, message_id, creator_id, title, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
  ).bind(setup.id, setup.guild_id, setup.channel_id, setup.message_id, setup.creator_id, setup.title, now()).run();
  return { setup, restore };
}

/** Records the event's channel card and turns it into the event card. */
export async function linkDiscordEvent(context, setup, eventId) {
  await context.env.DB.prepare(
    'INSERT INTO discord_events (event_id, guild_id, channel_id, message_id, creator_id) VALUES (?, ?, ?, ?, ?)',
  ).bind(eventId, setup.guild_id, setup.channel_id, setup.message_id, setup.creator_id).run();
  refreshDiscordCard(context, eventId, { force: true });
}
