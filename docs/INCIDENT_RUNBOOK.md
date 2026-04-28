# Incident Runbook

## Quick reference

| Item | Value |
|------|-------|
| Production URL | https://whenwemeet.io |
| DNS / CDN | Cloudflare Pages (auto-deploy from `main`) |
| Backend host | GCP VM via `tools/deploy_prod_gcp.sh` |
| Monitoring | GitHub Actions CI, Cloudflare analytics |
| Logs | `docker compose logs -f backend-go` on GCP VM |

## Health checks

```bash
# Frontend (Cloudflare Pages)
curl -sI https://whenwemeet.io | head -5

# Backend livez / readyz
curl -sf https://whenwemeet.io/livez
curl -sf https://whenwemeet.io/readyz
```

## Common scenarios

### 1. Site unreachable (5xx or timeout)

1. Check Cloudflare status: https://www.cloudflarestatus.com
2. SSH to GCP VM: `ssh -i ~/.ssh/when2plan_ed25519 <user>@<ip>`
3. Check containers: `docker compose -f docker-compose.prod.yml ps`
4. Restart backend: `docker compose -f docker-compose.prod.yml restart backend-go`
5. Tail logs: `docker compose -f docker-compose.prod.yml logs -f --tail=100 backend-go`

### 2. Database connection failures (readyz failing)

1. Check Postgres: `docker compose -f docker-compose.prod.yml exec db pg_isready`
2. Check connection pool: look for `readyz` timeout errors in backend-go logs
3. Restart Postgres if needed: `docker compose -f docker-compose.prod.yml restart db`

### 3. High latency / degraded performance

1. Check p95 in latest nightly perf run (`.github/workflows/perf.yml` artifacts)
2. SSH and check container resources: `docker stats`
3. Check for runaway queries in Postgres: `SELECT * FROM pg_stat_activity WHERE state = 'active';`

### 4. Bad deploy / rollback

```bash
# Roll back to previous commit
./tools/rollback_prod.sh
```

### 5. SSL / certificate issues

- Cloudflare manages edge SSL automatically
- Origin cert: `deploy/cloudflare-origin.crt` + `.key` (not in git)
- Caddy mTLS verifies Cloudflare origin-pull CA

## Escalation

1. Check GitHub Actions for CI failures
2. Check Cloudflare dashboard for edge errors
3. SSH to VM for container-level investigation
