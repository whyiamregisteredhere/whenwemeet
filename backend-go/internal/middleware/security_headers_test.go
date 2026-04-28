package middleware

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
)

func TestSecurityHeaders_SetsDefaultHeaders(t *testing.T) {
	gin.SetMode(gin.TestMode)
	r := gin.New()
	r.Use(SecurityHeaders())
	r.GET("/ok", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"status": "ok"})
	})

	req := httptest.NewRequest(http.MethodGet, "/ok", nil)
	resp := httptest.NewRecorder()
	r.ServeHTTP(resp, req)

	headers := resp.Result().Header
	if got := headers.Get("X-Content-Type-Options"); got != "nosniff" {
		t.Fatalf("expected nosniff header, got %q", got)
	}
	if got := headers.Get("X-Frame-Options"); got != "DENY" {
		t.Fatalf("expected deny frame header, got %q", got)
	}
	if got := headers.Get("Referrer-Policy"); got == "" {
		t.Fatalf("expected referrer policy header")
	}
	if got := headers.Get("Permissions-Policy"); got == "" {
		t.Fatalf("expected permissions policy header")
	}
	if got := headers.Get("Content-Security-Policy"); got == "" {
		t.Fatalf("expected content security policy header")
	}
	if got := headers.Get("Strict-Transport-Security"); got != "" {
		t.Fatalf("did not expect HSTS on insecure request, got %q", got)
	}
}

func TestSecurityHeaders_SetsHSTSOnSecureRequests(t *testing.T) {
	gin.SetMode(gin.TestMode)
	r := gin.New()
	r.Use(SecurityHeaders())
	r.GET("/ok", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"status": "ok"})
	})

	req := httptest.NewRequest(http.MethodGet, "/ok", nil)
	req.Header.Set("X-Forwarded-Proto", "https")
	resp := httptest.NewRecorder()
	r.ServeHTTP(resp, req)

	if got := resp.Result().Header.Get("Strict-Transport-Security"); got == "" {
		t.Fatalf("expected HSTS header on secure request")
	}
}

func TestSecurityHeaders_CSPContainsNonceNotUnsafeInline(t *testing.T) {
	gin.SetMode(gin.TestMode)
	r := gin.New()
	r.Use(SecurityHeaders())

	var nonce string
	r.GET("/ok", func(c *gin.Context) {
		nonce = CSPNonce(c)
		c.JSON(http.StatusOK, gin.H{"status": "ok"})
	})

	req := httptest.NewRequest(http.MethodGet, "/ok", nil)
	resp := httptest.NewRecorder()
	r.ServeHTTP(resp, req)

	csp := resp.Result().Header.Get("Content-Security-Policy")
	if !strings.Contains(csp, "'nonce-"+nonce+"'") {
		t.Fatalf("CSP missing nonce, got %q", csp)
	}
	if strings.Contains(csp, "'unsafe-inline'") && strings.Contains(csp, "script-src") {
		// style-src still allows unsafe-inline; only check script-src portion
		scriptSrc := ""
		for _, part := range strings.Split(csp, ";") {
			if strings.Contains(part, "script-src") {
				scriptSrc = part
				break
			}
		}
		if strings.Contains(scriptSrc, "'unsafe-inline'") {
			t.Fatalf("script-src should not contain unsafe-inline, got %q", scriptSrc)
		}
	}
	if nonce == "" {
		t.Fatal("expected non-empty nonce")
	}
}
