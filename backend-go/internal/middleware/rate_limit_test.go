package middleware

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
)

func newRateLimitTestRouter(opts RateLimiterOptions) *gin.Engine {
	gin.SetMode(gin.TestMode)
	r := gin.New()
	r.Use(NewRateLimiterWithOptions(opts).Middleware())
	r.GET("/healthz", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"ok": true})
	})
	r.POST("/api/events", func(c *gin.Context) {
		c.JSON(http.StatusCreated, gin.H{"ok": true})
	})
	r.GET("/api/events/sample/long-poll", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"ok": true})
	})
	return r
}

func performRateLimitRequest(r *gin.Engine, method string, path string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(method, path, nil)
	req.Header.Set("X-Forwarded-For", "198.51.100.9")
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	return w
}

func TestClassifyRateLimitBucket(t *testing.T) {
	if got := classifyRateLimitBucket(http.MethodGet, "/api/events/a/stream"); got != limiterBucketStream {
		t.Fatalf("expected stream bucket for stream endpoint, got %q", got)
	}
	if got := classifyRateLimitBucket(http.MethodGet, "/api/events/a/long-poll"); got != limiterBucketStream {
		t.Fatalf("expected stream bucket for long-poll endpoint, got %q", got)
	}
	if got := classifyRateLimitBucket(http.MethodPost, "/api/events"); got != limiterBucketWrite {
		t.Fatalf("expected write bucket for POST, got %q", got)
	}
	if got := classifyRateLimitBucket(http.MethodGet, "/api/events"); got != limiterBucketRead {
		t.Fatalf("expected read bucket for GET, got %q", got)
	}
}

func TestRateLimiter_WriteBurstIsolatedFromReadBucket(t *testing.T) {
	r := newRateLimitTestRouter(RateLimiterOptions{
		ReadRPS:     200,
		ReadBurst:   200,
		WriteRPS:    1,
		WriteBurst:  1,
		StreamRPS:   50,
		StreamBurst: 50,
	})

	write429 := 0
	for i := 0; i < 8; i++ {
		resp := performRateLimitRequest(r, http.MethodPost, "/api/events")
		if resp.Code == http.StatusTooManyRequests {
			write429++
		}
	}
	if write429 == 0 {
		t.Fatalf("expected write requests to be rate-limited")
	}

	for i := 0; i < 8; i++ {
		resp := performRateLimitRequest(r, http.MethodGet, "/healthz")
		if resp.Code != http.StatusOK {
			t.Fatalf("expected read request to remain allowed, got %d", resp.Code)
		}
	}
}

func TestRateLimiter_StreamBucketIsolatedFromReadBucket(t *testing.T) {
	r := newRateLimitTestRouter(RateLimiterOptions{
		ReadRPS:     200,
		ReadBurst:   200,
		WriteRPS:    200,
		WriteBurst:  200,
		StreamRPS:   1,
		StreamBurst: 1,
	})

	stream429 := 0
	for i := 0; i < 8; i++ {
		resp := performRateLimitRequest(r, http.MethodGet, "/api/events/sample/long-poll")
		if resp.Code == http.StatusTooManyRequests {
			stream429++
		}
	}
	if stream429 == 0 {
		t.Fatalf("expected stream requests to be rate-limited")
	}

	for i := 0; i < 8; i++ {
		resp := performRateLimitRequest(r, http.MethodGet, "/healthz")
		if resp.Code != http.StatusOK {
			t.Fatalf("expected regular read request to remain allowed, got %d", resp.Code)
		}
	}
}
