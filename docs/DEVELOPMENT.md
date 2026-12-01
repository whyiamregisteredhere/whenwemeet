# Development Guide

## Stack

Before making product-shape changes, read:

- [docs/REPO_RULES.md](/docs/REPO_RULES.md)
- [docs/HISTORICAL_DECISIONS.md](/docs/HISTORICAL_DECISIONS.md)
- [docs/STATE_MATRIX.md](/docs/STATE_MATRIX.md)
- [docs/TEST_ROUTING.md](/docs/TEST_ROUTING.md)
- [docs/KNOWN_ISSUES.md](/docs/KNOWN_ISSUES.md)


- Frontend: React 18, Vite, Tailwind, Vitest, Playwright
- API: Cloudflare Pages Functions (`functions/api/*`), Node tests in `functions/tests/`
- Database: Cloudflare D1 (SQLite), schema in `db/schema_d1.sql`
- Rate limiting: Cloudflare KV
- Runtime locally: `wrangler pages dev` (same code and database engine as production)

## Local setup

1. Install dependencies:

```bash
npm install
(cd frontend && npm install)
cp .env.example .env   # optional
```

2. Start the API (port 8788, local D1) and the app (port 5173, hot reload):

```bash
./tools/start.sh
```

3. Open `http://127.0.0.1:5173`. Vite proxies `/api` to the local Pages Functions.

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
node --test functions/tests/*.test.mjs
cd frontend && npm run test:e2e:edge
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
