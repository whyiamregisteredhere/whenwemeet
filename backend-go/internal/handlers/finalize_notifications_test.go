package handlers

import (
	"fmt"
	"net/http"
	"strings"
	"sync"
	"testing"
	"time"

	"commontime-go/internal/models"
	"commontime-go/internal/service"
)

type recordedMail struct {
	to      string
	subject string
	body    string
}

type recordingFinalizeMailer struct {
	mu    sync.Mutex
	mails []recordedMail
}

func (m *recordingFinalizeMailer) Enabled() bool { return true }

func (m *recordingFinalizeMailer) Send(to string, subject string, body string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.mails = append(m.mails, recordedMail{
		to:      to,
		subject: subject,
		body:    body,
	})
	return nil
}

func (m *recordingFinalizeMailer) snapshot() []recordedMail {
	m.mu.Lock()
	defer m.mu.Unlock()
	out := make([]recordedMail, len(m.mails))
	copy(out, m.mails)
	return out
}

func TestBuildFinalizeEmail_WithLockedSlotIncludesCalendarLinks(t *testing.T) {
	end := "2027-06-15T09:30:00Z"
	view := service.EventView{
		Event: models.Event{
			Slug:                   "abc",
			Title:                  "Sprint Planning",
			EventTimezone:          "UTC",
			SlotDurationMins:       30,
			IsLocked:               true,
			LockedSlotStartUTCList: []string{"2027-06-15T09:00:00Z"},
			LockedSlotEndUTC:       &end,
		},
	}

	subject, body := buildFinalizeEmail(view, "https://whenwemeet.io", "America/Toronto")
	if !strings.Contains(subject, "Finalized") {
		t.Fatalf("expected finalized subject, got %q", subject)
	}
	for _, want := range []string{
		"Add to Google Calendar:",
		"Add to Outlook Calendar:",
		"Download ICS:",
		"https://whenwemeet.io/e/abc",
		"https://whenwemeet.io/s/abc",
	} {
		if !strings.Contains(body, want) {
			t.Fatalf("expected body to contain %q, got %s", want, body)
		}
	}
}

func TestLockEvent_SendsFinalizeEmailToOptedInParticipants(t *testing.T) {
	r, _, h := newHandlersTestRouterWithHandler()
	mailer := &recordingFinalizeMailer{}
	h.finalizeMailer = mailer

	slug, organizerToken := createEventForHandlersTest(t, r)
	participantPayload := `{
		"name":"Alice",
		"timezone":"America/Toronto",
		"notification_email":"alice@example.com",
		"notify_on_finalize":true
	}`
	resp := performRequest(r, http.MethodPost, fmt.Sprintf("/api/events/%s/participants", slug), participantPayload)
	if resp.Code != http.StatusCreated {
		t.Fatalf("expected participant create 201, got %d body=%s", resp.Code, resp.Body.String())
	}
	_, _ = createParticipantForHandlersTest(t, r, slug, "Bob", "UTC")

	slotStart := firstSlotStartForHandlersTest(t, r, slug, organizerToken)
	lockResp := performRequest(
		r,
		http.MethodPost,
		fmt.Sprintf("/api/events/%s/lock", slug),
		fmt.Sprintf(`{"organizer_token":%q,"slot_start_utc_list":[%q]}`, organizerToken, slotStart),
	)
	if lockResp.Code != http.StatusOK {
		t.Fatalf("expected lock 200, got %d body=%s", lockResp.Code, lockResp.Body.String())
	}

	deadline := time.Now().Add(2 * time.Second)
	var sent []recordedMail
	for time.Now().Before(deadline) {
		sent = mailer.snapshot()
		if len(sent) > 0 {
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	if len(sent) != 1 {
		t.Fatalf("expected 1 finalize notification email, got %d", len(sent))
	}
	if sent[0].to != "alice@example.com" {
		t.Fatalf("expected recipient alice@example.com, got %q", sent[0].to)
	}
	if !strings.Contains(sent[0].body, "/api/events/"+slug+"/ics") {
		t.Fatalf("expected ICS link in email body, got %s", sent[0].body)
	}
}
