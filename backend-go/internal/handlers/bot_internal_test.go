package handlers

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"commontime-go/internal/service"

	"github.com/gin-gonic/gin"
)

func futureDate(daysAhead int) string {
	return time.Now().UTC().AddDate(0, 0, daysAhead).Format("2006-01-02")
}

func TestBotInternalAuthRejectsMissingBearer(t *testing.T) {
	gin.SetMode(gin.TestMode)
	repo := newHandlersFakeRepo()
	svc := service.New(repo)
	h := NewWithOptions(svc, HandlerOptions{BotInternalAPIToken: "secret-token"})
	r := gin.New()
	h.registerBotInternal(r)

	req := httptest.NewRequest(http.MethodGet, "/internal/bot/v1/events/demo/status", nil)
	resp := httptest.NewRecorder()
	r.ServeHTTP(resp, req)
	if resp.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401, got %d body=%s", resp.Code, resp.Body.String())
	}
}

func TestBotInternalCreateEventReturnsLinks(t *testing.T) {
	gin.SetMode(gin.TestMode)
	repo := newHandlersFakeRepo()
	svc := service.New(repo)
	h := NewWithOptions(svc, HandlerOptions{BotInternalAPIToken: "secret-token"})
	r := gin.New()
	h.registerBotInternal(r)
	day := futureDate(14)

	body := map[string]any{
		"draft": map[string]any{
			"title": "Bot poll",
			"event_type": "one_time",
			"event_timezone": "UTC",
			"slot_duration_minutes": 60,
			"allow_if_needed": true,
			"one_time_dates": []string{day},
			"any_time": true,
			"daily_start_time": "18:00",
			"daily_end_time": "21:00",
		},
	}
	payload, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPost, "/internal/bot/v1/events/create", bytes.NewReader(payload))
	req.Header.Set("Authorization", "Bearer secret-token")
	req.Header.Set("Content-Type", "application/json")
	req.Host = "whenwemeet.io"
	resp := httptest.NewRecorder()
	r.ServeHTTP(resp, req)
	if resp.Code != http.StatusCreated {
		t.Fatalf("expected 201, got %d body=%s", resp.Code, resp.Body.String())
	}
	var parsed struct {
		Links struct {
			ParticipantURL string `json:"participant_url"`
			OrganizerURL string `json:"organizer_url"`
		} `json:"links"`
	}
	if err := json.Unmarshal(resp.Body.Bytes(), &parsed); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}
	if parsed.Links.ParticipantURL == "" || parsed.Links.OrganizerURL == "" {
		t.Fatalf("expected non-empty links: %s", resp.Body.String())
	}
}

func TestBotInternalCreateEventRejectsInvalidJSON(t *testing.T) {
	gin.SetMode(gin.TestMode)
	repo := newHandlersFakeRepo()
	svc := service.New(repo)
	h := NewWithOptions(svc, HandlerOptions{BotInternalAPIToken: "secret-token"})
	r := gin.New()
	h.registerBotInternal(r)

	req := httptest.NewRequest(http.MethodPost, "/internal/bot/v1/events/create", bytes.NewBufferString("{"))
	req.Header.Set("Authorization", "Bearer secret-token")
	req.Header.Set("Content-Type", "application/json")
	resp := httptest.NewRecorder()
	r.ServeHTTP(resp, req)
	if resp.Code != http.StatusBadRequest {
		t.Fatalf("expected 400, got %d body=%s", resp.Code, resp.Body.String())
	}
	if !bytes.Contains(resp.Body.Bytes(), []byte(`"code":"invalid_draft"`)) {
		t.Fatalf("expected invalid_draft code: %s", resp.Body.String())
	}
}

func TestBotInternalCreateEventRejectsInvalidTimezone(t *testing.T) {
	gin.SetMode(gin.TestMode)
	repo := newHandlersFakeRepo()
	svc := service.New(repo)
	h := NewWithOptions(svc, HandlerOptions{BotInternalAPIToken: "secret-token"})
	r := gin.New()
	h.registerBotInternal(r)
	day := futureDate(14)

	body := map[string]any{
		"draft": map[string]any{
			"title": "Bot poll",
			"event_type": "one_time",
			"event_timezone": "Mars/Olympus",
			"slot_duration_minutes": 60,
			"allow_if_needed": true,
			"one_time_dates": []string{day},
			"any_time": true,
			"daily_start_time": "18:00",
			"daily_end_time": "21:00",
		},
	}
	payload, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPost, "/internal/bot/v1/events/create", bytes.NewReader(payload))
	req.Header.Set("Authorization", "Bearer secret-token")
	req.Header.Set("Content-Type", "application/json")
	resp := httptest.NewRecorder()
	r.ServeHTTP(resp, req)
	if resp.Code != http.StatusBadRequest {
		t.Fatalf("expected 400, got %d body=%s", resp.Code, resp.Body.String())
	}
	if !bytes.Contains(resp.Body.Bytes(), []byte(`"code":"invalid_timezone"`)) {
		t.Fatalf("expected invalid_timezone code: %s", resp.Body.String())
	}
}

