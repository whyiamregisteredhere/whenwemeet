package handlers

import (
	"context"
	"net/http"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"commontime-go/internal/service"
	"commontime-go/internal/utils"

	"github.com/gin-gonic/gin"
)

type groupStore struct {
	mu     sync.Mutex
	bySlug map[string]groupRecord
}

type groupRecord struct {
	Slug                string
	Name                string
	Description         string
	DefaultEventType    string
	EventTimezone       string
	SlotDurationMinutes int
	AllowIfNeeded       bool
	ProposedSlots       []service.ProposedSlotInput
	CreatedAt           time.Time
	EventSlugs          []string
}

type createGroupRequest struct {
	Name                string                      `json:"name"`
	Description         string                      `json:"description"`
	DefaultEventType    string                      `json:"default_event_type"`
	EventTimezone       string                      `json:"event_timezone"`
	SlotDurationMinutes int                         `json:"slot_duration_minutes"`
	AllowIfNeeded       bool                        `json:"allow_if_needed"`
	ProposedSlots       []service.ProposedSlotInput `json:"proposed_slots"`
	TurnstileToken      string                      `json:"turnstile_token"`
}

type createGroupEventRequest struct {
	Title               string                      `json:"title"`
	EventType           string                      `json:"event_type"`
	EventTimezone       string                      `json:"event_timezone"`
	SlotDurationMinutes int                         `json:"slot_duration_minutes"`
	AllowIfNeeded       *bool                       `json:"allow_if_needed"`
	ProposedSlots       []service.ProposedSlotInput `json:"proposed_slots"`
	TurnstileToken      string                      `json:"turnstile_token"`
}

type groupHistoryEvent struct {
	Slug             string    `json:"slug"`
	Title            string    `json:"title"`
	EventType        string    `json:"event_type"`
	IsLocked         bool      `json:"is_locked"`
	ParticipantCount int       `json:"participant_count"`
	CreatedAt        time.Time `json:"created_at"`
	LastAccessedAt   time.Time `json:"last_accessed_at"`
}

func newGroupStore() *groupStore {
	return &groupStore{
		bySlug: map[string]groupRecord{},
	}
}

var groupSlugInvalidPattern = regexp.MustCompile(`[^a-z0-9-]+`)

func (s *groupStore) slugFromName(name string) string {
	cleaned := strings.TrimSpace(strings.ToLower(name))
	if cleaned == "" {
		cleaned = "group"
	}
	cleaned = strings.ReplaceAll(cleaned, "_", "-")
	cleaned = strings.ReplaceAll(cleaned, " ", "-")
	cleaned = groupSlugInvalidPattern.ReplaceAllString(cleaned, "-")
	cleaned = strings.Trim(cleaned, "-")
	if cleaned == "" {
		cleaned = "group"
	}
	return cleaned
}

func copyProposedSlots(in []service.ProposedSlotInput) []service.ProposedSlotInput {
	if len(in) == 0 {
		return nil
	}
	out := make([]service.ProposedSlotInput, len(in))
	copy(out, in)
	return out
}

func (s *groupStore) create(req createGroupRequest) groupRecord {
	s.mu.Lock()
	defer s.mu.Unlock()

	base := s.slugFromName(req.Name)
	slug := base
	for idx := 2; ; idx++ {
		if _, exists := s.bySlug[slug]; !exists {
			break
		}
		slug = base + "-" + strconv.Itoa(idx)
	}

	now := time.Now().UTC()
	rec := groupRecord{
		Slug:                slug,
		Name:                strings.TrimSpace(req.Name),
		Description:         strings.TrimSpace(req.Description),
		DefaultEventType:    normalizeGroupEventType(req.DefaultEventType),
		EventTimezone:       normalizeGroupTimezone(req.EventTimezone),
		SlotDurationMinutes: normalizeGroupDuration(req.SlotDurationMinutes),
		AllowIfNeeded:       req.AllowIfNeeded,
		ProposedSlots:       copyProposedSlots(req.ProposedSlots),
		CreatedAt:           now,
		EventSlugs:          []string{},
	}
	if len(rec.ProposedSlots) == 0 {
		rec.ProposedSlots = defaultGroupSlots(rec.DefaultEventType)
	}

	s.bySlug[slug] = rec
	return rec
}

