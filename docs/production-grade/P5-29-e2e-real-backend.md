---
id: P5-29-e2e-real-backend
title: E2E suite against a real backend
phase: 5
priority: medium
effort: M
owner: unassigned
status: not-started
created: 2026-04-28
updated: 2026-04-28
depends_on: []
---

# E2E suite against a real backend

## Problem

`frontend/playwright.config.ts` `webServer` runs only `npm run preview` against the built `dist/`. No backend is started; specs likely intercept network at the route level (Playwright `page.route`) rather than exercising the real API. Schema/contract changes between frontend and backend can land green in CI and break in production.

## Root cause

E2E was bootstrapped without a backend dependency to keep the harness simple.

## Solution

1. **Two-process webServer** in `playwright.config.ts`:
   - `webServer: [ { command: 'node scripts/start-e2e-backend.mjs', port: 8080, reuseExistingServer: !process.env.CI }, { command: 'npm run preview', port: 4173, reuseExistingServer: !process.env.CI } ]`.
   - `start-e2e-backend.mjs` builds (or downloads) the backend-go binary, launches it with `STORAGE_BACKEND=file` and a temp data dir, waits for `/readyz` (P3-12), then resolves.
   - Set `VITE_API_BASE_URL=http://localhost:8080` for the preview build (env at build time).
2. **CI job** (extends P1-01 e2e job):
   - Use a Postgres service container instead of file repo for full parity:
     - `services: { postgres: { image: postgres:16, ports: 5432:5432 } }`.
     - Backend env: `STORAGE_BACKEND=postgres`, run migrations on startup.
3. **Existing mocked specs**:
   - Tag specs that intentionally mock with `@mock`; they continue to use `page.route`. Real-backend specs run by default.
4. **New real-backend specs**:
   - "Create event → vote → see live update": opens organizer, creates, opens participant in second context, votes, asserts heatmap update propagates via SSE within N seconds.
   - "Lock final time → ICS download → file is valid".
   - "Restore organizer via emailed token".
5. **Test data isolation**: each spec uses `test.beforeEach` to create a fresh event; teardown deletes via the API.
6. **Flaky-test budget**: keep `retries: 2` in CI; fail the job if any test exceeds 3 retries (configure via `expect.configure({ timeout: 10_000 })` and `test.fail` semantics).

## Files affected

- `frontend/playwright.config.ts`
- `frontend/scripts/start-e2e-backend.mjs` (new)
- `frontend/e2e/realbackend/*.spec.ts` (new specs)
- `.github/workflows/ci.yml` — Postgres service for e2e job
- `frontend/package.json` — `e2e:real` script

## Validation

1. Automated:
   - CI e2e job spins backend + frontend, runs the full suite, all green.
   - A deliberately-broken backend response shape (e.g. rename a JSON field) on a branch → e2e fails the contract spec (proves it's not mocked).
2. Manual:
   - Local `npm run e2e:real` runs end-to-end without any external services beyond Postgres in Docker.
3. Negative:
   - Stop the backend mid-suite; remaining specs fail loudly instead of silently passing.

## Rollback

Revert config; mocked specs continue to work.

## Done criteria

- [ ] Real-backend webServer wired
- [ ] At least three real-backend specs covering create / vote / lock
- [ ] CI runs with Postgres service
- [ ] Mocked specs tagged
- [ ] All green on `main`

## Status log

- 2026-04-28: created
