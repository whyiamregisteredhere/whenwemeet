package middleware

import (
	"net/http"
	"net/url"
	"strings"

	"github.com/gin-gonic/gin"
)

// CSRFOriginCheck rejects cross-origin state-changing requests that carry
// cookies. This is defense-in-depth on top of SameSite=Lax cookies.
// Safe methods (GET, HEAD, OPTIONS) are always allowed.
func CSRFOriginCheck(allowedOrigins []string) gin.HandlerFunc {
	allowed := make(map[string]bool, len(allowedOrigins))
	for _, o := range allowedOrigins {
		u, err := url.Parse(strings.TrimSpace(o))
		if err == nil && u.Host != "" {
			allowed[strings.ToLower(u.Host)] = true
		}
	}

	return func(c *gin.Context) {
		switch c.Request.Method {
		case http.MethodGet, http.MethodHead, http.MethodOptions:
			c.Next()
			return
		}

		// If no cookies are present, this is not a cookie-authenticated
		// request — skip the check (API tokens in headers are not
		// vulnerable to CSRF).
		if len(c.Request.Cookies()) == 0 {
			c.Next()
			return
		}

		// Sec-Fetch-Site is the most reliable signal (set by browsers,
		// cannot be forged from another origin).
		if sfs := c.GetHeader("Sec-Fetch-Site"); sfs != "" {
			switch sfs {
			case "same-origin", "same-site", "none":
				c.Next()
				return
			default:
				c.AbortWithStatusJSON(http.StatusForbidden, gin.H{"error": "cross-origin request blocked"})
				return
			}
		}

		// Fallback: check Origin header.
		origin := c.GetHeader("Origin")
		if origin == "" || origin == "null" {
			// No Origin header on a state-changing request with cookies
			// is suspicious but can happen with old browsers.
			// Allow it — SameSite=Lax is the primary defense.
			c.Next()
			return
		}

		u, err := url.Parse(origin)
		if err != nil || u.Host == "" {
			c.AbortWithStatusJSON(http.StatusForbidden, gin.H{"error": "invalid origin"})
			return
		}
		if !allowed[strings.ToLower(u.Host)] {
			c.AbortWithStatusJSON(http.StatusForbidden, gin.H{"error": "cross-origin request blocked"})
			return
		}

		c.Next()
	}
}
