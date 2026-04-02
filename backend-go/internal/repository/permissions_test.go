package repository

import (
	"context"
	"os"
	"path/filepath"
	"testing"
)

func TestFileFeedbackRepo_UsesOwnerOnlyPermissions(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "feedback", "feedback.jsonl")

	repo, err := NewFileFeedbackRepo(path)
	if err != nil {
		t.Fatalf("init feedback repo: %v", err)
	}
	if err := repo.Append(context.Background(), FeedbackEntry{
		SubmittedAt:   "2026-04-01T00:00:00Z",
		SourceSurface: "create_page",
		SourceMoment:  "manual_footer",
		ViewportClass: "desktop",
	}); err != nil {
		t.Fatalf("append feedback: %v", err)
	}

	dirInfo, err := os.Stat(filepath.Dir(path))
	if err != nil {
		t.Fatalf("stat feedback dir: %v", err)
	}
	if perms := dirInfo.Mode().Perm(); perms&0o077 != 0 {
		t.Fatalf("expected owner-only feedback dir permissions, got %o", perms)
	}

	fileInfo, err := os.Stat(path)
	if err != nil {
		t.Fatalf("stat feedback file: %v", err)
	}
	if perms := fileInfo.Mode().Perm(); perms&0o077 != 0 {
		t.Fatalf("expected owner-only feedback file permissions, got %o", perms)
	}
}

func TestFileRepo_UsesOwnerOnlyPermissions(t *testing.T) {
	dir := t.TempDir()
	statePath := filepath.Join(dir, "state", "events.json")
	walPath := filepath.Join(dir, "state", "events.wal")

	repo, err := NewFileRepo(statePath, 100, FileRepoOptions{WALPath: walPath})
	if err != nil {
		t.Fatalf("init file repo: %v", err)
	}

	stateDirInfo, err := os.Stat(filepath.Dir(statePath))
	if err != nil {
		t.Fatalf("stat state dir: %v", err)
	}
	if perms := stateDirInfo.Mode().Perm(); perms&0o077 != 0 {
		t.Fatalf("expected owner-only state dir permissions, got %o", perms)
	}

	stateInfo, err := os.Stat(repo.StatePath())
	if err != nil {
		t.Fatalf("stat state file: %v", err)
	}
	if perms := stateInfo.Mode().Perm(); perms&0o077 != 0 {
		t.Fatalf("expected owner-only state file permissions, got %o", perms)
	}

	walInfo, err := os.Stat(repo.WALPath())
	if err != nil {
		t.Fatalf("stat wal file: %v", err)
	}
	if perms := walInfo.Mode().Perm(); perms&0o077 != 0 {
		t.Fatalf("expected owner-only wal file permissions, got %o", perms)
	}
}
