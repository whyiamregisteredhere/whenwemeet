# Discord bot

`/whenwemeet [title]` in a server channel plans a meeting for that channel. It is the Telegram
group card ([TELEGRAM_BOT.md](TELEGRAM_BOT.md)) on Discord, built on the same event: the event
is created by `createEvent()`, opened at `/e/:slug`, and voted, changed and closed through the
same API, so an event works the same from the website, Telegram and Discord.

It stays off (404) until `DISCORD_APP_ID`, `DISCORD_PUBLIC_KEY` and `DISCORD_BOT_TOKEN` are set.

## Flow

1. Someone runs `/whenwemeet Game night` in a channel. Discord calls `POST /api/discord` (signed
   with Ed25519; unsigned or stale requests get 401).
2. The bot posts a card in the channel ("Ann is choosing the times") and answers the person
   privately (ephemeral) with a **Set up** link: `/?discord_setup=<id>&title=...`. The random
   setup id is the capability: only the person who ran the command sees it.
3. The link opens the normal create form with the title filled in. Create sends
   `discord_setup` with `POST /api/events`; the server claims the setup once (a second use gets
   409), creates the event and links it in `discord_events`.
4. The card becomes the event card: title, how many voted and the best time so far, voters'
   names (not for anonymous events), and a **Vote** button to `/e/:slug`.
5. Every change that a card shows (votes, renames, day changes, closing) goes through
   `eventChanged()` in `functions/api/_platforms.js`, which refreshes the Discord and Telegram
   cards (at most once per 10 s per event for votes). Closing also posts the final time as a
   reply to the card, with an **Add to calendar** button.

Outside a server channel (DMs) the command only links to the website.

## Data

- `discord_setups`: a pending card (server, channel, message, creator's Discord ID, title).
  Deleted when used, or after 7 days.
- `discord_events`: event → channel card and creator. Deleted with the event (retention or
  delete).
- Only Discord IDs are stored: no names, no message contents. The privacy page says so.

## Safety

- Request signatures are checked on every call; the body is capped at 64 KB.
- User text on cards (titles, voter names) is escaped, so it cannot add links, headings or
  mentions, and every bot message sets `allowed_mentions: { parse: [] }` (no pings).
- No gateway connection and no always-on process: the bot is a Pages Function and fits the
  Workers Free plan. Bot API errors are logged and never fail the user's request.

## Setup (operator, once)

1. Discord Developer Portal → New Application. Copy the **Application ID** and **Public Key**
   (General Information) and reset the **Bot** token. Put them in `deploy/.env.prod` as
   `DISCORD_APP_ID`, `DISCORD_PUBLIC_KEY`, `DISCORD_BOT_TOKEN`. Keep privileged intents off.
2. `tools/discord_setup.sh schema` creates the tables in production D1.
3. `tools/discord_setup.sh secrets` stores the three values as Pages production secrets; they
   apply from the next deployment.
4. After that deployment: `tools/discord_setup.sh invite` prints the Interactions Endpoint URL
   (`https://whenwemeet.io/api/discord`). Paste it in General Information and save; Discord
   checks it right away.
5. `tools/discord_setup.sh register` registers `/whenwemeet` (global; can take a minute).
6. Open the install link from `invite` to add the bot to a server. It needs View Channel, Send
   Messages and Embed Links in the channels where it is used.

To turn it off, clear the Interactions Endpoint URL or remove the secrets. To rotate the token,
reset it in the portal, update `deploy/.env.prod` and run `secrets` again.

## Tests

`node --test functions/tests/discord.test.mjs`: signatures (real Ed25519 keys), the channel flow
card → set up → create → vote → rename → close, DMs, missing channel permission, and escaping.
