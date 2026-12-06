# whenwemeet.io

whenwemeet.io is a lightweight group scheduling tool:

- create an event fast
- share one link
- let people vote availability
- make the best time obvious

This repo contains the web app, API, tests, and supporting scripts for [whenwemeet.io](https://whenwemeet.io).

## Open source

- License: [LICENSE](LICENSE)
- Contributing: [CONTRIBUTING.md](CONTRIBUTING.md)
- Security: [SECURITY.md](SECURITY.md)
- Code of Conduct: [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)

Contributions are welcome through pull requests, but all merges require maintainer review.
Bug reports are welcome too; use the issue template so reports stay consistent.

## Product and architecture

Production runs entirely on Cloudflare Pages: the static app, the API as Pages Functions,
a D1 (SQLite) database and a KV namespace for rate limiting. This repo contains exactly that:

- `frontend/` - React + Vite + Tailwind app, Vitest unit tests, Playwright E2E tests
- `functions/` - the API (Cloudflare Pages Functions) and its Node tests
- `db/schema_d1.sql` - the D1 database schema
- `wrangler.toml` - Pages project, D1 and KV bindings
- `tools/` - start, build, test and deploy wrappers
- `deploy/` - operator env example for `tools/publish_prod.sh`
- `docs/` - workflows, testing, security and product notes

Start here:

- [docs/DEVELOPMENT.md](/docs/DEVELOPMENT.md) - local development workflow
- [CONTRIBUTING.md](CONTRIBUTING.md) - how to contribute
- [docs/ARCHITECTURE.md](/docs/ARCHITECTURE.md) - how the pieces fit
- [docs/API_REFERENCE.md](/docs/API_REFERENCE.md) - API endpoints and auth
- [docs/UI_TEST_STRATEGY.md](/docs/UI_TEST_STRATEGY.md) - how the product is tested
- [docs/TEST_ROUTING.md](/docs/TEST_ROUTING.md) - which tests to run for which change
- [docs/TOOLS.md](/docs/TOOLS.md) - scripts in `tools/`
- [docs/TELEGRAM_BOT.md](/docs/TELEGRAM_BOT.md) - Telegram bot and Mini App: group flow, data, setup
- [docs/DISCORD_BOT.md](/docs/DISCORD_BOT.md) - Discord `/whenwemeet`: channel card flow, data, setup (`tools/discord_setup.sh`)
- [AGENTS.md](/AGENTS.md) - orientation for coding agents

## Local development

Prerequisites: Node.js 20.19+ or 22.12+ (CI runs 22) and npm.

```bash
npm install                 # wrangler (repo root)
(cd frontend && npm install)
cp .env.example .env        # optional; real values stay local
./tools/start.sh
```

`start.sh` runs the API (Pages Functions + a local D1 created from `db/schema_d1.sql`) on
port 8788 and the app with hot reload on http://127.0.0.1:5173.

## Tests

```bash
./tools/tests.sh              # everything: Functions, unit, build, mocked E2E, real-stack E2E
./tools/tests.sh --skip-e2e   # fast: Functions, unit, build
cd frontend && npm run test:e2e:edge   # real stack on iPhone, Android, iPad, desktop
```

## Deployment

Deployment scripts are provided as maintainer/operator tooling, not as a required contributor path.
Production runs entirely on Cloudflare Pages (static frontend, Pages Functions API, D1, KV).
Every push to `main` that passes CI is deployed by GitHub Actions, verified with a live smoke and rolled back automatically if the smoke fails; see [docs/CONTINUOUS_DELIVERY.md](docs/CONTINUOUS_DELIVERY.md) for the pipeline, setup and free-tier budget.
The manual fallback is `./tools/publish_prod.sh --help`; it needs `CLOUDFLARE_API_TOKEN` (and, for account-owned tokens, `CLOUDFLARE_ACCOUNT_ID`) locally via env vars or `deploy/.env.prod`.

## Product constraints

- no signup
- mobile-first usability matters more than desktop density
- organizer and participant flows should show only relevant controls
- prefer removing UI over explaining confusing UI
- keep the hot path fast and obvious

## Security References

- [docs/SECURITY_NOTES.md](/docs/SECURITY_NOTES.md)
