# Google-Safe Production Checklist

This checklist is for running `whenwemeet.io` on Google Cloud in a way that reduces the chance of future abuse suspensions.

It is biased toward:

- low-cost hosting
- no-auth public usage
- strong abuse controls at the edge
- simple operations

## 1. Core risk model

Google is unlikely to object to the product idea itself. The real risk is that a public no-auth service can look like:

- disposable landing-page infrastructure
- spam/phishing infrastructure
- bot-generated public content
- abnormal automated traffic
- an unmonitored platform with weak abuse response

For `whenwemeet`, the highest-risk surfaces are:

- event creation
- participant join/vote
- public share links
- custom slugs
- feedback submission
- live-update traffic

## 2. Required Cloudflare setup

### DNS and TLS

- Keep the production hostname proxied through Cloudflare.
- Use `Full (strict)` TLS.
- Enable:
  - Always Use HTTPS
  - Automatic HTTPS Rewrites
  - TLS 1.2+ only
  - HSTS after validation

### WAF and Bot Protection

- Enable Cloudflare Managed WAF.
- Enable Bot Fight Mode or Super Bot Fight Mode.
- The repo now includes Cloudflare Terraform automation for WAF/bot/rate rules under `infra/cloudflare/`.
- Add rate-limit / challenge rules for:
  - `POST /api/events`
  - `POST /api/events/*/participants`
  - `POST /api/feedback`
  - `/api/events/*/long-poll`
  - `/api/events/*/stream`

Start with managed challenge, then hard block only if needed.

### Turnstile

Turnstile should be enabled in production on anonymous write flows:

- create event
- join/vote
- feedback submit

Required production env:

```env
TURNSTILE_ENABLED=true
TURNSTILE_SECRET_KEY=...
TURNSTILE_EXPECTED_HOSTNAME=whenwemeet.io
TURNSTILE_REQUIRE_ON_CREATE=true
TURNSTILE_REQUIRE_ON_JOIN=true
TURNSTILE_REQUIRE_ON_FEEDBACK=true
VITE_TURNSTILE_SITE_KEY=...
```

Use invisible / interaction-only behavior. Legitimate users should usually pass without seeing a visible challenge.

## 3. Origin lockdown

Do not expose the VM directly to the public internet.

Recommended:

- allow only Cloudflare traffic to reach the origin, or
- use Cloudflare Tunnel / Authenticated Origin Pulls

Also:

- keep `GO_TRUSTED_PROXIES` configured correctly
- do not publish the raw origin IP anywhere
- the GCP infra wrapper now accepts `--web-cidrs` so 80/443 can be restricted to Cloudflare IP ranges instead of `0.0.0.0/0`

## 4. Application settings to keep on

### Live-update protection

Keep stream safeguards enabled:

```env
GO_STREAM_LIVE_UPDATES_ENABLED=true
GO_STREAM_AUTO_DISABLE_429_COUNT=120
GO_STREAM_AUTO_DISABLE_429_WINDOW=1m
GO_STREAM_AUTO_DISABLE_DURATION=5m
GO_RUNTIME_STREAM_SHED_INFLIGHT=300
GO_RUNTIME_STREAM_SHED_RETRY=5s
```

This allows the app to degrade to refresh-only mode under pressure instead of failing hard.

### Rate limiting

Keep separate read/write/stream rate limits enabled and tuned conservatively.

If traffic grows, increase limits slowly and only after observing normal usage.

### Disabled features

Keep unused features fully disabled in runtime:

- calendar integrations
- webhook/integration surfaces

Do not leave partially wired external integrations exposed if they are not part of the active product.

## 5. Safer product defaults

### Default slugs

- Keep default links random and opaque.
- Keep custom slugs advanced-only.
- Rate-limit slug availability checks and event creation.

### Event expiration

- Keep expiration enabled as a visible advanced option.
- Default events should expire automatically.
- Expiration should delete votes and associated participant data, not just hide them.

### Passcodes

- Protected events are optional and should stay advanced-only.
- Encourage strong passcodes.
- Consider raising minimum passcode length later.

## 6. Platform trust and abuse response

Google expects hosted platforms to show some ability to handle abuse.

Minimum practical posture:

- publish a simple acceptable-use / abuse page
- provide a visible abuse-report contact such as `abuse@...`
- review reports promptly
- remove clearly abusive content quickly

You do not need a huge moderation system. You do need:

- a reporting path
- a response process
- evidence that abuse controls exist

## 7. Monitoring and alerts

### Public health

- `/healthz` should remain liveness-only

### Private runtime health

- `/healthz/runtime` must stay private
- require `X-Health-Token`
- additionally protect it with Cloudflare Access or IP allowlists

Watch:

- `stream.live_updates_disabled`
- `stream.long_poll_429_recent`
- request spikes on write endpoints
- repeated challenge failures
- unusual bursts from single IP / ASN / region

Use:

```bash
HEALTH_RUNTIME_TOKEN=... ./tools/monitor_live_sync.sh https://whenwemeet.io
```

## 8. GCP-specific operational posture

### Logging

- Review Cloud Logging for abuse notifications regularly.
- Keep project owner email monitored.
- Alert on:
  - 429 spikes
  - unusual 4xx spikes on write endpoints
  - sustained 5xx increases

### Instance/networking

- use a dedicated VM, not shared shell hosting
- restrict ingress tightly
- keep the firewall as small as possible

### Backups

- if using file-mode, keep snapshot/WAL backups off-instance
- do not let backup failure block live traffic

## 9. If Google asks again

Be ready to state clearly:

- public anonymous writes require Cloudflare Turnstile
- Cloudflare WAF and bot protections are enabled
- edge rate limits are in place
- the origin is not directly public
- unused integrations are disabled
- event/share pages are not indexed
- the service has an abuse-reporting and takedown process
- live updates automatically degrade under pressure instead of amplifying abuse

## 10. Recommended launch gate

Do not reopen broad public promotion until all are true:

- Turnstile enabled in production
- WAF/bot mode enabled
- origin locked to Cloudflare
- edge rate limits configured
- private runtime health protected
- abuse-report contact published
- custom slugs monitored and rate-limited
- stream fail-safe tested

If any of those are missing, the project is more likely to look abuse-friendly from the outside.
