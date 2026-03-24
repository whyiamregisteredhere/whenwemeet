# whenwemeet.io

Minimal, mobile-first group scheduling (When2Meet-style).

This README is intentionally short and focused on production deploy + analytics.

## Local quick start

```bash
cp .env.example .env
./tools/start.sh --build
```

Open:
- Frontend: `http://localhost:5173`
- API health: `http://localhost:8080/healthz`

Default local mode is file-backed storage. If you want to test Postgres locally:

```bash
./tools/start.sh --storage postgres --build
```

Run backend smoke E2E:

```bash
make e2e
```

Run browser E2E (Playwright, multi-user tabs/contexts):

```bash
cd frontend
npx playwright install chromium
npm run test:e2e
```

Run cross-device/browser matrix (desktop + mobile emulation):

```bash
cd frontend
npx playwright install chromium firefox webkit
npm run test:e2e:matrix
```

Run all test suites with one command:

```bash
./tools/tests.sh
```

Useful local/dev shortcuts:

```bash
./tools/start.sh                     # start local file-backed stack
./tools/start.sh --storage postgres  # start local stack with postgres
./tools/build.sh                     # rebuild frontend + backend-go images
./tools/deploy_infra.sh ...          # apply GCP infra
./tools/deploy_app.sh                # deploy app to the GCP VM from Terraform output
./tools/deploy.sh                   # legacy wrapper; prefer deploy_infra/deploy_app
```

## Automated production (GCP + Terraform)

This repo includes automation for:
- infrastructure provisioning (Compute Engine VM + static IP + firewall rules)
- release deployment from local machine
- rollback to previous release

### 1. Prerequisites

- GCP project with billing enabled
- authenticated CLI (`gcloud auth application-default login`)
- Terraform >= 1.6
- `ssh`, `rsync`, `curl`
- an SSH keypair on your machine (default: `~/.ssh/id_ed25519`)

### 2. Provision infrastructure

```bash
cd /path/to/when2plan
./tools/deploy_infra.sh --project <gcp-project-id> --ssh-key ~/.ssh/id_ed25519.pub --region us-central1 --zone us-central1-a
```

The script outputs `public_ip` and `ssh_command`.

### 3. Point your domain

Set DNS:
- `A` record: `@` -> Terraform `public_ip`
- optional `A` record: `www` -> same IP

### 4. Prepare production env

```bash
cp deploy/.env.prod.example deploy/.env.prod
```

Edit `deploy/.env.prod`:
- `APP_DOMAIN=whenwemeet.io` (or your real domain)
- Choose storage mode:
  - File-only (recommended default): `GO_STORAGE_BACKEND=file`, `GO_FILE_REPO_PATH=/data/events-store.json`, `GO_FEEDBACK_STORE_PATH=/data/feedback.jsonl`, `GO_FILE_REPO_MAX_EVENTS=10000`
    - optional low-cost durability sync: `GO_FILE_REPO_SYNC_ENABLED=true`, `GO_FILE_REPO_SYNC_TARGET=file:///data/backups` (or `s3://...` / `gs://...` with `aws`/`gsutil` available), `GO_FILE_REPO_SNAPSHOT_SYNC_EVERY=10m`, `GO_FILE_REPO_WAL_SYNC_EVERY=1m`
  - Postgres: `GO_STORAGE_BACKEND=postgres` plus `POSTGRES_PASSWORD` and `GO_DATABASE_URL`
- `GO_CORS_ORIGINS=https://<your-domain>`
- `VITE_API_BASE_URL=https://<your-domain>`
- `VITE_APP_BASE_URL=https://<your-domain>`
- `ENABLE_PYTHON_BACKEND=false` unless you explicitly need the Python admin backend
- live-update fail-safe (recommended):
  - `GO_STREAM_LIVE_UPDATES_ENABLED=true`
  - `GO_STREAM_AUTO_DISABLE_429_COUNT=120`
  - `GO_STREAM_AUTO_DISABLE_429_WINDOW=1m`
  - `GO_STREAM_AUTO_DISABLE_DURATION=5m`
  - `GO_RUNTIME_STREAM_SHED_INFLIGHT=300`
  - `GO_RUNTIME_STREAM_SHED_RETRY=5s`
- optional admin panel auth:
  - `PY_ADMIN_USERNAME=<admin-user>`
  - `PY_ADMIN_PASSWORD=<strong-password>`

### 5. Deploy release from local machine

```bash
./tools/deploy_app.sh
```

`tools/deploy_app.sh` resolves the VM IP from Terraform automatically. You can override host if needed:

```bash
./tools/deploy_app.sh --host <server-ip>
```

### Optional: Use Artifact Registry images (faster deploys + easy rollback)

1) Create registry (once):

