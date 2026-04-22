package handlers

import (
	"context"
	"net/http"
	"strings"
	"sync"
	"time"

	"commontime-go/internal/repository"
	"commontime-go/internal/service"

	"github.com/gin-gonic/gin"
)

type reminderStore struct {
	mu     sync.Mutex
	bySlug map[string]reminderState
}

type reminderState struct {
	DeadlineUTC string
	Cadence     string
	Enabled     bool
	LastSentAt  *time.Time
	SentCount   int
}

func newReminderStore() *reminderStore {
	return &reminderStore{
		bySlug: map[string]reminderState{},
	}
}

func (s *reminderStore) get(slug string) (reminderState, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	state, ok := s.bySlug[slug]
	return state, ok
}

func (s *reminderStore) upsert(slug string, state reminderState) reminderState {
	s.mu.Lock()
	defer s.mu.Unlock()
	existing, ok := s.bySlug[slug]
	if ok {
		state.LastSentAt = existing.LastSentAt
		state.SentCount = existing.SentCount
	}
	s.bySlug[slug] = state
	return state
}

func (s *reminderStore) markSent(slug string, sentAt time.Time) (reminderState, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	state, ok := s.bySlug[slug]
	if !ok {
		return reminderState{}, false
	}
	state.SentCount++
	state.LastSentAt = &sentAt
	s.bySlug[slug] = state
	return state, true
}

type updateRemindersRequest struct {
	OrganizerToken string `json:"organizer_token"`
	DeadlineUTC    string `json:"deadline_utc"`
	Cadence        string `json:"cadence"`
	Enabled        *bool  `json:"enabled"`
}

type sendRemindersRequest struct {
	OrganizerToken string `json:"organizer_token"`
}

func (h *Handler) updateReminders(c *gin.Context) {
	slug := c.Param("slug")
	var req updateRemindersRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid JSON body"})
		return
	}
	req.OrganizerToken = organizerTokenFromRequest(c, slug, req.OrganizerToken)
	view, err := h.loadOrganizerEventView(c.Request.Context(), slug, req.OrganizerToken)
	if err != nil {
		h.handleErr(c, err)
		return
	}

	deadlineRaw := strings.TrimSpace(req.DeadlineUTC)
	if deadlineRaw == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "deadline_utc is required"})
		return
	}
	deadline, err := time.Parse(time.RFC3339, deadlineRaw)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid deadline_utc"})
		return
	}
	if deadline.Before(time.Now().UTC()) {
		c.JSON(http.StatusBadRequest, gin.H{"error": "deadline_utc must not be in the past"})
		return
	}
	cadence := strings.TrimSpace(req.Cadence)
	if cadence == "" {
		cadence = "daily"
	}
	switch cadence {
	case "daily", "weekly", "once":
	default:
		c.JSON(http.StatusBadRequest, gin.H{"error": "cadence must be daily, weekly, or once"})
		return
	}
	enabled := true
	if req.Enabled != nil {
		enabled = *req.Enabled
	}

	state := h.reminders.upsert(slug, reminderState{
		DeadlineUTC: deadline.UTC().Format(time.RFC3339),
		Cadence:     cadence,
		Enabled:     enabled,
	})
	c.JSON(http.StatusOK, reminderStatusResponse(slug, state, view))
}

func (h *Handler) getReminderStatus(c *gin.Context) {
	slug := c.Param("slug")
	organizerToken := organizerTokenFromRequest(c, slug, "")
	view, err := h.loadOrganizerEventView(c.Request.Context(), slug, organizerToken)
	if err != nil {
		h.handleErr(c, err)
		return
	}
	state, ok := h.reminders.get(slug)
	if !ok {
		c.JSON(http.StatusOK, gin.H{
			"slug":                      slug,
			"configured":                false,
			"enabled":                   false,
			"status":                    "none",
			"non_respondent_count":      countNonRespondents(view),
			"sent_count":                0,
			"last_sent_at":              nil,
			"deadline_utc":              "",
			"cadence":                   "",
			"in_app_reminder_supported": true,
		})
		return
	}
	c.JSON(http.StatusOK, reminderStatusResponse(slug, state, view))
}

func (h *Handler) sendReminders(c *gin.Context) {
	slug := c.Param("slug")
	var req sendRemindersRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid JSON body"})
		return
	}
	req.OrganizerToken = organizerTokenFromRequest(c, slug, req.OrganizerToken)
	view, err := h.loadOrganizerEventView(c.Request.Context(), slug, req.OrganizerToken)
	if err != nil {
		h.handleErr(c, err)
		return
	}
	state, ok := h.reminders.get(slug)
	if !ok || !state.Enabled {
		c.JSON(http.StatusBadRequest, gin.H{"error": "reminders are not configured"})
		return
	}
	nonRespondents := countNonRespondents(view)
	updated, _ := h.reminders.markSent(slug, time.Now().UTC())
	c.JSON(http.StatusOK, gin.H{
		"status":                    "sent",
		"sent_count":                updated.SentCount,
		"non_respondents_notified":  nonRespondents,
		"in_app_reminder_supported": true,
	})
}

func (h *Handler) loadOrganizerEventView(ctx context.Context, slug string, organizerToken string) (service.EventView, error) {
	token := strings.TrimSpace(organizerToken)
	if token == "" {
		return service.EventView{}, repository.ErrUnauthorized
	}
	view, err := h.svc.GetEvent(ctx, slug, "", "", token, "expanded")
	if err != nil {
		return service.EventView{}, err
	}
	if !view.IsOrganizerView {
		return service.EventView{}, repository.ErrUnauthorized
	}
	return view, nil
}

func countNonRespondents(view service.EventView) int {
	responded := map[string]bool{}
	for _, voters := range view.SlotVotes {
		for _, voter := range voters {
			responded[voter.ParticipantID] = true
		}
	}
	count := 0
	for _, participant := range view.Participants {
		if !responded[participant.ID] {
			count++
		}
	}
	return count
}

func reminderUrgency(deadlineUTC string, now time.Time) string {
	deadline, err := time.Parse(time.RFC3339, strings.TrimSpace(deadlineUTC))
	if err != nil {
		return "none"
	}
	if now.After(deadline) {
		return "overdue"
	}
	if deadline.Sub(now) <= 24*time.Hour {
		return "due_soon"
	}
	return "scheduled"
}

func reminderStatusResponse(slug string, state reminderState, view service.EventView) gin.H {
	return gin.H{
		"slug":                      slug,
		"configured":                true,
		"enabled":                   state.Enabled,
		"status":                    reminderUrgency(state.DeadlineUTC, time.Now().UTC()),
		"non_respondent_count":      countNonRespondents(view),
		"sent_count":                state.SentCount,
		"last_sent_at":              state.LastSentAt,
		"deadline_utc":              state.DeadlineUTC,
		"cadence":                   state.Cadence,
		"in_app_reminder_supported": true,
	}
}
