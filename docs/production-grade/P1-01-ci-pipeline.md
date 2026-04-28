---
id: P1-01-ci-pipeline
title: CI pipeline with required checks
phase: 1
priority: blocker
effort: M
owner: unassigned
status: not-started
created: 2026-04-28
updated: 2026-04-28
depends_on: []
---

# CI pipeline with required checks

## Problem

There is no CI. `.github/` contains only `copilot-instructions.md`. Backend tests, lint, and security scans never gate a merge; the only quality gate before prod is the operator running `tools/publish_prod.sh` locally, which executes only frontend unit tests and the frontend build. Backend regressions, vulnerable deps, and broken Playwright tests can land on `main` undetected.

## Root cause

The project grew on a single operator's laptop with `tools/*.sh` standing in for CI. No workflows have been authored.

## Solution

1. Add `.github/workflows/ci.yml` triggered on `pull_request` and `push: main`.
2. Jobs (run in parallel where possible):
   - `frontend-unit` — Node 20, `npm ci`, `npm test -- --run`, `tsc --noEmit`, `npm run lint` (add eslint config if missing).
   - `frontend-build` — `npm run build`; upload `dist` as artifact for the e2e job.
   - `backend-go` — Go 1.22, cache modules, `go vet ./...`, `go test ./... -race -count=1`, golangci-lint pinned via `golangci/golangci-lint-action@v6` with a checked-in `.golangci.yml`.
   - `backend-python` — Python 3.11, install with extras, `ruff check`, `pytest -q`.
   - `e2e` — depends on `frontend-build`; spin up backend-go binary against a temp file repo + serve `dist`; run `npx playwright test` with `retries: 2`.
   - `security` — `aquasecurity/trivy-action` filesystem scan, `npm audit --omit=dev --audit-level=high`, `golang.org/x/vuln/cmd/govulncheck` over `./...`.
3. Cache `~/.cache/go-build`, `~/go/pkg/mod`, `~/.npm`, `~/.cache/ms-playwright`.
4. Add `.golangci.yml` enabling: `errcheck`, `govet`, `staticcheck`, `gosimple`, `gosec`, `revive`, `unused`, `ineffassign`. Treat warnings as errors.
5. Add `.github/workflows/perf.yml` placeholder (see P4-25) but do not gate on it yet.
6. Document in `docs/DEVELOPMENT.md` how to reproduce CI locally via `tools/tests.sh`.
7. Configure GitHub branch protection on `main` (manual step): require all CI jobs, require linear history, require up-to-date branches.

## Files affected

- `.github/workflows/ci.yml` (new)
- `.golangci.yml` (new)
- `frontend/.eslintrc.cjs` or equivalent (new if missing)
- `frontend/package.json` — add `lint` script if missing
- `docs/DEVELOPMENT.md` — CI section
- `tools/tests.sh` — make argument-compatible with what CI invokes

## Validation

1. Automated:
   - Open a PR that intentionally fails one assertion in each job (one PR per job) and confirm the corresponding check is red.
   - Open a clean PR; all jobs green within an acceptable wall-clock budget.
   - Merge to `main` triggers the same pipeline.
2. Manual:
   - In GitHub branch-protection settings, confirm every CI job is listed under "Required status checks".
   - Confirm that bypassing the gates is not possible without admin override.
3. Negative:
   - Push a commit with a known-vulnerable dep (e.g. `lodash@4.17.20`); `security` job fails with non-zero exit.

## Rollback

Delete `.github/workflows/ci.yml`. Branch protection can be relaxed in GitHub settings.

## Done criteria

- [ ] `.github/workflows/ci.yml` merged
- [ ] `.golangci.yml` merged
- [ ] All six jobs run on every PR
- [ ] Branch protection enforced on `main`
- [ ] Documented in `docs/DEVELOPMENT.md`

## Status log

- 2026-04-28: created
