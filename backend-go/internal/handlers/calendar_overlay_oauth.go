package handlers

import (
	"bytes"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"os"
	"sort"
	"strings"
	"sync"
	"time"

	"commontime-go/internal/repository"

	"github.com/gin-gonic/gin"
)

const (
	calendarOverlayOAuthMessageType = "when2plan_calendar_overlay_oauth"
	oauthProviderGoogle             = "google"
	oauthProviderOutlook            = "outlook"
)

type calendarOAuthProviderConfig struct {
	Provider     string
	ClientID     string
	ClientSecret string
	RedirectURI  string
	AuthURL      string
	TokenURL     string
	Scopes       []string
}

type calendarOAuthProviderStatus struct {
	Enabled            bool     `json:"enabled"`
	Status             string   `json:"status"`
	DisplayName        string   `json:"display_name"`
	SetupHint          string   `json:"setup_hint"`
	MissingRequiredEnv []string `json:"missing_required_env,omitempty"`
}

type calendarOAuthPendingState struct {
	Provider string
	Request  calendarOverlayRequest
	Origin   string
	Expires  time.Time
	EventID  string
}

type calendarOAuthToken struct {
	AccessToken  string
	RefreshToken string
	TokenExpires *time.Time
	Scopes       []string
}

type calendarOAuthService struct {
	mu        sync.Mutex
	providers map[string]calendarOAuthProviderConfig
	pending   map[string]calendarOAuthPendingState
	http      *http.Client
	now       func() time.Time
}

func newCalendarOAuthServiceFromEnv() *calendarOAuthService {
	providers := map[string]calendarOAuthProviderConfig{}

	googleClientID := strings.TrimSpace(os.Getenv("GO_CALENDAR_GOOGLE_CLIENT_ID"))
	googleClientSecret := strings.TrimSpace(os.Getenv("GO_CALENDAR_GOOGLE_CLIENT_SECRET"))
	googleRedirectURI := strings.TrimSpace(os.Getenv("GO_CALENDAR_GOOGLE_REDIRECT_URI"))
	if googleClientID != "" && googleClientSecret != "" && googleRedirectURI != "" {
		providers[oauthProviderGoogle] = calendarOAuthProviderConfig{
			Provider:     oauthProviderGoogle,
			ClientID:     googleClientID,
			ClientSecret: googleClientSecret,
			RedirectURI:  googleRedirectURI,
			AuthURL:      "https://accounts.google.com/o/oauth2/v2/auth",
			TokenURL:     "https://oauth2.googleapis.com/token",
			Scopes:       []string{"https://www.googleapis.com/auth/calendar.readonly"},
		}
	}

	outlookClientID := strings.TrimSpace(os.Getenv("GO_CALENDAR_OUTLOOK_CLIENT_ID"))
	outlookClientSecret := strings.TrimSpace(os.Getenv("GO_CALENDAR_OUTLOOK_CLIENT_SECRET"))
	outlookRedirectURI := strings.TrimSpace(os.Getenv("GO_CALENDAR_OUTLOOK_REDIRECT_URI"))
	if outlookClientID != "" && outlookClientSecret != "" && outlookRedirectURI != "" {
		providers[oauthProviderOutlook] = calendarOAuthProviderConfig{
			Provider:     oauthProviderOutlook,
			ClientID:     outlookClientID,
			ClientSecret: outlookClientSecret,
			RedirectURI:  outlookRedirectURI,
			AuthURL:      "https://login.microsoftonline.com/common/oauth2/v2.0/authorize",
			TokenURL:     "https://login.microsoftonline.com/common/oauth2/v2.0/token",
			Scopes:       []string{"offline_access", "User.Read", "Calendars.Read"},
		}
	}

	return &calendarOAuthService{
		providers: providers,
		pending:   map[string]calendarOAuthPendingState{},
		http:      &http.Client{Timeout: 10 * time.Second},
		now:       time.Now,
	}
}

