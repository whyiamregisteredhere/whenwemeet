# WhenWeMeet

WhenWeMeet is a lightweight group scheduling tool:

- create an event fast
- share one link
- let people vote availability
- make the best time obvious

This repo contains the web app, API, infra, and production deploy scripts for [whenwemeet.io](https://whenwemeet.io).

## Open source

- License: [LICENSE](LICENSE)
- Contributing: [CONTRIBUTING.md](CONTRIBUTING.md)
- Security: [SECURITY.md](SECURITY.md)
- Code of Conduct: [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)

Contributions are welcome through pull requests, but all merges require maintainer review.
Bug reports are welcome too; use the issue template so reports stay consistent.

## Product and architecture

- `frontend/` - React + Vite + Tailwind UI, Vitest, Playwright, marketing pages
- `backend-go/` - primary API, event storage, organizer and participant flows
- `backend-python/` - secondary backend/admin surface
- `infra/` - Terraform for GCP and Cloudflare
- `tools/` - local build, start, test, and deploy wrappers
- `deploy/` - production env files, certificates, edge config
- `docs/` - onboarding, workflows, security, UX, and ops notes

Start here:

**For contributors**:
- [SETUP_CHECKLIST.md](SETUP_CHECKLIST.md) - Verify your machine is ready
- [docs/DEVELOPMENT.md](/docs/DEVELOPMENT.md) - Local development workflow
- [CONTRIBUTING.md](CONTRIBUTING.md) - How to contribute
- [TROUBLESHOOTING.md](TROUBLESHOOTING.md) - Common issues and fixes

**For product and architecture**:
- [docs/ARCHITECTURE.md](/docs/ARCHITECTURE.md) - System design and components
- [docs/API_REFERENCE.md](/docs/API_REFERENCE.md) - REST API endpoints and auth
- [docs/DEPLOYMENT.md](/docs/DEPLOYMENT.md) - Local and production deploy

**For project context**:
- [docs/REPO_RULES.md](/docs/REPO_RULES.md)
- [docs/HISTORICAL_DECISIONS.md](/docs/HISTORICAL_DECISIONS.md)
- [docs/LOCAL_MODEL_READINESS.md](/docs/LOCAL_MODEL_READINESS.md)
- [docs/LOW_TOKEN_WORKFLOW.md](/docs/LOW_TOKEN_WORKFLOW.md)
- [docs/STATE_MATRIX.md](/docs/STATE_MATRIX.md)
- [docs/TEST_ROUTING.md](/docs/TEST_ROUTING.md)
- [docs/PRODUCTION_QUALITY_CHECKLIST.md](/docs/PRODUCTION_QUALITY_CHECKLIST.md)
- [docs/KNOWN_ISSUES.md](/docs/KNOWN_ISSUES.md)
- [docs/RELEASE_QUALITY_BAR.md](/docs/RELEASE_QUALITY_BAR.md)
- [docs/CLOUDFLARE_FREE_TIER_LOAD.md](/docs/CLOUDFLARE_FREE_TIER_LOAD.md)

**For tooling**:
- [docs/TOOLS.md](/docs/TOOLS.md) - CLI commands and scripts
- [AGENTS.md](/AGENTS.md) - Repository orientation
- [.github/copilot-instructions.md](/.github/copilot-instructions.md)

## Local development

### Prerequisites

- Node.js / npm
- Go
- Python 3
- Docker / Docker Compose

### Environment

Copy the committed examples, then keep the real values local only:

```bash
cp .env.example .env
cp deploy/.env.prod.example deploy/.env.prod
```

Real local values are intentionally ignored by git.

Local-only files:

- `.env`
- `deploy/.env.prod`
- `deploy/.env.bot`
- `deploy/cloudflare-origin.crt`
- `deploy/cloudflare-origin.key`

Use your own local SSH deploy key and keep any machine-specific notes in `.local/`, which is ignored.

### Build and run

```bash
./tools/build.sh
./tools/start.sh
```

Open:

- frontend: `http://localhost:5173`
- API health: `http://localhost:8080/healthz`
- runtime health: `http://localhost:8080/healthz/runtime` with `X-Health-Token: $HEALTH_RUNTIME_TOKEN`

## Common commands

### Low-token focused helpers

```bash
./tools/context_pack.sh
./tools/smoke_create_event.sh
./tools/smoke_event_page.sh
./tools/capture_core_views.sh
```

### All-up verification

```bash
./tools/tests.sh --skip-e2e
```

### Frontend-only

```bash
cd frontend
npm test -- --run
npm run build
npm run test:e2e
```

### Backend-only

```bash
cd backend-go && go test ./...
cd backend-python && python3 -m pytest -q
```

### Bot-only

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
./tools/post_bot_status_preview.sh --help
./tools/deploy_bot_gateway.sh --help
```

## Production publish

Preferred one-command path:

```bash
./tools/publish_prod.sh
```

What it does:

1. requires branch `main`
2. requires a clean working tree unless `--allow-dirty`
3. runs frontend unit tests
4. runs frontend production build
5. runs the worker rate-limit smoke when the release changes edge rate-limit code
   it uses the pre-push diff, or `HEAD` if `origin/main` is already current
6. pushes `origin main`
7. deploys Cloudflare Pages from `frontend/dist`
8. runs a live production edge smoke against `https://whenwemeet.io/api/events`
9. deploys to GCP using `tools/deploy_prod_gcp.sh`

Defaults baked into the script:

- GCP project: `whenwemeet-492802`
- prod env file: `deploy/.env.prod`
- use your local SSH deploy key

Useful options:

```bash
./tools/publish_prod.sh --help
./tools/publish_prod.sh --skip-tests
./tools/publish_prod.sh --skip-pages
./tools/publish_prod.sh --allow-dirty
```

Lower-level production commands still exist:

```bash
./tools/deploy_prod_gcp.sh --help
./tools/deploy_app.sh --help
./tools/deploy_infra.sh --help
./tools/deploy_edge.sh --help
```

## Product constraints

- no signup
- mobile-first usability matters more than desktop density
- organizer and participant flows should show only relevant controls
- prefer removing UI over explaining confusing UI
- keep the hot path fast and obvious

## Security and ops references

- [docs/SECURITY_NOTES.md](/docs/SECURITY_NOTES.md)
- [docs/CLOUDFLARE_HARDENING_CHECKLIST.md](/docs/CLOUDFLARE_HARDENING_CHECKLIST.md)
- [docs/CLOUDFLARE_FREE_TIER_LOAD.md](/docs/CLOUDFLARE_FREE_TIER_LOAD.md)
- [docs/GOOGLE_SAFE_PRODUCTION_CHECKLIST.md](/docs/GOOGLE_SAFE_PRODUCTION_CHECKLIST.md)

## Screenshots and catalogs

Fresh UI screenshot catalogs live under `frontend/uiux-catalog/`.
