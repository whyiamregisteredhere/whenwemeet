# Database Backup & Disaster Recovery Runbook

## Targets

| Metric | Target |
|--------|--------|
| RPO (Recovery Point Objective) | ≤ 1 hour |
| RTO (Recovery Time Objective) | ≤ 30 minutes |

## Backup Strategy

### Automated daily backups (pg_dump)

A cron job on the GCP VM runs nightly:

```bash
# /etc/cron.d/whenwemeet-backup
0 2 * * * root /opt/whenwemeet/tools/backup_db.sh >> /var/log/whenwemeet-backup.log 2>&1
```

### backup_db.sh

```bash
#!/usr/bin/env bash
set -euo pipefail

BACKUP_DIR="${BACKUP_DIR:-/opt/whenwemeet/backups}"
RETENTION_DAYS="${RETENTION_DAYS:-30}"
TIMESTAMP="$(date -u +%Y%m%d-%H%M%S)"
FILENAME="whenwemeet-${TIMESTAMP}.sql.gz"

mkdir -p "$BACKUP_DIR"

# Dump from the local Postgres container
docker compose -f /opt/whenwemeet/docker-compose.prod.yml exec -T postgres \
  pg_dump -U "${POSTGRES_USER:-whenwemeet}" "${POSTGRES_DB:-whenwemeet}" \
  | gzip > "${BACKUP_DIR}/${FILENAME}"

echo "Backup created: ${BACKUP_DIR}/${FILENAME} ($(du -h "${BACKUP_DIR}/${FILENAME}" | cut -f1))"

# Prune old backups
find "$BACKUP_DIR" -name "whenwemeet-*.sql.gz" -mtime +"$RETENTION_DAYS" -delete
echo "Pruned backups older than ${RETENTION_DAYS} days."
```

### Off-site copy (optional GCS bucket)

```bash
# After backup, upload to GCS
gsutil cp "${BACKUP_DIR}/${FILENAME}" gs://whenwemeet-backups/daily/
```

## Restore Procedure

### 1. Stop the application

```bash
cd /opt/whenwemeet
docker compose -f docker-compose.prod.yml stop backend-go backend-python
```

### 2. Restore from backup

```bash
# Choose a backup
ls -la /opt/whenwemeet/backups/

# Restore
gunzip -c /opt/whenwemeet/backups/whenwemeet-YYYYMMDD-HHMMSS.sql.gz | \
  docker compose -f docker-compose.prod.yml exec -T postgres \
  psql -U whenwemeet -d whenwemeet
```

### 3. Restart services

```bash
docker compose -f docker-compose.prod.yml up -d backend-go
curl -sf http://localhost:8080/readyz
```

### 4. Verify

```bash
# Check event count
docker compose -f docker-compose.prod.yml exec postgres \
  psql -U whenwemeet -d whenwemeet -c "SELECT COUNT(*) FROM events;"
```

## File-repo backup (non-Postgres mode)

If running with `REPO_TYPE=file`, the data lives in Docker volume `backend_go_data`:

```bash
# Backup
docker run --rm -v whenwemeet_backend_go_data:/data -v /opt/whenwemeet/backups:/backup \
  alpine tar czf /backup/file-repo-$(date -u +%Y%m%d).tar.gz -C /data .

# Restore
docker run --rm -v whenwemeet_backend_go_data:/data -v /opt/whenwemeet/backups:/backup \
  alpine sh -c "rm -rf /data/* && tar xzf /backup/file-repo-YYYYMMDD.tar.gz -C /data"
```

## Restore drill checklist

Run quarterly:

- [ ] Pick a backup ≥ 7 days old
- [ ] Spin up a fresh Postgres container with a test database
- [ ] Restore the backup into the test database
- [ ] Verify event count and spot-check 3 events
- [ ] Record restore duration and compare against RTO target
- [ ] Document results in this file under "Drill log" below

## Drill log

| Date | Backup age | Restore time | Events verified | Pass? |
|------|-----------|-------------|-----------------|-------|
| — | — | — | — | — |
