package config

import "testing"

func TestLoad_FileRepoSyncRequiresTarget(t *testing.T) {
	t.Setenv("STORAGE_BACKEND", "file")
	t.Setenv("FILE_REPO_PATH", "data/events-store.json")
	t.Setenv("FILE_REPO_SYNC_ENABLED", "true")
	t.Setenv("FILE_REPO_SYNC_TARGET", "")

	_, err := Load()
	if err == nil {
		t.Fatalf("expected error when FILE_REPO_SYNC_TARGET is empty")
	}
	if err.Error() != "FILE_REPO_SYNC_TARGET is required when FILE_REPO_SYNC_ENABLED=true" {
		t.Fatalf("unexpected error: %v", err)
	}
}

func TestLoad_FileRepoSyncRequiresFileBackend(t *testing.T) {
	t.Setenv("STORAGE_BACKEND", "postgres")
	t.Setenv("DATABASE_URL", "postgres://user:pass@localhost:5432/db?sslmode=disable")
	t.Setenv("FILE_REPO_SYNC_ENABLED", "true")
	t.Setenv("FILE_REPO_SYNC_TARGET", "file:///tmp/backups")

	_, err := Load()
	if err == nil {
		t.Fatalf("expected error when sync is enabled for postgres backend")
	}
	if err.Error() != "FILE_REPO_SYNC_ENABLED requires STORAGE_BACKEND=file" {
		t.Fatalf("unexpected error: %v", err)
	}
}

func TestLoad_FileRepoSyncConfigSuccess(t *testing.T) {
	t.Setenv("STORAGE_BACKEND", "file")
	t.Setenv("FILE_REPO_PATH", "data/events-store.json")
	t.Setenv("FILE_REPO_WAL_PATH", "data/events-store.wal")
	t.Setenv("FILE_REPO_SYNC_ENABLED", "true")
	t.Setenv("FILE_REPO_SYNC_TARGET", "file:///tmp/backups")
	t.Setenv("FILE_REPO_SNAPSHOT_SYNC_EVERY", "15m")
	t.Setenv("FILE_REPO_WAL_SYNC_EVERY", "2m")

	cfg, err := Load()
	if err != nil {
		t.Fatalf("expected no error, got %v", err)
	}
	if !cfg.FileRepoSyncEnabled {
		t.Fatalf("expected file sync enabled")
	}
	if cfg.FileRepoSyncTarget != "file:///tmp/backups" {
		t.Fatalf("unexpected target: %q", cfg.FileRepoSyncTarget)
	}
	if cfg.FileRepoSnapshotSyncEvery.String() != "15m0s" {
		t.Fatalf("unexpected snapshot interval: %s", cfg.FileRepoSnapshotSyncEvery)
	}
	if cfg.FileRepoWALSyncEvery.String() != "2m0s" {
		t.Fatalf("unexpected wal interval: %s", cfg.FileRepoWALSyncEvery)
	}
}
