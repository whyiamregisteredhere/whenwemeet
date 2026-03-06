package repository

import (
	"bytes"
	"compress/gzip"
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestFileRepo_WALContainsRecoverableSnapshotPayload(t *testing.T) {
	repo := newFileRepoForWALTest(t, 4*1024*1024)
	ctx := context.Background()
	input := newCreateEventInputForWALTest("wal-event")

	if _, err := repo.CreateEvent(ctx, input); err != nil {
		t.Fatalf("create event: %v", err)
	}

	entry := readLastWALEntryForWALTest(t, repo.WALPath())
	if strings.TrimSpace(entry.StateGzipBase) == "" {
		t.Fatalf("expected state_gzip_base64 in WAL entry")
	}

	statePayload := decodeStateFromWALEntryForWALTest(t, entry)
	if !bytes.Contains(statePayload, []byte(`"wal-event"`)) {
		t.Fatalf("expected snapshot payload to contain created slug, got: %s", string(statePayload))
	}
	checksum := sha256.Sum256(statePayload)
	if entry.SHA256 != fmt.Sprintf("%x", checksum) {
		t.Fatalf("sha mismatch: got %s", entry.SHA256)
	}
}

func TestFileRepo_WALRotatesWhenMaxBytesExceeded(t *testing.T) {
	repo := newFileRepoForWALTest(t, 256)
	ctx := context.Background()
	input := newCreateEventInputForWALTest("rotate-event")

	ev, err := repo.CreateEvent(ctx, input)
	if err != nil {
		t.Fatalf("create event: %v", err)
	}
	if _, err := repo.UpdateEventTitle(ctx, ev.Slug, input.OrganizerTokenHash, "Rotated title"); err != nil {
		t.Fatalf("update event title: %v", err)
	}

	raw, err := os.ReadFile(repo.WALPath())
	if err != nil {
		t.Fatalf("read wal: %v", err)
	}
	lines := splitNonEmptyLinesForWALTest(string(raw))
	if len(lines) != 1 {
		t.Fatalf("expected rotated WAL to contain one entry, got %d", len(lines))
	}
	var entry fileRepoWALEntry
	if err := json.Unmarshal([]byte(lines[0]), &entry); err != nil {
		t.Fatalf("decode wal entry: %v", err)
	}
	if entry.Revision == 0 {
		t.Fatalf("expected non-zero revision")
	}
}

func newFileRepoForWALTest(t *testing.T, walMax int64) *FileRepo {
	t.Helper()
	dir := t.TempDir()
	repo, err := NewFileRepo(filepath.Join(dir, "events.json"), 100, FileRepoOptions{
		WALPath:     filepath.Join(dir, "events.wal"),
		WALMaxBytes: walMax,
	})
	if err != nil {
		t.Fatalf("new file repo: %v", err)
	}
	return repo
}

func newCreateEventInputForWALTest(slug string) CreateEventInput {
	start := time.Date(2026, 1, 5, 14, 0, 0, 0, time.UTC)
	end := start.Add(30 * time.Minute)
	return CreateEventInput{
		Slug:               slug,
		Title:              "WAL test event",
		EventType:          "recurring",
		EventTimezone:      "UTC",
		SlotDurationMins:   30,
		AllowIfNeeded:      true,
		AnonymousMode:      false,
		StartDate:          "2026-01-05",
		EndDate:            "2026-01-05",
		DailyStartTime:     "14:00",
		DailyEndTime:       "14:30",
		OrganizerTokenHash: "organizer-token-hash",
		ExpiresAt:          time.Now().UTC().Add(7 * 24 * time.Hour),
		ProposedSlots: []CreateEventSlotInput{
			{
				SlotStartUTC: start,
				SlotEndUTC:   end,
				DayKey:       "2026-01-05",
				DayLabel:     "Mon Jan 5",
				DaySort:      0,
				TimeKey:      "14:00",
				TimeLabel:    "14:00",
				TimeSort:     0,
			},
		},
	}
}

func readLastWALEntryForWALTest(t *testing.T, walPath string) fileRepoWALEntry {
	t.Helper()
	raw, err := os.ReadFile(walPath)
	if err != nil {
		t.Fatalf("read wal: %v", err)
	}
	lines := splitNonEmptyLinesForWALTest(string(raw))
	if len(lines) == 0 {
		t.Fatalf("expected at least one WAL line")
	}
	var entry fileRepoWALEntry
	if err := json.Unmarshal([]byte(lines[len(lines)-1]), &entry); err != nil {
		t.Fatalf("decode wal entry: %v", err)
	}
	return entry
}

func decodeStateFromWALEntryForWALTest(t *testing.T, entry fileRepoWALEntry) []byte {
	t.Helper()
	compressed, err := base64.StdEncoding.DecodeString(entry.StateGzipBase)
	if err != nil {
		t.Fatalf("decode base64 state: %v", err)
	}
	zr, err := gzip.NewReader(bytes.NewReader(compressed))
	if err != nil {
		t.Fatalf("open gzip payload: %v", err)
	}
	defer zr.Close()
	decoded, err := io.ReadAll(zr)
	if err != nil {
		t.Fatalf("read gzip payload: %v", err)
	}
	return decoded
}

func splitNonEmptyLinesForWALTest(raw string) []string {
	rows := strings.Split(raw, "\n")
	out := make([]string, 0, len(rows))
	for _, row := range rows {
		row = strings.TrimSpace(row)
		if row != "" {
			out = append(out, row)
		}
	}
	return out
}
