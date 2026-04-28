package handlers

import (
	"errors"
	"fmt"
	"html/template"
	"net/http"
	"strings"

	"commontime-go/internal/middleware"
	"commontime-go/internal/repository"

	"github.com/gin-gonic/gin"
)

type sharePageTemplateData struct {
	Title             string
	Description       string
	StatusLine        string
	CTALabel          string
	HelperLine        string
	FactTitle         string
	Facts             []string
	CanonicalURL      string
	OGURL             string
	OGImageURL        string
	RedirectURL       string
	ImmediateRedirect bool
	Robots            string
	Nonce             string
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
    {{ if .ImmediateRedirect }}
      <meta http-equiv="refresh" content="0;url={{ .RedirectURL }}" />
      <script nonce="{{ .Nonce }}">window.location.replace('{{ .RedirectURL | js }}');</script>
    {{ end }}
  </head>
  <body style="background:#f3f8f6; color:#0f172a;">
    <main style="font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; margin: 48px auto; max-width: 560px; padding: 0 16px;">
      <section style="background:white; border:1px solid #dcefe5; border-radius:18px; box-shadow:0 20px 50px rgba(15,23,42,0.08); padding:24px;">
        <p style="margin:0 0 10px; font-size:12px; font-weight:700; letter-spacing:0.08em; text-transform:uppercase; color:#0f766e;">{{ .StatusLine }}</p>
        <h1 style="font-size: 28px; line-height:1.08; margin: 0 0 10px;">{{ .Title }}</h1>
        <p style="font-size: 15px; line-height: 1.6; color: #334155; margin: 0 0 16px;">{{ .Description }}</p>
        {{ if .ImmediateRedirect }}
          <p style="margin:0 0 14px; font-size:13px; line-height:1.5; color:#475569;">{{ .HelperLine }}</p>
        {{ else }}
          <p style="margin:0 0 14px; font-size:13px; line-height:1.5; color:#475569;">{{ .HelperLine }}</p>
        {{ end }}
        <a href="{{ .RedirectURL }}" style="display:inline-block; padding:12px 16px; background:#059669; color:white; border-radius:10px; text-decoration:none; font-weight:700;">
          {{ .CTALabel }}
        </a>
      </section>
    </main>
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
		Title:             "whenwemeet.io event",
		Description:       "Find a time that works across timezones in minutes. Open the event and vote in your local time.",
		StatusLine:        "Voting open",
		CTALabel:          "Continue to event",
		HelperLine:        "Redirecting to the event now. If nothing happens, continue manually.",
		CanonicalURL:      canonicalURL,
		OGURL:             canonicalURL,
		OGImageURL:        ogImageURL,
		RedirectURL:       redirectURL,
		ImmediateRedirect: true,
		Robots:            "noindex,nofollow,noarchive",
		Nonce:             middleware.CSPNonce(c),
	}

	view, err := h.svc.GetEvent(c.Request.Context(), slug, "", "", "", "expanded")
	if err != nil {
		data.Title = "Event unavailable | whenwemeet.io"
		data.Description = "This event link is no longer available."
		data.StatusLine = "Unavailable"
		data.CTALabel = "Create new event"
		data.HelperLine = "This link may have expired or been deleted."
		data.Robots = "noindex,nofollow,noarchive"
		data.RedirectURL = base + "/"
		data.ImmediateRedirect = false
		if errors.Is(err, repository.ErrNotFound) {
			status = http.StatusNotFound
		} else {
			status = http.StatusInternalServerError
		}
	} else {
		title := strings.TrimSpace(view.Event.Title)
		if title == "" {
			title = "whenwemeet.io event"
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
			data.CTALabel = "Continue to final answer"
			data.HelperLine = "Redirecting to the final answer now. If nothing happens, continue manually."
		} else {
			data.StatusLine = fmt.Sprintf("%s · Voting open", modeLabel)
			if participantCount > 0 {
				data.Description = fmt.Sprintf("%d people already responded. Add your availability in your local time in one tap.", participantCount)
			} else {
				data.Description = "Open the event and vote in your local time. No sign-up required for participants."
			}
			data.HelperLine = "Redirecting to the event now. If nothing happens, continue manually."
		}
	}

	c.Header("Content-Type", "text/html; charset=utf-8")
	c.Header("X-Robots-Tag", data.Robots)
	c.Status(status)
	if err := sharePageTemplate.Execute(c.Writer, data); err != nil {
		c.String(http.StatusInternalServerError, "failed to render share page")
	}
}