```bash
./scripts/registry_gcp_setup.sh --project <gcp-project-id> --region us-central1 --repo whenwemeet
```

2) Build + push images locally (updates `deploy/.env.prod` with image tags):

```bash
./scripts/build_push_images.sh --project <gcp-project-id> --region us-central1 --repo whenwemeet
```

If you also need the Python backend image:

```bash
./scripts/build_push_images.sh --project <gcp-project-id> --region us-central1 --repo whenwemeet --with-python
```

3) Deploy using registry images:

```bash
./tools/deploy_app.sh
```

If `BACKEND_GO_IMAGE` and `FRONTEND_IMAGE` are set in `deploy/.env.prod`, deploy pulls those images on the VM. Otherwise it copies the repo and builds from source on the VM.

Deploy flow:
- copies the repository to `/opt/whenwemeet/releases/<release_id>` on the server
- updates `/opt/whenwemeet/current` symlink
- chooses compose profiles automatically:
  - `postgres` when `GO_STORAGE_BACKEND=postgres`
  - `python` when `ENABLE_PYTHON_BACKEND=true`
- checks health endpoint and keeps only recent releases

### 6. Rollback

Rollback to previous release:

```bash
DEPLOY_HOST=<server-ip> ./scripts/rollback_prod.sh
```

Rollback to an exact release id:

```bash
DEPLOY_HOST=<server-ip> ./scripts/rollback_prod.sh 20260216143000-ab12cd3
```

List releases:

```bash
DEPLOY_HOST=<server-ip> ./scripts/list_releases_prod.sh
```

### 7. Destroy infrastructure (if needed)

```bash
./scripts/infra_gcp_destroy.sh --project <gcp-project-id> --ssh-key ~/.ssh/id_ed25519.pub --region us-central1 --zone us-central1-a
```

### GCP resources created

- 1x Compute Engine VM (`e2-micro` by default)
- 1x static external IP
- 2x firewall rules:
  - SSH (22) from your CIDR
  - HTTP/HTTPS (80/443) from internet
- Uses existing VPC network (`default` by default)

## 1. Register Domain

1. Buy a domain from any registrar (Cloudflare, Namecheap, Porkbun, etc.).
2. In DNS, create:
   - `A` record: `@` -> your VPS public IPv4
   - Optional `AAAA` record: `@` -> your VPS IPv6
3. Wait for DNS propagation (usually minutes, sometimes longer).

## 2. Prepare Server (VPS)

Use Ubuntu 22.04+ (or similar).

```bash
sudo apt update
sudo apt install -y docker.io docker-compose-plugin
sudo systemctl enable --now docker
```

Open firewall:

```bash
sudo ufw allow OpenSSH
sudo ufw allow 80
sudo ufw allow 443
sudo ufw --force enable
```

## 3. Deploy App

```bash
git clone <your-repo-url> when2plan
cd when2plan
cp .env.example .env
```

Edit `.env` (minimum production values):

- Choose storage mode:
  - Postgres (default): `GO_STORAGE_BACKEND=postgres`, `POSTGRES_PASSWORD=<strong-random-password>`, and `GO_DATABASE_URL=...`
  - File-only: `GO_STORAGE_BACKEND=file`, `GO_FILE_REPO_PATH=/data/events-store.json`, `GO_FILE_REPO_MAX_EVENTS=1000`
    - optional low-cost durability sync: `GO_FILE_REPO_SYNC_ENABLED=true`, `GO_FILE_REPO_SYNC_TARGET=file:///data/backups` (or `s3://...` / `gs://...` with `aws`/`gsutil` available), `GO_FILE_REPO_SNAPSHOT_SYNC_EVERY=10m`, `GO_FILE_REPO_WAL_SYNC_EVERY=1m`
- `VITE_APP_BASE_URL=https://your-domain.com`
- `VITE_API_BASE_URL=https://your-domain.com`
- `GO_CORS_ORIGINS=https://your-domain.com`
- `PY_CORS_ORIGINS=https://your-domain.com`
- `GO_TRUSTED_PROXIES=<your reverse proxy CIDR list>` (if using proxy/CDN)
- live-update fail-safe (recommended):
  - `GO_STREAM_LIVE_UPDATES_ENABLED=true`
  - `GO_STREAM_AUTO_DISABLE_429_COUNT=120`
  - `GO_STREAM_AUTO_DISABLE_429_WINDOW=1m`
  - `GO_STREAM_AUTO_DISABLE_DURATION=5m`
  - `GO_RUNTIME_STREAM_SHED_INFLIGHT=300`
  - `GO_RUNTIME_STREAM_SHED_RETRY=5s`
