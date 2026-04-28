---
id: P2-06-dependency-bumps
title: Dependency CVE bumps
phase: 2
priority: high
effort: S
owner: unassigned
status: not-started
created: 2026-04-28
updated: 2026-04-28
depends_on: []
---

# Dependency CVE bumps

## Problem

Known-vulnerable transitive and direct dependencies:

- `frontend/package.json`: `vite ^5.4.11` — affected by CVE-2025-30208 / CVE-2025-31125 (arbitrary file read via dev server). Dev-time only but exposes contributors running `npm run dev`.
- `backend-go/go.mod`:
  - `golang.org/x/crypto v0.23.0` — CVE-2025-22869 (`crypto/ssh` DoS / terrapin variant). Indirect; not on the hot path but on the dep graph.
  - `golang.org/x/net v0.25.0` — CVE-2024-45338 (`html` quadratic complexity). Pulled by Gin / template stack.

## Root cause

No automated dep updates. `Dependabot` not configured (see P3-20).

## Solution

1. Frontend:
   - `cd frontend && npm install vite@^5.4.14 --save-dev` (latest 5.x patch line).
   - Run `npm audit --omit=dev --audit-level=high`; address any remaining high/critical via targeted upgrades or `npm overrides`.
   - Re-run `npm test -- --run` and `npm run build`.
2. Backend Go:
   - `cd backend-go && go get -u golang.org/x/net@latest golang.org/x/crypto@latest && go mod tidy`.
   - Run `go test ./... -race`.
   - Run `govulncheck ./...` and address any remaining findings.
3. Backend Python:
   - `pip-audit` on the resolved set; bump anything HIGH/CRITICAL.
4. Wire all three checks into CI (P1-01 `security` job).
5. Wire `Dependabot` (P3-20) so this doesn't recur.

## Files affected

- `frontend/package.json`, `frontend/package-lock.json`
- `backend-go/go.mod`, `backend-go/go.sum`
- `backend-python/pyproject.toml` (if any bumps required)

## Validation

1. Automated:
   - `npm audit --omit=dev` → no high/critical.
   - `govulncheck ./...` → no findings.
   - All existing test suites green.
2. Manual:
   - Smoke-deploy on staging; observe no behaviour regressions.
3. Negative:
   - Pin one dep back to a vulnerable version on a branch → CI security job fails.

## Rollback

`git revert` the bump commit; lockfiles regenerate.

## Done criteria

- [ ] vite ≥ 5.4.14
- [ ] golang.org/x/net & x/crypto on latest stable
- [ ] govulncheck and npm audit clean in CI
- [ ] No behaviour regressions on staging

## Status log

- 2026-04-28: created
