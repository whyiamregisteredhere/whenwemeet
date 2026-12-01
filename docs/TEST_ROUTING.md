# Test Routing

This file tells contributors and coding agents which commands to run for which surface.

For a quick production-quality summary, see [docs/PRODUCTION_QUALITY_CHECKLIST.md](docs/PRODUCTION_QUALITY_CHECKLIST.md).

The goal is to avoid two bad defaults:

- running too little and missing regressions
- running the entire world for a narrow UI edit

## Fast rule

Choose the narrowest command that still matches the edited surface.

If the change crosses frontend, backend, and deploy behavior, use the broader command.

For UI bugs and feature triage, do not validate only one viewport.
Default comparison:

- desktop
- narrow phone
- common phone

Add tablet/iPad when the surface is layout- or interaction-sensitive.

## Real-stack E2E (production code path)

The default Playwright suite uses a mocked API. For anything touching create, voting,
results, auth, timezones or `functions/`, also run the real-stack suite (Pages Functions +
local D1, iPhone/Android/iPad/desktop):

```bash
cd frontend && npm run test:e2e:edge
```

See [docs/UI_TEST_STRATEGY.md](docs/UI_TEST_STRATEGY.md).

## Release confidence

Use this when you need confidence in the real product lifecycle instead of full browser inventory:

```bash
./tools/tests_release.sh
```

It covers:

- backend-go tests
- backend-python tests
- frontend unit tests
- frontend production build
- browser-backed core lifecycle smoke
- browser-backed mobile recovery smoke

This gate is necessary but not sufficient for Cloudflare Pages changes.
If you touch the edge worker or release path, also run the live production edge smoke.

## Full after-gate realism

Use this after the trusted release gate when you want a heavier confidence pass that better emulates real usage:

```bash
./tools/tests_full_after_gate.sh
```

It runs:

- the full trusted release gate
- realistic interruption/restart smoke
- worker rate-limit integration and abuse-pattern smoke
- local perceived-speed smoke
- realistic group-participation smoke for 3, 10, 20, and 50 participants

This is intentionally broader and slower than the trusted gate.
Use it before high-risk launches, major event-page changes, or public traffic pushes.

## Performance smoke

Use this when you need a small local speed contract instead of only correctness:

```bash
./tools/smoke_performance.sh
```

It currently enforces local perceived-speed budgets for:

- create page shell visibility
- create submit to reachable event state
- event page shell visibility
- participant vote tap to visible confirmation

This is not a microbenchmark.
It is meant to catch regressions like blank loading, dead-feeling buttons, or slow visible feedback.

## Live production edge verification

Use this when changing:

- `functions/api/*`
- Cloudflare Pages worker helpers
- D1/KV/Turnstile integration
- release scripts that affect Pages or production edge behavior

Run:

```bash
./tools/smoke_live_prod_edge.sh
```

This is a real create/get/delete round-trip against `https://whenwemeet.io`, not a local mock or preview smoke.

## Edge rate-limit validation

Use this when changing:

- `functions/api/_helpers.js`
- edge rate-limit windows for create/join/availability/group/feedback
- KV TTL behavior
- duplicate-write suppression

Run:

```bash
./tools/smoke_rate_limits.sh
```

It covers:

- Cloudflare KV TTL floor behavior
- create threshold crossing
- join threshold crossing
- availability threshold crossing
- dedupe behavior
- legit-vs-spam abuse patterns that should block the abuser without breaking unrelated traffic

## Cloudflare free-tier budgeting

Use this before:

- Reddit or student-community launches
- Product Hunt or other public spikes
- deciding whether free tier is still enough for expected traffic

Run:

```bash
./tools/estimate_cloudflare_free_tier.sh
```

This is an operator-side estimator, not a correctness test.
It models likely Pages Function request burn for:

- organizer create/open flow
- participant open/join/vote flow
- organizer watch-session long-poll traffic
- extra revisits and vote rewrites

## Default browser contract gate

Use this when you want a reliable browser-backed default without running the full noisy inventory:

```bash
./tools/tests.sh
```

Browser coverage in that gate is the curated Playwright contract suite:

- about/edge recovery
- create validation
- core lifecycle
- desktop density
- groups lifecycle/empty state
- hot-path buttons
- mobile recovery
- mobile reliability
- monkey random walk
- multi-user voting
- slot-selection reliability

For broader browser drift discovery that is intentionally noisier than the release gate:

```bash
./tools/tests_inventory.sh
```

or:

```bash
cd frontend
npm run test:e2e:inventory
```

For targeted UI bug triage across desktop + mobile + tablet:

```bash
./tools/triage_device_matrix.sh <playwright-spec-or--grep>
```

## Create flow

Use when editing:

- [frontend/src/pages/CreateEventPage.tsx](/frontend/src/pages/CreateEventPage.tsx)
- [frontend/src/components/ProposedSlotsPicker.tsx](/frontend/src/components/ProposedSlotsPicker.tsx)
- create-flow copy, controls, validation, advanced settings, grid selection

Run first:

```bash
./tools/smoke_create_event.sh
```

Equivalent direct command:

```bash
cd frontend
npm test -- --run src/test/create-event-ui.test.tsx src/test/proposed-slots-picker-ui.test.tsx src/test/header-controls-layout.test.tsx
```

Run additionally when interaction behavior changed:

```bash
cd frontend
npx playwright test e2e/slot-selection-reliability.spec.ts e2e/create-validation-edge.spec.ts e2e/hot-path-buttons.spec.ts
```

Run build before shipping:

```bash
cd frontend
npm run build
```

## Event page

Use when editing:

- [frontend/src/pages/EventPage.tsx](/frontend/src/pages/EventPage.tsx)
- organizer/participant open state
- locked/finalized state
- reminders, sharing, ranking, join flow, live refresh

