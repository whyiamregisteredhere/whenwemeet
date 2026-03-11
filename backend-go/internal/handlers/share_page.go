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
  <body style="background:#f3f8f6; color:#0f172a;">
    <main style="font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; margin: 48px auto; max-width: 640px; padding: 0 16px;">
      <section style="background:white; border:1px solid #cceadc; border-radius:20px; box-shadow:0 20px 50px rgba(15,23,42,0.08); padding:28px;">
      <p style="margin:0 0 10px;">
        <span style="display:inline-flex; align-items:center; padding:6px 10px; border-radius:999px; border:1px solid #a7f3d0; background:#ecfdf5; color:#047857; font-size:12px; font-weight:700;">
          {{ .StatusLine }}
        </span>
      </p>
      <h1 style="font-size: 30px; line-height:1.1; margin: 0 0 12px;">{{ .Title }}</h1>
      <p style="font-size: 16px; line-height: 1.6; color: #334155; margin: 0 0 12px;">{{ .Description }}</p>
      <p style="margin:0 0 20px; color:#475569; font-size:13px;">Vote in your local time. No sign-up required for participants.</p>
      <a href="{{ .RedirectURL }}" style="display:inline-block; padding:12px 16px; background:#059669; color:white; border-radius:10px; text-decoration:none; font-weight:700;">
        {{ .CTALabel }}
      </a>
      <p style="margin-top:14px; color:#64748b; font-size:12px;">Redirecting now...</p>
      </section>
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
		Description:  "Find a time that works across timezones in minutes. Vote in your local time with one shared link.",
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
			data.Description = fmt.Sprintf("Final answer: %s. Open to view it in your timezone and add it to calendar.", finalizedSlotSummary(view))
			data.CTALabel = "View final answer"
		} else {
			data.StatusLine = fmt.Sprintf("%s · Voting open", modeLabel)
			if participantCount > 0 {
				data.Description = fmt.Sprintf("%d people already responded. Add your availability in your local time in one tap.", participantCount)
			} else {
				data.Description = "Vote in your local time with one shared link. No sign-up required for participants."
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
