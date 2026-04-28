package middleware

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
)

func setupCSRFRouter(origins []string) *gin.Engine {
	gin.SetMode(gin.TestMode)
	r := gin.New()
	r.Use(CSRFOriginCheck(origins))
	r.POST("/api/test", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"ok": true})
	})
	r.GET("/api/test", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"ok": true})
	})
	return r
}

func csrfRequest(method, path string, headers map[string]string) *httptest.ResponseRecorder {
	r := setupCSRFRouter([]string{"https://whenwemeet.app"})
	req := httptest.NewRequest(method, path, nil)
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	req.AddCookie(&http.Cookie{Name: "when2plan_org_test", Value: "tok"})
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	return w
}

func TestCSRF_GETAlwaysAllowed(t *testing.T) {
	w := csrfRequest("GET", "/api/test", map[string]string{
		"Sec-Fetch-Site": "cross-site",
	})
	if w.Code != 200 {
		t.Fatalf("expected 200 for GET, got %d", w.Code)
	}
}

func TestCSRF_SameOriginAllowed(t *testing.T) {
	w := csrfRequest("POST", "/api/test", map[string]string{
		"Sec-Fetch-Site": "same-origin",
	})
	if w.Code != 200 {
		t.Fatalf("expected 200, got %d", w.Code)
	}
}

func TestCSRF_CrossSiteBlocked(t *testing.T) {
	w := csrfRequest("POST", "/api/test", map[string]string{
		"Sec-Fetch-Site": "cross-site",
	})
	if w.Code != 403 {
		t.Fatalf("expected 403 for cross-site, got %d", w.Code)
	}
}

func TestCSRF_OriginFallback_AllowedOrigin(t *testing.T) {
	w := csrfRequest("POST", "/api/test", map[string]string{
		"Origin": "https://whenwemeet.app",
	})
	if w.Code != 200 {
		t.Fatalf("expected 200 for allowed origin, got %d", w.Code)
	}
}

func TestCSRF_OriginFallback_BlockedOrigin(t *testing.T) {
	w := csrfRequest("POST", "/api/test", map[string]string{
		"Origin": "https://evil.com",
	})
	if w.Code != 403 {
		t.Fatalf("expected 403 for blocked origin, got %d", w.Code)
	}
}

func TestCSRF_NoCookies_Allowed(t *testing.T) {
	r := setupCSRFRouter([]string{"https://whenwemeet.app"})
	req := httptest.NewRequest("POST", "/api/test", nil)
	req.Header.Set("Sec-Fetch-Site", "cross-site")
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	if w.Code != 200 {
		t.Fatalf("expected 200 when no cookies, got %d", w.Code)
	}
}
