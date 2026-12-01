# Known Issues

This file tracks the current repository baseline, blocking failures, and recurring warnings so contributors and coding agents do not have to rediscover them.

Update this file when:

- a formerly green default command turns red
- a known red suite becomes green again
- a warning is noisy enough that people might misread it as a new regression

## Current baseline

Last verified: `2026-05-23`

### Trusted commands

Frontend unit baseline:

```bash
cd frontend
npm test -- --run
```

Current status:

- pass
- `18/18` files
- `219/219` tests

Frontend production build:

```bash
cd frontend
npm run build
```

Current status:

- pass

Repo-level non-e2e verification:

```bash
./tools/tests.sh --skip-e2e
```

Current status:

- not re-verified in this update
- use when changing multiple layers

Repo-level default browser contract gate:

```bash
./tools/tests.sh
```

Current status:

- green on `2026-05-19`
- uses the curated Playwright contract suite instead of the full inventory
- preferred default when you want browser confidence without taking on stale inventory debt

Release-confidence verification:

```bash
./tools/tests_release.sh
```

Current status:

- green after entry-route speed improvements and mobile recovery coverage
- preferred ship/no-ship command when broad Playwright inventory is noisy
- now includes a dedicated mobile recovery smoke so phone-first error visibility and retry behavior are covered explicitly
- does not by itself prove Cloudflare Pages bindings are healthy in production

Full after-gate realism:

```bash
./tools/tests_full_after_gate.sh
```

Current status:

- available
- intentionally broader and slower than the trusted release gate
- includes interruption/restart behavior, worker rate-limit smoke, local performance smoke, plus 3/10/20/50-participant realism
- should be used before higher-risk launches and public traffic pushes

Release quality bar:

```bash
cat docs/RELEASE_QUALITY_BAR.md
```

Current status:

- available
- defines explicit ship criteria for correctness, realism, edge/runtime safety, speed, and viewport validation

Live production edge verification:

```bash
./tools/smoke_live_prod_edge.sh
```

Current status:

- required for Pages worker / KV / D1 / Turnstile changes
- verifies a real create/get/delete round-trip on `https://whenwemeet.io`

## Blocking issues

Current blocking issues:

- none recorded

Historical note from `2026-05-20`:

- `./tools/tests_release.sh` was green while production create-event was broken
- cause: Cloudflare KV rejected `expiration_ttl < 60` in the live Pages worker
- outcome: release process now requires a Pages deploy plus `./tools/smoke_live_prod_edge.sh`

If a blocking failure appears, add:

1. exact command
2. first failing test or error
3. date confirmed
4. whether it blocks deploys or only full verification

## Non-blocking warnings

### Broad Playwright inventory still needs ongoing triage discipline

Seen in:

- `frontend/e2e/`

Current interpretation:

- some browser specs are feature-inventory checks and can become stale when UI hierarchy changes without changing the main product contract
- do not treat every failing broad Playwright spec as a production regression by default
- run the broader inventory intentionally when you want drift discovery:

```bash
./tools/tests_inventory.sh
```

- first run the narrower lifecycle smoke:

```bash
./tools/smoke_core_lifecycle.sh
```

- if the lifecycle smoke is green and a broad Playwright spec fails, triage it as one of:
  - stale expectation
  - real browser regression
  - harness issue

Latest cleanup on `2026-05-18`:

- `frontend/e2e/create-validation-edge.spec.ts`
  - aligned to the current create flow:
    - multi-select calendar
    - recurring weekday group
    - constrained advanced range controls
    - one-screen mobile create path
- `frontend/e2e/about-and-edge-recovery.spec.ts`
  - aligned to the current `/about -> /why-whenwemeet` redirect and current recovery CTAs
- `frontend/e2e/desktop-density.spec.ts`
  - aligned to current desktop usability contracts instead of the older exact side-by-side layout assumptions

Interpretation:

- broad Playwright remains useful, but should still be treated as a contract-maintenance surface, not an unquestioned release gate
- `./tools/tests_release.sh` remains the preferred ship/no-ship command
- `./tools/tests.sh` is now the curated browser contract gate
- `./tools/tests_inventory.sh` remains the broader drift-discovery surface

Latest inventory cleanup on `2026-05-20` narrowed the remaining red set to:

- screenshot and visual-catalog surfaces:
  - `frontend/e2e/visual-baseline.spec.ts`
    - mostly snapshot drift and older organizer-state screenshot assumptions
  - `frontend/e2e/growth-surface-matrix.spec.ts`
    - currently depends on a real backend at `127.0.0.1:8080`
    - failing mode is harness/infrastructure (`ECONNREFUSED`), not current create/vote/finalize behavior

