# Deployment Guide

WhenWeMeet runs on Cloudflare Pages (frontend), GCP Compute Engine (backend API), and Cloud SQL (Postgres). This guide covers local development deployments and production deployment procedures.

## Architecture Overview

- **Frontend**: React + Vite deployed to Cloudflare Pages with Functions for edge logic
- **API**: Go server on GCP Compute Engine with Cloud SQL Postgres backend
- **Secondary backend**: Python Flask for admin operations
- **Edge compute**: Cloudflare Workers for rate limiting and request filtering

## Local Development Deployment

### Prerequisites

- Node.js 18+ and npm
- Go 1.22+
- Python 3.10+
- Docker and Docker Compose
- Git

### Environment Setup

1. Copy example environment files:

```bash
cp .env.example .env
cp deploy/.env.prod.example deploy/.env.prod
```

2. Edit `.env` with local values (never commit):

```bash
# .env (local only, ignored by git)
DATABASE_URL=postgresql://postgres:password@localhost:5432/whenwemeet_dev
REDIS_URL=redis://localhost:6379
VITE_API_URL=http://localhost:8080
```

3. Build and start services:

```bash
./tools/build.sh
./tools/start.sh
```

This starts:
- Frontend: http://localhost:5173
- API: http://localhost:8080
- Database: localhost:5432

### Local Testing

Run before committing:

```bash
./tools/tests.sh                 # Fast gate: backend + frontend + E2E contracts
./tools/tests_release.sh         # Release gate: stricter checks
./tools/tests_full_after_gate.sh # Full suite: realism + abuse + performance
```

See [docs/PRODUCTION_QUALITY_CHECKLIST.md](/docs/PRODUCTION_QUALITY_CHECKLIST.md) for test layer details.

## Production Deployment

### Prerequisites

- GCP project with Compute Engine and Cloud SQL enabled
- Cloudflare account with Pages and Workers
- SSH key in `~/.ssh/when2plan_ed25519` (or update `tools/deploy_prod_gcp.sh`)
- Real environment values in `deploy/.env.prod` (not committed)

### One-Command Deploy (Recommended)

```bash
./tools/publish_prod.sh
```

This script:

1. Verifies you are on `main` branch
2. Verifies working tree is clean
3. Runs frontend unit tests and production build
4. Runs worker rate-limit smoke if edge rate-limit code changed
5. Pushes `main` to GitHub
6. Deploys frontend to Cloudflare Pages
7. Runs live production smoke against API
8. Deploys backend to GCP Compute Engine

**Options:**
- `--skip-tests`: Skip test gate (not recommended for production)
- `--dry-run`: Show steps without executing

### Secrets Management

Production secrets are **never** stored in git. Keep these local only:

**`deploy/.env.prod`** (ignored by .gitignore):
```bash
DATABASE_URL=postgresql://user:password@cloudsql-ip:5432/whenwemeet
REDIS_URL=redis://redis-ip:6379
CLOUDFLARE_API_TOKEN=
CLOUDFLARE_ACCOUNT_ID=
GCP_PROJECT_ID=whenwemeet-492802
GCP_SERVICE_ACCOUNT_KEY=/path/to/key.json
```

**TLS Certificates** (ignored by .gitignore):
- `deploy/cloudflare-origin.crt`
- `deploy/cloudflare-origin.key`

**SSH Key** (ignored by .gitignore):
- `~/.ssh/when2plan_ed25519` (machine-only)

### Environment Variables

