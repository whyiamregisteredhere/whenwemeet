# Cloudflare Free Tier Load Audit

Last reviewed: 2026-05-23

## Short answer

You cannot guarantee that Cloudflare free tier will absorb a traffic spike.
You can only:

- keep static traffic off Functions
- keep write traffic rate-limited
- minimize wasteful polling
- measure real request cost per user flow
- define an upgrade threshold before a public spike

## Current routing audit

### Good news

This repo does **not** have a catch-all Pages Function or middleware layer.
There is no `_middleware.js`, no catch-all function file, and no `_routes.json` override forcing broad dynamic handling.

That means Cloudflare Pages Functions are only invoked for the file-routed function paths under `functions/api/...`.

Practical result:

- marketing pages stay static
- SEO pages stay static
- normal document requests for `/`, `/why-whenwemeet`, `/alternatives/...`, `/guides/...` do not consume Function quota by default
- Function quota is mostly consumed by `/api/*`

### What actually hits Functions

The frontend client uses these API routes directly:

- `POST /api/events`
- `GET /api/events/:slug`
- `GET /api/events/:slug?view=compact`
- `POST /api/events/:slug/participants`
- `PUT /api/events/:slug/participants/:participant_id/availability`
- `GET /api/events/:slug/long-poll`
- plus organizer/share/lock/reminders/supporting routes

## Free-tier risk model

## Cloudflare limits that matter

### 1. Static assets

Static Pages assets are not the bottleneck.

### 2. Pages Functions / Workers requests

Pages Functions count against Workers free usage.
Free-tier docs describe a daily request cap of roughly `100,000 requests/day`, resetting at midnight UTC.

### 3. D1 write/read pressure

D1 is the real hot-path bottleneck under bursty write traffic.
One hot event with many simultaneous votes is more dangerous than many passive page views.

## Real request-budget model

The right way to think about free tier is not `users/day`.
It is `Function requests/day`.

### Flow A: one organizer creates and opens an event

Typical cost:

1. `POST /api/events` = 1
2. `GET /api/events/:slug` after create/open = 1
3. optional organizer reload = 1

Estimated subtotal:

- light case: `2`
- more realistic case: `3`

### Flow B: one participant joins and votes once

Typical cost:

1. `GET /api/events/:slug` on open = 1
2. `POST /api/events/:slug/participants` = 1
3. `PUT /api/events/:slug/participants/:participant_id/availability` = 1
4. reload or return visit = 1

Estimated subtotal:

- light case: `3`
- more realistic case: `4`

### Flow C: participant changes vote more than once

Add:

- each additional vote replace = `1`
- each reload/reopen = `1`

### Flow D: organizer watches live responses

This is the biggest quota amplifier.

Each long-poll request is still a Function request, even if it mostly waits.
If the organizer page remains open and long-polls repeatedly, daily request burn can become meaningful quickly.

Example:

- one organizer tab performing one long-poll roughly every 25 seconds
- about `144` requests/hour
- about `3,456` requests/day if left open continuously

That means a small number of persistent open tabs can consume noticeable free-tier quota even without heavy user growth.

## Practical daily capacity estimate

Assume the free limit is roughly `100,000 Function requests/day`.

### Light-use scenario

- organizer flow: `3`
- each participant: `4`
- 10 participants on one event = `3 + (10 * 4) = 43`

Ignoring long-poll and extra revisits:

- about `2,300` similar event lifecycles/day would fit inside `100,000`

### More realistic scenario with revisits and some long-poll

Example event:

- organizer create/open/reload: `3`
- organizer long-poll while watching responses for 20 minutes at about one request every 25s: about `48`
- 10 participants each at `4` requests: `40`
- 5 extra revisits across organizer/participants: `5`

Subtotal for one active event:

- about `96` Function requests

At that burn rate:

- about `1,040` similar active events/day reaches `100,000`

### Hot student/community spike scenario

If a post sends a lot of people to the same open event and many participants reopen pages or the organizer leaves the page open, free-tier budget shrinks faster than expected.

## Main conclusion

The weak point is not static page load.
The weak point is:

1. create/join/vote traffic bursts
2. organizer or participant repeated event opens
3. long-poll request volume
4. D1 write pressure on hot events

## What to do now

### 1. Keep Functions scoped only to `/api/*`

Current status: good enough already.
No immediate `_routes.json` change is required for quota isolation because the repo is already file-routed under `functions/api/...`.

### 2. Treat long-poll as expensive

Long-poll is useful, but on free tier it is a request-budget multiplier.

Recommendations:

- keep stream/long-poll degradation aggressive under load
- avoid unnecessary background polling when the tab is not active
- prefer shorter watcher sessions during public launches

### 3. Keep create/join/vote rate limits sharp

Current direction is correct:

- create limit stack
- join limit stack
- availability limit stack
- dedupe repeated availability writes

These controls protect both quota and D1.

### 4. Turn on Turnstile for anonymous writes

Especially for:

- create
- join
- feedback

This matters more on free tier because quota waste hurts faster.

### 5. Use a concrete upgrade threshold

Recommended threshold:

Upgrade before a public launch if any of these are true:

- you expect more than a few thousand active sessions in one day
- you expect one public Reddit / campus / Product Hunt spike
- you expect many users to keep event tabs open while watching updates
- you plan to rely heavily on live organizer observation during growth pushes

## Operational recommendation

### Safe-enough for free tier

- normal background usage
- small campus groups
- small friend-group, club, or study-group organic growth
- limited launch exposure

### Unsafe to trust on free tier

- unpredictable public launch spike
- viral Reddit attention
- repeated hot-event usage with many open watcher tabs
- many simultaneous participants on the same event without stronger paid capacity

## Rule of thumb

Free tier is fine for:

- proving the product
- running small launches
- learning which flows convert

Free tier is **not** the right place to promise resilience for unknown public spikes.

## Recommended operator checklist before promotion

1. `./tools/tests_release.sh`
2. `./tools/tests_full_after_gate.sh`
3. `./tools/smoke_live_prod_edge.sh`
4. confirm Turnstile is enabled for anonymous writes
5. confirm Cloudflare dashboard protections are enabled
6. watch live request count and D1 health during traffic spikes

## Suggested next improvement

Add a small metric or log-based note that estimates:

- requests per create
- requests per participant join+vote
- long-poll requests per organizer watch session

That will give you a real quota model instead of relying only on theoretical estimates.
