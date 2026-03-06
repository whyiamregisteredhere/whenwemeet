package backup

import (
	"context"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestSyncArtifact_LocalTargetWritesArchiveAndLatest(t *testing.T) {
	dir := t.TempDir()
	src := filepath.Join(dir, "events-store.json")
	if err := os.WriteFile(src, []byte(`{"ok":true}`), 0o644); err != nil {
		t.Fatalf("write source: %v", err)
	}

	targetDir := filepath.Join(dir, "backup-target")
	at := time.Date(2026, 3, 5, 22, 15, 30, 0, time.UTC)
	if err := syncArtifact(context.Background(), "file://"+targetDir, "snapshots", "state", src, at); err != nil {
		t.Fatalf("sync artifact: %v", err)
	}

	archivePath := filepath.Join(targetDir, "snapshots", "state-20260305T221530Z.json")
	latestPath := filepath.Join(targetDir, "snapshots", "state-latest.json")
	for _, p := range []string{archivePath, latestPath} {
		if _, err := os.Stat(p); err != nil {
			t.Fatalf("expected %s to exist: %v", p, err)
		}
		raw, err := os.ReadFile(p)
		if err != nil {
			t.Fatalf("read %s: %v", p, err)
		}
		if string(raw) != `{"ok":true}` {
			t.Fatalf("unexpected content in %s: %s", p, string(raw))
		}
	}
}

func TestJoinRemote_CloudAndFileSchemes(t *testing.T) {
	s3 := joinRemote("s3://bucket/prefix", "snapshots", "state.json")
	if s3 != "s3://bucket/prefix/snapshots/state.json" {
		t.Fatalf("unexpected s3 path: %s", s3)
	}
	gs := joinRemote("gs://bucket/prefix/", "wal", "events.wal")
	if gs != "gs://bucket/prefix/wal/events.wal" {
		t.Fatalf("unexpected gs path: %s", gs)
	}
	local := joinRemote("/tmp/backups", "snapshots", "state.json")
	if local != filepath.Join("/tmp/backups", "snapshots", "state.json") {
		t.Fatalf("unexpected local path: %s", local)
	}
}
