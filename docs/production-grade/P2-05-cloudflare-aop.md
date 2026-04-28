---
id: P2-05-cloudflare-aop
title: Cloudflare Authenticated Origin Pulls + origin firewall
phase: 2
priority: high
effort: M
owner: unassigned
status: not-started
created: 2026-04-28
updated: 2026-04-28
depends_on: []
---

# Cloudflare Authenticated Origin Pulls + origin firewall

## Problem

The GCP origin VM accepts TLS handshakes from any client. Cloudflare Origin certificates are presented by Caddy but Caddy never requires a client cert from Cloudflare. Anyone who learns the origin IP (Shodan, historical DNS, leaked log) can bypass Cloudflare entirely: WAF, rate limits, Turnstile, bot management — all skipped. `docs/SECURITY_NOTES.md` recommends putting Cloudflare in front but never enforces it. `tools/cloudflare_ips.sh` exists but is not wired into firewall rules.

## Root cause

Edge protection was treated as additive rather than as the only ingress.

## Solution

1. **Cloudflare side**: Enable Authenticated Origin Pulls (zone-level) via Terraform.
   - In `infra/cloudflare/main.tf` add `resource "cloudflare_authenticated_origin_pulls" "zone"` with `enabled = true`.
   - Use Cloudflare's per-zone CA (no custom upload needed for zone-level AOP).
2. **Caddy side**: Require AOP client cert.
   - Vendor Cloudflare's AOP CA bundle (`https://developers.cloudflare.com/ssl/static/authenticated_origin_pull_ca.pem`) as `deploy/cf-aop-ca.pem` (this is a public CA, safe to commit).
   - In `deploy/Caddyfile`, add inside the `tls` block:
     ```
     tls /etc/caddy/cloudflare-origin.crt /etc/caddy/cloudflare-origin.key {
       client_auth {
         mode require_and_verify
         trust_pool file /etc/caddy/cf-aop-ca.pem
       }
     }
     ```
   - Mount the CA via `docker-compose.prod.yml`.
3. **GCP firewall**: Restrict 443 ingress to Cloudflare IP ranges only.
   - Update `infra/gcp-free-tier/main.tf` `google_compute_firewall.allow_https` to use `source_ranges = local.cloudflare_v4_ranges` (concat of v4 and v6 in two firewall resources).
   - Generate ranges from `tools/cloudflare_ips.sh`; write to `infra/gcp-free-tier/cloudflare_ips.auto.tfvars`.
   - Add a weekly GitHub Actions cron (`.github/workflows/cloudflare-ips.yml`) that runs `cloudflare_ips.sh`, opens a PR if ranges changed.
4. **SSH**: Keep port 22 open only to operator IPs (already the case via `infra/gcp-free-tier/main.tf` if `ssh_source_ranges` set; verify and document).
5. **Docs**: Update `docs/SECURITY_NOTES.md` with the new model. Note that direct-to-origin requests now fail TLS handshake.

## Files affected

- `infra/cloudflare/main.tf`
- `infra/gcp-free-tier/main.tf`
- `infra/gcp-free-tier/cloudflare_ips.auto.tfvars` (new, generated)
- `deploy/Caddyfile`
- `deploy/cf-aop-ca.pem` (new, vendored public CA)
- `docker-compose.prod.yml` — mount CA file
- `.github/workflows/cloudflare-ips.yml` (new)
- `docs/SECURITY_NOTES.md`

## Validation

1. Automated:
   - Cron workflow can produce a PR with updated IP ranges.
2. Manual on staging:
   - Apply Terraform changes; deploy Caddy with new config.
   - From a non-Cloudflare host: `curl --resolve whenwemeet.io:443:<origin-ip> https://whenwemeet.io/healthz` → TLS handshake fails (`tls: alert client cert required` or firewall drop).
   - From a real browser via Cloudflare: site works normally.
   - From the GCP VM itself: `curl https://localhost/healthz -H 'Host: whenwemeet.io' --insecure` → works (loopback unaffected).
3. Negative:
   - Temporarily disable AOP in Cloudflare; direct-to-origin still blocked by firewall (defence in depth).
   - Re-enable AOP and remove firewall restriction in a test branch; direct-to-origin TLS still fails because Caddy requires client cert.

## Rollback

Revert Terraform + Caddyfile + compose mount in one commit. Cloudflare AOP toggleable via Cloudflare API in seconds.

## Done criteria

- [ ] AOP enabled on zone
- [ ] Caddy enforces client cert
- [ ] GCP firewall restricted to Cloudflare ranges (v4 + v6)
- [ ] Weekly IP-refresh workflow active
- [ ] `docs/SECURITY_NOTES.md` updated
- [ ] Verified blocked from external host

## Status log

- 2026-04-28: created
