package handlers

import (
	"context"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"fmt"
	"hash/fnv"
	"net/http"
	"strings"
	"time"

	"commontime-go/internal/middleware"
	"commontime-go/internal/repository"
	"commontime-go/internal/service"

	"github.com/gin-gonic/gin"
)

const defaultStreamPublishMinInterval = 3 * time.Second

// jsonWithETag serialises data to JSON, sets a weak ETag from an FNV-1a hash,
// and returns 304 Not Modified when the client already has the same version.
func jsonWithETag(c *gin.Context, status int, data any) {
	body, err := json.Marshal(data)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "internal error"})
		return
	}
	h := fnv.New64a()
	h.Write(body)
	etag := fmt.Sprintf(`W/"%x"`, h.Sum64())

	c.Header("ETag", etag)
	c.Header("Cache-Control", "no-cache")

	if match := c.GetHeader("If-None-Match"); match == etag {
		c.Status(http.StatusNotModified)
		return
	}
	c.Data(status, "application/json; charset=utf-8", body)
}

type HandlerOptions struct {
	TurnstileEnabled           bool
	TurnstileSecretKey         string
	TurnstileExpectedHostname  string
	TurnstileRequireOnCreate   bool
	TurnstileRequireOnJoin     bool
	TurnstileRequireOnFeedback bool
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
	HealthRuntimeToken         string
	RuntimeMetrics             *middleware.RuntimeMetrics
	RuntimeStreamShedRetry     time.Duration
	LockIdempotencyTTL         time.Duration
	FeedbackRepo               repository.FeedbackRepository
	ReadinessChecker           func(ctx context.Context) error
	BotInternalAPIToken        string
}

type Handler struct {
	svc              *service.Service
	streams          *eventStreamBroker
	reminders        *reminderStore
	finalizeMailer   finalizeEmailSender
	groups           *groupStore
	traffic          *trafficGateStore
	lockIdempotency  *idempotencyStore
	feedback         repository.FeedbackRepository
	turnstile        turnstileVerifier
	turnstileConfig  turnstileConfig
	healthToken      string
	runtimeMetrics   *middleware.RuntimeMetrics
	streamShedRetry  time.Duration
	readinessChecker func(ctx context.Context) error
	botInternalToken string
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
		finalizeMailer:  newFinalizeEmailSenderFromEnv(),
		groups:          newGroupStore(),
		traffic:         newTrafficGateStore(),
		lockIdempotency: newIdempotencyStore(opts.LockIdempotencyTTL),
		feedback:        opts.FeedbackRepo,
		turnstile:       newCloudflareTurnstileVerifier(opts.TurnstileSecretKey),
		turnstileConfig: turnstileConfig{
			enabled:           opts.TurnstileEnabled,
			expectedHostname:  strings.TrimSpace(opts.TurnstileExpectedHostname),
			requireOnCreate:   opts.TurnstileRequireOnCreate,
			requireOnJoin:     opts.TurnstileRequireOnJoin,
			requireOnFeedback: opts.TurnstileRequireOnFeedback,
		},
		healthToken:      strings.TrimSpace(opts.HealthRuntimeToken),
		runtimeMetrics:   opts.RuntimeMetrics,
		streamShedRetry:  streamShedRetry,
		readinessChecker: opts.ReadinessChecker,
		botInternalToken: strings.TrimSpace(opts.BotInternalAPIToken),
	}
}

func (h *Handler) Register(r *gin.Engine) {
	r.Use(h.trafficTrackingMiddleware)
	r.GET("/healthz", h.healthz)
	r.GET("/healthz/runtime", h.runtimeHealthz)
	r.GET("/livez", h.livez)
	r.GET("/readyz", h.readyz)
	r.GET("/s/:slug", h.sharePage)
	r.GET("/og/events/:slug", h.ogEventImage)

	api := r.Group("/api")
	{
		api.POST("/feedback", h.submitFeedback)
		api.GET("/templates", h.listTemplates)
		api.GET("/events/slug-availability", h.eventSlugAvailability)
		api.POST("/groups", h.createGroup)
		api.GET("/groups/:group_slug", h.getGroup)
		api.POST("/groups/:group_slug/events", h.createGroupEvent)
		api.GET("/groups/:group_slug/history", h.getGroupHistory)
		api.POST("/events", h.createEvent)
		api.GET("/events/:slug/view", h.getEventView)
		api.GET("/events/:slug", h.getEvent)
		api.GET("/events/:slug/top-slots", h.getTopSlots)
		api.POST("/events/:slug/share-message", h.buildShareMessage)
		api.GET("/events/:slug/final-answer-card", h.getFinalAnswerCard)
		api.POST("/events/:slug/restore-organizer", h.restoreOrganizerAccess)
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
		api.PUT("/events/:slug/lock", h.updateLockedEvent)
		api.GET("/events/:slug/ics", h.downloadICS)
	}
}

