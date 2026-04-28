---
id: P3-15-container-hardening
title: Container hardening (non-root, npm ci, pinned bases)
phase: 3
priority: blocker
effort: M
owner: unassigned
status: not-started
created: 2026-04-28
updated: 2026-04-28
depends_on: []
---

# Container hardening (non-root, npm ci, pinned bases)

## Problem

- `backend-python/Dockerfile` runs as **root**, single-stage, installs into system site-packages, no `--require-hashes`.
- `frontend/Dockerfile` uses `npm install` (not `npm ci`) — non-reproducible builds despite a lockfile being copied. Final stage runs nginx as root in the default `nginx:alpine` image.
- No image vulnerability scanning (handled in P3-20).
- `backend-go/Dockerfile` is good (multi-stage, non-root) but base is not digest-pinned.

## Root cause

Initial Dockerfiles optimised for simplicity.

## Solution

1. **backend-python**:
   - Multi-stage build: builder installs deps into a venv; runtime copies the venv only.
   - Add a non-root user (`useradd -u 10001 -m app`); `USER app`; `WORKDIR /app` chowned to that user.
   - Pin base image to a digest (`python:3.11-slim@sha256:...`).
   - Use `pip install --no-cache-dir --require-hashes -r requirements.txt` (export hashed lockfile via `pip-compile`).
2. **frontend**:
   - Replace `npm install` with `npm ci --include=dev` (requires lockfile in build context — confirm).
   - Switch runtime to `nginxinc/nginx-unprivileged:1.27-alpine@sha256:...`. Default port becomes 8080; update `docker-compose.prod.yml` and `deploy/Caddyfile` upstream.
   - Drop unnecessary capabilities (`--cap-drop=ALL --cap-add=NET_BIND_SERVICE` not needed once port is 8080).
   - Add `USER nginx` explicitly (already default in unprivileged image).
3. **backend-go**:
   - Pin `golang:1.22-alpine@sha256:...` and `alpine:3.20@sha256:...` digests.
   - Verify `USER app` already present.
4. **All Dockerfiles**:
   - Add `STOPSIGNAL SIGTERM` (Go default works; Python uvicorn benefits from explicit).
   - Add `LABEL org.opencontainers.image.source=https://github.com/...` and `image.revision=$GIT_SHA` (build arg).

## Files affected

- `backend-python/Dockerfile`
- `backend-python/requirements.txt` (new, generated from pyproject)
- `frontend/Dockerfile`
- `frontend/nginx.conf` — port 8080
- `backend-go/Dockerfile`
- `docker-compose.prod.yml`
- `deploy/Caddyfile` — frontend upstream port

## Validation

1. Automated:
   - CI build runs all images and asserts `id` inside container is non-zero UID for backend-python and frontend.
   - Trivy scan in CI (P3-20) blocks HIGH/CRITICAL.
2. Manual:
   - `docker exec backend-python id` → `uid=10001(app)`.
   - `docker exec frontend id` → non-root.
   - Site loads via Caddy → frontend on staging.
3. Negative:
   - Rebuild without lockfile → `npm ci` fails fast.
   - Try writing to `/app` as runtime user when filesystem is read-only → blocked.

## Rollback

Revert Dockerfiles.

## Done criteria

- [ ] Python container runs non-root
- [ ] Frontend uses `npm ci` and unprivileged nginx
- [ ] All bases digest-pinned
- [ ] Compose port mapping updated
- [ ] Trivy scan clean

## Status log

- 2026-04-28: created
