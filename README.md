# WhenWeMeet

WhenWeMeet is a lightweight group scheduling tool:

- create an event fast
- share one link
- let people vote availability
- make the best time obvious

This repo contains the web app, API, infra, and production deploy scripts for [whenwemeet.io](https://whenwemeet.io).

## Product and architecture

- `frontend/` - React + Vite + Tailwind UI, Vitest, Playwright, marketing pages
- `backend-go/` - primary API, event storage, organizer and participant flows
- `backend-python/` - secondary backend/admin surface
- `infra/` - Terraform for GCP and Cloudflare
- `tools/` - local build, start, test, and deploy wrappers
- `deploy/` - production env files, certificates, edge config
- `docs/` - onboarding, workflows, security, UX, and ops notes

Start with these files on a new machine:

- [docs/REPO_RULES.md](/Users/yube/git/when2plan/docs/REPO_RULES.md)
- [docs/HISTORICAL_DECISIONS.md](/Users/yube/git/when2plan/docs/HISTORICAL_DECISIONS.md)
- [docs/LOCAL_MODEL_READINESS.md](/Users/yube/git/when2plan/docs/LOCAL_MODEL_READINESS.md)

- [AGENTS.md](/Users/yube/git/when2plan/AGENTS.md)
- [.github/copilot-instructions.md](/Users/yube/git/when2plan/.github/copilot-instructions.md)
- [docs/DEVELOPMENT.md](/Users/yube/git/when2plan/docs/DEVELOPMENT.md)
- [docs/TOOLS.md](/Users/yube/git/when2plan/docs/TOOLS.md)

## Local development

### Prerequisites

- Node.js / npm
- Go
- Python 3
- Docker / Docker Compose

### Environment

Committed examples:

```bash
cp .env.example .env
cp deploy/.env.prod.example deploy/.env.prod
```

Real local values are intentionally ignored by git.

Primary local secret files:

- `/Users/yube/git/when2plan/.env`
- `/Users/yube/git/when2plan/deploy/.env.prod`
- `/Users/yube/git/when2plan/deploy/cloudflare-origin.crt`
- `/Users/yube/git/when2plan/deploy/cloudflare-origin.key`
- `~/.ssh/when2plan_ed25519`

Machine-specific notes live in `/Users/yube/git/when2plan/.local/SECRET_LOCATIONS.md` and are ignored.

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
5. pushes `origin main`
6. deploys to GCP using `tools/deploy_prod_gcp.sh`

Defaults baked into the script:

- GCP project: `whenwemeet-492802`
- prod env file: `deploy/.env.prod`
- SSH key: `~/.ssh/when2plan_ed25519`

Useful options:

```bash
./tools/publish_prod.sh --help
./tools/publish_prod.sh --skip-tests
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

- [docs/SECURITY_NOTES.md](/Users/yube/git/when2plan/docs/SECURITY_NOTES.md)
- [docs/CLOUDFLARE_HARDENING_CHECKLIST.md](/Users/yube/git/when2plan/docs/CLOUDFLARE_HARDENING_CHECKLIST.md)
- [docs/GOOGLE_SAFE_PRODUCTION_CHECKLIST.md](/Users/yube/git/when2plan/docs/GOOGLE_SAFE_PRODUCTION_CHECKLIST.md)

## Screenshots and catalogs

Fresh UI screenshot catalogs live under `frontend/uiux-catalog/`.