func TestBotInternalCreateEventRejectsInvalidDuration(t *testing.T) {
	gin.SetMode(gin.TestMode)
	repo := newHandlersFakeRepo()
	svc := service.New(repo)
	h := NewWithOptions(svc, HandlerOptions{BotInternalAPIToken: "secret-token"})
	r := gin.New()
	h.registerBotInternal(r)
	day := futureDate(14)

	body := map[string]any{
		"draft": map[string]any{
			"title": "Bot poll",
			"event_type": "one_time",
			"event_timezone": "UTC",
			"slot_duration_minutes": 5,
			"allow_if_needed": true,
			"one_time_dates": []string{day},
			"any_time": true,
			"daily_start_time": "18:00",
			"daily_end_time": "21:00",
		},
	}
	payload, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPost, "/internal/bot/v1/events/create", bytes.NewReader(payload))
	req.Header.Set("Authorization", "Bearer secret-token")
	req.Header.Set("Content-Type", "application/json")
	resp := httptest.NewRecorder()
	r.ServeHTTP(resp, req)
	if resp.Code != http.StatusBadRequest {
		t.Fatalf("expected 400, got %d body=%s", resp.Code, resp.Body.String())
	}
	if !bytes.Contains(resp.Body.Bytes(), []byte(`"code":"invalid_duration"`)) {
		t.Fatalf("expected invalid_duration code: %s", resp.Body.String())
	}
}

func TestBotInternalRegisterChatContextAccepted(t *testing.T) {
	gin.SetMode(gin.TestMode)
	repo := newHandlersFakeRepo()
	svc := service.New(repo)
	h := NewWithOptions(svc, HandlerOptions{BotInternalAPIToken: "secret-token"})
	r := gin.New()
	h.registerBotInternal(r)

	body := map[string]any{
		"request_id": "req-1",
		"platform":   "telegram",
		"chat_id":    "-100123",
		"thread_id":  "77",
	}
	payload, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPost, "/internal/bot/v1/events/demo/register-chat-context", bytes.NewReader(payload))
	req.Header.Set("Authorization", "Bearer secret-token")
	req.Header.Set("Content-Type", "application/json")
	resp := httptest.NewRecorder()
	r.ServeHTTP(resp, req)
	if resp.Code != http.StatusAccepted {
		t.Fatalf("expected 202, got %d body=%s", resp.Code, resp.Body.String())
	}
	if !bytes.Contains(resp.Body.Bytes(), []byte(`"status":"accepted"`)) {
		t.Fatalf("expected accepted response body: %s", resp.Body.String())
	}
}

func TestBotInternalRegisterChatContextRejectsInvalidJSON(t *testing.T) {
	gin.SetMode(gin.TestMode)
	repo := newHandlersFakeRepo()
	svc := service.New(repo)
	h := NewWithOptions(svc, HandlerOptions{BotInternalAPIToken: "secret-token"})
	r := gin.New()
	h.registerBotInternal(r)

	req := httptest.NewRequest(http.MethodPost, "/internal/bot/v1/events/demo/register-chat-context", bytes.NewBufferString("{"))
	req.Header.Set("Authorization", "Bearer secret-token")
	req.Header.Set("Content-Type", "application/json")
	resp := httptest.NewRecorder()
	r.ServeHTTP(resp, req)
	if resp.Code != http.StatusBadRequest {
		t.Fatalf("expected 400, got %d body=%s", resp.Code, resp.Body.String())
	}
	if !bytes.Contains(resp.Body.Bytes(), []byte(`"code":"invalid_chat_context"`)) {
		t.Fatalf("expected invalid_chat_context code: %s", resp.Body.String())
	}
}

