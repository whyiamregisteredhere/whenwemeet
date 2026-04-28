package handlers

import (
	"fmt"
	"net/http"
	"sort"
	"strconv"
	"strings"

	"commontime-go/internal/models"

	"github.com/gin-gonic/gin"
)

const (
	defaultTopSlotsMinVotes = 5
	defaultTopSlotsLimit    = 3
	maxTopSlotsLimit        = 10
)

type topSlotSummary struct {
	SlotStartUTC    string `json:"slot_start_utc"`
	SlotEndUTC      string `json:"slot_end_utc"`
	DayLabel        string `json:"day_label"`
	TimeLabel       string `json:"time_label"`
	AvailableCount  int    `json:"available_count"`
	IfNeededCount   int    `json:"if_needed_count"`
	CannotMakeCount int    `json:"cannot_make_count"`
	FitPercent      int    `json:"fit_percent"`
	RiskPercent     int    `json:"risk_percent"`
	Score           int    `json:"score"`
	Confidence      string `json:"confidence"`
}

type finalAnswerSlotSummary struct {
	SlotStartUTC    string `json:"slot_start_utc"`
	SlotEndUTC      string `json:"slot_end_utc"`
	DayLabel        string `json:"day_label"`
	TimeLabel       string `json:"time_label"`
	AvailableCount  int    `json:"available_count"`
	IfNeededCount   int    `json:"if_needed_count"`
	CannotMakeCount int    `json:"cannot_make_count"`
	TotalVotes      int    `json:"total_votes"`
}

type shareMessageRequest struct {
	Locale  string `json:"locale"`
	Variant string `json:"variant"`
}

func (h *Handler) getEventView(c *gin.Context) {
	slug := c.Param("slug")
	participantID := strings.TrimSpace(c.GetHeader("X-Participant-Id"))
	editToken := strings.TrimSpace(c.GetHeader("X-Edit-Token"))
	organizerToken := organizerTokenFromRequest(c, slug, "")
	participantID, editToken = participantAuthFromRequest(c, slug, participantID, editToken)
	viewMode := strings.ToLower(strings.TrimSpace(c.DefaultQuery("v", "compact")))

	switch viewMode {
	case "", "compact":
		organizerToken = ""
		out, err := h.svc.GetEvent(c.Request.Context(), slug, participantID, editToken, organizerToken, "compact")
		if err != nil {
			h.handleErr(c, err)
			return
		}
		jsonWithETag(c, http.StatusOK, out)
		return
	case "organizer":
		if organizerToken == "" {
			c.JSON(http.StatusUnauthorized, gin.H{"error": "organizer token is required"})
			return
		}
		out, err := h.svc.GetEvent(c.Request.Context(), slug, participantID, editToken, organizerToken, "expanded")
		if err != nil {
			h.handleErr(c, err)
			return
		}
		if !out.IsOrganizerView {
			c.JSON(http.StatusUnauthorized, gin.H{"error": "unauthorized"})
			return
		}
		jsonWithETag(c, http.StatusOK, out)
		return
	default:
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid v query parameter (use compact or organizer)"})
		return
	}
}

