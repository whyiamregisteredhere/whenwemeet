---
id: P5-27-doc-cleanup
title: Doc cleanup — paths, CHANGELOG, runbooks
phase: 5
priority: medium
effort: S
owner: unassigned
status: not-started
created: 2026-04-28
updated: 2026-04-28
depends_on: []
---

# Doc cleanup — paths, CHANGELOG, runbooks

## Problem

- `README.md`, `AGENTS.md`, and `.github/copilot-instructions.md` contain hardcoded operator-machine paths like `/Users/yube/git/when2plan/...`. These leak local context into the public repo and break for any other contributor.
- No `CHANGELOG.md` documenting releases.
- No `docs/INCIDENT_RUNBOOK.md` describing on-call paging policy, severity definitions, or first-response runbooks.
- No `docs/ON_CALL.md`.

## Root cause

Single-operator history.

## Solution

1. **Strip absolute paths**:
   - `grep -r '/Users/yube' --include='*.md' --include='*.yml' --include='*.json' .` and replace with workspace-relative links (e.g. `[REPO_RULES.md](docs/REPO_RULES.md)`).
   - Add a CI step that fails if any tracked file matches `/Users/[a-zA-Z]+/`.
2. **CHANGELOG**:
   - Create `CHANGELOG.md` (Keep-a-Changelog format).
   - Seed entries from git tags / commit history (last 10 notable changes).
   - Add a `## Unreleased` section template at the top.
   - Document in `docs/DEVELOPMENT.md`: "Every PR with user-visible changes must add a CHANGELOG entry under `## Unreleased`."
3. **Incident runbook** (`docs/INCIDENT_RUNBOOK.md`):
   - Severity definitions (S1 site down, S2 degraded, S3 minor, S4 cosmetic).
   - First-response checklist (acknowledge, status page, gather logs, declare incident channel).
   - Common scenarios linking to specific runbooks: DB outage (P3-19 + P3-12), edge outage (P2-05), auth abuse spike (P2-08, rate-limit middleware), share-page redirect failure.
   - Post-mortem template referenced.
4. **On-call** (`docs/ON_CALL.md`):
   - Current rotation (placeholder), escalation path, paging tools, contact info.
5. **Cross-links**: ensure `README.md` links to all of the above; root index in `docs/README.md` (new).

## Files affected

- `README.md`, `AGENTS.md`, `.github/copilot-instructions.md` — path scrub
- `CHANGELOG.md` (new)
- `docs/INCIDENT_RUNBOOK.md` (new)
- `docs/ON_CALL.md` (new)
- `docs/POST_MORTEM_TEMPLATE.md` (new)
- `docs/README.md` (new index)
- `.github/workflows/ci.yml` — add path-scrub job (or include in lint)

## Validation

1. Automated:
   - CI job greps for `/Users/` and `/home/` absolute paths in tracked files; fails if found.
2. Manual:
   - Open `README.md` on github.com; all referenced paths render as resolvable links.
   - Walk through `INCIDENT_RUNBOOK.md` against a hypothetical S1; verify steps are unambiguous.
3. Negative:
   - Add an absolute path in a doc PR → CI rejects.

## Rollback

`git revert`.

## Done criteria

- [ ] No absolute machine paths in tracked files
- [ ] CI guard prevents regressions
- [ ] CHANGELOG present and seeded
- [ ] INCIDENT_RUNBOOK + ON_CALL + post-mortem template merged
- [ ] docs/README index links everything

## Status log

- 2026-04-28: created