func TestBotInternalClaimOrganizerLinkNotImplemented(t *testing.T) {
	gin.SetMode(gin.TestMode)
	repo := newHandlersFakeRepo()
	svc := service.New(repo)
	h := NewWithOptions(svc, HandlerOptions{BotInternalAPIToken: "secret-token"})
	r := gin.New()
	h.registerBotInternal(r)

	body := map[string]any{
		"request_id":  "req-2",
		"platform":    "telegram",
		"claim_token": "demo-token",
	}
	payload, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPost, "/internal/bot/v1/events/demo/claim-organizer-link", bytes.NewReader(payload))
	req.Header.Set("Authorization", "Bearer secret-token")
	req.Header.Set("Content-Type", "application/json")
	resp := httptest.NewRecorder()
	r.ServeHTTP(resp, req)
	if resp.Code != http.StatusNotImplemented {
		t.Fatalf("expected 501, got %d body=%s", resp.Code, resp.Body.String())
	}
	if !bytes.Contains(resp.Body.Bytes(), []byte(`"code":"claim_flow_not_ready"`)) {
		t.Fatalf("expected not implemented code: %s", resp.Body.String())
	}
}

func TestBotInternalStatusAndTopSlotsReflectVotesAndLock(t *testing.T) {
	gin.SetMode(gin.TestMode)
	repo := newHandlersFakeRepo()
	svc := service.New(repo)
	h := NewWithOptions(svc, HandlerOptions{BotInternalAPIToken: "secret-token"})
	r := gin.New()
	h.registerBotInternal(r)
	day := futureDate(14)

	created, err := svc.CreateEvent(context.Background(), service.CreateEventInput{
		Title:               "Bot status poll",
		EventType:           "one_time",
		EventTimezone:       "UTC",
		SlotDurationMinutes: 60,
		AllowIfNeeded:       true,
		AnyTime:             false,
		ProposedSlots: []service.ProposedSlotInput{
			{Date: day, Time: "18:00"},
			{Date: day, Time: "19:00"},
		},
	})
	if err != nil {
		t.Fatalf("create event: %v", err)
	}
	view, err := svc.GetEvent(context.Background(), created.Slug, "", "", "", "compact")
	if err != nil {
		t.Fatalf("get event: %v", err)
	}
	if len(view.EventSlots) < 2 {
		t.Fatalf("expected at least 2 slots, got %d", len(view.EventSlots))
	}
	firstSlot := view.EventSlots[0].SlotStartUTC
	secondSlot := view.EventSlots[1].SlotStartUTC

	alice, err := svc.CreateParticipant(context.Background(), created.Slug, service.CreateParticipantInput{
		Name:     "Alice",
		Timezone: "UTC",
	})
	if err != nil {
		t.Fatalf("create participant alice: %v", err)
	}
	bob, err := svc.CreateParticipant(context.Background(), created.Slug, service.CreateParticipantInput{
		Name:     "Bob",
		Timezone: "UTC",
	})
	if err != nil {
		t.Fatalf("create participant bob: %v", err)
	}
	if _, err := svc.ReplaceAvailability(context.Background(), created.Slug, alice.Participant.ID, service.ReplaceAvailabilityInput{
		Timezone:      "UTC",
		EditToken:     alice.EditToken,
		SlotStartsUTC: []string{firstSlot},
	}); err != nil {
		t.Fatalf("replace availability alice: %v", err)
	}
	if _, err := svc.ReplaceAvailability(context.Background(), created.Slug, bob.Participant.ID, service.ReplaceAvailabilityInput{
		Timezone:              "UTC",
		EditToken:             bob.EditToken,
		IfNeededSlotStartsUTC: []string{firstSlot},
		CannotMakeSlotStartsUTC: []string{secondSlot},
	}); err != nil {
		t.Fatalf("replace availability bob: %v", err)
	}
	if _, err := svc.LockEvent(context.Background(), created.Slug, service.LockEventInput{
		OrganizerToken: created.OrganizerToken,
		SlotStartsUTC:  []string{firstSlot},
	}); err != nil {
		t.Fatalf("lock event: %v", err)
	}

	req := httptest.NewRequest(http.MethodGet, "/internal/bot/v1/events/"+created.Slug+"/status", nil)
	req.Header.Set("Authorization", "Bearer secret-token")
	req.Host = "whenwemeet.io"
	resp := httptest.NewRecorder()
	r.ServeHTTP(resp, req)
	if resp.Code != http.StatusOK {
		t.Fatalf("expected 200 from status, got %d body=%s", resp.Code, resp.Body.String())
	}
	var statusBody struct {
		Event struct {
			Slug     string `json:"slug"`
			IsLocked bool   `json:"is_locked"`
		} `json:"event"`
		Responses struct {
			ParticipantCount int `json:"participant_count"`
		} `json:"responses"`
		TopSlots []struct {
			Label           string `json:"label"`
			AvailableCount  int    `json:"available_count"`
			IfNeededCount   int    `json:"if_needed_count"`
			CannotMakeCount int    `json:"cannot_make_count"`
		} `json:"top_slots"`
		Locked struct {
			FinalLabel string `json:"final_label"`
		} `json:"locked"`
		Links struct {
			ParticipantURL string `json:"participant_url"`
		} `json:"links"`
	}
	if err := json.Unmarshal(resp.Body.Bytes(), &statusBody); err != nil {
		t.Fatalf("unmarshal status: %v", err)
	}
	if statusBody.Event.Slug != created.Slug || !statusBody.Event.IsLocked {
		t.Fatalf("unexpected status event body: %s", resp.Body.String())
	}
	if statusBody.Responses.ParticipantCount != 2 {
		t.Fatalf("expected participant_count 2, got %d body=%s", statusBody.Responses.ParticipantCount, resp.Body.String())
	}
	if len(statusBody.TopSlots) == 0 {
		t.Fatalf("expected top slots in status: %s", resp.Body.String())
	}
	if statusBody.TopSlots[0].AvailableCount != 1 || statusBody.TopSlots[0].IfNeededCount != 1 {
		t.Fatalf("unexpected top slot counts: %s", resp.Body.String())
	}
	if statusBody.Locked.FinalLabel == "" {
		t.Fatalf("expected final label in locked body: %s", resp.Body.String())
	}
	if statusBody.Links.ParticipantURL == "" {
		t.Fatalf("expected participant url in status body: %s", resp.Body.String())
	}

	reqTop := httptest.NewRequest(http.MethodGet, "/internal/bot/v1/events/"+created.Slug+"/top-slots", nil)
	reqTop.Header.Set("Authorization", "Bearer secret-token")
	respTop := httptest.NewRecorder()
	r.ServeHTTP(respTop, reqTop)
	if respTop.Code != http.StatusOK {
		t.Fatalf("expected 200 from top-slots, got %d body=%s", respTop.Code, respTop.Body.String())
	}
	var topBody struct {
		Event struct {
			Slug     string `json:"slug"`
			IsLocked bool   `json:"is_locked"`
		} `json:"event"`
		TopSlots []struct {
			Label           string `json:"label"`
			AvailableCount  int    `json:"available_count"`
			IfNeededCount   int    `json:"if_needed_count"`
			CannotMakeCount int    `json:"cannot_make_count"`
		} `json:"top_slots"`
	}
	if err := json.Unmarshal(respTop.Body.Bytes(), &topBody); err != nil {
		t.Fatalf("unmarshal top-slots: %v", err)
	}
	if topBody.Event.Slug != created.Slug || !topBody.Event.IsLocked {
		t.Fatalf("unexpected top-slots event body: %s", respTop.Body.String())
	}
	if len(topBody.TopSlots) == 0 {
		t.Fatalf("expected top-slots rows: %s", respTop.Body.String())
	}
	if topBody.TopSlots[0].AvailableCount != 1 || topBody.TopSlots[0].IfNeededCount != 1 {
		t.Fatalf("unexpected top-slots counts: %s", respTop.Body.String())
	}
}

