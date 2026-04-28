# Changelog

All notable changes to this project are documented in this file.

## Unreleased

### Added
- `.github/dependabot.yml` — 7 ecosystem update configs (gomod, npm, pip, docker, actions)
- `.github/workflows/perf.yml` — nightly k6 perf regression gate (p95 threshold)
- Trivy Docker image scan in CI pipeline
- `ErrValidation` / `ErrLimitReached` typed error sentinels in backend-go
- `jsonWithETag` — weak ETag + 304 Not Modified for GET event endpoints
- Request ID middleware — generates time-sortable ID when `X-Request-Id` absent
- CSRF origin-check middleware for mutating requests
- CORS origin validation rejects `*`, `null`, non-localhost http
- `/livez` and `/readyz` health endpoints
- Docker healthchecks in docker-compose and Dockerfile
- Graceful shutdown with context cancellation
- Pre-compressed `.gz`/`.br` assets via vite-plugin-compression2
- `gzip_static on` in nginx for serving pre-compressed bundles
- `structlog` JSON logging in backend-python
- Caddy mTLS client auth with Cloudflare origin-pull CA
- Admin IP restriction in Caddyfile via `ADMIN_ALLOWED_IPS` env
- Deploy script guards: CI gate, placeholder rejection
- Privacy policy server-logs section

### Changed
- Go upgraded to 1.25 (module, Dockerfile, CI)
- Frontend Dockerfile: `npm install` → `npm ci --ignore-scripts`, non-root user
- Dependency bumps: npm audit fixes, Go module updates

### Fixed
- Hardcoded `/Users/yube/` paths stripped from all markdown docs
