package handlers

import (
	"net/http"
	"sort"
	"strings"

	"commontime-go/internal/repository"

	"github.com/gin-gonic/gin"
)

type deleteCalendarConnectionRequest struct {
	OrganizerToken string `json:"organizer_token"`
}

type updateCalendarConnectionConfigRequest struct {
	OrganizerToken      string   `json:"organizer_token"`
	ConflictCalendarIDs []string `json:"conflict_calendar_ids"`
	WritebackCalendarID string   `json:"writeback_calendar_id"`
}

func organizerTokenFromHeaderOrQuery(c *gin.Context) string {
	organizerToken := strings.TrimSpace(c.GetHeader("X-Organizer-Token"))
	if organizerToken == "" {
		organizerToken = strings.TrimSpace(c.Query("organizer_token"))
	}
	return organizerToken
}

func toCalendarConnectionSummary(connection repository.CalendarConnection, calendars []repository.CalendarConnectionCalendar) gin.H {
	selectedConflictCount := 0
	selectedWritebackID := ""
	for _, calendar := range calendars {
		if calendar.SelectedForConflicts {
			selectedConflictCount++
		}
		if calendar.SelectedForWriteback {
			selectedWritebackID = calendar.ProviderCalendarID
		}
	}
	return gin.H{
		"provider":                         connection.Provider,
		"status":                           connection.Status,
		"account_email":                    connection.AccountEmail,
		"connected_at":                     connection.CreatedAt,
		"updated_at":                       connection.UpdatedAt,
		"token_expires_at":                 connection.TokenExpires,
		"scopes":                           connection.Scopes,
		"calendar_count":                   len(calendars),
		"selected_conflict_calendar_count": selectedConflictCount,
		"selected_writeback_calendar_id":   selectedWritebackID,
	}
}

func toCalendarRows(calendars []repository.CalendarConnectionCalendar) []gin.H {
	rows := make([]gin.H, 0, len(calendars))
	for _, calendar := range calendars {
		rows = append(rows, gin.H{
			"id":                     calendar.ProviderCalendarID,
			"name":                   calendar.Name,
			"is_primary":             calendar.IsPrimary,
			"selected_for_conflicts": calendar.SelectedForConflicts,
			"selected_for_writeback": calendar.SelectedForWriteback,
		})
	}
	return rows
}

func (h *Handler) getCalendarConnections(c *gin.Context) {
	slug := c.Param("slug")
	view, err := h.loadOrganizerEventView(c.Request.Context(), slug, organizerTokenFromHeaderOrQuery(c))
	if err != nil {
		h.handleErr(c, err)
		return
	}

	connections, err := h.svc.ListCalendarConnections(c.Request.Context(), view.Event.ID)
	if err != nil {
		h.handleErr(c, err)
		return
	}

	summaries := make([]gin.H, 0, len(connections))
	for _, connection := range connections {
		calendars, err := h.svc.ListCalendarConnectionCalendars(c.Request.Context(), connection.ID)
		if err != nil {
			h.handleErr(c, err)
			return
		}
		summaries = append(summaries, toCalendarConnectionSummary(connection, calendars))
	}
	sort.Slice(summaries, func(i int, j int) bool {
		pi := strings.TrimSpace(summaries[i]["provider"].(string))
		pj := strings.TrimSpace(summaries[j]["provider"].(string))
		return pi < pj
	})

	c.JSON(http.StatusOK, gin.H{"connections": summaries})
}

func (h *Handler) getCalendarConnectionCalendars(c *gin.Context) {
	slug := c.Param("slug")
	provider := normalizeCalendarProvider(c.Param("provider"))
	if provider == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "provider must be google or outlook"})
		return
	}
	view, err := h.loadOrganizerEventView(c.Request.Context(), slug, organizerTokenFromHeaderOrQuery(c))
	if err != nil {
		h.handleErr(c, err)
		return
	}

	connection, err := h.svc.GetCalendarConnection(c.Request.Context(), view.Event.ID, provider)
	if err != nil {
		h.handleErr(c, err)
		return
	}
	calendars, err := h.svc.ListCalendarConnectionCalendars(c.Request.Context(), connection.ID)
	if err != nil {
		h.handleErr(c, err)
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"provider":   provider,
		"connection": toCalendarConnectionSummary(connection, calendars),
		"calendars":  toCalendarRows(calendars),
	})
}

func (h *Handler) deleteCalendarConnection(c *gin.Context) {
	slug := c.Param("slug")
	provider := normalizeCalendarProvider(c.Param("provider"))
	if provider == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "provider must be google or outlook"})
		return
	}
	var req deleteCalendarConnectionRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid JSON body"})
		return
	}
	view, err := h.loadOrganizerEventView(c.Request.Context(), slug, strings.TrimSpace(req.OrganizerToken))
	if err != nil {
		h.handleErr(c, err)
		return
	}
	if err := h.svc.DeleteCalendarConnection(c.Request.Context(), view.Event.ID, provider); err != nil {
		h.handleErr(c, err)
		return
	}
	c.Status(http.StatusNoContent)
}

func (h *Handler) updateCalendarConnectionConfig(c *gin.Context) {
	slug := c.Param("slug")
	provider := normalizeCalendarProvider(c.Param("provider"))
	if provider == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "provider must be google or outlook"})
		return
	}
	var req updateCalendarConnectionConfigRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid JSON body"})
		return
	}
	view, err := h.loadOrganizerEventView(c.Request.Context(), slug, strings.TrimSpace(req.OrganizerToken))
	if err != nil {
		h.handleErr(c, err)
		return
	}
	connection, err := h.svc.GetCalendarConnection(c.Request.Context(), view.Event.ID, provider)
	if err != nil {
		h.handleErr(c, err)
		return
	}

	calendars, err := h.svc.ListCalendarConnectionCalendars(c.Request.Context(), connection.ID)
	if err != nil {
		h.handleErr(c, err)
		return
	}
	existingByID := make(map[string]struct{}, len(calendars))
	for _, calendar := range calendars {
		existingByID[calendar.ProviderCalendarID] = struct{}{}
	}
	for _, id := range req.ConflictCalendarIDs {
		if _, ok := existingByID[strings.TrimSpace(id)]; !ok {
			c.JSON(http.StatusBadRequest, gin.H{"error": "invalid conflict_calendar_ids"})
			return
		}
	}
	if strings.TrimSpace(req.WritebackCalendarID) != "" {
		if _, ok := existingByID[strings.TrimSpace(req.WritebackCalendarID)]; !ok {
			c.JSON(http.StatusBadRequest, gin.H{"error": "invalid writeback_calendar_id"})
			return
		}
	}

	if err := h.svc.UpdateCalendarConnectionSelections(c.Request.Context(), connection.ID, req.ConflictCalendarIDs, req.WritebackCalendarID); err != nil {
		h.handleErr(c, err)
		return
	}
	updatedCalendars, err := h.svc.ListCalendarConnectionCalendars(c.Request.Context(), connection.ID)
	if err != nil {
		h.handleErr(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"provider":   provider,
		"connection": toCalendarConnectionSummary(connection, updatedCalendars),
		"calendars":  toCalendarRows(updatedCalendars),
	})
}
