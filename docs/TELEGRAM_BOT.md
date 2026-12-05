# Telegram bot

`functions/api/telegram.js` is a Telegram bot webhook. It stays off (404) until both
`TELEGRAM_BOT_TOKEN` and `TELEGRAM_WEBHOOK_SECRET` are set, so deploying the code changes nothing.

## What it does (release 1)

In a private chat:

1. `/new` → "What is the event?" → the user sends a title.
2. First time only: timezone buttons (suggested from the Telegram app language) or a typed IANA name.
   It is remembered; `/timezone` changes it.
3. "Which days?" → Next 7 days / Next work week / This weekend.
4. "What times?" → Morning / Afternoon / Evening / Daytime / Any time.
5. The bot creates the event (same `createEvent()` as the website) and replies with the share link,
   a **Share to a chat** button and the private organizer link.

In a group, `/new` only answers with a button to the private chat, so the organizer link never lands
in the group. Other commands: `/help`, `/cancel`, `/deletemydata`.

## Data and limits

- One D1 row per Telegram user (`telegram_drafts`): current step, title and dates of an unfinished
  event, timezone, and create times from the last 24 h. No names, no messages, no organizer tokens.
  `/deletemydata` deletes the row.
- Rate limits match web creates (2 per 30 s, 6 per 10 min, 12 per hour, 20 per day) but are counted in
  that D1 row, not KV: KV allows 1,000 writes a day on the free tier.
- Usage counter `events_created_telegram` (also counted in `events_created`).
- The webhook always answers 200 after the secret check: Telegram retries anything else, which could
  repeat a create. A double tap on the last button cannot create two events.

## Setup (operator, once)

1. Apply the table: `npx wrangler d1 execute whenwemeet-db --remote --file=db/migrations/2026-12-05-telegram-drafts.sql`
2. In @BotFather:
   - `/newbot`: name `whenwemeet.io`, username of your choice ending in `bot` (no "Telegram" in either).
   - `/setdescription`: `Find a time that works for everyone. Send /new, name your event, pick days and times, then share one link. No signup.`
   - `/setabouttext`: `Group scheduling in one link. Free, no signup. whenwemeet.io`
   - `/setcommands`:
     ```
     new - Create an event
     timezone - Change your timezone
     cancel - Stop creating an event
     help - How it works
     deletemydata - Delete what the bot stores about you
     ```
   - Keep privacy mode on (`/setprivacy` → Enable): in groups the bot only sees commands.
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
     -d 'allowed_updates=["message","callback_query"]' \
     -d drop_pending_updates=true
   curl -s "https://api.telegram.org/bot$TELEGRAM_BOT_TOKEN/getWebhookInfo"
   ```
5. Check: send `/new` to the bot and create an event.

To turn the bot off, delete the webhook (`deleteWebhook`) or remove the secrets.

## Next releases (from the PM, UX, UI and PO review)

- **R2, inline mode** (the highest-reach surface): typing `@bot Friday dinner` in any chat posts an
  event card with a Vote button, without adding the bot to the group. The event is created when the
  result is chosen (inline feedback), never per keystroke; the organizer link goes only to the
  creator's private chat. Then keep the card live ("6 voted · best: Thu 19:00", throttled) and post
  one message when the final time is picked.
- **R3, Mini App**: open the existing site inside Telegram (theme colours, MainButton, BackButton),
  vote with the Telegram identity instead of typing a name, `shareMessage` to post into a chat.
  Needs: loading `telegram-web-app.js` only inside Telegram, `initData` HMAC validation on the server,
  and allowing `https://web.telegram.org` in `frame-ancestors` (today `_headers` sends
  `X-Frame-Options: DENY`, which blocks Telegram Web).
- Store listing is unlikely (it expects Telegram Stars payments); growth comes from cards spreading
  between groups.
