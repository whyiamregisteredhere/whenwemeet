---
id: P3-13-docker-healthchecks
title: Docker HEALTHCHECK on every service container
phase: 3
priority: blocker
effort: S
owner: unassigned
status: not-started
created: 2026-04-28
updated: 2026-04-28
depends_on: [P3-12-real-healthz]
---

# Docker HEALTHCHECK on every service container

## Problem

None of `backend-go/Dockerfile`, `backend-python/Dockerfile`, `frontend/Dockerfile` declare a `HEALTHCHECK`. `docker compose ps` reports all containers as healthy regardless of state. Compose `depends_on: condition: service_healthy` is not enforceable. Operators cannot tell from `docker inspect` whether a container is actually serving.

## Root cause

Healthcheck primitives were never added.

## Solution

1. **backend-go** (`backend-go/Dockerfile`):
   - Final stage uses `alpine:3.20`; install `wget` (already minimal). Add:
     ```
     HEALTHCHECK --interval=30s --timeout=3s --start-period=20s --retries=3 \
       CMD wget -q --spider http://localhost:8080/readyz || exit 1
     ```
2. **backend-python** (`backend-python/Dockerfile`):
   - Same, port `8081`, path `/readyz`. `wget` available in `python:3.11-slim`; if not, use `python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://localhost:8081/readyz', timeout=2).status==200 else 1)"`.
3. **frontend** (`frontend/Dockerfile`):
   - Final stage `nginx:alpine` (or unprivileged variant after P3-15). Add a healthcheck that hits `http://localhost/` (or `/healthz` if added to nginx config) and expects 200.
4. **docker-compose**:
   - In `docker-compose.prod.yml`, add `depends_on: { backend-go: { condition: service_healthy } }` for `caddy`. Same for backend-python where applicable.
5. **start-period tuning**: `start-period=30s` for backend-go to allow migrations to run before probes count failures.

## Files affected

- `backend-go/Dockerfile`
- `backend-python/Dockerfile`
- `frontend/Dockerfile`
- `docker-compose.yml`
- `docker-compose.prod.yml`

## Validation

1. Automated:
   - CI builds the images and runs `docker run --rm -d <img>; sleep 60; docker inspect --format='{{.State.Health.Status}}' <id>` and asserts `healthy`.
2. Manual:
   - `docker compose up -d` → `docker compose ps` shows all containers `(healthy)` within 60s.
   - Stop Postgres in compose → backend-go status flips to `unhealthy` within ~120s.
3. Negative:
   - Break the healthcheck command (typo) on a branch → status `unhealthy` after `start-period + interval*retries`.

## Rollback

Remove `HEALTHCHECK` directives.

## Done criteria

- [ ] HEALTHCHECK in all three Dockerfiles
- [ ] Compose uses `depends_on: service_healthy`
- [ ] Verified on staging

## Status log

- 2026-04-28: created
