---
id: P4-23-frontend-bundle
title: Frontend bundle slimming + pre-compression
phase: 4
priority: high
effort: M
owner: unassigned
status: not-started
created: 2026-04-28
updated: 2026-04-28
depends_on: []
---

# Frontend bundle slimming + pre-compression

## Problem

- `@vvo/tzdb` is the single largest dep, eagerly loaded as part of `time_vendor` chunk in `frontend/vite.config.ts`. It ships on first interaction with the timezone picker, but is currently included in the initial JS surface area for any page touching time.
- No bundle-size visibility (no `rollup-plugin-visualizer`, no CI budget enforcement).
- Static assets are not pre-compressed at build time. Caddy `encode gzip zstd` re-compresses every request, and the frontend nginx serves uncompressed when reached directly.

## Root cause

Bundling decisions never revisited; compression handled at the proxy.

## Solution

1. **Lazy-load `@vvo/tzdb`**:
   - Refactor `TimezoneSelect` so the `tzdb` import is `async () => import('@vvo/tzdb')` triggered when the dropdown opens (or on idle via `requestIdleCallback` after first paint).
   - Show a placeholder with the user's detected IANA zone name (from `Intl.DateTimeFormat().resolvedOptions().timeZone`) while loading.
   - Audit other consumers (`lib/timezone.ts`) to also lazy-resolve.
2. **Bundle visibility**:
   - Add `rollup-plugin-visualizer` to `vite.config.ts` behind `process.env.VITE_ANALYZE`.
   - CI step that runs `VITE_ANALYZE=1 npm run build` and uploads `stats.html` as artifact.
3. **Bundle budgets**:
   - Use `size-limit` or a small custom check to fail CI if the initial JS chunk exceeds a budget (e.g. 180 KB gzip for `index-*.js`).
4. **Pre-compression**:
   - Add `vite-plugin-compression` for both gzip and brotli, producing `.gz` and `.br` siblings of every static asset at build time.
   - Update `frontend/nginx.conf` to enable `gzip_static on` and `brotli_static on` (requires brotli module — handled in P3-15 by switching to a brotli-enabled image, or in P5-26 if separate).
5. **Image optimisation** (low priority but covered here):
   - Add `vite-imagetools` for marketing PNG → WebP conversion. Update `<picture>` usages with `srcset`.
   - Run `oxipng` over committed PNGs (one-shot).

## Files affected

- `frontend/src/components/TimezoneSelect.tsx`
- `frontend/src/lib/timezone.ts`
- `frontend/vite.config.ts`
- `frontend/package.json` — add `rollup-plugin-visualizer`, `vite-plugin-compression`, `size-limit` (devDeps)
- `frontend/.size-limit.json` (new)
- `frontend/nginx.conf` (cross-link with P5-26)
- `.github/workflows/ci.yml` — bundle analyze + size check

## Validation

1. Automated:
   - `npm run build -- --report` artifact exists.
   - `size-limit` job fails when initial JS > budget.
2. Manual:
   - Lighthouse mobile run on staging before/after; record FCP, LCP, TBT, total transferred bytes. Expect FCP improvement (target ≥20%).
   - Open the timezone picker; observe second JS chunk loads only at that moment (network tab).
3. Negative:
   - Add a heavy dep to a top-level page → CI fails the size budget.

## Rollback

Revert plugin additions; keep eager `@vvo/tzdb` import.

## Done criteria

- [ ] Lazy import live
- [ ] Bundle analyzer in CI
- [ ] Size budget enforced
- [ ] Pre-compressed assets present
- [ ] Lighthouse improvement documented

## Status log

- 2026-04-28: created
