package repository

import (
	"context"
	"path/filepath"
	"testing"
	"time"
)

func TestFileRepo_EventScopedIndexesForParticipantsAndHeatmap(t *testing.T) {
	repo := newFileRepoForWALTest(t, 4*1024*1024)
	ctx := context.Background()

	inputA := newCreateEventInputForWALTest("idx-event-a")
	inputB := newCreateEventInputForWALTest("idx-event-b")
	eventA, err := repo.CreateEvent(ctx, inputA)
	if err != nil {
		t.Fatalf("create event A: %v", err)
	}
	eventB, err := repo.CreateEvent(ctx, inputB)
	if err != nil {
		t.Fatalf("create event B: %v", err)
	}

	p1, err := repo.CreateParticipant(ctx, CreateParticipantInput{
		EventID:       eventA.ID,
		Name:          "Alice",
		Timezone:      "UTC",
		EditTokenHash: "edit-a1",
	})
	if err != nil {
		t.Fatalf("create participant A1: %v", err)
	}
	p2, err := repo.CreateParticipant(ctx, CreateParticipantInput{
		EventID:       eventA.ID,
		Name:          "Bob",
		Timezone:      "UTC",
		EditTokenHash: "edit-a2",
	})
	if err != nil {
		t.Fatalf("create participant A2: %v", err)
	}
	p3, err := repo.CreateParticipant(ctx, CreateParticipantInput{
		EventID:       eventB.ID,
		Name:          "Carol",
		Timezone:      "UTC",
		EditTokenHash: "edit-b1",
	})
	if err != nil {
		t.Fatalf("create participant B1: %v", err)
	}

	start := time.Date(2026, 1, 5, 14, 0, 0, 0, time.UTC)
	end := start.Add(30 * time.Minute)
	if err := repo.ReplaceAvailability(ctx, p1.ID, []AvailabilityVote{{
		SlotStartUTC: start,
		SlotEndUTC:   end,
		VoteType:     "available",
	}}); err != nil {
		t.Fatalf("replace availability A1: %v", err)
	}
	if err := repo.ReplaceAvailability(ctx, p2.ID, []AvailabilityVote{{
		SlotStartUTC: start,
		SlotEndUTC:   end,
		VoteType:     "cannot_make",
	}}); err != nil {
		t.Fatalf("replace availability A2: %v", err)
	}
	if err := repo.ReplaceAvailability(ctx, p3.ID, []AvailabilityVote{{
		SlotStartUTC: start,
		SlotEndUTC:   end,
		VoteType:     "if_needed",
	}}); err != nil {
		t.Fatalf("replace availability B1: %v", err)
	}

	if err := repo.HideParticipantEvent(ctx, p2.ID, eventA.ID); err != nil {
		t.Fatalf("hide participant event A2: %v", err)
	}

	countA, err := repo.CountParticipantsByEvent(ctx, eventA.ID)
	if err != nil {
		t.Fatalf("count participants A: %v", err)
	}
	if countA != 2 {
		t.Fatalf("expected 2 total participants in event A, got %d", countA)
	}
	countB, err := repo.CountParticipantsByEvent(ctx, eventB.ID)
	if err != nil {
		t.Fatalf("count participants B: %v", err)
	}
	if countB != 1 {
		t.Fatalf("expected 1 total participant in event B, got %d", countB)
	}

	participantsA, err := repo.GetParticipants(ctx, eventA.ID)
	if err != nil {
		t.Fatalf("get participants A: %v", err)
	}
	if len(participantsA) != 1 || participantsA[0].ID != p1.ID {
		t.Fatalf("expected only visible participant A1, got %+v", participantsA)
	}

	heatmapA, err := repo.GetHeatmap(ctx, eventA.ID)
	if err != nil {
		t.Fatalf("get heatmap A: %v", err)
	}
	if len(heatmapA) != 1 {
		t.Fatalf("expected 1 heatmap slot for event A, got %d", len(heatmapA))
	}
	if heatmapA[0].AvailableCount != 1 || heatmapA[0].IfNeededCount != 0 || heatmapA[0].CannotMakeCount != 0 {
		t.Fatalf("unexpected heatmap A counts: %+v", heatmapA[0])
	}

	heatmapB, err := repo.GetHeatmap(ctx, eventB.ID)
	if err != nil {
		t.Fatalf("get heatmap B: %v", err)
	}
	if len(heatmapB) != 1 {
		t.Fatalf("expected 1 heatmap slot for event B, got %d", len(heatmapB))
	}
	if heatmapB[0].AvailableCount != 0 || heatmapB[0].IfNeededCount != 1 || heatmapB[0].CannotMakeCount != 0 {
		t.Fatalf("unexpected heatmap B counts: %+v", heatmapB[0])
	}
}

