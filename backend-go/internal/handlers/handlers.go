package handlers

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"os"
	"strings"
	"time"

	"commontime-go/internal/middleware"
	"commontime-go/internal/repository"
	"commontime-go/internal/service"

	"github.com/gin-gonic/gin"
)

const defaultStreamPublishMinInterval = 3 * time.Second

type HandlerOptions struct {
	StreamSoftPerEvent         int
	StreamSoftGlobal           int
	StreamDegradedPerEvent     int
	StreamDegradedGlobal       int
	StreamMaxPerEvent          int
	StreamMaxGlobal            int
	StreamRetryAfter           time.Duration
	StreamDegradedTimeout      time.Duration
	StreamDegradedRetry        time.Duration
	StreamForceDisableLive     bool
	StreamAutoDisable429Count  int
	StreamAutoDisable429Window time.Duration
	StreamAutoDisableDuration  time.Duration
	RuntimeMetrics             *middleware.RuntimeMetrics
	RuntimeStreamShedRetry     time.Duration
	LockIdempotencyTTL         time.Duration
	FeedbackRepo               repository.FeedbackRepository
}

type Handler struct {
	svc             *service.Service
	streams         *eventStreamBroker
	reminders       *reminderStore
	webhooks        *webhookStore
	calendarWB      *calendarWritebackStore
	finalizeMailer  finalizeEmailSender
	groups          *groupStore
	traffic         *trafficGateStore
	calendarOAuth   *calendarOAuthService
	webhookHTTP     *http.Client
	lockIdempotency *idempotencyStore
	feedback        repository.FeedbackRepository
	runtimeMetrics  *middleware.RuntimeMetrics
	streamShedRetry time.Duration
}

func New(svc *service.Service) *Handler {
	return NewWithOptions(svc, HandlerOptions{})
}

func NewWithOptions(svc *service.Service, opts HandlerOptions) *Handler {
	streamShedRetry := opts.RuntimeStreamShedRetry
	if streamShedRetry <= 0 {
		streamShedRetry = 5 * time.Second
	}
	return &Handler{
		svc: svc,
		streams: newEventStreamBroker(eventStreamBrokerOptions{
			MinInterval:          defaultStreamPublishMinInterval,
			SoftPerEvent:         opts.StreamSoftPerEvent,
			SoftGlobal:           opts.StreamSoftGlobal,
			DegradedPerEvent:     opts.StreamDegradedPerEvent,
			DegradedGlobal:       opts.StreamDegradedGlobal,
			MaxPerEvent:          opts.StreamMaxPerEvent,
			MaxGlobal:            opts.StreamMaxGlobal,
			RetryAfter:           opts.StreamRetryAfter,
			DegradedTimeoutHint:  opts.StreamDegradedTimeout,
			DegradedRetryHint:    opts.StreamDegradedRetry,
			ForceDisable:         opts.StreamForceDisableLive,
			AutoDisable429Count:  opts.StreamAutoDisable429Count,
			AutoDisable429Window: opts.StreamAutoDisable429Window,
			AutoDisableDuration:  opts.StreamAutoDisableDuration,
		}),
		reminders:       newReminderStore(),
		webhooks:        newWebhookStore(),
		calendarWB:      newCalendarWritebackStore(),
		finalizeMailer:  newFinalizeEmailSenderFromEnv(),
		groups:          newGroupStore(),
		traffic:         newTrafficGateStore(),
		calendarOAuth:   newCalendarOAuthServiceFromEnv(),
		webhookHTTP:     &http.Client{},
		lockIdempotency: newIdempotencyStore(opts.LockIdempotencyTTL),
		feedback:        opts.FeedbackRepo,
		runtimeMetrics:  opts.RuntimeMetrics,
		streamShedRetry: streamShedRetry,
	}
}

