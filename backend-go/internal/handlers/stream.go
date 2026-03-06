package handlers

import (
	"fmt"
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

func (h *Handler) streamEvent(c *gin.Context) {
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

	updates, unsubscribe := h.streams.Subscribe(slug)
	defer unsubscribe()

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
		case <-updates:
			if !writeSSEEvent(c, "event_updated", time.Now().UTC().Format(time.RFC3339)) {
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
	updates, unsubscribe := h.streams.Subscribe(slug)
	defer unsubscribe()

	timer := time.NewTimer(timeout)
	defer timer.Stop()

	c.Header("Cache-Control", "no-store")
	select {
	case <-c.Request.Context().Done():
		return
	case <-updates:
		c.JSON(http.StatusOK, gin.H{
			"updated":     true,
			"reason":      "event_updated",
			"server_time": time.Now().UTC().Format(time.RFC3339Nano),
		})
	case <-timer.C:
		c.JSON(http.StatusOK, gin.H{
			"updated":     false,
			"reason":      "timeout",
			"server_time": time.Now().UTC().Format(time.RFC3339Nano),
		})
	}
}

func writeSSEEvent(c *gin.Context, eventName string, data string) bool {
	if _, err := fmt.Fprintf(c.Writer, "event: %s\ndata: %s\n\n", eventName, data); err != nil {
		return false
	}
	return true
}
