---
id: P4-25-perf-regression-baseline
title: Perf regression baseline + nightly k6 workflow
phase: 4
priority: medium
effort: M
owner: unassigned
status: not-started
created: 2026-04-28
updated: 2026-04-28
depends_on: [P4-21-event-etag, P4-22-replace-availability-diff]
---

# Perf regression baseline + nightly k6 workflow

## Problem

Performance changes (P4-21–24) need a stable baseline to verify gains and prevent future regressions. Today, load-test results live as ad-hoc JSON files in `load-tests/` with no automation and no CI gate.

## Root cause

Performance has been measured manually.

## Solution

1. **Workflow** `.github/workflows/perf.yml`:
   - Triggers: nightly cron, manual `workflow_dispatch`.
   - Job spins up Postgres + backend-go + frontend (compose) on the runner.
   - Seeds a synthetic event via API call.
   - Runs `k6 run load-tests/event-mixed-voting.js` with fixed concurrency (240 VU, 5 min).
   - Exports JSON summary as artifact.
2. **Baseline JSON** `load-tests/baseline-postgres-e8.json` — the canonical reference. Update via PR with explanation.
3. **Comparison script** `scripts/perf_compare.py`:
   - Compares run output to baseline.
   - Fails the workflow if any of:
     - p95 regresses > 25%.
     - p99 regresses > 30%.
     - throughput drops > 15%.
     - error rate > 0.5%.
   - Posts a summary to GitHub step summary (markdown table).
4. **Notification**: workflow failure pings a Slack webhook (env-secret) with run URL.
5. **Local repro**: document `tools/perf_local.sh` invocation in `docs/DEVELOPMENT.md`.

## Files affected

- `.github/workflows/perf.yml` (new)
- `load-tests/baseline-postgres-e8.json` (new)
- `scripts/perf_compare.py` (new)
- `tools/perf_local.sh` (new)
- `docs/DEVELOPMENT.md`

## Validation

1. Automated:
   - Self-test: introduce a deliberate `time.Sleep(50ms)` in a hot handler on a branch; perf workflow fails with the regression diff.
   - Remove the sleep; workflow passes.
2. Manual:
   - Run the workflow on `main` after P4-21/P4-22 land; baseline updated to reflect improvements.
3. Negative:
   - Corrupt the baseline file (wrong shape) → comparison errors loudly.

## Rollback

Disable the workflow.

## Done criteria

- [ ] Nightly perf workflow live
- [ ] Baseline file checked in
- [ ] Comparison script with thresholds
- [ ] Slack notification on failure
- [ ] First nightly run green

## Status log

- 2026-04-28: created