func (h *Handler) getTopSlots(c *gin.Context) {
	slug := c.Param("slug")
	minVotes := parsePositiveIntWithDefault(c.Query("min_votes"), defaultTopSlotsMinVotes)
	limit := parsePositiveIntWithDefault(c.Query("limit"), defaultTopSlotsLimit)
	if limit > maxTopSlotsLimit {
		limit = maxTopSlotsLimit
	}

	view, err := h.svc.GetEvent(c.Request.Context(), slug, "", "", "", "compact")
	if err != nil {
		h.handleErr(c, err)
		return
	}

	participantCount := view.ParticipantCount
	if participantCount < 0 {
		participantCount = 0
	}
	ready := participantCount >= minVotes

	if !ready {
		c.JSON(http.StatusOK, gin.H{
			"event_slug":        view.Event.Slug,
			"participant_count": participantCount,
			"min_votes":         minVotes,
			"ready":             false,
			"responses_needed":  minVotes - participantCount,
			"limit":             limit,
			"top_slots":         []topSlotSummary{},
		})
		return
	}

	countMap := make(map[string]models.HeatmapSlot, len(view.Heatmap))
	for _, slot := range view.Heatmap {
		countMap[slot.SlotStartUTC] = slot
	}

	slots := append([]models.EventSlot(nil), view.EventSlots...)
	sort.Slice(slots, func(i, j int) bool {
		if slots[i].DaySort == slots[j].DaySort {
			return slots[i].TimeSort < slots[j].TimeSort
		}
		return slots[i].DaySort < slots[j].DaySort
	})

	summaries := make([]topSlotSummary, 0, len(slots))
	for _, slot := range slots {
		counts, ok := countMap[slot.SlotStartUTC]
		if !ok {
			continue
		}
		available := counts.AvailableCount
		ifNeeded := counts.IfNeededCount
		cannotMake := counts.CannotMakeCount
		willing := available + ifNeeded
		if willing <= 0 && cannotMake <= 0 {
			continue
		}
		fitPercent := 0
		riskPercent := 0
		if participantCount > 0 {
			fitPercent = int(float64(available+ifNeeded/2) / float64(participantCount) * 100)
			riskPercent = int(float64(cannotMake) / float64(participantCount) * 100)
		}
		summaries = append(summaries, topSlotSummary{
			SlotStartUTC:    slot.SlotStartUTC,
			SlotEndUTC:      slot.SlotEndUTC,
			DayLabel:        slot.DayLabel,
			TimeLabel:       slot.TimeLabel,
			AvailableCount:  available,
			IfNeededCount:   ifNeeded,
			CannotMakeCount: cannotMake,
			FitPercent:      fitPercent,
			RiskPercent:     riskPercent,
			Score:           (available * 2) + ifNeeded - cannotMake,
			Confidence:      topSlotConfidence(available, ifNeeded, participantCount),
		})
	}

	sort.Slice(summaries, func(i, j int) bool {
		if summaries[i].AvailableCount != summaries[j].AvailableCount {
			return summaries[i].AvailableCount > summaries[j].AvailableCount
		}
		if summaries[i].IfNeededCount != summaries[j].IfNeededCount {
			return summaries[i].IfNeededCount > summaries[j].IfNeededCount
		}
		if summaries[i].CannotMakeCount != summaries[j].CannotMakeCount {
			return summaries[i].CannotMakeCount < summaries[j].CannotMakeCount
		}
		return summaries[i].SlotStartUTC < summaries[j].SlotStartUTC
	})
	if len(summaries) > limit {
		summaries = summaries[:limit]
	}

	c.JSON(http.StatusOK, gin.H{
		"event_slug":        view.Event.Slug,
		"participant_count": participantCount,
		"min_votes":         minVotes,
		"ready":             true,
		"responses_needed":  0,
		"limit":             limit,
		"top_slots":         summaries,
	})
}

func (h *Handler) getFinalAnswerCard(c *gin.Context) {
	slug := c.Param("slug")
	view, err := h.svc.GetEvent(c.Request.Context(), slug, "", "", "", "compact")
	if err != nil {
		h.handleErr(c, err)
		return
	}

	participantCount := view.ParticipantCount
	if participantCount < 0 {
		participantCount = 0
	}
	if participantCount == 0 {
		participantCount = len(view.Participants)
	}

	lockedStarts := make([]string, 0, len(view.Event.LockedSlotStartUTCList))
	if len(view.Event.LockedSlotStartUTCList) > 0 {
		lockedStarts = append(lockedStarts, view.Event.LockedSlotStartUTCList...)
	} else if view.Event.LockedSlotStartUTC != nil && strings.TrimSpace(*view.Event.LockedSlotStartUTC) != "" {
		lockedStarts = append(lockedStarts, strings.TrimSpace(*view.Event.LockedSlotStartUTC))
	}

	slotByStart := make(map[string]models.EventSlot, len(view.EventSlots))
	for _, slot := range view.EventSlots {
		slotByStart[slot.SlotStartUTC] = slot
	}
	heatmapByStart := make(map[string]models.HeatmapSlot, len(view.Heatmap))
	for _, slot := range view.Heatmap {
		heatmapByStart[slot.SlotStartUTC] = slot
	}

	finalSlots := make([]finalAnswerSlotSummary, 0, len(lockedStarts))
	for _, slotStart := range lockedStarts {
		slot := slotByStart[slotStart]
		heatmap := heatmapByStart[slotStart]
		totalVotes := heatmap.AvailableCount + heatmap.IfNeededCount + heatmap.CannotMakeCount
		finalSlots = append(finalSlots, finalAnswerSlotSummary{
			SlotStartUTC:    slotStart,
			SlotEndUTC:      slot.SlotEndUTC,
			DayLabel:        slot.DayLabel,
			TimeLabel:       slot.TimeLabel,
			AvailableCount:  heatmap.AvailableCount,
			IfNeededCount:   heatmap.IfNeededCount,
			CannotMakeCount: heatmap.CannotMakeCount,
			TotalVotes:      totalVotes,
		})
	}
	sort.Slice(finalSlots, func(i, j int) bool {
		return finalSlots[i].SlotStartUTC < finalSlots[j].SlotStartUTC
	})

	c.JSON(http.StatusOK, gin.H{
		"event_slug":          view.Event.Slug,
		"event_title":         view.Event.Title,
		"event_timezone":      view.Event.EventTimezone,
		"participant_count":   participantCount,
		"is_locked":           view.Event.IsLocked,
		"has_final_slot":      len(finalSlots) > 0,
		"locked_without_slot": view.Event.IsLocked && len(finalSlots) == 0,
		"share_url":           strings.TrimSuffix(baseURL(c), "/") + "/s/" + view.Event.Slug,
		"final_slots":         finalSlots,
	})
}

