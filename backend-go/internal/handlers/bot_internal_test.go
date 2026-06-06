package handlers

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"commontime-go/internal/service"

	"github.com/gin-gonic/gin"
)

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

	body := map[string]any{
		"draft": map[string]any{
			"title": "Bot poll",
			"event_type": "one_time",
			"event_timezone": "UTC",
			"slot_duration_minutes": 60,
			"allow_if_needed": true,
			"one_time_dates": []string{"2026-06-10"},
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
