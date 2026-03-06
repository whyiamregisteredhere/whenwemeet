package handlers

import (
	"context"
	"fmt"
	"log"
	"net/smtp"
	"net/url"
	"os"
	"strings"
	"time"

	"commontime-go/internal/service"
	"commontime-go/internal/utils"
)

type finalizeEmailSender interface {
	Enabled() bool
	Send(to string, subject string, body string) error
}

type noopFinalizeEmailSender struct{}

func (n *noopFinalizeEmailSender) Enabled() bool { return false }
func (n *noopFinalizeEmailSender) Send(_ string, _ string, _ string) error {
	return nil
}

type smtpFinalizeEmailSender struct {
	from string
	addr string
	host string
	auth smtp.Auth
}

func (s *smtpFinalizeEmailSender) Enabled() bool {
	return s != nil && strings.TrimSpace(s.from) != "" && strings.TrimSpace(s.addr) != ""
}

func (s *smtpFinalizeEmailSender) Send(to string, subject string, body string) error {
	if !s.Enabled() {
		return nil
	}
	recipient := strings.TrimSpace(to)
	if recipient == "" {
		return nil
	}

	message := strings.Join([]string{
		fmt.Sprintf("From: %s", s.from),
		fmt.Sprintf("To: %s", recipient),
		fmt.Sprintf("Subject: %s", subject),
		"MIME-Version: 1.0",
		"Content-Type: text/plain; charset=UTF-8",
		"",
		body,
	}, "\r\n")

	return smtp.SendMail(s.addr, s.auth, s.from, []string{recipient}, []byte(message))
}

func envBoolEnabled(key string) bool {
	switch strings.ToLower(strings.TrimSpace(os.Getenv(key))) {
	case "1", "true", "yes", "on":
		return true
	default:
		return false
	}
}

func newFinalizeEmailSenderFromEnv() finalizeEmailSender {
	if !envBoolEnabled("GO_FINALIZE_EMAIL_NOTIFICATIONS_ENABLED") {
		return &noopFinalizeEmailSender{}
	}

	from := strings.TrimSpace(os.Getenv("GO_FINALIZE_EMAIL_FROM"))
	host := strings.TrimSpace(os.Getenv("GO_FINALIZE_EMAIL_SMTP_HOST"))
	port := strings.TrimSpace(os.Getenv("GO_FINALIZE_EMAIL_SMTP_PORT"))
	if port == "" {
		port = "587"
	}
	if from == "" || host == "" {
		log.Printf("finalize email notifications disabled: missing GO_FINALIZE_EMAIL_FROM or GO_FINALIZE_EMAIL_SMTP_HOST")
		return &noopFinalizeEmailSender{}
	}

	username := strings.TrimSpace(os.Getenv("GO_FINALIZE_EMAIL_SMTP_USERNAME"))
	password := strings.TrimSpace(os.Getenv("GO_FINALIZE_EMAIL_SMTP_PASSWORD"))

	var auth smtp.Auth
	if username != "" || password != "" {
		auth = smtp.PlainAuth("", username, password, host)
	}

	return &smtpFinalizeEmailSender{
		from: from,
		host: host,
		addr: host + ":" + port,
		auth: auth,
	}
}

func googleCalendarAddURL(title string, slotStartUTC string, slotDurationMinutes int, timezone string) string {
	start, err := time.Parse(time.RFC3339, strings.TrimSpace(slotStartUTC))
	if err != nil {
		return ""
	}
	end := start.Add(time.Duration(slotDurationMinutes) * time.Minute)
	link := url.URL{
		Scheme: "https",
		Host:   "calendar.google.com",
		Path:   "/calendar/render",
	}
	query := link.Query()
	query.Set("action", "TEMPLATE")
	query.Set("text", title)
	query.Set("dates", start.UTC().Format("20060102T150405Z")+"/"+end.UTC().Format("20060102T150405Z"))
	query.Set("ctz", timezone)
	link.RawQuery = query.Encode()
	return link.String()
}

func outlookCalendarAddURL(title string, slotStartUTC string, slotDurationMinutes int) string {
	start, err := time.Parse(time.RFC3339, strings.TrimSpace(slotStartUTC))
	if err != nil {
		return ""
	}
	end := start.Add(time.Duration(slotDurationMinutes) * time.Minute)
	link := url.URL{
		Scheme: "https",
		Host:   "outlook.live.com",
		Path:   "/calendar/0/deeplink/compose",
	}
	query := link.Query()
	query.Set("path", "/calendar/action/compose")
	query.Set("rru", "addevent")
	query.Set("subject", title)
	query.Set("startdt", start.UTC().Format(time.RFC3339))
	query.Set("enddt", end.UTC().Format(time.RFC3339))
	link.RawQuery = query.Encode()
	return link.String()
}

