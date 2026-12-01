# AGENTS.md

This repository is optimized for fast iteration on a simple group scheduling product. Use this file as the first orientation point for any coding agent, Copilot session, or new laptop setup.

## Product intent

- Product: `whenwemeet.io`
- Goal: create an event fast, share one link, let people vote availability, make the best time obvious.
- Constraints: low friction, mobile-first, no signup, lightweight deploys, simple operations.

## Repository map

Production is Cloudflare Pages only; the repo holds only what production uses.

- `frontend/` - Vite + React + Tailwind UI, Vitest, Playwright (mocked `e2e/`, real-stack `e2e-edge/`), SEO pages
- `functions/` - the API as Cloudflare Pages Functions, plus Node tests in `functions/tests/`
- `db/schema_d1.sql` - D1 schema; `wrangler.toml` - Pages, D1 and KV bindings
- `deploy/` - operator env example for `tools/publish_prod.sh`
- `tools/` - scripts for start, build, tests and deploy
- `docs/` - workflows, testing, security, and UX notes

## Core commands

From repo root:

```bash
./tools/build.sh
./tools/start.sh
./tools/tests.sh --skip-e2e
./tools/publish_prod.sh
```

Frontend-only:

```bash
cd frontend
npm test -- --run
npm run build
npm run test:e2e
```

API (Pages Functions):

```bash
node --test functions/tests/*.test.mjs
cd frontend && npm run test:e2e:edge   # real stack, four devices
```

## Environment and secrets

Committed examples:

- `.env.example`
- `deploy/.env.prod.example`

Local real secrets are intentionally ignored and should exist only on the operator machine:

- `.env`
- production env files
- TLS certificates
- deploy keys

Machine-specific notes can live under ignored `.local/` files when needed.

## Production deploy

Every push to `main` that passes CI is deployed by the `deploy` job in `.github/workflows/ci.yml`
(pipeline, setup, rollback and free-tier budget: [docs/CONTINUOUS_DELIVERY.md](docs/CONTINUOUS_DELIVERY.md)).
Everything must stay within the GitHub Actions and Cloudflare Workers Free tiers.

Manual fallback, maintainer/operator tooling that requires local credentials:

```bash
./tools/publish_prod.sh
```

It:

1. verifies you are on `main`
2. verifies the worktree is clean
3. runs frontend unit tests and a frontend production build
4. runs the worker rate-limit smoke when the release changes edge rate-limit code
   using the pre-push diff, or `HEAD` if `origin/main` is already current
5. pushes `main`
6. stamps `version.json`, records the live deployment, and deploys Cloudflare Pages
   (frontend + Pages Functions API; D1 and KV bindings)
7. waits for the edge to serve the new commit, runs a live production smoke, and rolls
   back to the previous deployment if it fails

## Development expectations

Repository policy lives in [docs/REPO_RULES.md](/docs/REPO_RULES.md). Historical context and major product decisions live in [docs/HISTORICAL_DECISIONS.md](/docs/HISTORICAL_DECISIONS.md).
UI state ownership lives in [docs/STATE_MATRIX.md](/docs/STATE_MATRIX.md). Task-to-test mapping lives in [docs/TEST_ROUTING.md](/docs/TEST_ROUTING.md). Current baseline status and warnings live in [docs/KNOWN_ISSUES.md](/docs/KNOWN_ISSUES.md).
Release ship criteria live in [docs/RELEASE_QUALITY_BAR.md](/docs/RELEASE_QUALITY_BAR.md).


- Keep the main path simple before clever.
- Prefer removing UI over explaining confusing UI.
- Mobile ergonomics matter more than desktop density.
- UI triage must compare desktop and mobile explicitly; for layout- or interaction-sensitive changes, include tablet-class validation too.
- Avoid introducing heavy dependencies for simple UI problems.
- If you change deploy behavior, update `README.md`, `AGENTS.md`, and the relevant script help text in the same commit.
- Default to the narrowest useful prompt, the narrowest useful code surface, and the narrowest useful tests.

## Handoff checklist

Before ending a work session:

1. run relevant tests
2. run `frontend` production build for UI changes
3. update docs if workflow changed
4. keep secrets out of commits
5. leave commands reproducible via `tools/`