func (h *Handler) Register(r *gin.Engine) {
	r.Use(h.trafficTrackingMiddleware)
	r.GET("/healthz", h.healthz)
	r.GET("/s/:slug", h.sharePage)
	r.GET("/og/events/:slug", h.ogEventImage)

	api := r.Group("/api")
	{
		if calendarOverlayRuntimeEnabled() {
			api.POST("/calendar/overlay/ics", h.calendarOverlayFromICS)
			api.GET("/calendar/overlay/providers", h.calendarOverlayProviders)
			api.POST("/calendar/overlay/oauth/:provider/start", h.calendarOverlayOAuthStart)
			api.GET("/calendar/overlay/oauth/:provider/callback", h.calendarOverlayOAuthCallback)
		}
		api.POST("/feedback", h.submitFeedback)
		api.GET("/templates", h.listTemplates)
		api.GET("/events/slug-availability", h.eventSlugAvailability)
		api.POST("/groups", h.createGroup)
		api.GET("/groups/:group_slug", h.getGroup)
		api.POST("/groups/:group_slug/events", h.createGroupEvent)
		api.GET("/groups/:group_slug/history", h.getGroupHistory)
		if webhookIntegrationsRuntimeEnabled() {
			api.PATCH("/events/:slug/integrations/webhook", h.updateWebhookIntegration)
			api.GET("/events/:slug/integrations/webhook/status", h.getWebhookStatus)
			api.POST("/events/:slug/integrations/webhook/test", h.sendWebhookTest)
		}
		if calendarOverlayRuntimeEnabled() {
			api.PATCH("/events/:slug/integrations/calendar", h.updateCalendarWritebackIntegration)
			api.GET("/events/:slug/integrations/calendar/connections", h.getCalendarConnections)
			api.GET("/events/:slug/integrations/calendar/connections/:provider/calendars", h.getCalendarConnectionCalendars)
			api.PATCH("/events/:slug/integrations/calendar/connections/:provider/config", h.updateCalendarConnectionConfig)
			api.DELETE("/events/:slug/integrations/calendar/connections/:provider", h.deleteCalendarConnection)
		}
		api.GET("/events/:slug/calendar/writeback/status", h.getCalendarWritebackStatus)
		api.POST("/events/:slug/calendar/writeback", h.triggerCalendarWriteback)
		api.POST("/events", h.createEvent)
		api.GET("/events/:slug/view", h.getEventView)
		api.GET("/events/:slug", h.getEvent)
		api.GET("/events/:slug/top-slots", h.getTopSlots)
		api.POST("/events/:slug/share-message", h.buildShareMessage)
		api.GET("/events/:slug/final-answer-card", h.getFinalAnswerCard)
		api.PATCH("/events/:slug", h.updateEvent)
		api.POST("/events/:slug/duplicate", h.duplicateEvent)
		api.PATCH("/events/:slug/reminders", h.updateReminders)
		api.POST("/events/:slug/reminders/send", h.sendReminders)
		api.GET("/events/:slug/reminders/status", h.getReminderStatus)
		api.GET("/events/:slug/results.png", h.resultsImage)
		api.GET("/events/:slug/stream", h.streamEvent)
		api.GET("/events/:slug/long-poll", h.longPollEvent)
		api.DELETE("/events/:slug", h.deleteEvent)
		api.POST("/events/:slug/participants", h.createParticipant)
		api.PATCH("/events/:slug/participants/:participant_id", h.updateParticipant)
		api.PUT("/events/:slug/participants/:participant_id/availability", h.replaceAvailability)
		api.POST("/events/:slug/participants/:participant_id/hide", h.hideParticipantEvent)
		api.POST("/events/:slug/lock", h.lockEvent)
		api.GET("/events/:slug/ics", h.downloadICS)
	}
}

func (h *Handler) healthz(c *gin.Context) {
	response := gin.H{
		"status": "ok",
		"stream": h.streams.Stats(),
	}
	if h.runtimeMetrics != nil {
		response["runtime"] = h.runtimeMetrics.Snapshot()
	}
	c.JSON(http.StatusOK, response)
}

func (h *Handler) createEvent(c *gin.Context) {
	var req service.CreateEventInput
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid JSON body"})
		return
	}

	out, err := h.svc.CreateEvent(c.Request.Context(), req)
	if err != nil {
		h.handleErr(c, err)
		return
	}

	shareURL := strings.TrimSuffix(baseURL(c), "/") + "/s/" + out.Slug
	c.JSON(http.StatusCreated, gin.H{
		"slug":            out.Slug,
		"organizer_token": out.OrganizerToken,
		"share_url":       shareURL,
		"event":           out.Event,
	})
	writeOrganizerAuthCookie(c, out.Slug, out.OrganizerToken)
}

func (h *Handler) eventSlugAvailability(c *gin.Context) {
	rawSlug := strings.TrimSpace(c.Query("slug"))
	slug, available, err := h.svc.CheckSlugAvailability(c.Request.Context(), rawSlug)
	if err != nil {
		h.handleErr(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"slug":      slug,
		"available": available,
	})
}