func (h *Handler) buildShareMessage(c *gin.Context) {
	slug := c.Param("slug")
	var req shareMessageRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid JSON body"})
		return
	}

	variant := strings.ToLower(strings.TrimSpace(req.Variant))
	if variant == "" {
		variant = "invite"
	}
	switch variant {
	case "invite", "reminder", "final_answer":
	default:
		c.JSON(http.StatusBadRequest, gin.H{"error": "variant must be invite, reminder, or final_answer"})
		return
	}

	view, err := h.svc.GetEvent(c.Request.Context(), slug, "", "", "", "compact")
	if err != nil {
		h.handleErr(c, err)
		return
	}

	participantCount := view.ParticipantCount
	if participantCount < 0 {
		participantCount = 0
	}
	if participantCount == 0 {
		participantCount = len(view.Participants)
	}

	shareURL := strings.TrimSuffix(baseURL(c), "/") + "/s/" + view.Event.Slug
	title := strings.TrimSpace(view.Event.Title)
	if title == "" {
		title = "Untitled event"
	}

	text := ""
	switch variant {
	case "invite":
		text = fmt.Sprintf("Help us pick a time for \"%s\".\nVote here: %s\nNo account needed.", title, shareURL)
	case "reminder":
		text = fmt.Sprintf("Quick reminder: please vote for \"%s\".\nVote here: %s", title, shareURL)
	case "final_answer":
		if !view.Event.IsLocked {
			text = fmt.Sprintf("Votes are still open for \"%s\".\nView and vote: %s", title, shareURL)
		} else {
			text = fmt.Sprintf("Final answer for \"%s\" is ready.\nView it here: %s", title, shareURL)
		}
	}

	c.JSON(http.StatusOK, gin.H{
		"event_slug":        view.Event.Slug,
		"event_title":       title,
		"variant":           variant,
		"locale":            normalizeShareLocale(req.Locale),
		"share_url":         shareURL,
		"participant_count": participantCount,
		"is_locked":         view.Event.IsLocked,
		"text":              text,
	})
}

func parsePositiveIntWithDefault(raw string, fallback int) int {
	value := strings.TrimSpace(raw)
	if value == "" {
		return fallback
	}
	parsed, err := strconv.Atoi(value)
	if err != nil || parsed <= 0 {
		return fallback
	}
	return parsed
}

func topSlotConfidence(available int, ifNeeded int, participantCount int) string {
	if participantCount <= 0 {
		return "low"
	}
	if available >= participantCount {
		return "high"
	}
	if available+ifNeeded >= participantCount {
		return "medium"
	}
	if available*100/participantCount >= 60 {
		return "medium"
	}
	return "low"
}

func normalizeShareLocale(raw string) string {
	normalized := strings.ToLower(strings.TrimSpace(raw))
	switch {
	case normalized == "", normalized == "en", strings.HasPrefix(normalized, "en-"):
		return "en"
	case normalized == "uk", strings.HasPrefix(normalized, "uk-"):
		return "uk"
	case normalized == "zh-hans", normalized == "zh", normalized == "zh-cn", strings.HasPrefix(normalized, "zh-"):
		return "zh-Hans"
	case normalized == "es", strings.HasPrefix(normalized, "es-"):
		return "es"
	case normalized == "fr", strings.HasPrefix(normalized, "fr-"):
		return "fr"
	case normalized == "de", strings.HasPrefix(normalized, "de-"):
		return "de"
	case normalized == "hi", strings.HasPrefix(normalized, "hi-"):
		return "hi"
	case normalized == "pl", strings.HasPrefix(normalized, "pl-"):
		return "pl"
	case normalized == "pt", normalized == "pt-br", strings.HasPrefix(normalized, "pt-"):
		return "pt-BR"
	default:
		return "en"
	}
}