func TestFileRepo_IndexesRebuildAfterReload(t *testing.T) {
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
	input := newCreateEventInputForWALTest("idx-reload-event")
	event, err := repo.CreateEvent(ctx, input)
	if err != nil {
		t.Fatalf("create event: %v", err)
	}
	p1, err := repo.CreateParticipant(ctx, CreateParticipantInput{
		EventID:       event.ID,
		Name:          "Alice",
		Timezone:      "UTC",
		EditTokenHash: "edit-r1",
	})
	if err != nil {
		t.Fatalf("create participant R1: %v", err)
	}
	p2, err := repo.CreateParticipant(ctx, CreateParticipantInput{
		EventID:       event.ID,
		Name:          "Bob",
		Timezone:      "UTC",
		EditTokenHash: "edit-r2",
	})
	if err != nil {
		t.Fatalf("create participant R2: %v", err)
	}

	start := time.Date(2026, 1, 5, 14, 0, 0, 0, time.UTC)
	end := start.Add(30 * time.Minute)
	if err := repo.ReplaceAvailability(ctx, p1.ID, []AvailabilityVote{{
		SlotStartUTC: start,
		SlotEndUTC:   end,
		VoteType:     "available",
	}}); err != nil {
		t.Fatalf("replace availability R1: %v", err)
	}
	if err := repo.ReplaceAvailability(ctx, p2.ID, []AvailabilityVote{{
		SlotStartUTC: start,
		SlotEndUTC:   end,
		VoteType:     "cannot_make",
	}}); err != nil {
		t.Fatalf("replace availability R2: %v", err)
	}
	if err := repo.HideParticipantEvent(ctx, p2.ID, event.ID); err != nil {
		t.Fatalf("hide participant event R2: %v", err)
	}

	reloaded, err := NewFileRepo(statePath, 100, FileRepoOptions{
		WALPath:     walPath,
		WALMaxBytes: 4 * 1024 * 1024,
	})
	if err != nil {
		t.Fatalf("reload file repo: %v", err)
	}

	count, err := reloaded.CountParticipantsByEvent(ctx, event.ID)
	if err != nil {
		t.Fatalf("count participants after reload: %v", err)
	}
	if count != 2 {
		t.Fatalf("expected 2 participants after reload, got %d", count)
	}

	participants, err := reloaded.GetParticipants(ctx, event.ID)
	if err != nil {
		t.Fatalf("get participants after reload: %v", err)
	}
	if len(participants) != 1 || participants[0].ID != p1.ID {
		t.Fatalf("expected only visible participant R1 after reload, got %+v", participants)
	}

	heatmap, err := reloaded.GetHeatmap(ctx, event.ID)
	if err != nil {
		t.Fatalf("get heatmap after reload: %v", err)
	}
	if len(heatmap) != 1 || heatmap[0].AvailableCount != 1 || heatmap[0].IfNeededCount != 0 || heatmap[0].CannotMakeCount != 0 {
		t.Fatalf("unexpected heatmap after reload: %+v", heatmap)
	}
}