func (s *groupStore) get(slug string) (groupRecord, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	rec, ok := s.bySlug[slug]
	if !ok {
		return groupRecord{}, false
	}
	rec.ProposedSlots = copyProposedSlots(rec.ProposedSlots)
	rec.EventSlugs = append([]string(nil), rec.EventSlugs...)
	return rec, true
}

func (s *groupStore) appendEvent(slug string, eventSlug string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	rec, ok := s.bySlug[slug]
	if !ok {
		return
	}
	rec.EventSlugs = append(rec.EventSlugs, eventSlug)
	s.bySlug[slug] = rec
}

func normalizeGroupEventType(raw string) string {
	trimmed := strings.TrimSpace(strings.ToLower(raw))
	if trimmed == "one_time" {
		return "one_time"
	}
	return "recurring"
}

func normalizeGroupTimezone(raw string) string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return "UTC"
	}
	if _, err := utils.ParseTimezone(trimmed); err != nil {
		return "UTC"
	}
	return trimmed
}

func normalizeGroupDuration(raw int) int {
	if raw <= 0 {
		return 30
	}
	return raw
}

func defaultGroupSlots(eventType string) []service.ProposedSlotInput {
	if eventType == "one_time" {
		now := time.Now()
		// Find the next Tuesday and Wednesday from today
		nextTue := now
		for nextTue.Weekday() != time.Tuesday {
			nextTue = nextTue.AddDate(0, 0, 1)
		}
		nextWed := nextTue.AddDate(0, 0, 1)
		return []service.ProposedSlotInput{
			{Date: nextTue.Format("2006-01-02"), Time: "18:00"},
			{Date: nextWed.Format("2006-01-02"), Time: "18:00"},
		}
	}
	return []service.ProposedSlotInput{
		{Weekday: intPtr(2), Time: "18:00"},
		{Weekday: intPtr(4), Time: "18:00"},
	}
}

func groupResponse(rec groupRecord) gin.H {
	lastEventSlug := ""
	if len(rec.EventSlugs) > 0 {
		lastEventSlug = rec.EventSlugs[len(rec.EventSlugs)-1]
	}
	return gin.H{
		"slug":                  rec.Slug,
		"name":                  rec.Name,
		"description":           rec.Description,
		"default_event_type":    rec.DefaultEventType,
		"event_timezone":        rec.EventTimezone,
		"slot_duration_minutes": rec.SlotDurationMinutes,
		"allow_if_needed":       rec.AllowIfNeeded,
		"proposed_slots":        rec.ProposedSlots,
		"event_count":           len(rec.EventSlugs),
		"last_event_slug":       lastEventSlug,
		"created_at":            rec.CreatedAt,
	}
}

func (h *Handler) createGroup(c *gin.Context) {
	var req createGroupRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid JSON body"})
		return
	}
	if ok := h.requireTurnstile(c, req.TurnstileToken, h.turnstileConfig.requireOnCreate, "create_group"); !ok {
		return
	}
	if strings.TrimSpace(req.Name) == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "name is required"})
		return
	}

	rec := h.groups.create(req)
	c.JSON(http.StatusCreated, gin.H{
		"group": groupResponse(rec),
	})
}

func (h *Handler) getGroup(c *gin.Context) {
	groupSlug := c.Param("group_slug")
	rec, ok := h.groups.get(groupSlug)
	if !ok {
		c.JSON(http.StatusNotFound, gin.H{"error": "not found"})
		return
	}
	history, _ := h.loadGroupHistory(c.Request.Context(), rec, "")
	if len(history) > 5 {
		history = history[:5]
	}
	c.JSON(http.StatusOK, gin.H{
		"group":         groupResponse(rec),
		"recent_events": history,
	})
}

