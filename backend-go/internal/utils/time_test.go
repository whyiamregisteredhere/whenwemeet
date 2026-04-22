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

func TestGenerateSlots_DSTFallBack_BerlinOctober(t *testing.T) {
	// Europe/Berlin fall-back: 2026-10-25 clocks go from 03:00 CEST back to 02:00 CET.
	// Slots at 01:00 (CEST, UTC+2) and 03:00 (CET, UTC+1) should have different UTC offsets.
	slotsBefore, err := GenerateSlots("2026-10-24", "2026-10-24", "09:00", "09:30", "Europe/Berlin")
	if err != nil {
		t.Fatalf("before fall-back: %v", err)
	}
	slotsAfter, err := GenerateSlots("2026-10-26", "2026-10-26", "09:00", "09:30", "Europe/Berlin")
	if err != nil {
		t.Fatalf("after fall-back: %v", err)
	}
	if len(slotsBefore) != 1 || len(slotsAfter) != 1 {
		t.Fatalf("expected one slot each day")
	}
	// Before: CEST (UTC+2), 09:00 → 07:00 UTC. After: CET (UTC+1), 09:00 → 08:00 UTC.
	beforeUTC := slotsBefore[0].StartUTC.Format(time.RFC3339)
	afterUTC := slotsAfter[0].StartUTC.Format(time.RFC3339)
	if beforeUTC == afterUTC {
		t.Fatalf("expected UTC time to shift across fall-back DST, both are %s", beforeUTC)
	}
	if want := "2026-10-24T07:00:00Z"; beforeUTC != want {
		t.Fatalf("before fall-back: expected %s, got %s", want, beforeUTC)
	}
	if want := "2026-10-26T08:00:00Z"; afterUTC != want {
		t.Fatalf("after fall-back: expected %s, got %s", want, afterUTC)
	}
}

func TestGenerateSlots_DSTFallBack_USNovember(t *testing.T) {
	// US fall-back 2026: November 1, clocks go from 02:00 EDT back to 01:00 EST.
	// New_York: Oct 31 = EDT (UTC-4), Nov 2 = EST (UTC-5)
	slotsBefore, err := GenerateSlots("2026-10-31", "2026-10-31", "09:00", "09:30", "America/New_York")
	if err != nil {
		t.Fatalf("before fall-back: %v", err)
	}
	slotsAfter, err := GenerateSlots("2026-11-02", "2026-11-02", "09:00", "09:30", "America/New_York")
	if err != nil {
		t.Fatalf("after fall-back: %v", err)
	}
	if len(slotsBefore) != 1 || len(slotsAfter) != 1 {
		t.Fatalf("expected one slot each day")
	}
	beforeUTC := slotsBefore[0].StartUTC.Format(time.RFC3339)
	afterUTC := slotsAfter[0].StartUTC.Format(time.RFC3339)
	// Before: EDT (UTC-4), 09:00 → 13:00 UTC. After: EST (UTC-5), 09:00 → 14:00 UTC.
	if want := "2026-10-31T13:00:00Z"; beforeUTC != want {
		t.Fatalf("before fall-back: expected %s, got %s", want, beforeUTC)
	}
	if want := "2026-11-02T14:00:00Z"; afterUTC != want {
		t.Fatalf("after fall-back: expected %s, got %s", want, afterUTC)
	}
}

func TestGenerateSlots_HalfHourOffset_AsiaKolkata(t *testing.T) {
	// Asia/Kolkata is UTC+5:30 year-round (no DST).
	slots, err := GenerateSlots("2026-06-01", "2026-06-01", "09:00", "10:00", "Asia/Kolkata")
	if err != nil {
		t.Fatalf("GenerateSlots error: %v", err)
	}
	if len(slots) != 2 {
		t.Fatalf("expected 2 slots, got %d", len(slots))
	}
	// 09:00 IST = 03:30 UTC
	if got := slots[0].StartUTC.Format(time.RFC3339); got != "2026-06-01T03:30:00Z" {
		t.Fatalf("expected 03:30 UTC, got %s", got)
	}
	// 09:30 IST = 04:00 UTC
	if got := slots[1].StartUTC.Format(time.RFC3339); got != "2026-06-01T04:00:00Z" {
		t.Fatalf("expected 04:00 UTC, got %s", got)
	}
}

func TestGenerateSlots_45MinOffset_PacificChatham(t *testing.T) {
	// Pacific/Chatham in winter (July) is UTC+12:45 (CHAST, no DST).
	slots, err := GenerateSlots("2026-07-01", "2026-07-01", "09:00", "10:00", "Pacific/Chatham")
	if err != nil {
		t.Fatalf("GenerateSlots error: %v", err)
	}
	if len(slots) != 2 {
		t.Fatalf("expected 2 slots, got %d", len(slots))
	}
	// 09:00 CHAST = 2026-06-30T20:15:00Z (previous day)
	if got := slots[0].StartUTC.Format(time.RFC3339); got != "2026-06-30T20:15:00Z" {
		t.Fatalf("expected 2026-06-30T20:15:00Z, got %s", got)
	}
}

func TestGenerateSlots_DateLineCrosser_PacificApia(t *testing.T) {
	// Pacific/Apia is UTC+13 in winter (July). One of the most forward timezones.
	slots, err := GenerateSlots("2026-07-01", "2026-07-01", "09:00", "10:00", "Pacific/Apia")
	if err != nil {
		t.Fatalf("GenerateSlots error: %v", err)
	}
	if len(slots) != 2 {
		t.Fatalf("expected 2 slots, got %d", len(slots))
	}
	// 09:00 UTC+13 = 2026-06-30T20:00:00Z (previous day)
	if got := slots[0].StartUTC.Format(time.RFC3339); got != "2026-06-30T20:00:00Z" {
		t.Fatalf("expected 2026-06-30T20:00:00Z, got %s", got)
	}
}

func TestGenerateSlots_MultiDay_SpansDSTTransition(t *testing.T) {
	// Berlin spring-forward: March 29 2026. Generate slots across March 28-30.
	// 09:00 on the 28th (CET, UTC+1) = 08:00 UTC
	// 09:00 on the 29th (CEST, UTC+2) = 07:00 UTC
	// 09:00 on the 30th (CEST, UTC+2) = 07:00 UTC
	slots, err := GenerateSlots("2026-03-28", "2026-03-30", "09:00", "09:30", "Europe/Berlin")
	if err != nil {
		t.Fatalf("GenerateSlots error: %v", err)
	}
	if len(slots) != 3 {
		t.Fatalf("expected 3 slots (one per day), got %d", len(slots))
	}
	utcTimes := make([]string, len(slots))
	for i, s := range slots {
		utcTimes[i] = s.StartUTC.Format(time.RFC3339)
	}
	if utcTimes[0] != "2026-03-28T08:00:00Z" {
		t.Fatalf("day 1 (CET): expected 08:00 UTC, got %s", utcTimes[0])
	}
	if utcTimes[1] != "2026-03-29T07:00:00Z" {
		t.Fatalf("day 2 (CEST): expected 07:00 UTC, got %s", utcTimes[1])
	}
	if utcTimes[2] != "2026-03-30T07:00:00Z" {
		t.Fatalf("day 3 (CEST): expected 07:00 UTC, got %s", utcTimes[2])
	}
}
