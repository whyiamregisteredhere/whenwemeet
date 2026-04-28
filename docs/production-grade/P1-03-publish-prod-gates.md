---
id: P1-03-publish-prod-gates
title: publish_prod.sh requires green CI
phase: 1
priority: blocker
effort: S
owner: unassigned
status: not-started
created: 2026-04-28
updated: 2026-04-28
depends_on: [P1-01-ci-pipeline]
---

# publish_prod.sh requires green CI

## Problem

`tools/publish_prod.sh` runs only frontend unit tests + `npm run build` before pushing to prod. With CI in place (P1-01) but unenforced, an operator can still skip backend tests, e2e, and security scans on the way to prod. Branch protection prevents direct pushes to `main`, but `publish_prod.sh` reads the local working tree and pushes whatever HEAD is, which may have skipped or stale CI status.

## Root cause

`publish_prod.sh` predates CI and was never reworked to consult upstream check status.

## Solution

1. After the existing "on main" + "clean tree" guards, query GitHub for the combined commit status of `HEAD`:
   - Use `gh api repos/:owner/:repo/commits/<sha>/check-runs --paginate` (require `gh` >= 2.40, fail clearly if unavailable).
   - Reject if any required check (the same names from P1-01) is `in_progress`, `queued`, `failure`, `timed_out`, `cancelled`, or `action_required`.
2. Add `--skip-ci-check` flag that requires an interactive `yes` confirmation and writes a structured audit line `{"event":"ci_check_skipped","sha":"...","operator":"$USER","ts":"..."}` to `deploy/audit.log` (gitignored).
3. Document escape-hatch usage in `docs/DEVELOPMENT.md` and in the script's `--help`.
4. Same gate inside `tools/deploy_prod_gcp.sh` for direct calls that bypass `publish_prod.sh`.

## Files affected

- `tools/publish_prod.sh` — new gate, escape-hatch flag
- `tools/deploy_prod_gcp.sh` — same gate
- `docs/DEVELOPMENT.md` — escape-hatch usage
- `.gitignore` — ensure `deploy/audit.log` excluded

## Validation

1. Automated:
   - Shell-test (bats or plain bash) that mocks `gh api` to return failure → script exits non-zero.
   - Mock returns success → proceeds.
2. Manual:
   - Push to a PR branch, wait for CI red, run `tools/publish_prod.sh` from that branch → blocked.
   - Wait for CI green → proceeds.
3. Negative:
   - `--skip-ci-check` without typing `yes` → aborts.

## Rollback

Remove the gate; revert script.

## Done criteria

- [ ] CI-status gate live in both deploy scripts
- [ ] Audit log entry on skip
- [ ] Script `--help` documents the flag
- [ ] Verified once on prod (next legitimate deploy)

## Status log

- 2026-04-28: created
