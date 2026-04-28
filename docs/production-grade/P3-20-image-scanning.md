---
id: P3-20-image-scanning
title: Image vulnerability scanning + Dependabot
phase: 3
priority: high
effort: S
owner: unassigned
status: not-started
created: 2026-04-28
updated: 2026-04-28
depends_on: [P1-01-ci-pipeline]
---

# Image vulnerability scanning + Dependabot

## Problem

No vulnerability scanning of built images. CVEs in base images can land on prod undetected. No automated dependency updates means CVE bumps (P2-06) become a manual chore.

## Root cause

CI didn't exist (P1-01).

## Solution

1. **Image scan job** in `.github/workflows/ci.yml`:
   - For each Dockerfile (`backend-go`, `backend-python`, `frontend`):
     - Build with the same args as production (no push).
     - `aquasecurity/trivy-action@master` with `severity: HIGH,CRITICAL` and `exit-code: 1`.
     - Cache Trivy DB.
   - Run on push to `main` and weekly via cron (image scans should fire even when code is unchanged because new CVEs land daily).
2. **Dependabot** (`.github/dependabot.yml`):
   - Ecosystems: `gomod` (`backend-go/`), `pip` (`backend-python/`), `npm` (`frontend/`), `github-actions` (`.github/`), `docker` (each Dockerfile directory).
   - Schedule: weekly.
   - Group minor + patch updates per ecosystem to reduce PR noise.
   - Auto-assign reviewer label.
3. **govulncheck** for Go (in CI security job from P1-01) and `pip-audit` for Python (already covered).
4. **SBOM**: emit a CycloneDX SBOM per image with `anchore/sbom-action`. Upload as a CI artifact and attach to GitHub Releases.
5. **Pin Trivy DB version weekly** to avoid sudden new findings breaking unrelated PRs (use `--ignore-unfixed` and a `.trivyignore` for known-accepted false-positives, dated and reviewed quarterly).

## Files affected

- `.github/workflows/ci.yml` — add `images-scan` job
- `.github/workflows/trivy-cron.yml` (new)
- `.github/dependabot.yml` (new)
- `.trivyignore` (new, with a comment template requiring justification + expiry date per entry)

## Validation

1. Automated:
   - PR introducing a vulnerable base (e.g. `python:3.10-slim` with known HIGH CVE) → CI fails.
   - Dependabot opens a PR for an outdated dep within 24h of merging the config.
2. Manual:
   - Inspect the SBOM artifact attached to the latest release.
3. Negative:
   - Add an entry to `.trivyignore` with no justification → require PR reviewer to reject (process check).

## Rollback

Disable the workflow.

## Done criteria

- [ ] Trivy job in CI
- [ ] Weekly cron scan
- [ ] Dependabot config merged
- [ ] First Dependabot PR successfully merged
- [ ] SBOM attached to a release

## Status log

- 2026-04-28: created
