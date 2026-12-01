# WhenWeMeet

WhenWeMeet is a lightweight group scheduling tool:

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

- `frontend/` - React + Vite + Tailwind UI, Vitest, Playwright, marketing pages
- `backend-go/` - primary API, event storage, organizer and participant flows
- `backend-python/` - secondary backend/admin surface
- `infra/` - optional infrastructure templates
- `tools/` - local build, start, test, and deploy wrappers
- `deploy/` - deploy examples and runtime config templates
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
- [docs/DEVELOPMENT.md](/docs/DEVELOPMENT.md) - Local development workflow

**For project context**:
- [docs/REPO_RULES.md](/docs/REPO_RULES.md)
- [docs/HISTORICAL_DECISIONS.md](/docs/HISTORICAL_DECISIONS.md)
- [docs/STATE_MATRIX.md](/docs/STATE_MATRIX.md)
- [docs/TEST_ROUTING.md](/docs/TEST_ROUTING.md)
- [docs/PRODUCTION_QUALITY_CHECKLIST.md](/docs/PRODUCTION_QUALITY_CHECKLIST.md)
- [docs/KNOWN_ISSUES.md](/docs/KNOWN_ISSUES.md)
- [docs/RELEASE_QUALITY_BAR.md](/docs/RELEASE_QUALITY_BAR.md)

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
```

Real local values are intentionally ignored by git.

Local-only files:

- `.env`
Keep production env files, certificates, deploy keys, and machine-specific notes local only.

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

### Focused helpers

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

## Deployment

Deployment scripts are provided as maintainer/operator tooling, not as a required contributor path.
Production runs entirely on Cloudflare Pages (static frontend, Pages Functions API, D1, KV).
Use `./tools/publish_prod.sh --help`; it needs a `CLOUDFLARE_API_TOKEN` provided locally via env var or `deploy/.env.prod`.

## Product constraints

- no signup
- mobile-first usability matters more than desktop density
- organizer and participant flows should show only relevant controls
- prefer removing UI over explaining confusing UI
- keep the hot path fast and obvious

## Security References

- [docs/SECURITY_NOTES.md](/docs/SECURITY_NOTES.md)

## Screenshots and catalogs

Generated UI screenshot catalogs are local artifacts. They are ignored under `frontend/uiux-catalog/` and `.cache/uiux-catalog/`.
