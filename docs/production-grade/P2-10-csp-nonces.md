---
id: P2-10-csp-nonces
title: CSP nonces, drop unsafe-inline
phase: 2
priority: low
effort: M
owner: unassigned
status: not-started
created: 2026-04-28
updated: 2026-04-28
depends_on: []
---

# CSP nonces, drop unsafe-inline

## Problem

`backend-go/internal/middleware/security_headers.go` ships `script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com`. `'unsafe-inline'` is required because:

- The share page template (`backend-go/internal/handlers/share_page.go`) embeds an inline `<script>window.location.replace(...)</script>` plus a `<meta http-equiv="refresh">` fallback.
- The Python admin page (`backend-python/app/api/routes.py`) embeds large inline JS blocks driving the dashboard.

This weakens XSS defence-in-depth. React production builds do not need inline scripts.

## Root cause

Server-rendered HTML pages were authored before CSP was tightened.

## Solution

1. **Per-request nonce middleware (Go)**:
   - Generate a 16-byte random nonce per request (`crypto/rand`, base64 URL-encoded).
   - Store on the `gin.Context` and replace the static CSP header so `script-src` includes `'nonce-XXX'` instead of `'unsafe-inline'`.
2. **Share page**:
   - Update the template to render `<script nonce="{{ .Nonce }}">…</script>`.
   - Verify the `<meta refresh>` no-JS fallback still works.
3. **Python admin page**:
   - Move all inline JS to a static file `backend-python/app/static/admin.js` served by FastAPI `StaticFiles`.
   - Add `script-src 'self'` only (no inline) for `/admin*` responses.
   - Or, if some bootstrapping must remain inline, generate a per-request nonce in `routes.py` and inject it into both the CSP header and the `<script nonce="...">` tag.
4. Drop `'unsafe-inline'` from the global CSP in `security_headers.go` once both pages are migrated. Keep `'unsafe-inline'` for `style-src` only if Tailwind runtime injects styles (verify; otherwise drop too).
5. Update `docs/SECURITY_NOTES.md`.

## Files affected

- `backend-go/internal/middleware/security_headers.go`
- `backend-go/internal/handlers/share_page.go`
- `backend-go/internal/handlers/share_page_template.html` (or wherever the template lives)
- `backend-python/app/api/routes.py`
- `backend-python/app/static/admin.js` (new)
- `docs/SECURITY_NOTES.md`

## Validation

1. Automated:
   - Add a Playwright e2e check that loads `/s/<slug>` and the SPA root, observes zero `Content Security Policy violation` console messages.
   - Python test asserts `/admin` response includes `Content-Security-Policy: …` without `unsafe-inline`.
2. Manual:
   - Open Chrome devtools on staging; navigate share page → SPA → admin. No CSP errors in console.
   - `curl -I https://whenwemeet.io/s/<slug>` shows expected CSP.
3. Negative:
   - Inject a stray inline `<script>alert(1)</script>` into a template; browser blocks it (CSP violation logged).

## Rollback

Restore `'unsafe-inline'` in `security_headers.go`.

## Done criteria

- [ ] Per-request nonces wired up
- [ ] Share page and admin page use nonces
- [ ] `'unsafe-inline'` removed from `script-src`
- [ ] CSP-violation e2e test in CI
- [ ] Documented in `docs/SECURITY_NOTES.md`

## Status log

- 2026-04-28: created