func normalizeCalendarProvider(raw string) string {
	value := strings.ToLower(strings.TrimSpace(raw))
	switch value {
	case oauthProviderGoogle:
		return oauthProviderGoogle
	case "microsoft", oauthProviderOutlook:
		return oauthProviderOutlook
	default:
		return ""
	}
}

func calendarProviderDisplayName(provider string) string {
	switch provider {
	case oauthProviderGoogle:
		return "Google Calendar"
	case oauthProviderOutlook:
		return "Outlook Calendar"
	default:
		return "Calendar"
	}
}

func calendarProviderRequiredEnv(provider string) []string {
	switch provider {
	case oauthProviderGoogle:
		return []string{
			"GO_CALENDAR_GOOGLE_CLIENT_ID",
			"GO_CALENDAR_GOOGLE_CLIENT_SECRET",
			"GO_CALENDAR_GOOGLE_REDIRECT_URI",
		}
	case oauthProviderOutlook:
		return []string{
			"GO_CALENDAR_OUTLOOK_CLIENT_ID",
			"GO_CALENDAR_OUTLOOK_CLIENT_SECRET",
			"GO_CALENDAR_OUTLOOK_REDIRECT_URI",
		}
	default:
		return nil
	}
}

func (s *calendarOAuthService) provider(provider string) (calendarOAuthProviderConfig, bool) {
	if s == nil {
		return calendarOAuthProviderConfig{}, false
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	cfg, ok := s.providers[provider]
	return cfg, ok
}

func (s *calendarOAuthService) providerStatuses() map[string]calendarOAuthProviderStatus {
	orderedProviders := []string{
		oauthProviderGoogle,
		oauthProviderOutlook,
	}
	out := make(map[string]calendarOAuthProviderStatus, len(orderedProviders))

	configured := map[string]bool{}
	if s != nil {
		s.mu.Lock()
		for provider := range s.providers {
			configured[provider] = true
		}
		s.mu.Unlock()
	}

	for _, provider := range orderedProviders {
		required := calendarProviderRequiredEnv(provider)
		missing := make([]string, 0, len(required))
		for _, envName := range required {
			if strings.TrimSpace(os.Getenv(envName)) == "" {
				missing = append(missing, envName)
			}
		}
		enabled := configured[provider]
		status := "not_configured"
		setupHint := "Server OAuth setup is required."
		if enabled {
			status = "ready"
			setupHint = "OAuth configured. Connect to import busy/free blocks."
			missing = nil
		} else if len(missing) > 0 {
			setupHint = "Set required server environment variables before enabling OAuth."
		}
		out[provider] = calendarOAuthProviderStatus{
			Enabled:            enabled,
			Status:             status,
			DisplayName:        calendarProviderDisplayName(provider),
			SetupHint:          setupHint,
			MissingRequiredEnv: missing,
		}
	}
	return out
}

func (s *calendarOAuthService) putPendingState(provider string, req calendarOverlayRequest, origin string, eventID string) (string, error) {
	if s == nil {
		return "", fmt.Errorf("oauth service unavailable")
	}
	raw := make([]byte, 24)
	if _, err := rand.Read(raw); err != nil {
		return "", err
	}
	state := base64.RawURLEncoding.EncodeToString(raw)

	s.mu.Lock()
	defer s.mu.Unlock()
	now := s.now().UTC()
	for key, pending := range s.pending {
		if now.After(pending.Expires) {
			delete(s.pending, key)
		}
	}
	s.pending[state] = calendarOAuthPendingState{
		Provider: provider,
		Request:  req,
		Origin:   origin,
		Expires:  now.Add(10 * time.Minute),
		EventID:  strings.TrimSpace(eventID),
	}
	return state, nil
}

func (s *calendarOAuthService) takePendingState(state string, provider string) (calendarOAuthPendingState, bool) {
	if s == nil {
		return calendarOAuthPendingState{}, false
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	pending, ok := s.pending[state]
	if !ok {
		return calendarOAuthPendingState{}, false
	}
	delete(s.pending, state)
	if pending.Provider != provider || s.now().UTC().After(pending.Expires) {
		return calendarOAuthPendingState{}, false
	}
	return pending, true
}

func (s *calendarOAuthService) buildAuthorizationURL(cfg calendarOAuthProviderConfig, state string) string {
	values := url.Values{}
	values.Set("client_id", cfg.ClientID)
	values.Set("redirect_uri", cfg.RedirectURI)
	values.Set("response_type", "code")
	values.Set("scope", strings.Join(cfg.Scopes, " "))
	values.Set("state", state)
	switch cfg.Provider {
	case oauthProviderGoogle:
		values.Set("access_type", "online")
		values.Set("prompt", "consent")
		values.Set("include_granted_scopes", "true")
	case oauthProviderOutlook:
		values.Set("response_mode", "query")
	}
	return cfg.AuthURL + "?" + values.Encode()
}

func (h *Handler) calendarOverlayProviders(c *gin.Context) {
	statuses := h.calendarOAuth.providerStatuses()
	c.JSON(http.StatusOK, gin.H{
		"providers": gin.H{
			oauthProviderGoogle:  statuses[oauthProviderGoogle],
			oauthProviderOutlook: statuses[oauthProviderOutlook],
		},
	})
}

func (h *Handler) calendarOverlayOAuthStart(c *gin.Context) {
	provider := normalizeCalendarProvider(c.Param("provider"))
	if provider == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "provider must be google or outlook"})
		return
	}

	cfg, ok := h.calendarOAuth.provider(provider)
	if !ok {
		c.JSON(http.StatusServiceUnavailable, gin.H{"error": "calendar provider not configured"})
		return
	}

	var req calendarOverlayRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid JSON body"})
		return
	}
	validated, _, _, _, err := validateCalendarOverlayRequest(req, false)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	eventID := ""
	if strings.TrimSpace(validated.EventSlug) != "" {
		organizerToken := strings.TrimSpace(validated.OrganizerToken)
		if organizerToken == "" {
			organizerToken = strings.TrimSpace(c.GetHeader("X-Organizer-Token"))
		}
		view, err := h.loadOrganizerEventView(c.Request.Context(), strings.TrimSpace(validated.EventSlug), organizerToken)
		if err != nil {
			h.handleErr(c, err)
			return
		}
		eventID = view.Event.ID
	}

	state, err := h.calendarOAuth.putPendingState(provider, validated, requestOrigin(c), eventID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to start oauth"})
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"provider":          provider,
		"authorization_url": h.calendarOAuth.buildAuthorizationURL(cfg, state),
	})
}

