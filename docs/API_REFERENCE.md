# API Reference

The API is a set of Cloudflare Pages Functions under `functions/api/`, served from the same
origin as the app (`https://whenwemeet.io/api/...`). All responses are JSON. Unknown `/api/*`
paths return `404 {"error":"Not found"}`.

## Authentication

There are no accounts. Two kinds of secret are issued and checked per event:

| Credential | Issued by | Sent as | Grants |
| --- | --- | --- | --- |
| Organizer token | `POST /api/events` (`organizer_token`) | `X-Organizer-Token` header, or the `whenwemeet_org_<slug>` HttpOnly cookie (older `when2plan_org_<slug>` cookies are still read) | Edit, lock, delete the event; organizer view |
| Participant edit token | `POST /api/events/:slug/participants` (`edit_token`) | `X-Participant-Id` + `X-Edit-Token` headers, or the `whenwemeet_part_<slug>` HttpOnly cookie (older `when2plan_part_<slug>` cookies are still read) | Change that participant's name and votes |

Only SHA-256 hashes of tokens are stored. An optional voting passcode (8-128 characters) is
checked when a participant joins (`access_passcode` in the body).

## Endpoints

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| POST | `/api/events` | none (rate limited) | Create an event; returns `slug` and `organizer_token`. With `discord_setup` (from a Discord Set up link) the channel card becomes the event card and the answer has `posted_to_discord: true` |
| GET | `/api/events/slug-availability?slug=` | none | Check whether a custom link is free |
| GET | `/api/events/:slug` | optional organizer / participant | Event, slots, participants, heatmap; `my_availability*` for the current participant |
| PATCH | `/api/events/:slug` | organizer | Update title and settings |
| DELETE | `/api/events/:slug` | organizer | Delete the event and all its data |
| GET | `/api/events/:slug/long-poll?since_revision=&timeout_ms=` | none | Waits up to 20 s for a change; `{updated, revision}` |
| GET | `/api/events/:slug/ics` | none | Calendar file for the locked time |
| POST, PUT | `/api/events/:slug/lock` | organizer | Close voting and lock final times; PUT changes them |
| POST | `/api/events/:slug/duplicate` | organizer | Copy an event |
| POST | `/api/events/:slug/restore-organizer` | organizer token in body | Restore organizer access on another device |
| POST | `/api/events/:slug/participants` | passcode when set (rate limited) | Join; returns `participant_id` and `edit_token` |
| PATCH | `/api/events/:slug/participants/:id` | participant, or organizer for notes | Rename, contact, organizer note |
| PUT | `/api/events/:slug/participants/:id/availability` | participant (rate limited) | Replace all of that participant's votes |
| POST | `/api/events/:slug/participants/:id/hide` | participant | Hide the event from that participant's list |
| GET | `/api/templates` | none | Starter event templates |
| POST | `/api/discord` | Discord Ed25519 signature; 404 until configured | Discord interactions: `/whenwemeet` posts a channel card and sends its creator a private Set up link, see [DISCORD_BOT.md](DISCORD_BOT.md) |
| POST | `/api/telegram` | `X-Telegram-Bot-Api-Secret-Token`; 404 until configured | Telegram bot webhook, see [TELEGRAM_BOT.md](TELEGRAM_BOT.md) |
| POST | `/api/telegram/setup` | Telegram `init_data`; 404 until configured | What a group `/whenwemeet` card is for (title); only its creator may set it up |
| POST | `/api/telegram/create` | Telegram `init_data` (rate limited per Telegram user) | Create an event from the Mini App; with `setup_id` the group card becomes the event card |
| POST | `/api/telegram/next` | Telegram `init_data`, event creator only (rate limited per Telegram user) | Plan the next one: copy a group event a week or more later and post its card |

## Data retention

One-time events are deleted 14 days after their last date; recurring events after 60 days
without visits (`functions/api/_retention.js`). `expires_at` in responses is the deletion date.

## Errors

Errors are `{"error": "<message>"}` with a 4xx/5xx status. Rate-limited requests return 429.
