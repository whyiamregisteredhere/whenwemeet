# GitHub Copilot Instructions

Work in this repository as a pragmatic product engineer.

## What this repo is

whenwemeet.io is a lightweight scheduling tool:

- create an event
- share one link
- collect availability
- make the best time obvious

The product is not a booking system. Bias toward speed, clarity, and low friction.

## Codebase priorities

Repository rules: [docs/REPO_RULES.md](/docs/REPO_RULES.md)
Historical decisions: [docs/HISTORICAL_DECISIONS.md](/docs/HISTORICAL_DECISIONS.md)
UI state ownership: [docs/STATE_MATRIX.md](/docs/STATE_MATRIX.md)
Task-to-test routing: [docs/TEST_ROUTING.md](/docs/TEST_ROUTING.md)
Current baseline status and warnings: [docs/KNOWN_ISSUES.md](/docs/KNOWN_ISSUES.md)


1. Keep the hot path simple.
2. Preserve mobile-first usability.
3. Avoid adding abstractions unless they clearly remove duplication.
4. Prefer editing existing scripts and components over creating parallel systems.
5. Keep deploy and onboarding docs current when workflows change.
6. Prefer the narrowest useful prompt, code surface, and validation surface.

## Repo layout

- `frontend/`: React/Vite/Tailwind app and tests
- `functions/`: the API (Cloudflare Pages Functions) and its tests
- `db/schema_d1.sql`: D1 database schema
- `tools/`: build, start, test, deploy wrappers
- `deploy/`: deploy examples and runtime config templates
- `docs/`: operator and development documentation

## Expected commands

Local:

```bash
./tools/build.sh
./tools/start.sh
./tools/tests.sh --skip-e2e
```

Frontend:

```bash
cd frontend
npm test -- --run
npm run build
```

Production:

```bash
./tools/publish_prod.sh
```

Focused helpers:

```bash
./tools/context_pack.sh
./tools/smoke_create_event.sh
./tools/smoke_event_page.sh
```

## Secrets

Do not add secrets to source-controlled files.

Examples are committed here:

- `.env.example`
- `deploy/.env.prod.example`

Real local values live in ignored files:

- `.env`
- production env files
- TLS certificates
- deploy keys

## UI guidance

- Short copy wins.
- Every block must earn its place.
- If a user can misunderstand the next action, the UI is wrong.
- Organizer, participant, mobile, desktop, open, and closed states should show only relevant controls.
