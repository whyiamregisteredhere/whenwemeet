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
    <meta property="og:description" content="{{ .Description }}" />
    <meta property="og:url" content="{{ .OGURL }}" />
    <meta property="og:image" content="{{ .OGImageURL }}" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="{{ .Title }}" />
    <meta name="twitter:description" content="{{ .Description }}" />
    <meta name="twitter:image" content="{{ .OGImageURL }}" />
    <meta http-equiv="refresh" content="0;url={{ .RedirectURL }}" />
  </head>
  <body>
    <main style="font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; margin: 48px auto; max-width: 560px; padding: 0 16px;">
      <h1 style="font-size: 24px; margin: 0 0 12px;">{{ .Title }}</h1>
      <p style="font-size: 15px; line-height: 1.5; color: #334155; margin: 0 0 16px;">{{ .Description }}</p>
      <a href="{{ .RedirectURL }}" style="display:inline-block; padding:10px 14px; background:#059669; color:white; border-radius:8px; text-decoration:none; font-weight:600;">
        Open poll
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
		Description:  "Find a time that works across timezones with a shared visual schedule.",
		CanonicalURL: canonicalURL,
		OGURL:        canonicalURL,
		OGImageURL:   ogImageURL,
		RedirectURL:  redirectURL,
		Robots:       "index,follow",
	}

	view, err := h.svc.GetEvent(c.Request.Context(), slug, "", "", "", "expanded")
	if err != nil {
		data.Title = "Poll unavailable | whenwemeet.io"
		data.Description = "This poll link is no longer available."
		data.Robots = "noindex,nofollow"
		data.RedirectURL = base + "/"
		if errors.Is(err, repository.ErrNotFound) {
			status = http.StatusNotFound
		} else {
			status = http.StatusInternalServerError
		}
	} else {
		participantCount := len(view.Participants)
		if participantCount > 0 {
			data.Description = fmt.Sprintf("%d participants already responded. Add your availability now.", participantCount)
		}
		data.Title = fmt.Sprintf("%s | whenwemeet.io", strings.TrimSpace(view.Event.Title))
	}

	c.Header("Content-Type", "text/html; charset=utf-8")
	c.Status(status)
	if err := sharePageTemplate.Execute(c.Writer, data); err != nil {
		c.String(http.StatusInternalServerError, "failed to render share page")
	}
}
