package handlers

import (
	"fmt"
	"net/http"
	"sort"
	"strings"
	"time"

	"commontime-go/internal/models"
	"commontime-go/internal/service"

	"github.com/gin-gonic/gin"
)

type botInternalCreateRequest struct {
	RequestID string                `json:"request_id"`
	Platform  string                `json:"platform"`
	Draft     service.CreateEventInput `json:"draft"`
}

type botInternalClaimRequest struct {
	RequestID string `json:"request_id"`
	Platform  string `json:"platform"`
	ClaimToken string `json:"claim_token"`
}

type botInternalChatContextRequest struct {
	RequestID string `json:"request_id"`
	Platform  string `json:"platform"`
	ChatID    string `json:"chat_id"`
	ThreadID  string `json:"thread_id"`
}

type botInternalTopSlot struct {
	SlotStartUTC    string `json:"slot_start_utc"`
	SlotEndUTC      string `json:"slot_end_utc"`
	Label           string `json:"label"`
	AvailableCount  int    `json:"available_count"`
	IfNeededCount   int    `json:"if_needed_count"`
	CannotMakeCount int    `json:"cannot_make_count"`
}

func (h *Handler) registerBotInternal(r *gin.Engine) {
	if h.botInternalToken == "" {
		return
	}
	bot := r.Group("/internal/bot/v1")
	bot.Use(h.requireBotInternalAuth)
	{
		bot.POST("/events/create", h.botInternalCreateEvent)
		bot.GET("/events/:slug/status", h.botInternalStatus)
		bot.GET("/events/:slug/top-slots", h.botInternalTopSlots)
		bot.POST("/events/:slug/claim-organizer-link", h.botInternalClaimOrganizerLink)
		bot.POST("/events/:slug/register-chat-context", h.botInternalRegisterChatContext)
	}
}

func (h *Handler) requireBotInternalAuth(c *gin.Context) {
	got := strings.TrimSpace(c.GetHeader("Authorization"))
	expected := "Bearer " + h.botInternalToken
	if got == "" || subtleCompareTrimmed(got, expected) != 1 {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "unauthorized", "code": "internal_auth_failed"})
		c.Abort()
		return
	}
	c.Next()
}

func subtleCompareTrimmed(a, b string) int {
	if len(a) != len(b) {
		return 0
	}
	var out byte
	for i := 0; i < len(a); i++ {
		out |= a[i] ^ b[i]
	}
	if out == 0 {
		return 1
	}
	return 0
}

func (h *Handler) botInternalCreateEvent(c *gin.Context) {
	var req botInternalCreateRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid JSON body", "code": "invalid_draft"})
		return
	}
	out, err := h.svc.CreateEvent(c.Request.Context(), req.Draft)
	if err != nil {
		h.handleBotInternalErr(c, err)
		return
	}
	participantURL := strings.TrimSuffix(baseURL(c), "/") + "/e/" + out.Slug
	organizerURL := participantURL + "?organizer_token=" + out.OrganizerToken
	c.JSON(http.StatusCreated, gin.H{
		"event": gin.H{
			"slug": out.Slug,
			"event_type": out.Event.EventType,
			"title": out.Event.Title,
			"event_timezone": out.Event.EventTimezone,
			"is_locked": out.Event.IsLocked,
			"expires_at": out.Event.ExpiresAt,
		},
		"links": gin.H{
			"participant_url": participantURL,
			"organizer_url": organizerURL,
		},
		"summary": gin.H{
			"date_summary": botInternalDateSummary(out.Event),
			"time_summary": botInternalTimeSummary(out.Event),
			"duration_summary": fmt.Sprintf("%d minutes", out.Event.SlotDurationMins),
		},
	})
}

func (h *Handler) botInternalStatus(c *gin.Context) {
	slug := c.Param("slug")
	view, err := h.svc.GetEvent(c.Request.Context(), slug, "", "", "", "compact")
	if err != nil {
		h.handleBotInternalErr(c, err)
		return
	}
	participantURL := strings.TrimSuffix(baseURL(c), "/") + "/e/" + view.Event.Slug
	c.JSON(http.StatusOK, gin.H{
		"event": gin.H{
			"slug": view.Event.Slug,
			"title": view.Event.Title,
			"event_timezone": view.Event.EventTimezone,
			"is_locked": view.Event.IsLocked,
		},
		"responses": gin.H{
			"participant_count": view.ParticipantCount,
		},
		"top_slots": botInternalTopSlotsFromView(view, 3),
		"links": gin.H{
			"participant_url": participantURL,
		},
		"locked": gin.H{
			"final_label": botInternalFinalLabel(view),
		},
	})
}

