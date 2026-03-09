package repository

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestFileRepo_WALContainsDeltaPayload(t *testing.T) {
	repo := newFileRepoForWALTest(t, 4*1024*1024)
	ctx := context.Background()
	input := newCreateEventInputForWALTest("wal-event")

	created, err := repo.CreateEvent(ctx, input)
	if err != nil {
		t.Fatalf("create event: %v", err)
	}
	participant, err := repo.CreateParticipant(ctx, CreateParticipantInput{
		EventID:       created.ID,
		Name:          "Alice",
		Timezone:      "UTC",
		EditTokenHash: "edit-hash",
	})
	if err != nil {
		t.Fatalf("create participant: %v", err)
	}
	startAt := time.Date(2026, 1, 5, 14, 0, 0, 0, time.UTC)
	endAt := startAt.Add(30 * time.Minute)
	if err := repo.UpdateParticipantTimezoneAndReplaceAvailability(ctx, participant.ID, "America/Toronto", []AvailabilityVote{
		{
			SlotStartUTC: startAt,
			SlotEndUTC:   endAt,
			VoteType:     "available",
		},
	}); err != nil {
		t.Fatalf("update participant timezone and availability: %v", err)
	}

	entry := readLastWALEntryForWALTest(t, repo.WALPath())
	if entry.Delta == nil {
		t.Fatalf("expected delta payload in WAL entry")
	}
	if entry.Delta.Type != walDeltaReplaceAvailability {
		t.Fatalf("expected delta type %q, got %q", walDeltaReplaceAvailability, entry.Delta.Type)
	}
	if entry.Delta.ParticipantID != participant.ID {
		t.Fatalf("unexpected participant id in delta: %s", entry.Delta.ParticipantID)
	}
	if len(entry.Delta.Votes) != 1 {
		t.Fatalf("expected one vote in delta, got %d", len(entry.Delta.Votes))
	}
}

func TestFileRepo_WALReplayRestoresUnsnapshottedParticipantMutations(t *testing.T) {
	dir := t.TempDir()
	statePath := filepath.Join(dir, "events.json")
	walPath := filepath.Join(dir, "events.wal")
	repo, err := NewFileRepo(statePath, 100, FileRepoOptions{
		WALPath:     walPath,
		WALMaxBytes: 4 * 1024 * 1024,
	})
	if err != nil {
		t.Fatalf("new file repo: %v", err)
	}

	ctx := context.Background()
	input := newCreateEventInputForWALTest("rotate-event")
	ev, err := repo.CreateEvent(ctx, input)
	if err != nil {
		t.Fatalf("create event: %v", err)
	}
	participant, err := repo.CreateParticipant(ctx, CreateParticipantInput{
		EventID:       ev.ID,
		Name:          "Alice",
		Timezone:      "UTC",
		EditTokenHash: "edit-hash",
	})
	if err != nil {
		t.Fatalf("create participant: %v", err)
	}
	startAt := time.Date(2026, 1, 5, 14, 0, 0, 0, time.UTC)
	endAt := startAt.Add(30 * time.Minute)
	if err := repo.UpdateParticipantTimezoneAndReplaceAvailability(ctx, participant.ID, "Europe/Berlin", []AvailabilityVote{
		{
			SlotStartUTC: startAt,
			SlotEndUTC:   endAt,
			VoteType:     "if_needed",
		},
	}); err != nil {
		t.Fatalf("update participant timezone and availability: %v", err)
	}

	reloaded, err := NewFileRepo(statePath, 100, FileRepoOptions{
		WALPath:     walPath,
		WALMaxBytes: 4 * 1024 * 1024,
	})
	if err != nil {
		t.Fatalf("reload file repo: %v", err)
	}

	participants, err := reloaded.GetParticipants(ctx, ev.ID)
	if err != nil {
		t.Fatalf("get participants: %v", err)
	}
	if len(participants) != 1 {
		t.Fatalf("expected 1 participant after replay, got %d", len(participants))
	}
	if participants[0].Timezone != "Europe/Berlin" {
		t.Fatalf("expected replayed timezone to be Europe/Berlin, got %s", participants[0].Timezone)
	}
	ifNeeded, err := reloaded.GetParticipantIfNeededAvailability(ctx, participant.ID)
	if err != nil {
		t.Fatalf("get if-needed availability: %v", err)
	}
	if len(ifNeeded) != 1 || ifNeeded[0] != startAt.Format(time.RFC3339) {
		t.Fatalf("unexpected if-needed availability after replay: %v", ifNeeded)
	}
}

func TestFileRepo_WALCompactsWhenMaxBytesExceeded(t *testing.T) {
	repo := newFileRepoForWALTest(t, 256)
	ctx := context.Background()
	input := newCreateEventInputForWALTest("compact-event")
	created, err := repo.CreateEvent(ctx, input)
	if err != nil {
		t.Fatalf("create event: %v", err)
	}
	participant, err := repo.CreateParticipant(ctx, CreateParticipantInput{
		EventID:       created.ID,
		Name:          "Alice",
		Timezone:      "UTC",
		EditTokenHash: "edit-hash",
	})
	if err != nil {
		t.Fatalf("create participant: %v", err)
	}
	for i := 0; i < 20; i++ {
		if err := repo.UpdateParticipantName(ctx, participant.ID, "Alice "+strings.Repeat("x", i)); err != nil {
			t.Fatalf("update participant name %d: %v", i, err)
		}
	}

	raw, err := os.ReadFile(repo.WALPath())
	if err != nil {
		t.Fatalf("read wal: %v", err)
	}
	if int64(len(raw)) > 256 {
		t.Fatalf("expected compacted WAL to stay under max bytes, got %d", len(raw))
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
