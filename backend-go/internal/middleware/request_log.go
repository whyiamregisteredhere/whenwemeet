package middleware

import (
	"log/slog"
	"net/http"
	"time"

	"github.com/gin-gonic/gin"
)

// RequestLog emits one structured JSON record per request for basic usage analysis.
func RequestLog(logger *slog.Logger) gin.HandlerFunc {
	return func(c *gin.Context) {
		start := time.Now()
		path := c.Request.URL.Path
		query := c.Request.URL.RawQuery
		method := c.Request.Method
		userAgent := c.Request.UserAgent()
		referer := c.Request.Referer()
		ip := clientIP(c.ClientIP())
		requestID := c.GetHeader("X-Request-Id")
		contentLength := c.Request.ContentLength

		c.Next()

		status := c.Writer.Status()
		latencyMs := time.Since(start).Milliseconds()
		responseBytes := c.Writer.Size()
		route := c.FullPath()
		if route == "" {
			route = path
		}

		level := slog.LevelInfo
		if status >= http.StatusInternalServerError {
			level = slog.LevelError
		} else if status >= http.StatusBadRequest {
			level = slog.LevelWarn
		}

		logger.Log(c.Request.Context(), level, "http_request",
			"method", method,
			"path", path,
			"route", route,
			"query", query,
			"status", status,
			"latency_ms", latencyMs,
			"client_ip", ip,
			"user_agent", userAgent,
			"referer", referer,
			"request_id", requestID,
			"bytes_in", contentLength,
			"bytes_out", responseBytes,
		)
	}
}