func (h *Handler) calendarOverlayOAuthCallback(c *gin.Context) {
	provider := normalizeCalendarProvider(c.Param("provider"))
	if provider == "" {
		c.String(http.StatusBadRequest, "invalid provider")
		return
	}

	cfg, ok := h.calendarOAuth.provider(provider)
	if !ok {
		h.renderCalendarOAuthPopupResult(c, requestOrigin(c), gin.H{
			"type":     calendarOverlayOAuthMessageType,
			"provider": provider,
			"status":   "error",
			"error":    "calendar provider not configured",
		})
		return
	}

	state := strings.TrimSpace(c.Query("state"))
	pending, ok := h.calendarOAuth.takePendingState(state, provider)
	if !ok {
		h.renderCalendarOAuthPopupResult(c, requestOrigin(c), gin.H{
			"type":     calendarOverlayOAuthMessageType,
			"provider": provider,
			"status":   "error",
			"error":    "invalid or expired calendar connection state",
		})
		return
	}

	if oauthErr := strings.TrimSpace(c.Query("error")); oauthErr != "" {
		h.renderCalendarOAuthPopupResult(c, pending.Origin, gin.H{
			"type":     calendarOverlayOAuthMessageType,
			"provider": provider,
			"status":   "error",
			"error":    oauthErr,
		})
		return
	}

	code := strings.TrimSpace(c.Query("code"))
	if code == "" {
		h.renderCalendarOAuthPopupResult(c, pending.Origin, gin.H{
			"type":     calendarOverlayOAuthMessageType,
			"provider": provider,
			"status":   "error",
			"error":    "missing authorization code",
		})
		return
	}

	token, err := h.calendarOAuth.exchangeToken(cfg, code)
	if err != nil {
		h.renderCalendarOAuthPopupResult(c, pending.Origin, gin.H{
			"type":     calendarOverlayOAuthMessageType,
			"provider": provider,
			"status":   "error",
			"error":    "failed to exchange calendar token",
		})
		return
	}

	validated, location, startMinutes, endMinutes, err := validateCalendarOverlayRequest(pending.Request, false)
	if err != nil {
		h.renderCalendarOAuthPopupResult(c, pending.Origin, gin.H{
			"type":     calendarOverlayOAuthMessageType,
			"provider": provider,
			"status":   "error",
			"error":    err.Error(),
		})
		return
	}

	fetchFrom, fetchTo := overlayFetchWindow(validated, location, h.calendarOAuth.now().UTC())
	intervals, err := h.calendarOAuth.fetchBusyIntervals(cfg, token.AccessToken, fetchFrom, fetchTo)
	if err != nil {
		h.renderCalendarOAuthPopupResult(c, pending.Origin, gin.H{
			"type":     calendarOverlayOAuthMessageType,
			"provider": provider,
			"status":   "error",
			"error":    "failed to load calendar events",
		})
		return
	}

	if pending.EventID != "" {
		accountEmail, _ := h.calendarOAuth.fetchAccountEmail(cfg, token.AccessToken)
		connection, err := h.svc.UpsertCalendarConnection(c.Request.Context(), repository.UpsertCalendarConnectionInput{
			EventID:      pending.EventID,
			Provider:     provider,
			AccountEmail: accountEmail,
			AccessToken:  token.AccessToken,
			RefreshToken: token.RefreshToken,
			TokenExpires: token.TokenExpires,
			Scopes:       token.Scopes,
			Status:       "active",
		})
		if err != nil {
			h.renderCalendarOAuthPopupResult(c, pending.Origin, gin.H{
				"type":     calendarOverlayOAuthMessageType,
				"provider": provider,
				"status":   "error",
				"error":    "failed to persist calendar connection",
			})
			return
		}
		calendars, err := h.calendarOAuth.fetchCalendars(cfg, token.AccessToken)
		if err == nil {
			if err := h.svc.ReplaceCalendarConnectionCalendars(c.Request.Context(), connection.ID, calendars); err != nil {
				h.renderCalendarOAuthPopupResult(c, pending.Origin, gin.H{
					"type":     calendarOverlayOAuthMessageType,
					"provider": provider,
					"status":   "error",
					"error":    "failed to persist calendar selections",
				})
				return
			}
		}
	}

	overlay := buildCalendarOverlayResponse(validated, location, startMinutes, endMinutes, intervals)
	h.renderCalendarOAuthPopupResult(c, pending.Origin, gin.H{
		"type":     calendarOverlayOAuthMessageType,
		"provider": provider,
		"status":   "success",
		"overlay":  overlay,
	})
}

