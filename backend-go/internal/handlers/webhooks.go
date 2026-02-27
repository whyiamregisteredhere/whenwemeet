package handlers

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/gin-gonic/gin"
)

type webhookStore struct {
	mu     sync.Mutex
	bySlug map[string]webhookState
}

type webhookState struct {
	URL             string
	Enabled         bool
	DeliveryCount   int
	LastEvent       string
	LastStatus      string
	LastHTTPStatus  int
	LastError       string
	LastDeliveredAt *time.Time
}

func newWebhookStore() *webhookStore {
	return &webhookStore{
		bySlug: map[string]webhookState{},
	}
}

func (s *webhookStore) get(slug string) (webhookState, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	state, ok := s.bySlug[slug]
	return state, ok
}

func (s *webhookStore) upsert(slug string, url string, enabled bool) webhookState {
	s.mu.Lock()
	defer s.mu.Unlock()
	existing := s.bySlug[slug]
	existing.URL = url
	existing.Enabled = enabled
	s.bySlug[slug] = existing
	return existing
}

func (s *webhookStore) recordDelivery(slug string, eventType string, httpStatus int, status string, lastError string) webhookState {
	s.mu.Lock()
	defer s.mu.Unlock()
	existing := s.bySlug[slug]
	existing.DeliveryCount++
	existing.LastEvent = eventType
	existing.LastStatus = status
	existing.LastHTTPStatus = httpStatus
	existing.LastError = lastError
	now := time.Now().UTC()
	existing.LastDeliveredAt = &now
	s.bySlug[slug] = existing
	return existing
}

type updateWebhookRequest struct {
	OrganizerToken string `json:"organizer_token"`
	URL            string `json:"url"`
	Enabled        *bool  `json:"enabled"`
}

type sendWebhookTestRequest struct {
	OrganizerToken string `json:"organizer_token"`
}

func (h *Handler) updateWebhookIntegration(c *gin.Context) {
	slug := c.Param("slug")
	var req updateWebhookRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid JSON body"})
		return
	}

	if _, err := h.loadOrganizerEventView(c.Request.Context(), slug, req.OrganizerToken); err != nil {
		h.handleErr(c, err)
		return
	}

	url := strings.TrimSpace(req.URL)
	enabled := true
	if req.Enabled != nil {
		enabled = *req.Enabled
	}
	if enabled && url == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "url is required when webhook is enabled"})
		return
	}

	state := h.webhooks.upsert(slug, url, enabled)
	c.JSON(http.StatusOK, webhookStatusResponse(slug, state, true))
}

func (h *Handler) getWebhookStatus(c *gin.Context) {
	slug := c.Param("slug")
	organizerToken := strings.TrimSpace(c.GetHeader("X-Organizer-Token"))
	if organizerToken == "" {
		organizerToken = strings.TrimSpace(c.Query("organizer_token"))
	}
	if _, err := h.loadOrganizerEventView(c.Request.Context(), slug, organizerToken); err != nil {
		h.handleErr(c, err)
		return
	}

	state, ok := h.webhooks.get(slug)
	if !ok {
		c.JSON(http.StatusOK, webhookStatusResponse(slug, webhookState{}, false))
		return
	}
	c.JSON(http.StatusOK, webhookStatusResponse(slug, state, true))
}

func (h *Handler) sendWebhookTest(c *gin.Context) {
	slug := c.Param("slug")
	var req sendWebhookTestRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid JSON body"})
		return
	}
	if _, err := h.loadOrganizerEventView(c.Request.Context(), slug, req.OrganizerToken); err != nil {
		h.handleErr(c, err)
		return
	}
	state, ok := h.webhooks.get(slug)
	if !ok || !state.Enabled || strings.TrimSpace(state.URL) == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "webhook is not configured"})
		return
	}

	h.emitWebhook(slug, "webhook.test", gin.H{
		"source": "manual_test",
	})
	updated, _ := h.webhooks.get(slug)
	c.JSON(http.StatusOK, webhookStatusResponse(slug, updated, true))
}

func (h *Handler) emitWebhook(slug string, eventType string, payload gin.H) {
	state, ok := h.webhooks.get(slug)
	if !ok || !state.Enabled || strings.TrimSpace(state.URL) == "" {
		return
	}

	bodyPayload := map[string]any{
		"event":       eventType,
		"slug":        slug,
		"occurred_at": time.Now().UTC().Format(time.RFC3339),
		"payload":     payload,
	}
	body, err := json.Marshal(bodyPayload)
	if err != nil {
		h.webhooks.recordDelivery(slug, eventType, 0, "failed", "marshal_error")
		return
	}

	client := h.webhookHTTP
	if client == nil {
		client = &http.Client{}
	}

	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, state.URL, bytes.NewReader(body))
	if err != nil {
		h.webhooks.recordDelivery(slug, eventType, 0, "failed", err.Error())
		return
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Whenwemeet-Event", eventType)

	resp, err := client.Do(req)
	if err != nil {
		h.webhooks.recordDelivery(slug, eventType, 0, "failed", err.Error())
		return
	}
	_, _ = io.Copy(io.Discard, resp.Body)
	_ = resp.Body.Close()

	status := "delivered"
	lastError := ""
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		status = "failed"
		lastError = "non_2xx_response"
	}
	h.webhooks.recordDelivery(slug, eventType, resp.StatusCode, status, lastError)
}

func webhookStatusResponse(slug string, state webhookState, configured bool) gin.H {
	return gin.H{
		"slug":              slug,
		"configured":        configured,
		"enabled":           state.Enabled,
		"url":               state.URL,
		"delivery_count":    state.DeliveryCount,
		"last_event":        state.LastEvent,
		"last_status":       state.LastStatus,
		"last_http_status":  state.LastHTTPStatus,
		"last_error":        state.LastError,
		"last_delivered_at": state.LastDeliveredAt,
	}
}
