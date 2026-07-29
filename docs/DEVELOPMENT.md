# Development Guide

## Stack

Before making product-shape changes, read:

- [docs/REPO_RULES.md](/docs/REPO_RULES.md)
- [docs/HISTORICAL_DECISIONS.md](/docs/HISTORICAL_DECISIONS.md)
- [docs/STATE_MATRIX.md](/docs/STATE_MATRIX.md)
- [docs/TEST_ROUTING.md](/docs/TEST_ROUTING.md)
- [docs/KNOWN_ISSUES.md](/docs/KNOWN_ISSUES.md)


- Frontend: React 18, Vite, Tailwind, Vitest, Playwright
- Main API: Go
- Secondary backend/admin surface: Python
- Infra: optional templates under `infra/`
- Runtime: Docker Compose locally

## Local setup

1. Copy example envs if needed:

```bash
cp .env.example .env
cp deploy/.env.prod.example deploy/.env.prod
```

2. Build and start:

```bash
./tools/build.sh
./tools/start.sh
```

3. Open:

- frontend: `http://localhost:5173`
- go health: `http://localhost:8080/healthz`

## Fast iteration workflow

For low-token, narrow-scope work:

```bash
./tools/context_pack.sh
./tools/smoke_create_event.sh
./tools/smoke_event_page.sh
```

For UI work:

```bash
cd frontend
npm test -- --run
npm run build
```

For API work:

```bash
cd backend-go && go test ./...
```

For broader verification:

```bash
./tools/tests.sh --skip-e2e
```

## Release workflow

Maintainer/operator deploy scripts exist, but they require local credentials and project-specific values:

```bash
./tools/publish_prod.sh
```

## First public release

For the first public release, keep the release notes short and conservative:

- include only the OSS setup, safety, and contributor docs that are already ready
- avoid promising unsupported workflows or unreviewed follow-up features
- keep the release tagged and announced only after the public repo review passes

## Secret files

Examples are committed. Real values are local only:

- `.env`
- production env files
- TLS certificates
- deploy keys

Keep machine-specific notes in ignored `.local/` files when needed.