func collectLockedStarts(view service.EventView) []string {
	if len(view.Event.LockedSlotStartUTCList) > 0 {
		out := make([]string, 0, len(view.Event.LockedSlotStartUTCList))
		for _, slotStart := range view.Event.LockedSlotStartUTCList {
			trimmed := strings.TrimSpace(slotStart)
			if trimmed != "" {
				out = append(out, trimmed)
			}
		}
		return out
	}
	if view.Event.LockedSlotStartUTC != nil {
		trimmed := strings.TrimSpace(*view.Event.LockedSlotStartUTC)
		if trimmed != "" {
			return []string{trimmed}
		}
	}
	return nil
}

func formatLockedSlotsForParticipant(view service.EventView, participantTimezone string) []string {
	loc, err := utils.ParseTimezone(strings.TrimSpace(participantTimezone))
	if err != nil {
		loc = time.UTC
	}
	lockedStarts := collectLockedStarts(view)
	formatted := make([]string, 0, len(lockedStarts))
	for index, slotStart := range lockedStarts {
		startUTC, parseErr := time.Parse(time.RFC3339, slotStart)
		if parseErr != nil {
			continue
		}
		endUTC := startUTC.Add(time.Duration(view.Event.SlotDurationMins) * time.Minute)
		if index == 0 && view.Event.LockedSlotEndUTC != nil {
			if parsedEnd, err := time.Parse(time.RFC3339, strings.TrimSpace(*view.Event.LockedSlotEndUTC)); err == nil && parsedEnd.After(startUTC) {
				endUTC = parsedEnd
			}
		}
		startLocal := startUTC.In(loc)
		endLocal := endUTC.In(loc)
		formatted = append(formatted, fmt.Sprintf("%s - %s", startLocal.Format("Mon Jan 2, 2006 15:04"), endLocal.Format("15:04 MST")))
	}
	return formatted
}

func buildFinalizeEmail(view service.EventView, appBaseURL string, participantTimezone string) (string, string) {
	baseURL := strings.TrimRight(strings.TrimSpace(appBaseURL), "/")
	if baseURL == "" {
		baseURL = "https://whenwemeet.io"
	}
	slug := strings.TrimSpace(view.Event.Slug)
	eventURL := fmt.Sprintf("%s/e/%s", baseURL, url.PathEscape(slug))
	shareURL := fmt.Sprintf("%s/s/%s", baseURL, url.PathEscape(slug))
	icsDownloadURL := fmt.Sprintf("%s/api/events/%s/ics", baseURL, url.PathEscape(slug))

	lockedStarts := collectLockedStarts(view)
	subject := fmt.Sprintf("Finalized: %s", view.Event.Title)
	lines := []string{
		fmt.Sprintf("The poll \"%s\" has been finalized.", view.Event.Title),
		"",
	}

	if len(lockedStarts) > 0 {
		lines = append(lines, fmt.Sprintf("Your timezone: %s", participantTimezone))
		lines = append(lines, "Selected time:")
		for _, slot := range formatLockedSlotsForParticipant(view, participantTimezone) {
			lines = append(lines, "- "+slot)
		}
		lines = append(lines, "")
		googleURL := googleCalendarAddURL(view.Event.Title, lockedStarts[0], view.Event.SlotDurationMins, participantTimezone)
		outlookURL := outlookCalendarAddURL(view.Event.Title, lockedStarts[0], view.Event.SlotDurationMins)
		if googleURL != "" {
			lines = append(lines, "Add to Google Calendar: "+googleURL)
		}
		if outlookURL != "" {
			lines = append(lines, "Add to Outlook Calendar: "+outlookURL)
		}
		lines = append(lines, "Download ICS: "+icsDownloadURL)
	} else {
		subject = fmt.Sprintf("Finalized (no selected time): %s", view.Event.Title)
		lines = append(lines, "This poll was finalized without selecting a specific final time.")
	}

	lines = append(lines, "")
	lines = append(lines, "Open event: "+eventURL)
	lines = append(lines, "Share page: "+shareURL)

	return subject, strings.Join(lines, "\n")
}

func (h *Handler) sendFinalizeNotificationEmails(slug string, organizerToken string, appBaseURL string) {
	if h.finalizeMailer == nil || !h.finalizeMailer.Enabled() {
		return
	}
	token := strings.TrimSpace(organizerToken)
	if token == "" {
		return
	}

	ctx, cancel := context.WithTimeout(context.Background(), 25*time.Second)
	defer cancel()

	view, err := h.loadOrganizerEventView(ctx, slug, token)
	if err != nil {
		log.Printf("finalize notifications skipped for %s: %v", slug, err)
		return
	}
	if !view.Event.IsLocked {
		return
	}

	recipientsSent := 0
	for _, participant := range view.Participants {
		if !participant.NotifyOnFinalize {
			continue
		}
		email := strings.ToLower(strings.TrimSpace(participant.NotificationEmail))
		if email == "" {
			continue
		}
		subject, body := buildFinalizeEmail(view, appBaseURL, participant.Timezone)
		if err := h.finalizeMailer.Send(email, subject, body); err != nil {
			log.Printf("failed to send finalize notification for %s to %s: %v", slug, email, err)
			continue
		}
		recipientsSent++
	}
	if recipientsSent > 0 {
		log.Printf("finalize notifications sent for %s: %d recipient(s)", slug, recipientsSent)
	}
}
