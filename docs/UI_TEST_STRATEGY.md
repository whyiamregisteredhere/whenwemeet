# UI test strategy

Goal: every release keeps the main path (create → share → vote → see the best time → close)
correct on the phones people actually use, in every timezone, against the code that really
runs on whenwemeet.io.

## The three layers

| Layer | What it proves | Backend | Command |
|---|---|---|---|
| Unit (Vitest, `node --test`) | Logic: date keys, timezone math, API client contract, stats | none / fakes | `cd frontend && npm test -- --run`, `node --test functions/tests/*.test.mjs` |
| E2E contracts (`frontend/e2e`) | UI behaviour, many edge cases, fast | **mocked** (`e2e/support/mockApi.ts`) | `npm run test:e2e:contracts` |
| **E2E real stack (`frontend/e2e-edge`)** | The product works end to end as shipped | **production Pages Functions + fresh local D1** | `npm run test:e2e:edge` |

Production runs only on Cloudflare Pages (static app + `functions/api/*` + D1 + KV).
The mocked suite is useful for speed, but it can agree with the UI while production does
not: every bug listed below passed the mocked suite. Treat a feature as done only when it
has at least one real-stack test.

`tools/e2e_edge_server.sh` builds the frontend, creates a throwaway Pages project outside
the repo (so production bindings and local secrets are never loaded), applies
`db/schema_d1.sql` to a fresh local D1, and serves it with `wrangler pages dev`.
Rate limiting (KV) and Turnstile are off there; both have their own Functions tests.

## Device and timezone matrix (real stack)

Every real-stack test runs on all four projects in `playwright.edge.config.ts`:

- `iphone-safari` (WebKit, iPhone 14), `android-chrome` (Pixel 7),
  `ipad-safari` (WebKit, iPad Pro 11), `desktop-chrome`.

Users in one test get separate browser contexts with their own timezone. Always include at
least one timezone east of UTC (Berlin, Tokyo) and one beyond +12h (Auckland), plus an
evening-in-the-Americas case: these are where day-boundary bugs live.

## What every real-stack test enforces

- No uncaught page errors and no console errors (`expectNoErrors`).
- No raw technical text on screen: HTML, `HTTP 500`, SQL errors, `NaN`, `[object Object]`
  (`expectNoRawErrorText`).
- State is verified twice: in the UI **and** through the API (what was saved is what was shown).
- Reloads in the middle of flows keep the user's state.

## Flow inventory

Correct flows (`create-dates`, `lifecycle`, `quality` specs):

- One-time dates picked in Tokyo, Berlin, Los Angeles, Auckland are exactly the dates created,
  and the voter grid shows those weekdays.
- Organizer + voters in three timezones vote on the same instant; counts are exact; closing
  voting shows the final answer to everyone and freezes voting.
- A vote survives reload; tapping cycles and can fully clear it.
- Results: three voters with mixed "can make" / "if needed" votes produce exact per-slot counts.
- First visit: title, event type, date picker and one primary Create button are visible;
  primary controls are thumb-sized; no sideways scrolling.
- Metadata as crawlers see it (no JavaScript): home is indexable with title, description,
  canonical, Open Graph image; shared `/e/<slug>` and `/s/<slug>` links preview with the event
  title and are `noindex`.

Incorrect flows (`invalid-flows` spec):

- Unknown event link → friendly "Event not found".
- Unknown `/api/*` path → JSON 404, never the app HTML.
- Voting without a name is blocked with a clear message and creates nothing.
- Voters never see organizer controls; organizer API calls without the token are refused.
- Wrong passcode → clear error, nothing saved; the right passcode then saves the kept draft.
- Bad create input (slug, duration, missing timezone) → 400 with a message.
- Server/edge failure (HTML 502) → plain-language message.
- Event past retention (one-time: 14 days after its last date) → deleted on open, link shows "Event not found"
  (`retention` spec; cascade of votes and names is covered in `functions/tests/retention.test.mjs`).

## Adding a test

1. Put new user flows in `frontend/e2e-edge/` using the helpers in `support.ts`.
2. Assert the outcome in the UI and through the API.
3. Run `npm run test:e2e:edge` (all four devices) before pushing; it takes about a minute.
4. If the mocked suite needs the same scenario, check `mockApi.ts` returns what production
   returns (field names, error text, status codes). `functions/tests/api-contract.test.mjs` runs
   the client's requests against the real handlers on the real schema; add new endpoints there.
   A request the mock does not handle fails the test ("Unhandled route in e2e/support/mockApi.ts").
5. Parallel worktrees: give each its own `PW_EDGE_PORT`, `PW_EDGE_STATE_DIR` and
   `PW_EDGE_BUILD_DIR`; the defaults are shared and one run wipes the other's server.

## Bugs this suite found (fixed with tests)

| Bug | Who it hit | Fix |
|---|---|---|
| Create-page calendar used UTC date keys | Everyone east of UTC got the wrong day; Americas evenings defaulted to tomorrow (possibly in an invisible next month) | Local date keys in `CreateEventPage.tsx` |
| Server timezone conversion wrapped offsets > +12h | New Zealand (summer), Tonga, Kiribati, Chatham: every slot a day late | `buildDateTimeUTC` in `functions/api/_utils.js`, DST-safe |
| Returning voter saw an empty grid after reload | Every returning voter (vote was saved but not shown) | API returns `my_availability*` |
| Live updates never arrived; tabs polled ~2x/second | Every open event page (Cloudflare request quota, battery) | Long-poll contract aligned, server holds requests, real change fingerprint |
| Vote/lock saves relied only on a `Secure` HttpOnly cookie | Safari on some setups, in-app browsers, blocked cookies ("Unauthorized") | Credentials sent as headers |
| A failed join (wrong passcode, 429, offline) blocked all later saves until reload | Voters who mistyped a passcode or lost signal | `useVoting` releases the in-flight save |
| Unknown `/api/*` returned the app HTML with 200 | SSE connection loop, broken "PNG export" downloads | `functions/api/[[path]].js` JSON 404 |
| Client and mock followed the deleted Go API: rename answered `{ ok }`, name edit sent the token in the body, organizer link ignored its token | Organizers renaming events (crash), voters fixing their name, organizers on a second device | API returns `{ event }` / `{ participant }`, restore reads the body token; `organizer-tools` spec, `api-contract.test.mjs` |
| SSE opened against an endpoint that does not exist in production | Every event page (console error, wasted connection) | SSE opt-in via `VITE_ENABLE_SSE` (Go backend only) |
| Raw HTML error page rendered as the error message | Anyone hitting an edge failure | Friendly messages in `api/client.ts` |
| Shared links previewed as a bare "whenwemeet.io" | Every share in chat apps | `functions/e|s/[slug].js` link previews, home `og:image` |
| `user-scalable=no` blocked pinch-zoom | Low-vision users (WCAG 1.4.4) | Removed |

## Known UX issues (not yet changed; product decisions)

- Desktop and touch devices vote differently: touch cycles states per tap, desktop requires
  choosing a "paint" type first. Consider one model everywhere.
- Tablet and desktop create page: the Create button is below the fold (phones have a sticky bar).
- Event page repeats guidance: event timezone appears up to three times, tap instructions
  twice, and an empty card renders under the header on mobile.
- Passcode errors show twice (banner and inline); server wording differs from the mock's.
- Mobile slot buttons have no accessible name (screen readers read "09:00-09:30P0").
