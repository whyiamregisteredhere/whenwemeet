package handlers

import (
	"errors"
	"fmt"
	"html/template"
	"net/http"
	"strings"

	"commontime-go/internal/repository"

	"github.com/gin-gonic/gin"
)

type sharePageTemplateData struct {
	Title        string
	Description  string
	StatusLine   string
	CTALabel     string
	CanonicalURL string
	OGURL        string
	OGImageURL   string
	RedirectURL  string
	Robots       string
}

var sharePageTemplate = template.Must(template.New("share_page").Parse(`<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>{{ .Title }}</title>
    <meta name="description" content="{{ .Description }}" />
    <meta name="robots" content="{{ .Robots }}" />
    <link rel="canonical" href="{{ .CanonicalURL }}" />
    <meta property="og:title" content="{{ .Title }}" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="whenwemeet.io" />
    <meta property="og:description" content="{{ .Description }}" />
    <meta property="og:url" content="{{ .OGURL }}" />
    <meta property="og:image" content="{{ .OGImageURL }}" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="{{ .Title }}" />
    <meta name="twitter:description" content="{{ .Description }}" />
    <meta name="twitter:image" content="{{ .OGImageURL }}" />
    <meta name="twitter:url" content="{{ .OGURL }}" />
    <meta http-equiv="refresh" content="0;url={{ .RedirectURL }}" />
  </head>
  <body>
    <main style="font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; margin: 48px auto; max-width: 560px; padding: 0 16px;">
      <h1 style="font-size: 24px; margin: 0 0 12px;">{{ .Title }}</h1>
      <p style="margin: 0 0 10px; color: #0f766e; font-size: 13px; font-weight: 600;">{{ .StatusLine }}</p>
      <p style="font-size: 15px; line-height: 1.5; color: #334155; margin: 0 0 16px;">{{ .Description }}</p>
      <a href="{{ .RedirectURL }}" style="display:inline-block; padding:10px 14px; background:#059669; color:white; border-radius:8px; text-decoration:none; font-weight:600;">
        {{ .CTALabel }}
      </a>
      <p style="margin-top:12px; color:#64748b; font-size:12px;">Redirecting...</p>
    </main>
    <script>window.location.replace({{ printf "%q" .RedirectURL }});</script>
  </body>
</html>`))

func (h *Handler) sharePage(c *gin.Context) {
	slug := strings.TrimSpace(c.Param("slug"))
	if slug == "" {
		c.String(http.StatusBadRequest, "invalid slug")
		return
	}

	base := strings.TrimSuffix(baseURL(c), "/")
	canonicalURL := fmt.Sprintf("%s/s/%s", base, slug)
	redirectURL := fmt.Sprintf("%s/e/%s", base, slug)
	ogImageURL := fmt.Sprintf("%s/og/events/%s.png", base, slug)

	status := http.StatusOK
	data := sharePageTemplateData{
		Title:        "whenwemeet.io poll",
		Description:  "Find a time that works across timezones in minutes. No sign-up required for voters.",
		StatusLine:   "Voting open",
		CTALabel:     "Open poll and vote",
		CanonicalURL: canonicalURL,
		OGURL:        canonicalURL,
		OGImageURL:   ogImageURL,
		RedirectURL:  redirectURL,
		Robots:       "noindex,nofollow,noarchive",
	}

	view, err := h.svc.GetEvent(c.Request.Context(), slug, "", "", "", "expanded")
	if err != nil {
		data.Title = "Poll unavailable | whenwemeet.io"
		data.Description = "This poll link is no longer available."
		data.StatusLine = "Unavailable"
		data.CTALabel = "Create new poll"
		data.Robots = "noindex,nofollow,noarchive"
		data.RedirectURL = base + "/"
		if errors.Is(err, repository.ErrNotFound) {
			status = http.StatusNotFound
		} else {
			status = http.StatusInternalServerError
		}
	} else {
		title := strings.TrimSpace(view.Event.Title)
		if title == "" {
			title = "whenwemeet.io poll"
		}
		data.Title = fmt.Sprintf("%s | whenwemeet.io", title)

		participantCount := len(view.Participants)
		modeLabel := "One-time"
		if view.Event.EventType == "recurring" {
			modeLabel = "Recurring"
		}

		if view.Event.IsLocked {
			data.StatusLine = fmt.Sprintf("%s · Final answer ready", modeLabel)
			data.Description = fmt.Sprintf("Final answer: %s. Open to view details in your timezone.", finalizedSlotSummary(view))
			data.CTALabel = "View final answer"
		} else {
			data.StatusLine = fmt.Sprintf("%s · Voting open", modeLabel)
			if participantCount > 0 {
				data.Description = fmt.Sprintf("%d people already responded. Add your availability in one tap.", participantCount)
			}
		}
	}

	c.Header("Content-Type", "text/html; charset=utf-8")
	c.Header("X-Robots-Tag", data.Robots)
	c.Status(status)
	if err := sharePageTemplate.Execute(c.Writer, data); err != nil {
		c.String(http.StatusInternalServerError, "failed to render share page")
	}
}
