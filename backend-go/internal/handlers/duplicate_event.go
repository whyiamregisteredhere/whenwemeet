package handlers

import (
	"errors"
	"io"
	"net/http"
	"strconv"
	"strings"
	"time"

	"commontime-go/internal/models"
	"commontime-go/internal/service"

	"github.com/gin-gonic/gin"
)

type duplicateEventRequest struct {
	Title          string `json:"title"`
	OrganizerToken string `json:"organizer_token"`
}

func (h *Handler) duplicateEvent(c *gin.Context) {
	slug := c.Param("slug")
	var req duplicateEventRequest
	if err := c.ShouldBindJSON(&req); err != nil && !errors.Is(err, io.EOF) {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid JSON body"})
		return
	}
	req.OrganizerToken = organizerTokenFromRequest(c, slug, req.OrganizerToken)

	sourceView, err := h.svc.GetEvent(c.Request.Context(), slug, "", "", strings.TrimSpace(req.OrganizerToken), "expanded")
	if err != nil {
		h.handleErr(c, err)
		return
	}

	title := strings.TrimSpace(req.Title)
	if title == "" {
		baseTitle := strings.TrimSpace(sourceView.Event.Title)
		if baseTitle == "" {
			baseTitle = "Duplicated poll"
		}
		title = baseTitle + " (copy)"
	}

	proposedSlots := make([]service.ProposedSlotInput, 0, len(sourceView.EventSlots))
	seen := map[string]bool{}
	for _, slot := range sourceView.EventSlots {
		if sourceView.Event.EventType == "one_time" {
			if slot.DayKey == "" || slot.TimeKey == "" {
				continue
			}
			key := slot.DayKey + "|" + slot.TimeKey
			if seen[key] {
				continue
			}
			seen[key] = true
			proposedSlots = append(proposedSlots, service.ProposedSlotInput{
				Date: slot.DayKey,
				Time: slot.TimeKey,
			})
			continue
		}

		weekday := recurringWeekday(slot)
		key := strconv.Itoa(weekday) + "|" + slot.TimeKey
		if seen[key] {
			continue
		}
		seen[key] = true
		proposedSlots = append(proposedSlots, service.ProposedSlotInput{
			Weekday: &weekday,
			Time:    slot.TimeKey,
		})
	}

	out, err := h.svc.CreateEvent(c.Request.Context(), service.CreateEventInput{
		Title:               title,
		BackgroundImageData: sourceView.Event.BackgroundImageDataURL,
		EventType:           sourceView.Event.EventType,
		EventTimezone:       sourceView.Event.EventTimezone,
		SlotDurationMinutes: sourceView.Event.SlotDurationMins,
		AllowIfNeeded:       sourceView.Event.AllowIfNeeded,
		AnonymousMode:       sourceView.Event.AnonymousMode,
		RequireContact:      sourceView.Event.RequireContact,
		ContactLabel:        sourceView.Event.ContactLabel,
		RequireComment:      sourceView.Event.RequireComment,
		CommentLabel:        sourceView.Event.CommentLabel,
		ProposedSlots:       proposedSlots,
	})
	if err != nil {
		h.handleErr(c, err)
		return
	}

	shareURL := strings.TrimSuffix(baseURL(c), "/") + "/s/" + out.Slug
	writeOrganizerAuthCookie(c, out.Slug, out.OrganizerToken)
	c.JSON(http.StatusCreated, gin.H{
		"slug":            out.Slug,
		"organizer_token": out.OrganizerToken,
		"share_url":       shareURL,
		"event":           out.Event,
		"source_slug":     slug,
	})
}

func recurringWeekday(slot models.EventSlot) int {
	if parsed, err := strconv.Atoi(slot.DayKey); err == nil && parsed >= 0 && parsed <= 6 {
		return parsed
	}
	startUTC, err := time.Parse(time.RFC3339, slot.SlotStartUTC)
	if err != nil {
		return 1
	}
	return int(startUTC.UTC().Weekday())
}
