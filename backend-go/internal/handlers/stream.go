package handlers

import (
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
)

const (
	streamHeartbeatInterval = 25 * time.Second
	longPollDefaultTimeout  = 25 * time.Second
	longPollMinTimeout      = 1 * time.Second
	longPollMaxTimeout      = 45 * time.Second
)

func (h *Handler) maybeShedLiveUpdateRequest(c *gin.Context) bool {
	if h.runtimeMetrics == nil || !h.runtimeMetrics.ShouldShedStream() {
		return false
	}
	retryAfter := h.streamShedRetry
	if retryAfter <= 0 {
		retryAfter = 5 * time.Second
	}
	retryAfterSeconds := int(retryAfter.Seconds())
	if retryAfterSeconds < 1 {
		retryAfterSeconds = 1
	}
	c.Header("Retry-After", strconv.Itoa(retryAfterSeconds))
	c.JSON(http.StatusServiceUnavailable, gin.H{
		"error":                   "live updates are temporarily disabled to protect availability",
		"manual_refresh_required": true,
		"retry_after_ms":          int(retryAfter / time.Millisecond),
		"degraded_reason":         "inflight_shed",
	})
	return true
}

func (h *Handler) streamEvent(c *gin.Context) {
	if h.maybeShedLiveUpdateRequest(c) {
		return
	}
	slug := strings.TrimSpace(c.Param("slug"))
	if slug == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid slug"})
		return
	}

	// Validate event visibility without loading full event view payload.
	if err := h.svc.ValidateEventStream(c.Request.Context(), slug); err != nil {
		h.handleErr(c, err)
		return
	}

	flusher, ok := c.Writer.(http.Flusher)
	if !ok {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "streaming not supported"})
		return
	}

	c.Header("Content-Type", "text/event-stream")
	c.Header("Cache-Control", "no-cache")
	c.Header("Connection", "keep-alive")
	c.Header("X-Accel-Buffering", "no")
	c.Status(http.StatusOK)

	updates, unsubscribe, pressureHint, subscribeErr := h.streams.Subscribe(slug)
	if subscribeErr != nil {
		var disabledErr errLiveUpdatesDisabled
		if errors.As(subscribeErr, &disabledErr) {
			retryAfterSeconds := int(disabledErr.RetryAfter().Seconds())
			if retryAfterSeconds < 1 {
				retryAfterSeconds = 1
			}
			c.Header("Retry-After", strconv.Itoa(retryAfterSeconds))
			c.JSON(http.StatusServiceUnavailable, gin.H{
				"error":                   "live updates are temporarily disabled to protect availability",
				"manual_refresh_required": true,
				"retry_after_ms":          int(disabledErr.RetryAfter() / time.Millisecond),
				"degraded_reason":         disabledErr.Reason(),
			})
			return
		}
		var limitErr errTooManyLongPollWaiters
		if errors.As(subscribeErr, &limitErr) {
			retryAfterSeconds := int(limitErr.RetryAfter().Seconds())
			if retryAfterSeconds < 1 {
				retryAfterSeconds = 1
			}
			c.Header("Retry-After", strconv.Itoa(retryAfterSeconds))
			c.JSON(http.StatusTooManyRequests, gin.H{
				"error": "too many concurrent stream waiters",
			})
			return
		}
		c.JSON(http.StatusInternalServerError, gin.H{"error": "stream subscribe failed"})
		return
	}
	defer unsubscribe()
	if pressureHint.SoftWarningScope != "" {
		slog.Default().Warn("stream soft waiter threshold reached",
			"scope", pressureHint.SoftWarningScope,
			"count", pressureHint.SoftWarningCount,
			"slug", slug)
	}

	if !writeSSEEvent(c, "ready", time.Now().UTC().Format(time.RFC3339)) {
		return
	}
	flusher.Flush()

	heartbeat := time.NewTicker(streamHeartbeatInterval)
	defer heartbeat.Stop()

	for {
		select {
		case <-c.Request.Context().Done():
			return
		case revision := <-updates:
			if !writeSSEEvent(c, "event_updated", strconv.FormatUint(revision, 10)) {
				return
			}
			flusher.Flush()
		case <-heartbeat.C:
			if _, err := fmt.Fprint(c.Writer, ": heartbeat\n\n"); err != nil {
				return
			}
			flusher.Flush()
		}
	}
}

func parseLongPollTimeout(raw string) time.Duration {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return longPollDefaultTimeout
	}
	ms, err := strconv.Atoi(trimmed)
	if err != nil {
		return longPollDefaultTimeout
	}
	if ms < int(longPollMinTimeout/time.Millisecond) {
		return longPollMinTimeout
	}
	if ms > int(longPollMaxTimeout/time.Millisecond) {
		return longPollMaxTimeout
	}
	return time.Duration(ms) * time.Millisecond
}

