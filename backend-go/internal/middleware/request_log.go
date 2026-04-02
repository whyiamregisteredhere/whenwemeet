package middleware

import (
	"log/slog"
	"net/http"
	"sort"
	"sync"
	"time"

	"github.com/gin-gonic/gin"
)

type latencyStats struct {
	mu          sync.Mutex
	samples     []int64
	maxSamples  int
	nextIndex   int
	lastReport  time.Time
	reportEvery time.Duration
}

func newLatencyStats(maxSamples int, reportEvery time.Duration) *latencyStats {
	return &latencyStats{
		maxSamples:  maxSamples,
		reportEvery: reportEvery,
		lastReport:  time.Now(),
	}
}

func (s *latencyStats) record(latency int64) (map[string]int64, int, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()

	if s.maxSamples <= 0 {
		return nil, 0, false
	}
	if len(s.samples) < s.maxSamples {
		s.samples = append(s.samples, latency)
	} else {
		s.samples[s.nextIndex] = latency
		s.nextIndex = (s.nextIndex + 1) % s.maxSamples
	}

	if time.Since(s.lastReport) < s.reportEvery || len(s.samples) < 5 {
		return nil, 0, false
	}

	copySamples := make([]int64, len(s.samples))
	copy(copySamples, s.samples)
	sort.Slice(copySamples, func(i, j int) bool { return copySamples[i] < copySamples[j] })
	percentile := func(p float64) int64 {
		if len(copySamples) == 0 {
			return 0
		}
		idx := int(float64(len(copySamples)-1) * p)
		if idx < 0 {
			idx = 0
		}
		if idx >= len(copySamples) {
			idx = len(copySamples) - 1
		}
		return copySamples[idx]
	}

	stats := map[string]int64{
		"p50": percentile(0.50),
		"p90": percentile(0.90),
		"p95": percentile(0.95),
		"p99": percentile(0.99),
	}
	s.lastReport = time.Now()
	return stats, len(copySamples), true
}

// RequestLog emits one structured JSON record per request for basic usage analysis.
func RequestLog(logger *slog.Logger) gin.HandlerFunc {
	stats := newLatencyStats(2000, time.Minute)

	return func(c *gin.Context) {
		start := time.Now()
		path := c.Request.URL.Path
		queryValues := c.Request.URL.Query()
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

		errorCount := len(c.Errors)
		var errorMessages []string
		if errorCount > 0 {
			errorMessages = make([]string, 0, errorCount)
			for _, err := range c.Errors {
				errorMessages = append(errorMessages, err.Error())
			}
		}

		logger.Log(c.Request.Context(), level, "http_request",
			"method", method,
			"path", path,
			"route", route,
			"has_query", len(queryValues) > 0,
			"query_key_count", len(queryValues),
			"status", status,
			"latency_ms", latencyMs,
			"client_ip", ip,
			"user_agent", userAgent,
			"referer", referer,
			"request_id", requestID,
			"bytes_in", contentLength,
			"bytes_out", responseBytes,
			"error_count", errorCount,
			"errors", errorMessages,
		)

		if percentiles, sampleCount, ok := stats.record(latencyMs); ok {
			logger.Info("http_latency_percentiles",
				"window_size", sampleCount,
				"p50_ms", percentiles["p50"],
				"p90_ms", percentiles["p90"],
				"p95_ms", percentiles["p95"],
				"p99_ms", percentiles["p99"],
			)
		}
	}
}