func (h *Handler) createGroupEvent(c *gin.Context) {
	groupSlug := c.Param("group_slug")
	rec, ok := h.groups.get(groupSlug)
	if !ok {
		c.JSON(http.StatusNotFound, gin.H{"error": "not found"})
		return
	}

	var req createGroupEventRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid JSON body"})
		return
	}
	if ok := h.requireTurnstile(c, req.TurnstileToken, h.turnstileConfig.requireOnCreate, "create_group_event"); !ok {
		return
	}

	eventType := normalizeGroupEventType(req.EventType)
	if strings.TrimSpace(req.EventType) == "" {
		eventType = rec.DefaultEventType
	}
	eventTimezone := normalizeGroupTimezone(req.EventTimezone)
	if strings.TrimSpace(req.EventTimezone) == "" {
		eventTimezone = rec.EventTimezone
	}
	slotDuration := normalizeGroupDuration(req.SlotDurationMinutes)
	if req.SlotDurationMinutes == 0 {
		slotDuration = rec.SlotDurationMinutes
	}
	allowIfNeeded := rec.AllowIfNeeded
	if req.AllowIfNeeded != nil {
		allowIfNeeded = *req.AllowIfNeeded
	}
	proposedSlots := copyProposedSlots(req.ProposedSlots)
	if len(proposedSlots) == 0 {
		if eventType == rec.DefaultEventType {
			proposedSlots = copyProposedSlots(rec.ProposedSlots)
		} else {
			proposedSlots = defaultGroupSlots(eventType)
		}
		if len(proposedSlots) == 0 {
			proposedSlots = defaultGroupSlots(eventType)
		}
	}
	title := strings.TrimSpace(req.Title)
	if title == "" {
		title = rec.Name + " scheduling"
	}

	createOut, err := h.svc.CreateEvent(c.Request.Context(), service.CreateEventInput{
		Title:               title,
		EventType:           eventType,
		EventTimezone:       eventTimezone,
		SlotDurationMinutes: slotDuration,
		AllowIfNeeded:       allowIfNeeded,
		ProposedSlots:       proposedSlots,
	})
	if err != nil {
		h.handleErr(c, err)
		return
	}
	h.groups.appendEvent(groupSlug, createOut.Slug)

	shareURL := strings.TrimSuffix(baseURL(c), "/") + "/s/" + createOut.Slug
	writeOrganizerAuthCookie(c, createOut.Slug, createOut.OrganizerToken)
	c.JSON(http.StatusCreated, gin.H{
		"group_slug":      groupSlug,
		"slug":            createOut.Slug,
		"organizer_token": createOut.OrganizerToken,
		"share_url":       shareURL,
		"event":           createOut.Event,
	})
}

func (h *Handler) getGroupHistory(c *gin.Context) {
	groupSlug := c.Param("group_slug")
	rec, ok := h.groups.get(groupSlug)
	if !ok {
		c.JSON(http.StatusNotFound, gin.H{"error": "not found"})
		return
	}
	filterEventType := strings.TrimSpace(strings.ToLower(c.Query("event_type")))
	if filterEventType != "" && filterEventType != "one_time" && filterEventType != "recurring" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "event_type must be one_time or recurring"})
		return
	}

	history, err := h.loadGroupHistory(c.Request.Context(), rec, filterEventType)
	if err != nil {
		h.handleErr(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"group":  groupResponse(rec),
		"events": history,
	})
}

func (h *Handler) loadGroupHistory(ctx context.Context, rec groupRecord, filterEventType string) ([]groupHistoryEvent, error) {
	events := make([]groupHistoryEvent, 0, len(rec.EventSlugs))
	for idx := len(rec.EventSlugs) - 1; idx >= 0; idx-- {
		eventSlug := rec.EventSlugs[idx]
		view, err := h.svc.GetEvent(ctx, eventSlug, "", "", "", "expanded")
		if err != nil {
			continue
		}
		if filterEventType != "" && view.Event.EventType != filterEventType {
			continue
		}
		events = append(events, groupHistoryEvent{
			Slug:             view.Event.Slug,
			Title:            view.Event.Title,
			EventType:        view.Event.EventType,
			IsLocked:         view.Event.IsLocked,
			ParticipantCount: len(view.Participants),
			CreatedAt:        view.Event.CreatedAt,
			LastAccessedAt:   view.Event.LastAccessedAt,
		})
	}
	sort.SliceStable(events, func(i int, j int) bool {
		return events[i].CreatedAt.After(events[j].CreatedAt)
	})
	return events, nil
}
