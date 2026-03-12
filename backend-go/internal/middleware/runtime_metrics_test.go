package middleware

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
)

func TestRuntimeMetrics_TracksTotalsAndLast5xx(t *testing.T) {
	gin.SetMode(gin.TestMode)
	metrics := NewRuntimeMetrics(RuntimeMetricsOptions{})
	r := gin.New()
	r.Use(metrics.Middleware())
	r.GET("/ok", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"ok": true})
	})
	r.GET("/bad", func(c *gin.Context) {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "boom"})
	})

	reqOK := httptest.NewRequest(http.MethodGet, "/ok", nil)
	wOK := httptest.NewRecorder()
	r.ServeHTTP(wOK, reqOK)
	if wOK.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", wOK.Code)
	}

	reqBad := httptest.NewRequest(http.MethodGet, "/bad", nil)
	wBad := httptest.NewRecorder()
	r.ServeHTTP(wBad, reqBad)
	if wBad.Code != http.StatusInternalServerError {
		t.Fatalf("expected 500, got %d", wBad.Code)
	}

	snap := metrics.Snapshot()
	if snap.TotalRequests != 2 {
		t.Fatalf("expected total requests 2, got %d", snap.TotalRequests)
	}
	if snap.Total5xx != 1 {
		t.Fatalf("expected total 5xx 1, got %d", snap.Total5xx)
	}
	if len(snap.Last5xx) == 0 {
		t.Fatalf("expected last5xx to contain an entry")
	}
	if snap.Last5xx[0].Path != "/bad" {
		t.Fatalf("expected /bad in last5xx, got %q", snap.Last5xx[0].Path)
	}
}

func TestRuntimeMetrics_ShouldShedStreamWhenInFlightThresholdReached(t *testing.T) {
	gin.SetMode(gin.TestMode)
	metrics := NewRuntimeMetrics(RuntimeMetricsOptions{
		StreamShedInFlightThreshold: 1,
	})
	r := gin.New()
	r.Use(metrics.Middleware())
	block := make(chan struct{})
	r.GET("/block", func(c *gin.Context) {
		<-block
		c.JSON(http.StatusOK, gin.H{"ok": true})
	})

	done := make(chan struct{})
	go func() {
		defer close(done)
		req := httptest.NewRequest(http.MethodGet, "/block", nil)
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)
	}()

	waitDeadline := time.After(2 * time.Second)
	for {
		if metrics.ShouldShedStream() {
			break
		}
		select {
		case <-waitDeadline:
			t.Fatalf("timed out waiting for in-flight request")
		default:
			time.Sleep(5 * time.Millisecond)
		}
	}

	close(block)
	select {
	case <-done:
	case <-time.After(2 * time.Second):
		t.Fatalf("blocked request did not complete")
	}
}