**Frontend (.env for local, wrangler.toml for Cloudflare):**
- `VITE_API_URL`: API base URL (http://localhost:8080 local, https://api.whenwemeet.io prod)
- `VITE_ENABLE_ANALYTICS`: true/false for analytics

**Backend (deploy/.env.prod):**
- `DATABASE_URL`: Cloud SQL connection string
- `REDIS_URL`: Redis endpoint for session/cache
- `PORT`: Server port (default 8080)
- `LOG_LEVEL`: debug/info/warn/error
- `ENVIRONMENT`: production/staging/local

**Edge (wrangler.toml):**
- `CLOUDFLARE_ACCOUNT_ID`: Your Cloudflare account
- `CF_API_TOKEN`: Cloudflare API token

### Deployment Steps (Manual)

If `publish_prod.sh` fails, run steps individually:

#### 1. Frontend to Cloudflare Pages

```bash
cd frontend
npm run build
npm run deploy  # or use Cloudflare CLI
```

#### 2. Backend to GCP

```bash
./tools/deploy_prod_gcp.sh
```

This script:
- Connects to GCP VM via SSH
- Pulls latest main branch
- Runs database migrations
- Restarts Go service
- Verifies health endpoint

#### 3. Edge Workers

```bash
./tools/deploy_edge.sh
```

Deploys Cloudflare Workers for:
- Rate limiting
- Request filtering
- Analytics middleware

### Verification

After deploy, run smoke tests against production:

```bash
./tools/smoke_live_prod_edge.sh
```

This creates a test event, verifies API responses, and cleans up.

### Rollback

If something goes wrong:

#### Quick Frontend Rollback
Cloudflare Pages keeps deployment history. Use the UI to roll back to previous build.

#### Backend Rollback
```bash
./tools/rollback_bot_gateway.sh  # For bot gateway specifically
```

Or manually:
```bash
ssh -i ~/.ssh/when2plan_ed25519 user@prod-api-vm
cd /opt/whenwemeet
git checkout <previous-commit>
./build.sh
systemctl restart whenwemeet
```

#### Database Rollback
PostgreSQL WAL backups kept in Cloud Storage. See [docs/DB_BACKUP_DR.md](/docs/DB_BACKUP_DR.md) for detailed recovery procedures.

## Production Observability

### Logs

**Frontend errors**: Cloudflare Pages dashboard → Analytics

**API errors**: 
```bash
ssh -i ~/.ssh/when2plan_ed25519 user@prod-api-vm
journalctl -u whenwemeet -f  # Follow API logs
```

**Edge logs**:
```bash
./tools/monitor_live_sync.sh
```

### Monitoring

- Uptime: [KPI_DASHBOARD.md](/docs/KPI_DASHBOARD.md)
- Performance: Cloudflare Analytics + New Relic
- Errors: Sentry (if configured)

### Incident Response

See [docs/INCIDENT_RUNBOOK.md](/docs/INCIDENT_RUNBOOK.md) for:
- Database failures
- API crashes
- Rate limit abuse
- Security incidents

## Cloudflare Free Tier Constraints

WhenWeMeet uses Cloudflare's free tier. Know these limits:

- Pages: 500 builds/month, unlimited requests
- Workers: 100,000 requests/day
- KV: 100,000 reads/day, 1,000 writes/day
- D1 Database: Not used (using Cloud SQL)

Estimate load before launch: [docs/CLOUDFLARE_FREE_TIER_LOAD.md](/docs/CLOUDFLARE_FREE_TIER_LOAD.md)

## Version Management

Releases follow semantic versioning:

```bash
git tag v1.0.0
git push origin v1.0.0
```

Then `publish_prod.sh` deploys tagged version.

See [CHANGELOG.md](/CHANGELOG.md) for release notes.

## Database Migrations

Migrations run automatically during backend startup. To apply manually:

```bash
ssh -i ~/.ssh/when2plan_ed25519 user@prod-api-vm
cd /opt/whenwemeet
./migrate.sh up
```

Rollback a migration:
```bash
./migrate.sh down
```

Migration files are in `backend-go/migrations/`.

## Secrets Rotation

### API Keys (Quarterly)
```bash
# Update CLOUDFLARE_API_TOKEN in deploy/.env.prod
./tools/publish_prod.sh
```

### TLS Certificates (Before Expiration)
```bash
./tools/deploy_edge.sh
```

### Database Credentials (As Needed)
Update `DATABASE_URL` in `deploy/.env.prod`:
```bash
deploy/.env.prod # Edit with new password
./tools/deploy_prod_gcp.sh
```

## Getting Help

- Deployment issues? See [TROUBLESHOOTING.md](/TROUBLESHOOTING.md)
- Emergency? See [docs/INCIDENT_RUNBOOK.md](/docs/INCIDENT_RUNBOOK.md)
- Questions? Open an issue with deployment context