Interpretation:

- these are now non-core inventory surfaces rather than create/vote/finalize regressions
- they should be triaged and either fixed, narrowed, or explicitly reclassified
- they should not silently redefine the default release gate until they become stable again

Latest cleanup on `2026-05-19`:

- `frontend/e2e/event-state-visibility.spec.ts`
  - aligned to current mobile participant guidance and current hidden/visible control rules
- `frontend/e2e/organizer-voter-controls-matrix.spec.ts`
  - narrowed to current organizer/participant core control contracts
  - removed stale theme/locale/growth-link assumptions already covered elsewhere

Latest cleanup on `2026-05-20`:

- `frontend/e2e/dialog-a11y.spec.ts`
  - realigned to current dialog surfaces:
    - created-event QR dialog
    - mobile timezone picker
  - removed stale assumptions about the no-longer-primary organizer share sheet
- `frontend/e2e/scroll-jump.spec.ts`
  - now verifies desktop and mobile separately
  - uses current create/open flow and current slot locators
- `frontend/e2e/perf-visibility.spec.ts`
  - now reflects the current deferred-render contract instead of an older eager-DOM assumption
- `frontend/e2e/i18n-language-stress.spec.ts`
  - fixed harness-level locale reset
  - aligned event-vote slot selection to the current grid contract
- `frontend/e2e/device-locale-state-matrix.spec.ts`
  - fixed the locale harness so it no longer resets back to `en`
  - switched locale changes to the current persisted locale contract
  - revalidated create, organizer-open, organizer-locked, and participant-locked states across:
    - desktop browsers
    - mobile phone browsers
    - tablet Safari
- `frontend/e2e/ipad-locale-smoke.spec.ts`
  - fixed locale switching to use the current persisted locale contract instead of an older visible selector
  - revalidated the iPad locale smoke across all locales
- `frontend/e2e/templates-create.spec.ts`
  - aligned to the current product contract where template-library UI is disabled by default
- `frontend/e2e/templates-duplicate-edge.spec.ts`
  - aligned create/open flow to the current `More share options -> Open event` path
  - removed stale participant duplicate assumptions when the feature is hidden
- `frontend/e2e/support-contact.spec.ts`
  - aligned to the current deferred footer/contact mount before asserting mailto links
- `frontend/e2e/seo-pages.spec.ts`
  - updated stale guide-link expectations to current SEO page content
- `frontend/e2e/og-image.spec.ts`
  - aligned organizer open/share flow and slug extraction to the current create success surface
- `frontend/e2e/monetization-gate.spec.ts`
  - aligned to the current product contract where monetization experiment UI is absent

Consolidated verification on `2026-05-20`:

```bash
cd frontend
npx playwright test \
  e2e/event-state-visibility.spec.ts \
  e2e/organizer-voter-controls-matrix.spec.ts \
  e2e/dialog-a11y.spec.ts \
  e2e/scroll-jump.spec.ts \
  e2e/perf-visibility.spec.ts \
  e2e/i18n-language-stress.spec.ts
```

Current status:

- pass
- `15/15`

Additional matrix verification on `2026-05-20`:

```bash
cd frontend
PW_DEVICE_MATRIX=1 npx playwright test e2e/device-locale-state-matrix.spec.ts
```

Current status:

- pass
- `6/6`

Latest cleanup on `2026-05-18`:

- React Router v7 future-flag warnings were removed by passing explicit `future` flags in router test/runtime surfaces.
- The Vite analytics chunk warning was removed by using a single static analytics import path in `frontend/src/App.tsx`.
- The duplicate compressed-asset overwrite warnings were removed by consolidating `vite-plugin-compression2` to one plugin instance with both algorithms.

## Operational notes

### Untracked screenshot catalogs

Directories such as `uiux-catalog/` are often generated during audits.

Current interpretation:

- keep them out of commits unless the task explicitly requires committing visual artifacts
- do not treat their presence as a product regression
- screenshot-heavy inventory specs now default to `.cache/uiux-catalog/` unless `UIUX_OUT_DIR` is set explicitly

### Production deploy expectations

Preferred command:

```bash
./tools/publish_prod.sh
```

Notes:

- requires branch `main`
- requires clean worktree unless `--allow-dirty`
- requires a local `CLOUDFLARE_API_TOKEN` (Pages, D1, KV edit on the account)
- deploys only Cloudflare Pages; production has no GCP backend

If deploys must bypass the default path for a narrow reason, document that exception here until removed.
