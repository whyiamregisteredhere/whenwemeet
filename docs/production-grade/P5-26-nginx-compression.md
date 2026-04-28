---
id: P5-26-nginx-compression
title: nginx static pre-compression
phase: 5
priority: low
effort: S
owner: unassigned
status: not-started
created: 2026-04-28
updated: 2026-04-28
depends_on: [P4-23-frontend-bundle, P3-15-container-hardening]
---

# nginx static pre-compression

## Problem

`frontend/nginx.conf` has no compression directives. Caddy (`encode gzip zstd`) compresses every response on-the-fly, repeating CPU work for the same static asset. When the frontend container is reached directly (or via a path that bypasses Caddy), responses are uncompressed. No `Vary: Accept-Encoding` is explicitly set on the nginx layer.

## Root cause

Compression was delegated to Caddy.

## Solution

1. Build-time pre-compression handled by P4-23 (`vite-plugin-compression` produces `.gz` and `.br`).
2. Switch to a brotli-capable nginx image. Options:
   - Build a custom `Dockerfile.nginx` `FROM nginxinc/nginx-unprivileged:1.27-alpine` and add the brotli module via the upstream `ngx_brotli` package; OR
   - Use `fholzer/nginx-brotli` (community, verify maintenance + scan); OR
   - Skip brotli at nginx layer and let Caddy/Cloudflare handle brotli, while nginx serves only `.gz` via `gzip_static`.
3. Update `frontend/nginx.conf`:
   ```
   gzip_static on;
   gzip_proxied any;
   gzip_vary on;
   # if brotli module loaded:
   brotli_static on;
   ```
   Add `add_header Vary "Accept-Encoding" always;` for cache correctness.
4. Verify Caddy passes through `Accept-Encoding` and respects upstream `Content-Encoding`. Avoid double-compression.

## Files affected

- `frontend/Dockerfile`
- `frontend/nginx.conf`
- `deploy/Caddyfile` (verify pass-through)

## Validation

1. Automated:
   - CI build assertion: `.gz` and `.br` files present alongside `.js` / `.css` in the built `dist/` (cross-check with P4-23).
2. Manual:
   - `curl -H 'Accept-Encoding: br' -I https://whenwemeet.io/assets/index-*.js` → `Content-Encoding: br`, byte length matches the `.br` artifact.
   - `curl -H 'Accept-Encoding: gzip' -I` → `Content-Encoding: gzip`.
   - `curl -I` (no encoding) → uncompressed.
   - Lighthouse "Enable text compression" audit passes.
3. Negative:
   - Remove `.br` from `dist/` (simulate broken build); request still succeeds with gzip fallback.

## Rollback

Revert nginx.conf and Dockerfile changes; pre-compressed files become unused but harmless.

## Done criteria

- [ ] Pre-compressed `.gz` and `.br` shipped with build
- [ ] nginx serves them via `gzip_static`/`brotli_static`
- [ ] Vary: Accept-Encoding set
- [ ] Verified end-to-end with curl

## Status log

- 2026-04-28: created