func (h *Handler) renderCalendarOAuthPopupResult(c *gin.Context, origin string, payload gin.H) {
	targetOrigin := strings.TrimSpace(origin)
	if targetOrigin == "" {
		targetOrigin = "*"
	}
	targetJSON, _ := json.Marshal(targetOrigin)
	payloadJSON, _ := json.Marshal(payload)

	c.Header("Content-Type", "text/html; charset=utf-8")
	c.String(http.StatusOK, fmt.Sprintf(`<!doctype html>
<html>
<head><meta charset="utf-8"><title>Calendar connect</title></head>
<body>
<script>
(() => {
  const targetOrigin = %s;
  const payload = %s;
  if (window.opener && !window.opener.closed) {
    window.opener.postMessage(payload, targetOrigin);
  }
  window.close();
})();
</script>
</body>
</html>`, string(targetJSON), string(payloadJSON)))
}

func requestOrigin(c *gin.Context) string {
	origin := strings.TrimSpace(c.GetHeader("Origin"))
	if origin != "" {
		return origin
	}
	referer := strings.TrimSpace(c.GetHeader("Referer"))
	if referer == "" {
		return ""
	}
	parsed, err := url.Parse(referer)
	if err != nil || parsed.Scheme == "" || parsed.Host == "" {
		return ""
	}
	return parsed.Scheme + "://" + parsed.Host
}