func (h *Handler) healthz(c *gin.Context) {
	c.JSON(http.StatusOK, gin.H{"status": "ok"})
}

func (h *Handler) livez(c *gin.Context) {
	c.JSON(http.StatusOK, gin.H{"status": "ok"})
}

func (h *Handler) readyz(c *gin.Context) {
	if h.readinessChecker != nil {
		ctx, cancel := context.WithTimeout(c.Request.Context(), 2*time.Second)
		defer cancel()
		if err := h.readinessChecker(ctx); err != nil {
			c.JSON(http.StatusServiceUnavailable, gin.H{"status": "not ready", "reason": "db"})
			return
		}
	}
	c.JSON(http.StatusOK, gin.H{"status": "ready"})
}

func (h *Handler) runtimeHealthz(c *gin.Context) {
	if h.healthToken == "" {
		c.JSON(http.StatusNotFound, gin.H{"error": "not found"})
		return
	}
	if subtle.ConstantTimeCompare([]byte(strings.TrimSpace(c.GetHeader("X-Health-Token"))), []byte(h.healthToken)) != 1 {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "unauthorized"})
		return
	}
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
	var req createEventRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid JSON body"})
		return
	}
	if ok := h.requireTurnstile(c, req.TurnstileToken, h.turnstileConfig.requireOnCreate, "create_event"); !ok {
		return
	}

	out, err := h.svc.CreateEvent(c.Request.Context(), req.CreateEventInput)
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
	})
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
	organizerToken := organizerTokenFromRequest(c, slug, "")
	participantID, editToken = participantAuthFromRequest(c, slug, participantID, editToken)
	viewMode := strings.TrimSpace(c.DefaultQuery("view", "auto"))

	out, err := h.svc.GetEvent(c.Request.Context(), slug, participantID, editToken, organizerToken, viewMode)
	if err != nil {
		h.handleErr(c, err)
		return
	}

	jsonWithETag(c, http.StatusOK, out)
}

func (h *Handler) deleteEvent(c *gin.Context) {
	slug := c.Param("slug")
	var req service.DeleteEventInput
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid JSON body"})
		return
	}
	req.OrganizerToken = organizerTokenFromRequest(c, slug, req.OrganizerToken)
	if err := h.svc.DeleteEvent(c.Request.Context(), slug, req); err != nil {
		h.handleErr(c, err)
		return
	}
	c.Status(http.StatusNoContent)
}

func (h *Handler) updateEvent(c *gin.Context) {
	slug := c.Param("slug")
	var req service.UpdateEventInput
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid JSON body"})
		return
	}
	req.OrganizerToken = organizerTokenFromRequest(c, slug, req.OrganizerToken)
	out, err := h.svc.UpdateEvent(c.Request.Context(), slug, req)
	if err != nil {
		h.handleErr(c, err)
		return
	}
	h.streams.Publish(slug)
	c.JSON(http.StatusOK, out)
}

func (h *Handler) createParticipant(c *gin.Context) {
	slug := c.Param("slug")
	var req createParticipantRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid JSON body"})
		return
	}
	req.OrganizerToken = organizerTokenFromRequest(c, slug, req.OrganizerToken)
	if ok := h.requireTurnstile(c, req.TurnstileToken, h.turnstileConfig.requireOnJoin, "join_event"); !ok {
		return
	}
	out, err := h.svc.CreateParticipant(c.Request.Context(), slug, req.CreateParticipantInput)
	if err != nil {
		h.handleErr(c, err)
		return
	}
	h.streams.Publish(slug)
	writeParticipantAuthCookie(c, slug, out.Participant.ID, out.EditToken)
	c.JSON(http.StatusCreated, out)
}

type createEventRequest struct {
	service.CreateEventInput
	TurnstileToken string `json:"turnstile_token"`
}

type createParticipantRequest struct {
	service.CreateParticipantInput
	TurnstileToken string `json:"turnstile_token"`
}

func (h *Handler) requireTurnstile(c *gin.Context, token string, required bool, expectedAction string) bool {
	if !h.turnstileConfig.enabled || !required {
		return true
	}
	if h.turnstile == nil {
		c.JSON(http.StatusServiceUnavailable, gin.H{"error": "human verification unavailable"})
		return false
	}
	if strings.TrimSpace(token) == "" {
		c.JSON(http.StatusForbidden, gin.H{"error": "human verification required"})
		return false
	}
	if err := h.turnstile.Verify(c.Request.Context(), turnstileVerificationInput{
		Token:            strings.TrimSpace(token),
		RemoteIP:         strings.TrimSpace(c.ClientIP()),
		ExpectedAction:   expectedAction,
		ExpectedHostname: h.turnstileConfig.expectedHostname,
	}); err != nil {
		c.JSON(http.StatusForbidden, gin.H{"error": "human verification failed"})
		return false
	}
	return true
}