func TestBotInternalStatusAndTopSlotsReturn404ForMissingSlug(t *testing.T) {
	gin.SetMode(gin.TestMode)
	repo := newHandlersFakeRepo()
	svc := service.New(repo)
	h := NewWithOptions(svc, HandlerOptions{BotInternalAPIToken: "secret-token"})
	r := gin.New()
	h.registerBotInternal(r)

	reqStatus := httptest.NewRequest(http.MethodGet, "/internal/bot/v1/events/missing/status", nil)
	reqStatus.Header.Set("Authorization", "Bearer secret-token")
	respStatus := httptest.NewRecorder()
	r.ServeHTTP(respStatus, reqStatus)
	if respStatus.Code != http.StatusNotFound {
		t.Fatalf("expected 404 from missing status, got %d body=%s", respStatus.Code, respStatus.Body.String())
	}

	reqTop := httptest.NewRequest(http.MethodGet, "/internal/bot/v1/events/missing/top-slots", nil)
	reqTop.Header.Set("Authorization", "Bearer secret-token")
	respTop := httptest.NewRecorder()
	r.ServeHTTP(respTop, reqTop)
	if respTop.Code != http.StatusNotFound {
		t.Fatalf("expected 404 from missing top-slots, got %d body=%s", respTop.Code, respTop.Body.String())
	}
}