Run first:

```bash
./tools/smoke_event_page.sh
```

Run additionally when you need confidence in the real user lifecycle, not just isolated organizer/participant UI:

```bash
./tools/smoke_core_lifecycle.sh
```

Equivalent direct command:

```bash
cd frontend
npm test -- --run src/test/event-page-ui.test.tsx src/test/client-api.test.ts
```

Run additionally when state visibility or interaction changed:

```bash
cd frontend
npx playwright test e2e/event-state-visibility.spec.ts e2e/organizer-voter-controls-matrix.spec.ts e2e/share-actions.spec.ts
```

Run additionally when live sync or voting behavior changed:

```bash
cd frontend
npx playwright test e2e/multi-user-voting.spec.ts e2e/mobile-reliability.spec.ts
```

Prefer this narrower lifecycle smoke before the broader browser inventory when you need to answer:

- can someone create an event now
- can two people join and vote from separate sessions
- does reload keep the event usable
- does locked state remain valid after finalize

Command:

```bash
cd frontend
npx playwright test e2e/core-lifecycle-smoke.spec.ts
```

Equivalent npm shortcut:

```bash
cd frontend
npm run test:e2e:smoke
```

## Mobile recovery and failure visibility

Use when editing:

- mobile create flow
- mobile error handling
- mobile reload/recovery behavior
- mobile participant vote persistence

Run:

```bash
./tools/smoke_mobile_recovery.sh
```

Equivalent direct command:

```bash
cd frontend
npx playwright test e2e/mobile-recovery-smoke.spec.ts
```

For a broader realism pass that simulates share-link reopen, interrupted saves, and larger groups:

```bash
cd frontend
npx playwright test e2e/real-behavior-smoke.spec.ts e2e/group-participation-realism.spec.ts
```

## Third-party abuse and misuse

Use this when you want to validate outsider behavior:

- hostile event titles or participant names
- unauthorized finalize attempts
- wrong edit-token writes
- wrong passcodes
- malformed create payloads

Run:

```bash
./tools/smoke_third_party_abuse.sh
```

Equivalent direct command:

```bash
cd frontend
npx playwright test e2e/third-party-abuse-resilience.spec.ts
```

## Marketing / SEO pages

Use when editing:

- [frontend/src/pages/WhyWhenWeMeetPage.tsx](/frontend/src/pages/WhyWhenWeMeetPage.tsx)
- [frontend/src/pages/SeoContentPage.tsx](/frontend/src/pages/SeoContentPage.tsx)
- redirects involving `/about`, `/why-whenwemeet`, `/alternatives/*`, `/guides/*`

Run:

```bash
cd frontend
npm test -- --run src/test/why-whenwemeet-page-ui.test.tsx src/test/seo-content-page.test.tsx src/test/about-route-redirect.test.tsx
```

Optional browser verification:

```bash
cd frontend
npx playwright test e2e/seo-pages.spec.ts
```

## Share / export / result surfaces

Use when editing:

- share buttons
- clipboard/native share
- QR modal
- results export
- final-answer card
- OG image / results image routes

Run:

```bash
cd frontend
npm test -- --run src/test/event-page-ui.test.tsx src/test/client-api.test.ts
```

Plus browser coverage:

```bash
cd frontend
npx playwright test e2e/share-actions.spec.ts e2e/share-link-routing.spec.ts e2e/results-export.spec.ts e2e/og-image.spec.ts
```

## Group page

Use when editing:

- [frontend/src/pages/GroupPage.tsx](/frontend/src/pages/GroupPage.tsx)
- group history
- group lifecycle
- group empty state

Run:

```bash
cd frontend
npm test -- --run src/test/group-page-ui.test.tsx
```

Optional browser coverage:

```bash
cd frontend
npx playwright test e2e/groups-empty-state.spec.ts e2e/groups-lifecycle.spec.ts
```

## API client contracts

Use when editing:

- [frontend/src/api/client.ts](/frontend/src/api/client.ts)
- request/response shapes
- idempotency headers
- transport error handling

Run:

```bash
cd frontend
npm test -- --run src/test/client-api.test.ts
```

## Backend event lifecycle

Use when editing:

- [backend-go/internal/service/service.go](/backend-go/internal/service/service.go)
- [backend-go/internal/handlers/handlers.go](/backend-go/internal/handlers/handlers.go)
- repository logic, migrations, event creation, participant creation, availability replacement, lock/finalize rules

Run:

```bash
cd backend-go
go test ./...
```

When frontend contract changed too, also run:

```bash
cd frontend
npm test -- --run src/test/client-api.test.ts src/test/create-event-ui.test.tsx src/test/event-page-ui.test.tsx
```

## Python admin / secondary backend surface

Use when editing:

- `backend-python/`

Run:

```bash
cd backend-python
python3 -m pytest -q
```

## Docs, scripts, and deploy workflow

Use when editing:

- `tools/`
- deploy docs
- onboarding docs
- repository workflow docs

Run at minimum:

```bash
cd frontend
npm run build
```

Run broader verification if script behavior or deploy path changed:

```bash
./tools/tests.sh --skip-e2e
```

## Full frontend baseline

Use when:

- multiple frontend surfaces changed
- a narrow test result looks suspicious
- preparing to update [docs/KNOWN_ISSUES.md](/docs/KNOWN_ISSUES.md)

Run:

```bash
cd frontend
npm test -- --run
```

## Release gate

Preferred publish path:

```bash
./tools/publish_prod.sh
```

That script is the operator-facing release gate. If you cannot use it exactly, document why in [docs/KNOWN_ISSUES.md](/docs/KNOWN_ISSUES.md).
