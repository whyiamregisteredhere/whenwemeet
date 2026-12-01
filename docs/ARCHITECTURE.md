# Architecture

whenwemeet.io runs entirely on Cloudflare Pages. There is one deployable unit: the static
React app plus Pages Functions, backed by a D1 database and a KV namespace.

```
Browser (phone / tablet / desktop)
   │  https://whenwemeet.io            (when2meets.com and www → 301 redirect rules)
   ▼
Cloudflare Pages
   ├── static app: frontend/dist (React, Vite build)
   ├── /e/:slug, /s/:slug → functions/e|s/[slug].js  (index.html with link-preview tags)
   └── /api/*             → functions/api/**         (Pages Functions)
                               ├── D1 "whenwemeet-db"  (events, slots, participants, votes, …)
                               └── KV "RATE_LIMIT_KV"  (rate-limit counters)
```

## Frontend (`frontend/`)

- React 18 + Vite + Tailwind. Routes: create (`/`), event (`/e/:slug`), share redirect
  (`/s/:slug`), and static content pages.
- Talks to the API on the same origin (`src/api/client.ts`). Credentials are kept in
  `localStorage` per event and sent as headers; HttpOnly cookies are a fallback.
- Live updates use long-polling (`/api/events/:slug/long-poll`); there is no WebSocket or SSE.
- All visible text goes through `pick()` with translations in `src/lib/translations-locales/`.

## API (`functions/api/`)

- One file per route, following Pages Functions file-based routing; shared code in
  `_helpers.js` (auth, CORS, rate limits, Turnstile), `_utils.js` (slot generation, timezone
  conversion, ICS) and `_retention.js` (data deletion rules).
- Times are stored as UTC instants; slots are generated server-side from the organizer's
  local dates and hours in the event timezone.
- Tokens are random 32-byte values; only SHA-256 hashes are stored.
- Unknown `/api/*` paths return a JSON 404 (`functions/api/[[path]].js`).

## Data (`db/schema_d1.sql`)

`events` → `event_slots`, `participants` → `availability`, plus `event_locked_slots`,
`participant_event_hides` and `feedback` (`groups`/`group_events` are unused). Child rows use
`ON DELETE CASCADE`; D1 enforces foreign keys.

Retention: one-time events are deleted 14 days after their last date, recurring events after
60 days without visits. `events.expires_at` holds the deletion date and is indexed: cleanup
runs in the background on event creation and on a share of reads, and only reads rows that
are due (re-checking the policy before deleting). Visits update the row at most once an
hour. An expired event is deleted when opened.

## Flows

1. **Create**: `POST /api/events` validates input, generates slots, stores hashes, returns the
   slug and organizer token; the app saves the token locally.
2. **Join and vote**: `POST …/participants` returns an edit token; votes are saved with
   `PUT …/participants/:id/availability` (debounced, replaces the full set).
3. **Watch**: other viewers' long-poll requests see the new revision and refresh.
4. **Close**: the organizer calls `POST …/lock`; everyone sees the final answer and can add it
   to a calendar (`…/ics`).

## Security

- No accounts; per-event bearer secrets (see [API_REFERENCE.md](API_REFERENCE.md)).
- Rate limits in KV on create, join, vote and feedback; optional Cloudflare Turnstile.
- Parameterized D1 queries only. Contact details and organizer notes are returned only to
  the organizer.

## Testing

See [UI_TEST_STRATEGY.md](UI_TEST_STRATEGY.md): Node tests for Functions, Vitest unit tests,
a mocked Playwright suite, and a real-stack Playwright suite (Pages Functions + local D1)
across phones, tablets and desktops.
