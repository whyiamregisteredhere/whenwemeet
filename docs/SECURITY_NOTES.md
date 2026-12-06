# Security Notes

A short operator summary: where the risks are and what the code does about them. The API is
Cloudflare Pages Functions (`functions/api/`) on D1, within the Workers Free plan.

## Access model

- No accounts. An event is reached by its slug (random 128-bit by default; custom slugs are
  validated and can be guessed if short or common).
- Organizer actions need the organizer token; editing a participant needs that participant's
  edit token. Tokens are 256-bit, only their hashes are stored, and comparisons are
  constant-time. Cookies are `HttpOnly; Secure; SameSite=Lax`; the client also sends tokens
  as headers.
- **Anyone with the link can read the event**: title, participant names and votes. Contacts
  and organizer notes are organizer-only. A voting passcode only gates joining and voting; it
  does not hide names or votes, and the create form says so.
- Anonymous events store no names.

## Input handling

- Request bodies are capped (128 KB); every string, list and number is bounded and validated
  on the server (`functions/api/_validate.js`). Queries use bound parameters only.
- User text is rendered as text. Share pages and link previews escape it through
  HTMLRewriter.

## Abuse and free-tier budget

The realistic attack is spending the daily free-tier quota (D1: 100,000 rows written and
5,000,000 rows read a day), which would stop writes for everyone until the next day.

- Rate limits (create, join, vote save, lock) count in the D1 `rate_limits` table, one row
  write per check. KV (1,000 writes a day) is only a fallback when D1 cannot count; KV
  errors fail open.
- Vote saves write only the rows that changed, and each address has a daily budget of
  30,000 vote rows written.
- Changing the locked time writes nothing when nothing changed, is rate-limited per event,
  is capped at 20 times, and posts to a linked Telegram group only when the final time is new.
- Turnstile is supported on create and join and is off unless `TURNSTILE_ENABLED=true`.

Known gaps:

- Reads are not rate-limited. A very large event (thousands of slots and 100 participants)
  makes every page load and long-poll check read hundreds of thousands of rows.
- `GET /api/events/slug-availability` reports whether a custom slug is taken, without a rate
  limit.

## What to watch in production

- D1 rows written and read per day against the free limits (Cloudflare dashboard).
- 429 spikes on create, join and vote save; repeated writes from one address or one event.
- Telegram webhook errors and Discord API errors (`discord api error` in logs), if the bots are configured.

## Passcode guidance

Use a passcode of at least 12 characters, random or phrase-based, not reused elsewhere.
Passcodes are hashed before storage; the join rate limit is the only throttle on guessing.