- optional calendar connect (advanced overlay):
  - `GO_CALENDAR_GOOGLE_CLIENT_ID`, `GO_CALENDAR_GOOGLE_CLIENT_SECRET`, `GO_CALENDAR_GOOGLE_REDIRECT_URI`
  - `GO_CALENDAR_OUTLOOK_CLIENT_ID`, `GO_CALENDAR_OUTLOOK_CLIENT_SECRET`, `GO_CALENDAR_OUTLOOK_REDIRECT_URI`

Start:

```bash
docker compose up -d --build
```

## 4. Put Domain + HTTPS in Front (Caddy example)

Install Caddy and use this config:

```caddy
your-domain.com {
  encode gzip zstd

  handle /api/* {
    reverse_proxy 127.0.0.1:8080
  }

  handle {
    reverse_proxy 127.0.0.1:5173
  }
}
```

Reload Caddy:

```bash
sudo systemctl reload caddy
```

## Cloudflare hardening + monitoring

Production checklist:

- [docs/CLOUDFLARE_HARDENING_CHECKLIST.md](docs/CLOUDFLARE_HARDENING_CHECKLIST.md)

Quick monitor command:

```bash
./tools/monitor_live_sync.sh https://your-domain.com
```

## 5. Enable Analytics (GA4, optional)

Analytics is off by default.

### Create GA4 property

1. Open [Google Analytics](https://analytics.google.com/analytics/web/).
2. `Admin` (gear icon, bottom-left) -> `Create Property`.
3. In `Admin` -> `Data Streams` -> `Web` -> create stream for `https://your-domain.com`.
4. Copy the Measurement ID (`G-XXXXXXXXXX`).

### Configure app

Set in `.env`:

```bash
VITE_ANALYTICS_ENABLED=true
VITE_GA_MEASUREMENT_ID=G-XXXXXXXXXX
VITE_ANALYTICS_RESPECT_DNT=true
```

Rebuild frontend:

```bash
docker compose build frontend
docker compose up -d frontend
```

Tracked events:
- `page_view`
- `event_created`
- `event_page_opened`
- `participant_joined`
- `availability_saved`
- `event_locked`
- `share_action`
- `timezone_changed`
- `live_sync_mode`
- `ics_downloaded`
- `event_deleted_local`
- `api_error`

No participant names/tokens are sent.

KPI dashboard spec (conversion, time-to-first-vote, votes/event, lock rate, recurring vs one-time mix):
- See `docs/KPI_DASHBOARD.md`

## 6. Server Usage Logs (enabled by default)

Both backends emit structured request logs (method, route/path, status, latency, IP, user-agent, bytes in/out).

Docker logs:

```bash
docker compose logs -f backend-go
docker compose logs -f backend-python
```

Useful quick checks:

```bash
docker compose logs backend-go | rg '"status":5'
docker compose logs backend-go | rg '"latency_ms"'
```

Build a usage report from logs (includes average events per user proxy, based on IP):

```bash
docker compose logs backend-go backend-python | python3 scripts/usage_report.py
```

JSON output:

```bash
docker compose logs backend-go backend-python | python3 scripts/usage_report.py --json
```

## 7. Open Analytics (Reports + Admin)

Use [Google Analytics](https://analytics.google.com/analytics/web/) and select your property.

- Usage overview: `Reports`
- Live users now: `Reports` -> `Realtime`
- Event usage: `Reports` -> `Engagement` -> `Events`
- Admin page: click the bottom-left gear icon (`Admin`)

If you need direct admin URL format:

`https://analytics.google.com/analytics/web/#/p<PROPERTY_ID>/admin`

## 8. Minimal Abuse / DDoS Protection

Set stricter limits in `.env`:

```bash
GO_RATE_LIMIT_RPS=2
GO_RATE_LIMIT_BURST=8
GO_RATE_LIMIT_READ_RPS=4
GO_RATE_LIMIT_READ_BURST=16
GO_RATE_LIMIT_WRITE_RPS=2
GO_RATE_LIMIT_WRITE_BURST=8
GO_RATE_LIMIT_STREAM_RPS=2
GO_RATE_LIMIT_STREAM_BURST=8
GO_MAX_BODY_BYTES=65536

PY_RATE_LIMIT_PER_MIN=120
PY_MAX_BODY_BYTES=65536
```

Recommended minimal edge protection:

1. Put Cloudflare (or any CDN/WAF) in front.
2. Keep only ports `80/443` open publicly.
3. Keep CORS locked to your domain only.
4. Keep `GO_TRUSTED_PROXIES` correct if behind reverse proxy/CDN.

## 9. Maintenance

Events are long-lived (no forced 30-day expiry).
Cleanup expired events:

```bash
cd backend-go
go run ./cmd/server cleanup
```

When using Postgres, you can review stale events with:

```bash
docker compose exec postgres psql -U commontime -d commontime \
  -c "SELECT slug, title, last_accessed_at FROM events ORDER BY last_accessed_at ASC LIMIT 50;"
```