func (h *Handler) getEvent(c *gin.Context) {
	slug := c.Param("slug")
	participantID := strings.TrimSpace(c.GetHeader("X-Participant-Id"))
	editToken := strings.TrimSpace(c.GetHeader("X-Edit-Token"))
	organizerToken := organizerTokenFromRequest(c, slug)
	participantID, editToken = participantAuthFromRequest(c, slug, participantID, editToken)
	viewMode := strings.TrimSpace(c.DefaultQuery("view", "auto"))

	out, err := h.svc.GetEvent(c.Request.Context(), slug, participantID, editToken, organizerToken, viewMode)
	if err != nil {
		h.handleErr(c, err)
		return
	}

	c.JSON(http.StatusOK, out)
}

func (h *Handler) deleteEvent(c *gin.Context) {
	slug := c.Param("slug")
	var req service.DeleteEventInput
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid JSON body"})
		return
	}
	if err := h.svc.DeleteEvent(c.Request.Context(), slug, req); err != nil {
		h.handleErr(c, err)
		return
	}
	h.emitWebhook(slug, "poll.deleted", gin.H{
		"deleted": true,
	})
	c.Status(http.StatusNoContent)
}

func (h *Handler) updateEvent(c *gin.Context) {
	slug := c.Param("slug")
	var req service.UpdateEventInput
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid JSON body"})
		return
	}
	out, err := h.svc.UpdateEvent(c.Request.Context(), slug, req)
	if err != nil {
		h.handleErr(c, err)
		return
	}
	h.streams.Publish(slug)
	h.emitWebhook(slug, "poll.updated", gin.H{
		"title": out.Event.Title,
	})
	c.JSON(http.StatusOK, out)
}

func (h *Handler) createParticipant(c *gin.Context) {
	slug := c.Param("slug")
	var req service.CreateParticipantInput
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid JSON body"})
		return
	}
	out, err := h.svc.CreateParticipant(c.Request.Context(), slug, req)
	if err != nil {
		h.handleErr(c, err)
		return
	}
	h.streams.Publish(slug)
	h.emitWebhook(slug, "participant.created", gin.H{
		"participant_id": out.Participant.ID,
		"timezone":       out.Participant.Timezone,
	})
	writeParticipantAuthCookie(c, slug, out.Participant.ID, out.EditToken)
	c.JSON(http.StatusCreated, out)
}

func (h *Handler) replaceAvailability(c *gin.Context) {
	slug := c.Param("slug")
	participantID := c.Param("participant_id")
	var req service.ReplaceAvailabilityInput
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid JSON body"})
		return
	}
	out, err := h.svc.ReplaceAvailability(c.Request.Context(), slug, participantID, req)
	if err != nil {
		h.handleErr(c, err)
		return
	}
	h.streams.Publish(slug)
	h.emitWebhook(slug, "availability.updated", gin.H{
		"participant_id": participantID,
		"updated_slots":  out.UpdatedSlots,
	})
	c.JSON(http.StatusOK, out)
}

func (h *Handler) updateParticipant(c *gin.Context) {
	slug := c.Param("slug")
	participantID := c.Param("participant_id")
	var req service.UpdateParticipantInput
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid JSON body"})
		return
	}
	out, err := h.svc.UpdateParticipant(c.Request.Context(), slug, participantID, req)
	if err != nil {
		h.handleErr(c, err)
		return
	}
	h.streams.Publish(slug)
	c.JSON(http.StatusOK, out)
}

func (h *Handler) hideParticipantEvent(c *gin.Context) {
	slug := c.Param("slug")
	participantID := c.Param("participant_id")
	var req service.HideParticipantInput
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid JSON body"})
		return
	}
	if err := h.svc.HideParticipantEvent(c.Request.Context(), slug, participantID, req); err != nil {
		h.handleErr(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"status": "hidden"})
}

