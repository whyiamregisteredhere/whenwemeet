# whenwemeet.io

Minimal scheduling for groups. This repo contains the web app, backend, and deploy scripts.

## Where to look

- `frontend/` - UI, Playwright tests, screenshot catalogs
- `backend-go/` - API, file/Postgres storage, stream broker, security checks
- `docs/` - deeper notes, roadmaps, hardening checklists
- `tools/` - local run and deploy wrappers

## Local start

```bash
cp .env.example .env
./tools/build.sh
./tools/start.sh
```

Open:

- Frontend: `http://localhost:5173`
- API liveness: `http://localhost:8080/healthz`
- Runtime metrics: `http://localhost:8080/healthz/runtime` with header `X-Health-Token: $HEALTH_RUNTIME_TOKEN`

## Tests

```bash
./tools/tests.sh
```

Useful frontend checks:

```bash
cd frontend
npm test -- --run
npm run test:e2e
npm run test:e2e:matrix
```

## Deploy

Preferred GCP flow:

```bash
./tools/deploy_infra.sh --help
./tools/deploy_app.sh --help
./tools/deploy_edge.sh --help
```

Legacy compatibility wrapper:

```bash
./tools/deploy.sh --help
```

## Security and abuse notes

- [docs/SECURITY_NOTES.md](docs/SECURITY_NOTES.md)
- [docs/CLOUDFLARE_HARDENING_CHECKLIST.md](docs/CLOUDFLARE_HARDENING_CHECKLIST.md)
- [docs/GOOGLE_SAFE_PRODUCTION_CHECKLIST.md](docs/GOOGLE_SAFE_PRODUCTION_CHECKLIST.md)

Useful edge/origin helpers:

```bash
./tools/cloudflare_ips.sh hcl
./tools/cloudflare_ips.sh csv
```

## Auth model

- No user accounts.
- Organizer and participant access are carried by opaque browser cookies (`HttpOnly`) plus recovery links.
- The permanent organizer link restores organizer access automatically when opened in a browser.

## UI screenshots

Fresh screenshot catalogs live under `frontend/uiux-catalog/`.
