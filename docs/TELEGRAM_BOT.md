# Telegram bot and Mini App

whenwemeet.io works inside Telegram the way people already plan there: in the group chat.
The bot posts one card, the form opens as a Mini App (the website itself, inside Telegram), and the
card keeps showing who voted and the best time until the organizer picks the final time.

It stays off (404) until `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET` and
`TELEGRAM_BOT_USERNAME` are all set, so deploying the code changes nothing.

## How it works

In a group (the bot added once by anyone):

1. `/whenwemeet Friday dinner` → the bot posts a card: "📅 Friday dinner — Ann, tap Set up to pick
   the days and times" with a **Set up** button.
2. **Set up** opens the Mini App with the create form, title prefilled. Only the person who typed
   the command can use it; the card expires after 7 days.
3. On **Create**, the Mini App closes and the same card turns into the event card with a
   **🗳 Vote** button.
4. **Vote** opens the event in the Mini App. The name is prefilled from Telegram; nobody signs up.
5. The card updates as votes come in: "4 voted · best so far: Thu 12 Dec, 19:00" and
   "Voted: Ann, Bob, Cat, Dan" (the first six names, then "and N more"; no names for anonymous
   events). Seeing who is in nudges whoever is not. At most one edit per 10 seconds per event,
   well inside Telegram's limits.
6. The organizer picks the final time on the event page, as on the website. The card becomes
   "✅ Friday dinner — Final time: Thu 12 Dec, 19:00" with **📆 Add to calendar**, and the bot
   replies to it once so the group gets a notification.

Repeating plans (weekly football, game night): the decided card has **🔁 Plan the next one**.
For the event's creator it posts a new card under the old one with the same title, days, times
and settings, moved by whole weeks to the next future date (recurring events keep their
weekdays), and closes; there is nothing to fill in. Anyone else is told only the creator can.
One next event per card.

In forum groups, every answer stays in the topic where the command was typed.

Managing the group's events: `/events` lists the 10 latest events made in that group, each with its
status (votes and best time, or the final time) and a button to open it. Organizer tools (edit,
final time, close voting) are the event page's own, unlocked by the organizer's stored access.

In a private chat the bot offers **📅 Create event** (the Mini App form; share the link with
Telegram's chat picker) and **➕ Add to a group**. `/deletemydata` unlinks the user's Telegram ID
from their events and drops their unused cards.

Commands addressed to other bots (`/events@otherbot`) are ignored. With privacy mode on, the bot
only receives commands in groups, never the chat's messages.

## How the Mini App fits the website

- `frontend/src/lib/telegram.ts` loads `telegram-web-app.js` only when Telegram opened the page
  (`tgWebAppData` in the URL hash); on the website it does nothing.
- Start links: `s_<setup>` opens the create form for a group card, `e_<slug>` opens an event,
  `n_<slug>` plans the next one.
- Follows Telegram's light or dark theme; haptic feedback on create.
- Organizer and voter access is mirrored to Telegram CloudStorage, so it follows the user to their
  other devices instead of living only in one webview's localStorage.
- `/api/telegram/setup`, `/api/telegram/create` and `/api/telegram/next` check Telegram's signed `initData` (HMAC with the
  bot token, at most 24 h old). No Turnstile inside Telegram: the signed identity is the check.
- Telegram Web shows Mini Apps in an iframe, so `_headers` and the share-preview function send
  `frame-ancestors 'self' https://web.telegram.org` instead of `X-Frame-Options: DENY`.

## Data and limits

- `telegram_setups`: a pending card (chat, message, creator's Telegram ID, title). Deleted when used
  or after 7 days. Plan the next one also leaves a row here (`n_<event id>`) so a card makes at
  most one next event; it goes after 7 days too.
- Voters' names on the card are the names they typed on the event page, which anyone with the
  event link can already see.
- `telegram_events`: which group card shows which event (chat and message IDs), the creator's
  Telegram ID and when the card was last edited. Deleted with the event (`ON DELETE CASCADE`).
- The bot stores no names, no chat messages and no organizer tokens.
- Rate limits match web creates (2 per 30 s, 6 per 10 min, 12 per hour, 20 per day), counted per
  Telegram user from `telegram_events` in D1, not KV: KV allows 1,000 writes a day on the free tier.
- Usage counter `events_created_telegram` (also counted in `events_created`).
- The webhook always answers 200 after the secret check, because Telegram retries anything else.
  A card is claimed atomically, so a double tap cannot create two events.

## Setup (operator, once)

1. Apply the tables:
   `npx wrangler d1 execute whenwemeet-db --remote --file=db/migrations/2026-12-05-telegram.sql`
2. In @BotFather:
   - `/newbot`: name `whenwemeet.io`, a username of your choice ending in `bot`.
   - `/setdescription`: `Find a time that works for the group. Type /whenwemeet in a group, pick days and times, everyone taps when they are free. No signup.`
   - `/setabouttext`: `Group scheduling in your chat. Free, no signup. whenwemeet.io`
   - Bot Settings → Configure Mini App → Main Mini App URL: `https://whenwemeet.io/`
   - `/setcommands`:
     ```
     whenwemeet - Plan a time with this group
     events - This group's events
     help - How it works
     deletemydata - Unlink your Telegram ID
     ```
   - Keep privacy mode on (`/setprivacy` → Enable) and groups allowed (`/setjoingroups` → Enable).
   - Privacy policy URL: `https://whenwemeet.io/privacy`.
3. Cloudflare Pages → whenwemeet → Settings → Variables and secrets (Production):
   - `TELEGRAM_BOT_TOKEN` (secret) from BotFather
   - `TELEGRAM_WEBHOOK_SECRET` (secret): `openssl rand -hex 32`
   - `TELEGRAM_BOT_USERNAME` (plain text), without `@`

   Then redeploy (or push to main).
4. Point Telegram at the webhook:
   ```bash
   curl -s "https://api.telegram.org/bot$TELEGRAM_BOT_TOKEN/setWebhook" \
     -d url=https://whenwemeet.io/api/telegram \
     -d secret_token="$TELEGRAM_WEBHOOK_SECRET" \
     -d 'allowed_updates=["message"]' \
     -d drop_pending_updates=true
   curl -s "https://api.telegram.org/bot$TELEGRAM_BOT_TOKEN/getWebhookInfo"
   ```
5. Check: add the bot to a test group, type `/whenwemeet Test`, set it up, vote, pick a final time.

To turn the bot off, delete the webhook (`deleteWebhook`) or remove the secrets.

## Next

- My events in the private chat across groups, and `/events` split into voting and decided.
- A reminder before the final time (needs a small Worker on a cron trigger).
- **Inline mode** (reach without adding the bot): `@bot Friday dinner` in any chat posts the same
  card. Needs inline feedback so an event is created only for the chosen result.
- A store listing is unlikely (it expects Telegram Stars payments); growth comes from cards seen
  in groups.