func (h *Handler) botInternalTopSlots(c *gin.Context) {
	slug := c.Param("slug")
	view, err := h.svc.GetEvent(c.Request.Context(), slug, "", "", "", "compact")
	if err != nil {
		h.handleBotInternalErr(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"event": gin.H{
			"slug": view.Event.Slug,
			"is_locked": view.Event.IsLocked,
		},
		"top_slots": botInternalTopSlotsFromView(view, 3),
	})
}

func (h *Handler) botInternalClaimOrganizerLink(c *gin.Context) {
	c.JSON(http.StatusNotImplemented, gin.H{"error": "not implemented", "code": "claim_flow_not_ready"})
}

func (h *Handler) botInternalRegisterChatContext(c *gin.Context) {
	var req botInternalChatContextRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid JSON body", "code": "invalid_chat_context"})
		return
	}
	c.JSON(http.StatusAccepted, gin.H{"status": "accepted", "slug": c.Param("slug")})
}

func (h *Handler) handleBotInternalErr(c *gin.Context, err error) {
	switch {
	case strings.Contains(err.Error(), "custom_slug"):
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error(), "code": "invalid_custom_slug"})
	case strings.Contains(err.Error(), "timezone"):
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error(), "code": "invalid_timezone"})
	case strings.Contains(err.Error(), "duration"):
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error(), "code": "invalid_duration"})
	default:
		h.handleErr(c, err)
	}
}

func botInternalTopSlotsFromView(view service.EventView, limit int) []botInternalTopSlot {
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
	out := make([]botInternalTopSlot, 0, len(slots))
	for _, slot := range slots {
		counts, ok := countMap[slot.SlotStartUTC]
		if !ok {
			continue
		}
		if counts.AvailableCount == 0 && counts.IfNeededCount == 0 && counts.CannotMakeCount == 0 {
			continue
		}
		out = append(out, botInternalTopSlot{
			SlotStartUTC: slot.SlotStartUTC,
			SlotEndUTC: slot.SlotEndUTC,
			Label: slot.DayLabel + " " + slot.TimeLabel,
			AvailableCount: counts.AvailableCount,
			IfNeededCount: counts.IfNeededCount,
			CannotMakeCount: counts.CannotMakeCount,
		})
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].AvailableCount != out[j].AvailableCount {
			return out[i].AvailableCount > out[j].AvailableCount
		}
		if out[i].IfNeededCount != out[j].IfNeededCount {
			return out[i].IfNeededCount > out[j].IfNeededCount
		}
		if out[i].CannotMakeCount != out[j].CannotMakeCount {
			return out[i].CannotMakeCount < out[j].CannotMakeCount
		}
		return out[i].SlotStartUTC < out[j].SlotStartUTC
	})
	if len(out) > limit {
		out = out[:limit]
	}
	return out
}

func botInternalFinalLabel(view service.EventView) string {
	starts := view.Event.LockedSlotStartUTCList
	if len(starts) == 0 && view.Event.LockedSlotStartUTC != nil && strings.TrimSpace(*view.Event.LockedSlotStartUTC) != "" {
		starts = []string{strings.TrimSpace(*view.Event.LockedSlotStartUTC)}
	}
	if len(starts) == 0 {
		return ""
	}
	slotMap := make(map[string]models.EventSlot, len(view.EventSlots))
	for _, slot := range view.EventSlots {
		slotMap[slot.SlotStartUTC] = slot
	}
	labels := make([]string, 0, len(starts))
	for _, start := range starts {
		if slot, ok := slotMap[start]; ok {
			labels = append(labels, slot.DayLabel+" "+slot.TimeLabel)
		}
	}
	return strings.Join(labels, "; ")
}

func botInternalDateSummary(event models.Event) string {
	if event.EventType == "recurring" {
		if len(event.RecurringWeekdays) == 0 {
			return "Recurring event"
		}
		parts := make([]string, 0, len(event.RecurringWeekdays))
		for _, d := range event.RecurringWeekdays {
			parts = append(parts, time.Weekday(d).String())
		}
		return "Repeats on " + strings.Join(parts, ", ")
	}
	if len(event.OneTimeDates) > 0 {
		return strings.Join(event.OneTimeDates, ", ")
	}
	if strings.TrimSpace(event.StartDate) != "" && strings.TrimSpace(event.EndDate) != "" {
		return event.StartDate + " to " + event.EndDate
	}
	return ""
}

func botInternalTimeSummary(event models.Event) string {
	if event.AnyTime {
		if strings.TrimSpace(event.DailyStartTime) != "" && strings.TrimSpace(event.DailyEndTime) != "" {
			return fmt.Sprintf("Any time between %s and %s", event.DailyStartTime, event.DailyEndTime)
		}
		return "Any time"
	}
	return "Specific time slots"
}
