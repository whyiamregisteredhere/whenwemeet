package middleware

import (
	"crypto/rand"
	"encoding/base64"
	"fmt"
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"
)

const cspNonceKey = "csp_nonce"

func SecurityHeaders() gin.HandlerFunc {
	return func(c *gin.Context) {
		headers := c.Writer.Header()
		headers.Set("X-Content-Type-Options", "nosniff")
		headers.Set("X-Frame-Options", "DENY")
		headers.Set("Referrer-Policy", "strict-origin-when-cross-origin")
		headers.Set("Permissions-Policy", "camera=(), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), payment=(), usb=()")
		if headers.Get("Content-Security-Policy") == "" {
			nonce := generateCSPNonce()
			c.Set(cspNonceKey, nonce)
			csp := fmt.Sprintf(
				"default-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; object-src 'none'; "+
					"script-src 'self' 'nonce-%s' https://challenges.cloudflare.com; "+
					"style-src 'self' 'unsafe-inline'; "+
					"img-src 'self' data: https:; "+
					"connect-src 'self' https://challenges.cloudflare.com; "+
					"frame-src https://challenges.cloudflare.com; "+
					"font-src 'self' data:",
				nonce)
			headers.Set("Content-Security-Policy", csp)
		}
		if isSecureRequest(c.Request) {
			headers.Set("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
		}
		c.Next()
	}
}

// CSPNonce retrieves the per-request nonce stored by SecurityHeaders.
func CSPNonce(c *gin.Context) string {
	if v, ok := c.Get(cspNonceKey); ok {
		return v.(string)
	}
	return ""
}

func generateCSPNonce() string {
	b := make([]byte, 16)
	rand.Read(b)
	return base64.StdEncoding.EncodeToString(b)
}

func isSecureRequest(r *http.Request) bool {
	if r == nil {
		return false
	}
	if r.TLS != nil {
		return true
	}
	return strings.EqualFold(strings.TrimSpace(r.Header.Get("X-Forwarded-Proto")), "https")
}
