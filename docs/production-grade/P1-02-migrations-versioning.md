---
id: P1-02-migrations-versioning
title: Migration versioning and missing-file fix
phase: 1
priority: blocker
effort: M
owner: unassigned
status: not-started
created: 2026-04-28
updated: 2026-04-28
depends_on: []
---

# Migration versioning and missing-file fix

## Problem

`backend-go/internal/db/migrate.go` re-`Exec`s every migration file on every boot. There is no `schema_migrations` table tracking which versions have been applied, no checksum verification, and no rollback. Worse, `cmd/server/main.go` `resolveMigrationPaths` hardcodes only files `0001`–`0004`; the actual migrations directory contains `0005_participant_contact_fields.sql` and `0006_any_time.sql`, which are silently never executed by that code path. Any new migration that is not idempotent (anything other than `IF NOT EXISTS`) will fail on second boot, and the missing files mean schema drift between deployment hosts.

## Root cause

Early implementation prioritised simplicity ("re-run idempotent SQL"). The hardcoded list was never updated when 0005/0006 were added.

## Solution

1. Adopt `golang-migrate/migrate/v4` as a library dependency, or implement a minimal in-house version with the same semantics:
   - Table: `schema_migrations(version BIGINT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now(), checksum TEXT NOT NULL)`.
   - Discovery: read `backend-go/migrations/*.sql` via `embed.FS`, sort by filename, parse leading `\d+` as version.
   - Apply: open transaction, `INSERT INTO schema_migrations(version, checksum) VALUES (...)`, run file body, `COMMIT`. Skip if version row exists.
   - Refuse to start if a previously-applied checksum differs from the current file content.
2. Replace `resolveMigrationPaths` with `embed.FS` so paths can never drift from disk.
3. Backfill: add a one-shot bootstrap that, on first run after this change, inserts rows for any version whose objects already exist in the DB (detect via `information_schema`). Emit a single info log line per inserted version.
4. Add subcommands: `server migrate up`, `server migrate status`, `server migrate down 1` (the down direction gated by `MIGRATE_ALLOW_DOWN=true`).
5. Add an integration test under `backend-go/internal/db/migrate_test.go` using `testcontainers-go/postgres` that:
   - Spins a fresh Postgres.
   - Runs `Migrate` twice; second run is a no-op.
   - Verifies columns introduced by 0005/0006 exist (`SELECT contact_value FROM participants LIMIT 0`, `SELECT any_time FROM events LIMIT 0`).
   - Tampering test: rewrite a migration file in-flight; second run errors.
6. Update `tools/tests.sh` to skip this test when Docker is unavailable but include it in CI's `backend-go` job.

## Files affected

- `backend-go/internal/db/migrate.go` — rewrite
- `backend-go/cmd/server/main.go` — drop `resolveMigrationPaths`, wire embed.FS, add subcommands
- `backend-go/migrations/*.sql` — no content change, but a new `0007_schema_migrations.sql` to create the tracking table if migrate-library not adopted
- `backend-go/internal/db/migrate_test.go` (new)
- `go.mod` — add `golang-migrate/migrate/v4` (optional)
- `docs/DEVELOPMENT.md` — note new subcommands

## Validation

1. Automated:
   - New integration test passes locally and in CI.
   - `go test ./internal/db/... -run Migrate -count=2` confirms idempotency.
2. Manual on staging:
   - Drop a fresh Cloud SQL instance, deploy `main`, observe all 6+ migrations recorded in `schema_migrations`.
   - Boot again; logs show "no pending migrations".
   - `psql -c "\d events"` shows `any_time` column. `\d participants` shows contact fields.
3. Negative:
   - Edit a migration file's whitespace, redeploy → boot fails fast with checksum-mismatch error.

## Rollback

Restore the previous `resolveMigrationPaths`-based code; the new `schema_migrations` table is harmless on rollback (just unused).

## Done criteria

- [ ] `schema_migrations` table created on prod
- [ ] All six existing migrations recorded
- [ ] Boot is a no-op when up-to-date
- [ ] Integration test in CI green
- [ ] `0005`/`0006` columns verified on prod via psql

## Status log

- 2026-04-28: created