func (h *Handler) lockEvent(c *gin.Context) {
	slug := c.Param("slug")
	var req service.LockEventInput
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid JSON body"})
		return
	}
	idempotencyHeader := strings.TrimSpace(c.GetHeader("X-Idempotency-Key"))
	storeKey := ""
	if idempotencyHeader != "" {
		storeKey = strings.Join([]string{
			"lock-event",
			slug,
			req.OrganizerToken,
			idempotencyHeader,
		}, "|")
	}

	if storeKey != "" {
		entry, owner := h.lockIdempotency.begin(storeKey)
		if !owner {
			select {
			case <-c.Request.Context().Done():
				c.JSON(http.StatusRequestTimeout, gin.H{"error": "request canceled"})
				return
			case <-entry.ready:
			}
			if entry.statusCode > 0 {
				c.Data(entry.statusCode, "application/json; charset=utf-8", entry.body)
				return
			}
			c.JSON(http.StatusConflict, gin.H{"error": "idempotent request in failed state"})
			return
		}
		out, err := h.svc.LockEvent(c.Request.Context(), slug, req)
		if err != nil {
			h.lockIdempotency.abort(storeKey)
			h.handleErr(c, err)
			return
		}
		h.streams.Publish(slug)
		h.emitWebhook(slug, "poll.completed", gin.H{
			"locked_slots": len(out.Event.LockedSlotStartUTCList),
		})
		h.tryAutoCalendarWriteback(slug, req.OrganizerToken)
		origin := strings.TrimSpace(c.GetHeader("Origin"))
		if origin == "" {
			origin = baseURL(c)
		}
		go h.sendFinalizeNotificationEmails(slug, req.OrganizerToken, origin)
		body, marshalErr := json.Marshal(out)
		if marshalErr != nil {
			h.lockIdempotency.abort(storeKey)
			c.JSON(http.StatusInternalServerError, gin.H{"error": "internal error"})
			return
		}
		h.lockIdempotency.complete(storeKey, http.StatusOK, body)
		c.Data(http.StatusOK, "application/json; charset=utf-8", body)
		return
	}

	out, err := h.svc.LockEvent(c.Request.Context(), slug, req)
	if err != nil {
		h.handleErr(c, err)
		return
	}
	h.streams.Publish(slug)
	h.emitWebhook(slug, "poll.completed", gin.H{
		"locked_slots": len(out.Event.LockedSlotStartUTCList),
	})
	h.tryAutoCalendarWriteback(slug, req.OrganizerToken)
	origin := strings.TrimSpace(c.GetHeader("Origin"))
	if origin == "" {
		origin = baseURL(c)
	}
	go h.sendFinalizeNotificationEmails(slug, req.OrganizerToken, origin)
	c.JSON(http.StatusOK, out)
}

func (h *Handler) downloadICS(c *gin.Context) {
	slug := c.Param("slug")
	filename, payload, err := h.svc.BuildICSForEvent(c.Request.Context(), slug)
	if err != nil {
		if err.Error() == "event is not locked" {
			c.JSON(http.StatusBadRequest, gin.H{"error": "event is not locked"})
			return
		}
		h.handleErr(c, err)
		return
	}
	c.Header("Content-Type", "text/calendar; charset=utf-8")
	c.Header("Content-Disposition", fmt.Sprintf("attachment; filename=%q", filename))
	c.String(http.StatusOK, payload)
}

func (h *Handler) handleErr(c *gin.Context, err error) {
	switch {
	case errors.Is(err, repository.ErrNotFound):
		c.JSON(http.StatusNotFound, gin.H{"error": "not found"})
	case errors.Is(err, repository.ErrUnauthorized):
		c.JSON(http.StatusUnauthorized, gin.H{"error": "unauthorized"})
	case errors.Is(err, repository.ErrAlreadyLocked):
		c.JSON(http.StatusConflict, gin.H{"error": "event already locked"})
	case errors.Is(err, repository.ErrConflict):
		c.JSON(http.StatusConflict, gin.H{"error": "conflict"})
	default:
		msg := err.Error()
		if strings.Contains(msg, "required") || strings.Contains(msg, "invalid") || strings.Contains(msg, "out of event range") || strings.Contains(msg, "must be") || strings.Contains(msg, "must use") || strings.Contains(msg, "reserved") || strings.Contains(msg, "too large") {
			c.JSON(http.StatusBadRequest, gin.H{"error": msg})
			return
		}
		if strings.Contains(msg, "already taken") {
			c.JSON(http.StatusConflict, gin.H{"error": msg})
			return
		}
		if strings.Contains(msg, "limit reached") {
			c.JSON(http.StatusTooManyRequests, gin.H{"error": msg})
			return
		}
		c.JSON(http.StatusInternalServerError, gin.H{"error": "internal error"})
	}
}

func baseURL(c *gin.Context) string {
	proto := c.Request.Header.Get("X-Forwarded-Proto")
	if proto == "" {
		if c.Request.TLS != nil {
			proto = "https"
		} else {
			proto = "http"
		}
	}
	host := c.Request.Header.Get("X-Forwarded-Host")
	if host == "" {
		host = c.Request.Host
	}
	return proto + "://" + host
}

func calendarOverlayRuntimeEnabled() bool {
	return strings.EqualFold(strings.TrimSpace(os.Getenv("GO_CALENDAR_OVERLAY_ENABLED")), "true")
}

func webhookIntegrationsRuntimeEnabled() bool {
	return strings.EqualFold(strings.TrimSpace(os.Getenv("GO_WEBHOOK_INTEGRATIONS_ENABLED")), "true")
}