func (h *Handler) longPollEvent(c *gin.Context) {
	if h.maybeShedLiveUpdateRequest(c) {
		return
	}
	startedAt := time.Now()
	defer func() {
		h.streams.ObserveLongPollDuration(time.Since(startedAt))
	}()

	slug := strings.TrimSpace(c.Param("slug"))
	if slug == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid slug"})
		return
	}
	if err := h.svc.ValidateEventStream(c.Request.Context(), slug); err != nil {
		h.handleErr(c, err)
		return
	}

	timeout := parseLongPollTimeout(c.Query("timeout_ms"))
	sinceRevision, _ := strconv.ParseUint(strings.TrimSpace(c.Query("since_revision")), 10, 64)
	updates, unsubscribe, pressureHint, subscribeErr := h.streams.Subscribe(slug)
	if subscribeErr != nil {
		var disabledErr errLiveUpdatesDisabled
		if errors.As(subscribeErr, &disabledErr) {
			retryAfterSeconds := int(disabledErr.RetryAfter().Seconds())
			if retryAfterSeconds < 1 {
				retryAfterSeconds = 1
			}
			c.Header("Retry-After", strconv.Itoa(retryAfterSeconds))
			c.JSON(http.StatusServiceUnavailable, gin.H{
				"error":                   "live updates are temporarily disabled to protect availability",
				"manual_refresh_required": true,
				"retry_after_ms":          int(disabledErr.RetryAfter() / time.Millisecond),
				"degraded_reason":         disabledErr.Reason(),
			})
			return
		}
		var limitErr errTooManyLongPollWaiters
		if errors.As(subscribeErr, &limitErr) {
			retryAfterSeconds := int(limitErr.RetryAfter().Seconds())
			if retryAfterSeconds < 1 {
				retryAfterSeconds = 1
			}
			c.Header("Retry-After", strconv.Itoa(retryAfterSeconds))
			c.JSON(http.StatusTooManyRequests, gin.H{
				"error": "too many concurrent long-poll waiters",
			})
			return
		}
		c.JSON(http.StatusInternalServerError, gin.H{"error": "long-poll subscribe failed"})
		return
	}
	defer unsubscribe()
	if pressureHint.SoftWarningScope != "" {
		slog.Default().Warn("long-poll soft waiter threshold reached",
			"scope", pressureHint.SoftWarningScope,
			"count", pressureHint.SoftWarningCount,
			"slug", slug)
	}
	if pressureHint.Degraded && pressureHint.SuggestedTimeoutMS > 0 {
		suggested := time.Duration(pressureHint.SuggestedTimeoutMS) * time.Millisecond
		if suggested < longPollMinTimeout {
			suggested = longPollMinTimeout
		}
		if suggested > longPollMaxTimeout {
			suggested = longPollMaxTimeout
		}
		timeout = suggested
	}
	currentRevision := h.streams.CurrentRevision(slug)
	clientHintRetryMS := pressureHint.SuggestedRetryDelayMS
	clientHintTimeoutMS := pressureHint.SuggestedTimeoutMS
	if currentRevision > sinceRevision {
		c.JSON(http.StatusOK, gin.H{
			"updated":                   true,
			"reason":                    "event_updated",
			"server_time":               time.Now().UTC().Format(time.RFC3339Nano),
			"revision":                  currentRevision,
			"client_hint_retry_ms":      clientHintRetryMS,
			"client_hint_timeout_ms":    clientHintTimeoutMS,
			"degraded_mode_recommended": pressureHint.Degraded,
		})
		return
	}

	timer := time.NewTimer(timeout)
	defer timer.Stop()

	c.Header("Cache-Control", "no-store")
	select {
	case <-c.Request.Context().Done():
		return
	case revision := <-updates:
		if revision < currentRevision {
			revision = currentRevision
		}
		c.JSON(http.StatusOK, gin.H{
			"updated":                   true,
			"reason":                    "event_updated",
			"server_time":               time.Now().UTC().Format(time.RFC3339Nano),
			"revision":                  revision,
			"client_hint_retry_ms":      clientHintRetryMS,
			"client_hint_timeout_ms":    clientHintTimeoutMS,
			"degraded_mode_recommended": pressureHint.Degraded,
		})
	case <-timer.C:
		c.JSON(http.StatusOK, gin.H{
			"updated":                   false,
			"reason":                    "timeout",
			"server_time":               time.Now().UTC().Format(time.RFC3339Nano),
			"revision":                  h.streams.CurrentRevision(slug),
			"client_hint_retry_ms":      clientHintRetryMS,
			"client_hint_timeout_ms":    clientHintTimeoutMS,
			"degraded_mode_recommended": pressureHint.Degraded,
		})
	}
}

func writeSSEEvent(c *gin.Context, eventName string, data string) bool {
	if _, err := fmt.Fprintf(c.Writer, "event: %s\ndata: %s\n\n", eventName, data); err != nil {
		return false
	}
	return true
}