func (h *Handler) setTurnstileVerifierForTest(verifier turnstileVerifier) {
	h.turnstile = verifier
}

type turnstileConfig struct {
	enabled           bool
	expectedHostname  string
	requireOnCreate   bool
	requireOnJoin     bool
	requireOnFeedback bool
}

type turnstileVerificationInput struct {
	Token            string
	RemoteIP         string
	ExpectedAction   string
	ExpectedHostname string
}

type turnstileVerifier interface {
	Verify(ctx context.Context, input turnstileVerificationInput) error
}

func (h *Handler) replaceAvailability(c *gin.Context) {
	slug := c.Param("slug")
	participantID := c.Param("participant_id")
	var req service.ReplaceAvailabilityInput
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid JSON body"})
		return
	}
	_, req.EditToken = participantAuthFromRequest(c, slug, participantID, req.EditToken)
	out, err := h.svc.ReplaceAvailability(c.Request.Context(), slug, participantID, req)
	if err != nil {
		h.handleErr(c, err)
		return
	}
	h.streams.Publish(slug)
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
	_, req.EditToken = participantAuthFromRequest(c, slug, participantID, req.EditToken)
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
	_, req.EditToken = participantAuthFromRequest(c, slug, participantID, req.EditToken)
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
	req.OrganizerToken = organizerTokenFromRequest(c, slug, req.OrganizerToken)
	idempotencyHeader := strings.TrimSpace(c.GetHeader("X-Idempotency-Key"))
	if len(idempotencyHeader) > 128 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "X-Idempotency-Key must be at most 128 characters"})
		return
	}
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
	origin := strings.TrimSpace(c.GetHeader("Origin"))
	if origin == "" {
		origin = baseURL(c)
	}
	go h.sendFinalizeNotificationEmails(slug, req.OrganizerToken, origin)
	c.JSON(http.StatusOK, out)
}

func (h *Handler) updateLockedEvent(c *gin.Context) {
	slug := c.Param("slug")
	var req service.LockEventInput
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid JSON body"})
		return
	}
	req.OrganizerToken = organizerTokenFromRequest(c, slug, req.OrganizerToken)
	idempotencyHeader := strings.TrimSpace(c.GetHeader("X-Idempotency-Key"))
	if len(idempotencyHeader) > 128 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "X-Idempotency-Key must be at most 128 characters"})
		return
	}
	storeKey := ""
	if idempotencyHeader != "" {
		storeKey = strings.Join([]string{
			"update-lock-event",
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
		out, err := h.svc.UpdateLockedEvent(c.Request.Context(), slug, req)
		if err != nil {
			h.lockIdempotency.abort(storeKey)
			if err.Error() == "event is not locked" {
				c.JSON(http.StatusBadRequest, gin.H{"error": "event is not locked"})
				return
			}
			h.handleErr(c, err)
			return
		}
		h.streams.Publish(slug)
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

	out, err := h.svc.UpdateLockedEvent(c.Request.Context(), slug, req)
	if err != nil {
		if err.Error() == "event is not locked" {
			c.JSON(http.StatusBadRequest, gin.H{"error": "event is not locked"})
			return
		}
		h.handleErr(c, err)
		return
	}
	h.streams.Publish(slug)
	c.JSON(http.StatusOK, out)
}

type restoreOrganizerAccessRequest struct {
	Token string `json:"token"`
}

func (h *Handler) restoreOrganizerAccess(c *gin.Context) {
	slug := c.Param("slug")
	var req restoreOrganizerAccessRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid JSON body"})
		return
	}
	token := strings.TrimSpace(req.Token)
	if token == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "token is required"})
		return
	}
	view, err := h.svc.GetEvent(c.Request.Context(), slug, "", "", token, "expanded")
	if err != nil {
		h.handleErr(c, err)
		return
	}
	if !view.IsOrganizerView {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "unauthorized"})
		return
	}
	writeOrganizerAuthCookie(c, slug, token)
	c.Header("Cache-Control", "no-store")
	c.JSON(http.StatusOK, gin.H{"status": "restored", "slug": slug})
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
	case errors.Is(err, repository.ErrValidation):
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
	case errors.Is(err, repository.ErrLimitReached):
		c.JSON(http.StatusTooManyRequests, gin.H{"error": err.Error()})
	default:
		msg := err.Error()
		// Legacy string-match fallback for errors not yet migrated to sentinels.
		if strings.Contains(msg, "required") || strings.Contains(msg, "invalid") || strings.Contains(msg, "out of event range") || strings.Contains(msg, "must be") || strings.Contains(msg, "must not") || strings.Contains(msg, "must use") || strings.Contains(msg, "must contain") || strings.Contains(msg, "reserved") || strings.Contains(msg, "too large") || strings.Contains(msg, "at most") || strings.Contains(msg, "past day end") {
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
