# AGENTS.md

This repository is optimized for fast iteration on a simple group scheduling product. Use this file as the first orientation point for any coding agent, Copilot session, or new laptop setup.

## Product intent

- Product: `whenwemeet.io`
- Goal: create an event fast, share one link, let people vote availability, make the best time obvious.
- Constraints: low friction, mobile-first, no signup, lightweight deploys, simple operations.

## Repository map

- `frontend/` - Vite + React + Tailwind UI, Vitest, Playwright, SEO pages
- `backend-go/` - primary API, event storage, organizer/participant flows
- `backend-python/` - admin / supporting backend surface
- `deploy/` - production env files, edge config, certificates
- `tools/` - operator-facing scripts for build, start, tests, infra, deploy
- `infra/` - Terraform for GCP / Cloudflare / legacy AWS experiments
- `docs/` - onboarding, workflows, security, growth, UX notes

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

Backend-only:

```bash
cd backend-go && go test ./...
cd backend-python && python3 -m pytest -q
```

Bot-only:

```bash
./tools/build_bot_gateway.sh
./tools/preflight_bot_gateway.sh --help
./tools/start_bot_gateway.sh
./tools/validate_bot_env.sh --help
./tools/verify_bot_public_surface.sh --help
./tools/preflight_bot_gateway.sh --help
./tools/bootstrap_telegram_bot.sh --help
./tools/bootstrap_telegram_bot.sh --dry-run
./tools/tests_bot_gateway.sh
./tools/smoke_bot_gateway_local_flow.sh
./tools/bot_gateway_remote_status.sh --help
./tools/rollback_bot_gateway.sh --help
./tools/smoke_bot_gateway.sh
./tools/smoke_bot_provider.sh
./tools/set_telegram_webhook.sh
./tools/register_telegram_commands.sh
./tools/deploy_bot_gateway.sh --help
```

## Environment and secrets

Committed examples:

- `.env.example`
- `deploy/.env.prod.example`

Local real secrets are intentionally ignored and should exist only on the operator machine:

- `.env`
- `deploy/.env.prod`
- `deploy/.env.bot`
- `deploy/cloudflare-origin.crt`
- `deploy/cloudflare-origin.key`
- `~/.ssh/when2plan_ed25519`

Machine-specific path notes live in `.local/SECRET_LOCATIONS.md` and are not committed.

## Production deploy

Preferred production command:

```bash
./tools/publish_prod.sh
```

That script:

1. verifies you are on `main`
2. verifies the worktree is clean
3. runs frontend unit tests and a frontend production build
4. runs the worker rate-limit smoke when the release changes edge rate-limit code
   using the pre-push diff, or `HEAD` if `origin/main` is already current
5. pushes `main`
6. deploys Cloudflare Pages from `frontend/dist`
7. runs a live production edge smoke against `https://whenwemeet.io/api/events`
8. deploys to GCP using `tools/deploy_prod_gcp.sh`

Defaults baked in:

- project: `whenwemeet-492802`
- env file: `deploy/.env.prod`
- ssh key: `~/.ssh/when2plan_ed25519`

Bot runtime deploy stays separate on purpose:

```bash
./tools/deploy_bot_gateway.sh --help
```

## Development expectations

Repository policy lives in [docs/REPO_RULES.md](/docs/REPO_RULES.md). Historical context and major product decisions live in [docs/HISTORICAL_DECISIONS.md](/docs/HISTORICAL_DECISIONS.md).
Local-model preparation and repo reasoning bottlenecks live in [docs/LOCAL_MODEL_READINESS.md](/docs/LOCAL_MODEL_READINESS.md).
UI state ownership lives in [docs/STATE_MATRIX.md](/docs/STATE_MATRIX.md). Task-to-test mapping lives in [docs/TEST_ROUTING.md](/docs/TEST_ROUTING.md). Current baseline status and warnings live in [docs/KNOWN_ISSUES.md](/docs/KNOWN_ISSUES.md).
Release ship criteria live in [docs/RELEASE_QUALITY_BAR.md](/docs/RELEASE_QUALITY_BAR.md).
Cloudflare free-tier request budgeting and routing notes live in [docs/CLOUDFLARE_FREE_TIER_LOAD.md](/docs/CLOUDFLARE_FREE_TIER_LOAD.md).
Low-token workflow rules live in [docs/LOW_TOKEN_WORKFLOW.md](/docs/LOW_TOKEN_WORKFLOW.md). Repo-local skill guidance lives in [docs/skills/whenwemeet-low-token.md](/docs/skills/whenwemeet-low-token.md). Prompt templates live in [docs/PROMPT_TEMPLATES.md](/docs/PROMPT_TEMPLATES.md).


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