func overlayFetchWindow(req calendarOverlayRequest, location *time.Location, nowUTC time.Time) (time.Time, time.Time) {
	if req.EventType == "one_time" {
		var earliest time.Time
		var latest time.Time
		for _, dayKey := range req.DayKeys {
			day, err := time.ParseInLocation("2006-01-02", strings.TrimSpace(dayKey), location)
			if err != nil {
				continue
			}
			if earliest.IsZero() || day.Before(earliest) {
				earliest = day
			}
			dayEnd := day.AddDate(0, 0, 1)
			if latest.IsZero() || dayEnd.After(latest) {
				latest = dayEnd
			}
		}
		if !earliest.IsZero() && !latest.IsZero() {
			return earliest.AddDate(0, 0, -1).UTC(), latest.AddDate(0, 0, 1).UTC()
		}
	}

	localNow := nowUTC.In(location)
	startOfDay := time.Date(localNow.Year(), localNow.Month(), localNow.Day(), 0, 0, 0, 0, location)
	return startOfDay.AddDate(0, 0, -7).UTC(), startOfDay.AddDate(0, 0, 56).UTC()
}

func (s *calendarOAuthService) exchangeToken(cfg calendarOAuthProviderConfig, code string) (calendarOAuthToken, error) {
	form := url.Values{}
	form.Set("client_id", cfg.ClientID)
	form.Set("client_secret", cfg.ClientSecret)
	form.Set("code", code)
	form.Set("redirect_uri", cfg.RedirectURI)
	form.Set("grant_type", "authorization_code")
	if cfg.Provider == oauthProviderOutlook {
		form.Set("scope", strings.Join(cfg.Scopes, " "))
	}

	req, err := http.NewRequest(http.MethodPost, cfg.TokenURL, strings.NewReader(form.Encode()))
	if err != nil {
		return calendarOAuthToken{}, err
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")

	resp, err := s.http.Do(req)
	if err != nil {
		return calendarOAuthToken{}, err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return calendarOAuthToken{}, fmt.Errorf("token exchange failed with status %d", resp.StatusCode)
	}

	var payload struct {
		AccessToken  string `json:"access_token"`
		RefreshToken string `json:"refresh_token"`
		ExpiresIn    int    `json:"expires_in"`
		Scope        string `json:"scope"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&payload); err != nil {
		return calendarOAuthToken{}, err
	}
	if strings.TrimSpace(payload.AccessToken) == "" {
		return calendarOAuthToken{}, fmt.Errorf("missing access token")
	}
	token := calendarOAuthToken{
		AccessToken:  strings.TrimSpace(payload.AccessToken),
		RefreshToken: strings.TrimSpace(payload.RefreshToken),
		Scopes:       cfg.Scopes,
	}
	if scope := strings.TrimSpace(payload.Scope); scope != "" {
		token.Scopes = strings.Fields(scope)
	}
	if payload.ExpiresIn > 0 {
		exp := s.now().UTC().Add(time.Duration(payload.ExpiresIn) * time.Second)
		token.TokenExpires = &exp
	}
	return token, nil
}

func (s *calendarOAuthService) fetchAccountEmail(cfg calendarOAuthProviderConfig, accessToken string) (string, error) {
	switch cfg.Provider {
	case oauthProviderGoogle:
		return s.fetchGoogleAccountEmail(accessToken)
	case oauthProviderOutlook:
		return s.fetchOutlookAccountEmail(accessToken)
	default:
		return "", fmt.Errorf("unknown provider")
	}
}

func (s *calendarOAuthService) fetchGoogleAccountEmail(accessToken string) (string, error) {
	req, err := http.NewRequest(http.MethodGet, "https://www.googleapis.com/oauth2/v3/userinfo", nil)
	if err != nil {
		return "", err
	}
	req.Header.Set("Authorization", "Bearer "+accessToken)

	resp, err := s.http.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return "", fmt.Errorf("google userinfo failed with status %d", resp.StatusCode)
	}

	var payload struct {
		Email string `json:"email"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&payload); err != nil {
		return "", err
	}
	email := strings.ToLower(strings.TrimSpace(payload.Email))
	if email == "" {
		return "", fmt.Errorf("missing google account email")
	}
	return email, nil
}

func (s *calendarOAuthService) fetchOutlookAccountEmail(accessToken string) (string, error) {
	req, err := http.NewRequest(http.MethodGet, "https://graph.microsoft.com/v1.0/me?$select=mail,userPrincipalName", nil)
	if err != nil {
		return "", err
	}
	req.Header.Set("Authorization", "Bearer "+accessToken)

	resp, err := s.http.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return "", fmt.Errorf("outlook user lookup failed with status %d", resp.StatusCode)
	}

	var payload struct {
		Mail              string `json:"mail"`
		UserPrincipalName string `json:"userPrincipalName"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&payload); err != nil {
		return "", err
	}
	email := strings.ToLower(strings.TrimSpace(payload.Mail))
	if email == "" {
		email = strings.ToLower(strings.TrimSpace(payload.UserPrincipalName))
	}
	if email == "" {
		return "", fmt.Errorf("missing outlook account email")
	}
	return email, nil
}

func (s *calendarOAuthService) fetchCalendars(cfg calendarOAuthProviderConfig, accessToken string) ([]repository.CalendarConnectionCalendar, error) {
	switch cfg.Provider {
	case oauthProviderGoogle:
		return s.fetchGoogleCalendars(accessToken)
	case oauthProviderOutlook:
		return s.fetchOutlookCalendars(accessToken)
	default:
		return nil, fmt.Errorf("unknown provider")
	}
}

func defaultCalendarSelections(calendars []repository.CalendarConnectionCalendar) []repository.CalendarConnectionCalendar {
	if len(calendars) == 0 {
		return calendars
	}
	writebackIdx := 0
	for idx := range calendars {
		calendars[idx].SelectedForConflicts = true
		calendars[idx].SelectedForWriteback = false
		if calendars[idx].IsPrimary {
			writebackIdx = idx
		}
	}
	calendars[writebackIdx].SelectedForWriteback = true
	return calendars
}

func (s *calendarOAuthService) fetchGoogleCalendars(accessToken string) ([]repository.CalendarConnectionCalendar, error) {
	pageToken := ""
	seen := map[string]struct{}{}
	calendars := make([]repository.CalendarConnectionCalendar, 0, 8)

	for {
		endpoint := "https://www.googleapis.com/calendar/v3/users/me/calendarList?maxResults=250&minAccessRole=reader&showHidden=false"
		if pageToken != "" {
			endpoint = endpoint + "&pageToken=" + url.QueryEscape(pageToken)
		}
		req, err := http.NewRequest(http.MethodGet, endpoint, nil)
		if err != nil {
			return nil, err
		}
		req.Header.Set("Authorization", "Bearer "+accessToken)

		resp, err := s.http.Do(req)
		if err != nil {
			return nil, err
		}

		var payload struct {
			Items []struct {
				ID      string `json:"id"`
				Summary string `json:"summary"`
				Primary bool   `json:"primary"`
			} `json:"items"`
			NextPageToken string `json:"nextPageToken"`
		}
		decodeErr := json.NewDecoder(resp.Body).Decode(&payload)
		resp.Body.Close()
		if resp.StatusCode < 200 || resp.StatusCode >= 300 {
			return nil, fmt.Errorf("google calendar list failed with status %d", resp.StatusCode)
		}
		if decodeErr != nil {
			return nil, decodeErr
		}

		for _, item := range payload.Items {
			id := strings.TrimSpace(item.ID)
			if id == "" {
				continue
			}
			if _, exists := seen[id]; exists {
				continue
			}
			seen[id] = struct{}{}
			name := strings.TrimSpace(item.Summary)
			if name == "" {
				name = "Google Calendar"
			}
			calendars = append(calendars, repository.CalendarConnectionCalendar{
				ProviderCalendarID: id,
				Name:               name,
				IsPrimary:          item.Primary,
			})
		}

		pageToken = strings.TrimSpace(payload.NextPageToken)
		if pageToken == "" {
			break
		}
	}

	return defaultCalendarSelections(calendars), nil
}

func (s *calendarOAuthService) fetchOutlookCalendars(accessToken string) ([]repository.CalendarConnectionCalendar, error) {
	nextURL := "https://graph.microsoft.com/v1.0/me/calendars?$select=id,name,isDefaultCalendar&$top=100"
	seen := map[string]struct{}{}
	calendars := make([]repository.CalendarConnectionCalendar, 0, 8)

	for strings.TrimSpace(nextURL) != "" {
		req, err := http.NewRequest(http.MethodGet, nextURL, nil)
		if err != nil {
			return nil, err
		}
		req.Header.Set("Authorization", "Bearer "+accessToken)

		resp, err := s.http.Do(req)
		if err != nil {
			return nil, err
		}

		var payload struct {
			Value []struct {
				ID                string `json:"id"`
				Name              string `json:"name"`
				IsDefaultCalendar bool   `json:"isDefaultCalendar"`
			} `json:"value"`
			NextLink string `json:"@odata.nextLink"`
		}
		decodeErr := json.NewDecoder(resp.Body).Decode(&payload)
		resp.Body.Close()
		if resp.StatusCode < 200 || resp.StatusCode >= 300 {
			return nil, fmt.Errorf("outlook calendar list failed with status %d", resp.StatusCode)
		}
		if decodeErr != nil {
			return nil, decodeErr
		}

		for _, item := range payload.Value {
			id := strings.TrimSpace(item.ID)
			if id == "" {
				continue
			}
			if _, exists := seen[id]; exists {
				continue
			}
			seen[id] = struct{}{}
			name := strings.TrimSpace(item.Name)
			if name == "" {
				name = "Outlook Calendar"
			}
			calendars = append(calendars, repository.CalendarConnectionCalendar{
				ProviderCalendarID: id,
				Name:               name,
				IsPrimary:          item.IsDefaultCalendar,
			})
		}

		nextURL = strings.TrimSpace(payload.NextLink)
	}

	return defaultCalendarSelections(calendars), nil
}

func (s *calendarOAuthService) fetchBusyIntervals(
	cfg calendarOAuthProviderConfig,
	accessToken string,
	startUTC time.Time,
	endUTC time.Time,
) ([]busyInterval, error) {
	switch cfg.Provider {
	case oauthProviderGoogle:
		return s.fetchGoogleBusyIntervals(accessToken, startUTC, endUTC)
	case oauthProviderOutlook:
		return s.fetchOutlookBusyIntervals(accessToken, startUTC, endUTC)
	default:
		return nil, fmt.Errorf("unknown provider")
	}
}

func (s *calendarOAuthService) fetchGoogleBusyIntervals(accessToken string, startUTC time.Time, endUTC time.Time) ([]busyInterval, error) {
	body := map[string]any{
		"timeMin": startUTC.Format(time.RFC3339),
		"timeMax": endUTC.Format(time.RFC3339),
		"items":   []map[string]string{{"id": "primary"}},
	}
	raw, _ := json.Marshal(body)

	req, err := http.NewRequest(http.MethodPost, "https://www.googleapis.com/calendar/v3/freeBusy", bytes.NewReader(raw))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Authorization", "Bearer "+accessToken)
	req.Header.Set("Content-Type", "application/json")

	resp, err := s.http.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, fmt.Errorf("google busy lookup failed with status %d", resp.StatusCode)
	}

	var payload struct {
		Calendars map[string]struct {
			Busy []struct {
				Start string `json:"start"`
				End   string `json:"end"`
			} `json:"busy"`
		} `json:"calendars"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&payload); err != nil {
		return nil, err
	}

	intervals := make([]busyInterval, 0, 64)
	for _, calendar := range payload.Calendars {
		for _, slot := range calendar.Busy {
			start, err := time.Parse(time.RFC3339, strings.TrimSpace(slot.Start))
			if err != nil {
				continue
			}
			end, err := time.Parse(time.RFC3339, strings.TrimSpace(slot.End))
			if err != nil || !end.After(start) {
				continue
			}
			intervals = append(intervals, busyInterval{
				Start: start.UTC(),
				End:   end.UTC(),
			})
		}
	}
	sort.Slice(intervals, func(i int, j int) bool {
		return intervals[i].Start.Before(intervals[j].Start)
	})
	return intervals, nil
}

