package handlers

import (
	"fmt"
	"net/http"
	"strings"
	"testing"

	"commontime-go/internal/middleware"
	"commontime-go/internal/service"

	"github.com/gin-gonic/gin"
	"github.com/gin-gonic/gin/binding"
)

func newHandlersSecurityRouter(maxBodyBytes int64, rateRPS float64, rateBurst int) *gin.Engine {
	binding.EnableDecoderDisallowUnknownFields = true
	gin.SetMode(gin.TestMode)
	repo := newHandlersFakeRepo()
	svc := service.New(repo)
	h := New(svc)
	r := gin.New()
	r.Use(middleware.MaxBodyBytes(maxBodyBytes))
	r.Use(middleware.NewRateLimiter(rateRPS, rateBurst).Middleware())
	h.Register(r)
	return r
}

func TestSecurityAbuse_CreateEventMalformedJSON_Returns400(t *testing.T) {
	r := newHandlersTestRouter()
	resp := performRequest(r, http.MethodPost, "/api/events", `{"title":"x"`)
	if resp.Code != http.StatusBadRequest {
		t.Fatalf("expected 400, got %d: %s", resp.Code, resp.Body.String())
	}
	if !strings.Contains(resp.Body.String(), "invalid JSON body") {
		t.Fatalf("expected invalid JSON body message, got %s", resp.Body.String())
	}
}

func TestSecurityAbuse_CreateEventUnknownJSONField_Returns400(t *testing.T) {
	r := newHandlersTestRouter()
	resp := performRequest(r, http.MethodPost, "/api/events", `{
		"title":"strict",
		"event_type":"one_time",
		"event_timezone":"UTC",
		"slot_duration_minutes":30,
		"proposed_slots":[{"date":"2026-01-10","time":"09:00"}],
		"unexpected":"blocked"
	}`)
	if resp.Code != http.StatusBadRequest {
		t.Fatalf("expected 400, got %d: %s", resp.Code, resp.Body.String())
	}
	if !strings.Contains(resp.Body.String(), "invalid JSON body") {
		t.Fatalf("expected invalid JSON body message, got %s", resp.Body.String())
	}
}

func TestSecurityAbuse_SlugAvailabilityRejectsInjectionLikeInput(t *testing.T) {
	r := newHandlersTestRouter()
	resp := performRequest(r, http.MethodGet, "/api/events/slug-availability?slug=%27%20OR%201%3D1%20--", "")
	if resp.Code != http.StatusBadRequest {
		t.Fatalf("expected 400, got %d: %s", resp.Code, resp.Body.String())
	}
	if !strings.Contains(resp.Body.String(), "custom_slug") {
		t.Fatalf("expected custom_slug validation error, got %s", resp.Body.String())
	}
}

func TestSecurityAbuse_SlugAvailabilityRejectsOverlongInput(t *testing.T) {
	r := newHandlersTestRouter()
	overlong := strings.Repeat("a", 128)
	resp := performRequest(r, http.MethodGet, "/api/events/slug-availability?slug="+overlong, "")
	if resp.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for overlong slug, got %d: %s", resp.Code, resp.Body.String())
	}
	if !strings.Contains(resp.Body.String(), "custom_slug") {
		t.Fatalf("expected custom_slug validation error, got %s", resp.Body.String())
	}
}

func TestSecurityAbuse_ReplaceAvailabilityCannotUseAnotherParticipantsToken(t *testing.T) {
	r := newHandlersTestRouter()
	slug, _ := createEventForHandlersTest(t, r)
	participantA, tokenA := createParticipantForHandlersTest(t, r, slug, "Alice", "UTC")
	participantB, _ := createParticipantForHandlersTest(t, r, slug, "Bob", "UTC")

	resp := performRequest(
		r,
		http.MethodPut,
		fmt.Sprintf("/api/events/%s/participants/%s/availability", slug, participantB),
		fmt.Sprintf(`{"timezone":"UTC","edit_token":%q,"slot_start_utc":["2026-01-10T09:00:00Z"]}`, tokenA),
	)
	if resp.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401, got %d: %s", resp.Code, resp.Body.String())
	}

	_ = participantA
}

func TestSecurityAbuse_MaxBodyBytesRejectsOversizedPayload(t *testing.T) {
	r := newHandlersSecurityRouter(512, 1000, 2000)
	hugeTitle := strings.Repeat("x", 2048)
	resp := performRequest(r, http.MethodPost, "/api/events", `{
		"title":"`+hugeTitle+`",
		"event_type":"one_time",
		"event_timezone":"UTC",
		"slot_duration_minutes":30,
		"proposed_slots":[{"date":"2026-01-10","time":"09:00"}]
	}`)
	if resp.Code != http.StatusBadRequest && resp.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("expected 400 or 413 for oversized body, got %d: %s", resp.Code, resp.Body.String())
	}
}

func TestSecurityAbuse_RateLimiterBurstsThenReturns429(t *testing.T) {
	r := newHandlersSecurityRouter(1<<20, 1, 2)
	tooMany := 0
	for i := 0; i < 10; i++ {
		resp := performRequest(r, http.MethodGet, "/healthz", "")
		if resp.Code == http.StatusTooManyRequests {
			tooMany++
		}
	}
	if tooMany == 0 {
		t.Fatalf("expected at least one 429 response under burst load")
	}
}
