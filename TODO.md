# whenwemeet.io Launch TODO

## 1) Product And Domain
- [ ] Confirm and activate domain name (`whenwemeet.io`).
- [ ] Configure DNS with provider of choice (Cloudflare recommended for DNS + CDN + DDoS baseline).
- [ ] Set `A`/`AAAA` or `CNAME` records for app and API.
- [ ] Add TLS certificate and force HTTPS.
- [ ] Final branding pass (favicon, social preview image, title/meta).

## 2) Cloud Decision (Choose One)

### Option A: GCP (recommended for simplest ops)
- [ ] Runtime: Cloud Run (backend + frontend static container if needed).
- [ ] Database: Cloud SQL for PostgreSQL.
- [ ] Secrets: Secret Manager.
- [ ] Edge protection: Cloud Armor + Cloudflare (optional but recommended).
- [ ] Logs/metrics: Cloud Logging + Cloud Monitoring.
- [ ] Backups: automated Cloud SQL backups + PITR.

### Option B: AWS
- [ ] Runtime: ECS Fargate (or App Runner for simpler initial setup).
- [ ] Database: RDS PostgreSQL.
- [ ] Secrets: AWS Secrets Manager.
- [ ] Edge protection: CloudFront + AWS WAF (optionally keep Cloudflare in front).
- [ ] Logs/metrics: CloudWatch.
- [ ] Backups: automated RDS backups + PITR.

## 3) Minimum Production Architecture
- [ ] `frontend` served behind CDN.
- [ ] `backend-go` as primary API deployment.
- [ ] PostgreSQL with private networking, no public DB access.
- [ ] Migrations run as deployment step.
- [ ] Health checks and restart policy enabled.
- [ ] Environment variables managed via secrets, not plain files.

## 4) Security Baseline
- [ ] Keep API rate limiting enabled.
- [ ] Add edge WAF rules (bot challenge, burst control, country/IP rules if needed).
- [ ] Restrict CORS to production domain(s).
- [ ] Enforce request body size limits.
- [ ] Add daily DB backup verification check.
- [ ] Set up basic abuse runbook (block IP, rotate keys, scale up).

## 5) Reliability And Observability
- [ ] Uptime check for `/healthz`.
- [ ] Error alerting (5xx threshold + latency threshold).
- [ ] DB CPU/storage/connection alarms.
- [ ] Log retention policy and cost cap.
- [ ] Review stale events by `last_accessed_at` and archive operationally when needed.

## 6) Validation Before Launch
- [ ] Run full test suite: `make test`.
- [ ] Run load scenario: 30 participants, many concurrent vote updates.
- [ ] Validate timezone behavior across at least 6 IANA zones and DST edge dates.
- [ ] Validate lock behavior under concurrent requests.
- [ ] Manual mobile checks (iOS Safari + Android Chrome).

## 7) Real-Time Updates Decision
- [ ] Keep current short polling (every 8s) for MVP simplicity.
- [ ] If real-time becomes critical, implement SSE endpoint before long polling.
- [ ] Add connection fallback: SSE -> polling.
- [ ] Add server-side cache headers/ETag to reduce payload cost for polling mode.

## 8) Post-Launch
- [ ] Add privacy-first analytics integration (already documented in README path).
- [ ] Review top user pain points from analytics and support feedback.
- [ ] Add synthetic test that creates an event, joins multiple participants, votes, and validates heatmap counts.
