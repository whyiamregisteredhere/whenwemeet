package handlers

import (
	"net/http"
	"strings"
	"time"

	"commontime-go/internal/repository"

	"github.com/gin-gonic/gin"
)

const (
	feedbackMaxMessageRunes   = 2000
	feedbackMaxSlugRunes      = 64
	feedbackMaxLocaleRunes    = 32
	feedbackMaxThemeRunes     = 32
	feedbackMaxUserAgentRunes = 512
	feedbackMaxClientIPRunes  = 64
	feedbackMaxRequestIDRunes = 128
)

var (
	feedbackCategories = map[string]struct{}{
		"confusing":       {},
		"feature_request": {},
		"broken":          {},
	}
	feedbackSentiments = map[string]struct{}{
		"easy":      {},
		"confusing": {},
		"broken":    {},
	}
	feedbackSurfaces = map[string]struct{}{
		"create_page": {},
		"event_page":  {},
		"promo_page":  {},
	}
	feedbackMoments = map[string]struct{}{
		"manual_footer":    {},
		"create_success":   {},
		"vote_success":     {},
		"finalize_success": {},
	}
	feedbackViewportClasses = map[string]struct{}{
		"mobile":  {},
		"tablet":  {},
		"desktop": {},
	}
	feedbackEventStates = map[string]struct{}{
		"open":   {},
		"locked": {},
	}
)

type feedbackSubmissionRequest struct {
	Category        string `json:"category"`
	Sentiment       string `json:"sentiment"`
	Message         string `json:"message"`
	SourceSurface   string `json:"source_surface"`
	SourceMoment    string `json:"source_moment"`
	EventSlug       string `json:"event_slug"`
	IsOrganizerView bool   `json:"is_organizer_view"`
	Locale          string `json:"locale"`
	Theme           string `json:"theme"`
	ViewportClass   string `json:"viewport_class"`
	EventState      string `json:"event_state"`
	TurnstileToken  string `json:"turnstile_token"`
}

func (h *Handler) submitFeedback(c *gin.Context) {
	if h.feedback == nil {
		c.JSON(http.StatusServiceUnavailable, gin.H{"error": "feedback is unavailable"})
		return
	}

	var req feedbackSubmissionRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid JSON body"})
		return
	}

	req.Category = strings.TrimSpace(req.Category)
	req.Sentiment = strings.TrimSpace(req.Sentiment)
	req.Message = strings.TrimSpace(req.Message)
	req.SourceSurface = strings.TrimSpace(req.SourceSurface)
	req.SourceMoment = strings.TrimSpace(req.SourceMoment)
	req.EventSlug = strings.TrimSpace(req.EventSlug)
	req.Locale = strings.TrimSpace(req.Locale)
	req.Theme = strings.TrimSpace(req.Theme)
	req.ViewportClass = strings.TrimSpace(req.ViewportClass)
	req.EventState = strings.TrimSpace(req.EventState)
	req.TurnstileToken = strings.TrimSpace(req.TurnstileToken)

	if ok := h.requireTurnstile(c, req.TurnstileToken, h.turnstileConfig.requireOnFeedback, "feedback"); !ok {
		return
	}

	if req.Category == "" && req.Message == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "category or message is required"})
		return
	}
	if req.Category != "" && !feedbackEnumAllowed(req.Category, feedbackCategories) {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid category"})
		return
	}
	if req.Sentiment != "" && !feedbackEnumAllowed(req.Sentiment, feedbackSentiments) {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid sentiment"})
		return
	}
	if !feedbackEnumAllowed(req.SourceSurface, feedbackSurfaces) {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid source_surface"})
		return
	}
	if !feedbackEnumAllowed(req.SourceMoment, feedbackMoments) {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid source_moment"})
		return
	}
	if !feedbackEnumAllowed(req.ViewportClass, feedbackViewportClasses) {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid viewport_class"})
		return
	}
	if req.EventState != "" && !feedbackEnumAllowed(req.EventState, feedbackEventStates) {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid event_state"})
		return
	}
	if runeLen(req.Message) > feedbackMaxMessageRunes {
		c.JSON(http.StatusBadRequest, gin.H{"error": "message too large"})
		return
	}
	if req.EventSlug != "" && runeLen(req.EventSlug) > feedbackMaxSlugRunes {
		c.JSON(http.StatusBadRequest, gin.H{"error": "event_slug too large"})
		return
	}
	if runeLen(req.Locale) > feedbackMaxLocaleRunes {
		c.JSON(http.StatusBadRequest, gin.H{"error": "locale too large"})
		return
	}
	if runeLen(req.Theme) > feedbackMaxThemeRunes {
		c.JSON(http.StatusBadRequest, gin.H{"error": "theme too large"})
		return
	}

	entry := repository.FeedbackEntry{
		SubmittedAt:     time.Now().UTC().Format(time.RFC3339Nano),
		Category:        req.Category,
		Sentiment:       req.Sentiment,
		Message:         req.Message,
		SourceSurface:   req.SourceSurface,
		SourceMoment:    req.SourceMoment,
		EventSlug:       req.EventSlug,
		IsOrganizerView: req.IsOrganizerView,
		Locale:          req.Locale,
		Theme:           req.Theme,
		ViewportClass:   req.ViewportClass,
		EventState:      req.EventState,
		UserAgent:       clampRunes(strings.TrimSpace(c.Request.UserAgent()), feedbackMaxUserAgentRunes),
		ClientIP:        clampRunes(strings.TrimSpace(c.ClientIP()), feedbackMaxClientIPRunes),
		RequestID:       clampRunes(strings.TrimSpace(firstNonEmpty(c.GetHeader("X-Request-Id"), c.GetHeader("X-Request-ID"))), feedbackMaxRequestIDRunes),
	}

	if err := h.feedback.Append(c.Request.Context(), entry); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "internal error"})
		return
	}

	c.JSON(http.StatusCreated, gin.H{"status": "recorded"})
}

func feedbackEnumAllowed(value string, allowed map[string]struct{}) bool {
	_, ok := allowed[value]
	return ok
}

func runeLen(value string) int {
	return len([]rune(value))
}

func clampRunes(value string, max int) string {
	if max <= 0 || value == "" {
		return value
	}
	runes := []rune(value)
	if len(runes) <= max {
		return value
	}
	return string(runes[:max])
}

func firstNonEmpty(values ...string) string {
	for _, value := range values {
		if trimmed := strings.TrimSpace(value); trimmed != "" {
			return trimmed
		}
	}
	return ""
}
