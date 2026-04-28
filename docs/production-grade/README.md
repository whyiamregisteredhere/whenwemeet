# Production-Grade Hardening Plan

Tracker for the 24 work items required to bring WhenWeMeet to production-grade quality. Each item lives in its own file with frontmatter-tracked status. PRs that change behaviour should also update the matching tracker.

## How to use

1. Pick an item with `status: not-started` and no unmet `depends_on`.
2. Edit its frontmatter: `status: in-progress`, set `owner`, bump `updated`.
3. Implement the change. Add a Status log entry per working session.
4. Move to `status: review` once the PR is open. Reviewer flips to `done` after the Validation steps pass on prod.

## Status legend

| status        | meaning                                                  |
|---------------|----------------------------------------------------------|
| not-started   | nothing in progress                                      |
| in-progress   | actively being worked on (one owner)                     |
| blocked       | waiting on a dependency or external change               |
| review        | PR open, validation pending                              |
| done          | merged, validated on prod, tracker frontmatter set       |

## Items

### Phase 1 — CI & Release Safety (blockers)

| ID | Title | Priority | Effort | Status |
|---|---|---|---|---|
| P1-01 | [CI pipeline](P1-01-ci-pipeline.md) | blocker | M | not-started |
| P1-02 | [Migration versioning + missing files](P1-02-migrations-versioning.md) | blocker | M | not-started |
| P1-03 | [Publish-prod requires green CI](P1-03-publish-prod-gates.md) | blocker | S | not-started |
| P1-04 | [Reject default secrets at deploy](P1-04-rotate-health-token.md) | blocker | S | not-started |

### Phase 2 — Origin & Edge Hardening

| ID | Title | Priority | Effort | Status |
|---|---|---|---|---|
| P2-05 | [Cloudflare Authenticated Origin Pulls](P2-05-cloudflare-aop.md) | high | M | not-started |
| P2-06 | [Dependency CVE bumps](P2-06-dependency-bumps.md) | high | S | not-started |
| P2-07 | [CSRF defence on cookie auth](P2-07-csrf-defense.md) | medium | S | not-started |
| P2-08 | [Admin access gate](P2-08-admin-access-gate.md) | medium | M | not-started |
| P2-09 | [CORS origin validation](P2-09-cors-validation.md) | medium | S | not-started |
| P2-10 | [CSP nonces, drop unsafe-inline](P2-10-csp-nonces.md) | low | M | not-started |
| P2-11 | [Privacy policy: server logs disclosure](P2-11-privacy-md-update.md) | medium | S | not-started |

### Phase 3 — Operational Readiness

| ID | Title | Priority | Effort | Status |
|---|---|---|---|---|
| P3-12 | [Real /readyz with DB ping](P3-12-real-healthz.md) | blocker | S | not-started |
| P3-13 | [Docker HEALTHCHECK on all services](P3-13-docker-healthchecks.md) | blocker | S | not-started |
| P3-14 | [Zero-downtime deploys (blue/green)](P3-14-zero-downtime-deploy.md) | blocker | L | not-started |
| P3-15 | [Container hardening](P3-15-container-hardening.md) | blocker | M | not-started |
| P3-16 | [Graceful shutdown wiring](P3-16-graceful-shutdown.md) | medium | S | not-started |
| P3-17 | [Metrics, tracing, request IDs](P3-17-observability-stack.md) | high | L | not-started |
| P3-18 | [Typed sentinel errors](P3-18-typed-errors.md) | medium | M | not-started |
| P3-19 | [DB backup + restore runbook](P3-19-backup-runbook.md) | blocker | M | not-started |
| P3-20 | [Image vulnerability scanning](P3-20-image-scanning.md) | high | S | not-started |

### Phase 4 — Performance

| ID | Title | Priority | Effort | Status |
|---|---|---|---|---|
| P4-21 | [ETag on event reads](P4-21-event-etag.md) | high | M | not-started |
| P4-22 | [Diff-based ReplaceAvailability](P4-22-replace-availability-diff.md) | high | M | not-started |
| P4-23 | [Frontend bundle slimming](P4-23-frontend-bundle.md) | high | M | not-started |
| P4-24 | [Postgres + D1 index parity](P4-24-postgres-indexes.md) | medium | S | not-started |
| P4-25 | [Perf regression baseline](P4-25-perf-regression-baseline.md) | medium | M | not-started |

### Phase 5 — Polish

| ID | Title | Priority | Effort | Status |
|---|---|---|---|---|
| P5-26 | [nginx static compression](P5-26-nginx-compression.md) | low | S | not-started |
| P5-27 | [Doc cleanup + CHANGELOG + runbooks](P5-27-doc-cleanup.md) | medium | S | not-started |
| P5-28 | [Python tests + structured logging](P5-28-python-tests-and-logging.md) | medium | M | not-started |
| P5-29 | [E2E against real backend](P5-29-e2e-real-backend.md) | medium | M | not-started |

## Dependency graph

```mermaid
graph LR
  P1-01 --> P1-03
  P3-12 --> P3-13
  P3-12 --> P3-14
  P3-13 --> P3-14
  P4-21 --> P4-25
  P4-22 --> P4-25
  P4-23 --> P5-26
  P3-15 --> P5-26
  P1-01 --> P3-20
  P1-01 --> P2-06
```

## Excluded from this plan (deliberate)

- Retiring or formalising the Cloudflare Pages / D1 mirror (`functions/`).
- Replacing Gin or migrating off Postgres.
- User accounts / login.
- File-storage backend for prod (already disallowed in env examples).
