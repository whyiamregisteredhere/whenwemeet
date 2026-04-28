---
id: P3-19-backup-runbook
title: DB backup, restore drill, DR runbook
phase: 3
priority: blocker
effort: M
owner: unassigned
status: not-started
created: 2026-04-28
updated: 2026-04-28
depends_on: []
---

# DB backup, restore drill, DR runbook

## Problem

Cloud SQL automated backups are enabled via Terraform variable `cloud_sql_backup_enabled=true` (start 03:00) but the retention period and PITR settings are not documented or verified. There is no nightly logical `pg_dump` to a separate bucket, no documented restore-drill procedure, and no RTO/RPO target. If the Cloud SQL instance is deleted or the project is compromised, recovery is undefined.

## Root cause

DR was treated as "Cloud SQL backups exist, that's enough."

## Solution

1. **Verify and tighten Cloud SQL backup config**:
   - In `infra/gcp-free-tier/main.tf` set `backup_configuration.retained_backups = 14`, `backup_configuration.retention_unit = "COUNT"`, `point_in_time_recovery_enabled = true`, `transaction_log_retention_days = 7`.
   - Re-apply Terraform; document in runbook.
2. **Off-site logical dump**:
   - Add a Cloud Run job `pg-dump-job` (or a small VM cron via `scripts/cron_pg_dump.sh`) that runs nightly:
     - `pg_dump --format=custom --no-owner --no-privileges` against the Cloud SQL instance.
     - Encrypt with `gpg --symmetric --cipher-algo AES256` (passphrase from Secret Manager).
     - Upload to a GCS bucket `gs://whenwemeet-backups-<env>/` with object lifecycle rule: retain 30 days, then delete.
   - Bucket has uniform IAM, versioning enabled, public-access prevention.
3. **DR runbook** (`docs/DR_RUNBOOK.md`):
   - Targets: RTO 1 hour, RPO 24 hours.
   - Scenarios: Cloud SQL instance deleted, project compromised, regional outage, accidental DROP TABLE, ransomware.
   - Step-by-step restore procedures for each, with exact gcloud / pg_restore commands.
   - On-call contact placeholder.
4. **Quarterly restore drill**:
   - `scripts/dr_drill.sh` that:
     - Creates a scratch Cloud SQL instance (or restores a backup to a sandbox project).
     - Runs `pg_restore` of the latest GCS dump.
     - Spins up a backend-go pointed at the scratch instance.
     - Runs `scripts/e2e_smoke.py` against it.
     - Tears down the scratch instance.
   - Calendar a quarterly slot; record outcome in the runbook with date + operator initials.
5. **Log retention** (cross-link from P2-11): set GCP log bucket retention to 30 days.

## Files affected

- `infra/gcp-free-tier/main.tf`
- `infra/gcp-free-tier/cloud_run_pg_dump.tf` (new)
- `scripts/cron_pg_dump.sh` (new, optional)
- `scripts/dr_drill.sh` (new)
- `docs/DR_RUNBOOK.md` (new)

## Validation

1. Automated:
   - Cloud Scheduler logs show nightly success.
   - GCS bucket has `latest.dump.gpg` newer than 24h.
2. Manual (drill):
   - Run `./scripts/dr_drill.sh`; observe smoke tests pass against the restored instance.
   - Document the outcome in the runbook.
3. Negative:
   - Simulate: rename a column on staging, wait 24h, restore from yesterday's dump → schema reverts.
   - Attempt to restore an encrypted dump without the passphrase → fails (sanity).

## Rollback

If pg_dump job is noisy or expensive, disable the schedule. Cloud SQL backups remain.

## Done criteria

- [ ] Cloud SQL retention 14 days + PITR 7 days
- [ ] Off-site encrypted dumps to GCS
- [ ] Runbook merged with explicit RTO/RPO
- [ ] First restore drill complete and dated in runbook
- [ ] Log retention set to 30 days

## Status log

- 2026-04-28: created