func (s *calendarOAuthService) fetchOutlookBusyIntervals(accessToken string, startUTC time.Time, endUTC time.Time) ([]busyInterval, error) {
	body := map[string]any{
		"schedules": []string{"me"},
		"startTime": map[string]string{
			"dateTime": startUTC.Format("2006-01-02T15:04:05"),
			"timeZone": "UTC",
		},
		"endTime": map[string]string{
			"dateTime": endUTC.Format("2006-01-02T15:04:05"),
			"timeZone": "UTC",
		},
		"availabilityViewInterval": 30,
	}
	raw, _ := json.Marshal(body)

	req, err := http.NewRequest(http.MethodPost, "https://graph.microsoft.com/v1.0/me/calendar/getSchedule", bytes.NewReader(raw))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Authorization", "Bearer "+accessToken)
	req.Header.Set("Content-Type", "application/json")

	resp, err := s.http.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, fmt.Errorf("outlook schedule lookup failed with status %d", resp.StatusCode)
	}

	var payload struct {
		Value []struct {
			ScheduleItems []struct {
				Status string `json:"status"`
				Start  struct {
					DateTime string `json:"dateTime"`
					TimeZone string `json:"timeZone"`
				} `json:"start"`
				End struct {
					DateTime string `json:"dateTime"`
					TimeZone string `json:"timeZone"`
				} `json:"end"`
			} `json:"scheduleItems"`
		} `json:"value"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&payload); err != nil {
		return nil, err
	}

	intervals := make([]busyInterval, 0, 64)
	for _, calendar := range payload.Value {
		for _, item := range calendar.ScheduleItems {
			if strings.EqualFold(strings.TrimSpace(item.Status), "free") {
				continue
			}
			start, err := parseCalendarDateTime(item.Start.DateTime, item.Start.TimeZone)
			if err != nil {
				continue
			}
			end, err := parseCalendarDateTime(item.End.DateTime, item.End.TimeZone)
			if err != nil || !end.After(start) {
				continue
			}
			intervals = append(intervals, busyInterval{
				Start: start.UTC(),
				End:   end.UTC(),
			})
		}
	}
	sort.Slice(intervals, func(i int, j int) bool {
		return intervals[i].Start.Before(intervals[j].Start)
	})
	return intervals, nil
}

func parseCalendarDateTime(raw string, timezone string) (time.Time, error) {
	value := strings.TrimSpace(raw)
	if value == "" {
		return time.Time{}, fmt.Errorf("empty dateTime")
	}
	if parsed, err := time.Parse(time.RFC3339, value); err == nil {
		return parsed.UTC(), nil
	}

	location := time.UTC
	tz := strings.TrimSpace(timezone)
	if tz != "" {
		if loaded, err := time.LoadLocation(tz); err == nil {
			location = loaded
		}
	}

	for _, layout := range []string{"2006-01-02T15:04:05", "2006-01-02T15:04"} {
		if parsed, err := time.ParseInLocation(layout, value, location); err == nil {
			return parsed.UTC(), nil
		}
	}
	return time.Time{}, fmt.Errorf("invalid dateTime")
}
