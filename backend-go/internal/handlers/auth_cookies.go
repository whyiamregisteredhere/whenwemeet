package handlers

import (
	"encoding/base64"
	"encoding/json"
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"
)

const authCookieMaxAgeDays = 3650

type participantAuthCookieValue struct {
	ParticipantID string `json:"participant_id"`
	EditToken     string `json:"edit_token"`
}

func encodeAuthCookieValue(raw string) string {
	return base64.RawURLEncoding.EncodeToString([]byte(raw))
}

func decodeAuthCookieValue(raw string) string {
	decoded, err := base64.RawURLEncoding.DecodeString(strings.TrimSpace(raw))
	if err != nil {
		return ""
	}
	return string(decoded)
}

func authCookieSecure(c *gin.Context) bool {
	if c.Request != nil && c.Request.TLS != nil {
		return true
	}
	return strings.EqualFold(strings.TrimSpace(c.GetHeader("X-Forwarded-Proto")), "https")
}

func authCookieName(prefix, slug string) string {
	return prefix + slug
}

func authCookieOptions(c *gin.Context, value string) *http.Cookie {
	return &http.Cookie{
		Name:     "",
		Value:    value,
		Path:     "/",
		MaxAge:   authCookieMaxAgeDays * 24 * 60 * 60,
		HttpOnly: true,
		Secure:   authCookieSecure(c),
		SameSite: http.SameSiteLaxMode,
	}
}

func setAuthCookie(c *gin.Context, name string, value string) {
	cookie := authCookieOptions(c, value)
	cookie.Name = name
	http.SetCookie(c.Writer, cookie)
}

func readCookie(c *gin.Context, name string) string {
	cookie, err := c.Request.Cookie(name)
	if err != nil {
		return ""
	}
	return strings.TrimSpace(cookie.Value)
}

func organizerAuthCookieName(slug string) string {
	return authCookieName("when2plan_org_", slug)
}

func participantAuthCookieName(slug string) string {
	return authCookieName("when2plan_part_", slug)
}

func writeOrganizerAuthCookie(c *gin.Context, slug string, token string) {
	if strings.TrimSpace(token) == "" {
		return
	}
	setAuthCookie(c, organizerAuthCookieName(slug), encodeAuthCookieValue(token))
}

func writeParticipantAuthCookie(c *gin.Context, slug string, participantID string, editToken string) {
	if strings.TrimSpace(participantID) == "" || strings.TrimSpace(editToken) == "" {
		return
	}
	payload, err := json.Marshal(participantAuthCookieValue{
		ParticipantID: strings.TrimSpace(participantID),
		EditToken:     strings.TrimSpace(editToken),
	})
	if err != nil {
		return
	}
	setAuthCookie(c, participantAuthCookieName(slug), encodeAuthCookieValue(string(payload)))
}

func organizerTokenFromRequest(c *gin.Context, slug string, explicitToken string) string {
	if token := strings.TrimSpace(explicitToken); token != "" {
		return token
	}
	if token := decodeAuthCookieValue(readCookie(c, organizerAuthCookieName(slug))); token != "" {
		return token
	}
	return strings.TrimSpace(c.GetHeader("X-Organizer-Token"))
}

func participantAuthFromRequest(c *gin.Context, slug string, participantID string, editToken string) (string, string) {
	trimmedParticipantID := strings.TrimSpace(participantID)
	trimmedEditToken := strings.TrimSpace(editToken)
	if trimmedParticipantID != "" && trimmedEditToken != "" {
		return trimmedParticipantID, trimmedEditToken
	}
	if raw := decodeAuthCookieValue(readCookie(c, participantAuthCookieName(slug))); raw != "" {
		var parsed participantAuthCookieValue
		if err := json.Unmarshal([]byte(raw), &parsed); err == nil {
			if strings.TrimSpace(parsed.ParticipantID) != "" && strings.TrimSpace(parsed.EditToken) != "" {
				return strings.TrimSpace(parsed.ParticipantID), strings.TrimSpace(parsed.EditToken)
			}
		}
	}
	return trimmedParticipantID, trimmedEditToken
}
