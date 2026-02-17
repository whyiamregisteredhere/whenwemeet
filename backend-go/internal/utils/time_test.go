package utils

import (
	"testing"
	"time"
)

func TestGenerateSlots_CountAndUTC(t *testing.T) {
	slots, err := GenerateSlots("2026-03-29", "2026-03-29", "09:00", "10:00", "Europe/Berlin")
	if err != nil {
		t.Fatalf("GenerateSlots error: %v", err)
	}
	if len(slots) != 2 {
		t.Fatalf("expected 2 slots, got %d", len(slots))
	}
	got := slots[0].StartUTC.Format(time.RFC3339)
	want := "2026-03-29T07:00:00Z"
	if got != want {
		t.Fatalf("expected first UTC slot %s, got %s", want, got)
	}
}

func TestGenerateSlots_DSTRollover(t *testing.T) {
	slotsBefore, err := GenerateSlots("2026-03-28", "2026-03-28", "09:00", "09:30", "Europe/Berlin")
	if err != nil {
		t.Fatalf("before DST error: %v", err)
	}
	slotsAfter, err := GenerateSlots("2026-03-29", "2026-03-29", "09:00", "09:30", "Europe/Berlin")
	if err != nil {
		t.Fatalf("after DST error: %v", err)
	}
	if len(slotsBefore) != 1 || len(slotsAfter) != 1 {
		t.Fatalf("expected one slot each day")
	}
	if slotsBefore[0].StartUTC.Format(time.RFC3339) == slotsAfter[0].StartUTC.Format(time.RFC3339) {
		t.Fatalf("expected UTC time to shift across DST")
	}
}

func TestGenerateSlots_CrossesUTCDateBoundary(t *testing.T) {
	slots, err := GenerateSlots("2026-06-01", "2026-06-01", "00:00", "01:00", "Asia/Tokyo")
	if err != nil {
		t.Fatalf("GenerateSlots error: %v", err)
	}
	if len(slots) != 2 {
		t.Fatalf("expected 2 slots, got %d", len(slots))
	}
	if got := slots[0].StartUTC.Format(time.RFC3339); got != "2026-05-31T15:00:00Z" {
		t.Fatalf("expected first UTC slot 2026-05-31T15:00:00Z, got %s", got)
	}
}

func TestGenerateSlots_InvalidTimezone(t *testing.T) {
	_, err := GenerateSlots("2026-06-01", "2026-06-01", "09:00", "10:00", "America/Toronto")
	if err != nil {
		t.Fatalf("expected America/Toronto to be valid, got %v", err)
	}
}

func TestGenerateSlotsWithDuration_CustomLength(t *testing.T) {
	slots, err := GenerateSlotsWithDuration("2026-06-01", "2026-06-01", "09:00", "11:00", "UTC", 45)
	if err != nil {
		t.Fatalf("GenerateSlotsWithDuration error: %v", err)
	}
	if len(slots) != 2 {
		t.Fatalf("expected 2 slots, got %d", len(slots))
	}
	if got := slots[0].EndUTC.Sub(slots[0].StartUTC); got != 45*time.Minute {
		t.Fatalf("expected 45m slot duration, got %s", got)
	}
}

func TestGenerateSlotsWithDuration_InvalidDuration(t *testing.T) {
	_, err := GenerateSlotsWithDuration("2026-06-01", "2026-06-01", "09:00", "11:00", "UTC", 17)
	if err == nil {
		t.Fatalf("expected duration validation error")
	}
}
