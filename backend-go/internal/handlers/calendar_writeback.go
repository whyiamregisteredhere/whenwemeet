package handlers

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"strings"
	"sync"
	"time"

	"commontime-go/internal/repository"
	"commontime-go/internal/service"

	"github.com/gin-gonic/gin"
)

const (
	calendarWritebackTriggerManual       = "manual"
	calendarWritebackTriggerAutoFinalize = "auto_finalize"
)

var (
	googleCalendarWritebackURLTemplate  = "https://www.googleapis.com/calendar/v3/calendars/%s/events"
	outlookCalendarWritebackURLTemplate = "https://graph.microsoft.com/v1.0/me/calendars/%s/events"
)

type calendarWritebackStore struct {
	mu             sync.Mutex
	settingsBySlug map[string]calendarWritebackIntegrationState
	lastBySlug     map[string]calendarWritebackAttemptState
}

type calendarWritebackIntegrationState struct {
	WritebackEnabled        bool
	AutoWritebackOnFinalize bool
	PreferredProvider       string
	UpdatedAt               time.Time
}

type calendarWritebackAttemptState struct {
	Provider           string
	ProviderCalendarID string
	ProviderEventID    string
	Status             string
	Error              string
	Trigger            string
	SlotStartUTC       string
	SlotEndUTC         string
	CreatedAt          time.Time
	UpdatedAt          time.Time
}

type updateCalendarWritebackIntegrationRequest struct {
	OrganizerToken          string  `json:"organizer_token"`
	WritebackEnabled        *bool   `json:"writeback_enabled"`
	AutoWritebackOnFinalize *bool   `json:"auto_writeback_on_finalize"`
	PreferredProvider       *string `json:"preferred_provider"`
}

type triggerCalendarWritebackRequest struct {
	OrganizerToken string `json:"organizer_token"`
	Provider       string `json:"provider"`
}

type calendarWritebackTarget struct {
	Connection repository.CalendarConnection
	Calendar   repository.CalendarConnectionCalendar
	Provider   string
}

type calendarWritebackFailure struct {
	Code    int
	Message string
}

func (e calendarWritebackFailure) Error() string {
	return e.Message
}

func newCalendarWritebackStore() *calendarWritebackStore {
	return &calendarWritebackStore{
		settingsBySlug: map[string]calendarWritebackIntegrationState{},
		lastBySlug:     map[string]calendarWritebackAttemptState{},
	}
}

func defaultCalendarWritebackIntegrationState() calendarWritebackIntegrationState {
	return calendarWritebackIntegrationState{
		WritebackEnabled:        false,
		AutoWritebackOnFinalize: false,
		PreferredProvider:       "auto",
	}
}

func (s *calendarWritebackStore) getSettings(slug string) calendarWritebackIntegrationState {
	s.mu.Lock()
	defer s.mu.Unlock()
	state, ok := s.settingsBySlug[slug]
	if !ok {
		return defaultCalendarWritebackIntegrationState()
	}
	if strings.TrimSpace(state.PreferredProvider) == "" {
		state.PreferredProvider = "auto"
	}
	return state
}

func (s *calendarWritebackStore) setSettings(slug string, state calendarWritebackIntegrationState) calendarWritebackIntegrationState {
	s.mu.Lock()
	defer s.mu.Unlock()
	if strings.TrimSpace(state.PreferredProvider) == "" {
		state.PreferredProvider = "auto"
	}
	s.settingsBySlug[slug] = state
	return state
}

func (s *calendarWritebackStore) getLast(slug string) (calendarWritebackAttemptState, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	state, ok := s.lastBySlug[slug]
	return state, ok
}

func (s *calendarWritebackStore) setLast(slug string, state calendarWritebackAttemptState) calendarWritebackAttemptState {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.lastBySlug[slug] = state
	return state
}

func calendarWritebackFeatureEnabled() bool {
	switch strings.ToLower(strings.TrimSpace(os.Getenv("GO_CALENDAR_WRITEBACK_ENABLED"))) {
	case "1", "true", "yes", "on":
		return true
	default:
		return false
	}
}

func normalizeWritebackProvider(raw string) (string, bool) {
	trimmed := strings.ToLower(strings.TrimSpace(raw))
	switch trimmed {
	case "", "auto":
		return "auto", true
	default:
		normalized := normalizeCalendarProvider(trimmed)
		if normalized == "" {
			return "", false
		}
		return normalized, true
	}
}

func calendarWritebackAttemptResponse(attempt calendarWritebackAttemptState) gin.H {
	return gin.H{
		"provider":             attempt.Provider,
		"provider_calendar_id": attempt.ProviderCalendarID,
		"provider_event_id":    attempt.ProviderEventID,
		"status":               attempt.Status,
		"error":                attempt.Error,
		"trigger":              attempt.Trigger,
		"slot_start_utc":       attempt.SlotStartUTC,
		"slot_end_utc":         attempt.SlotEndUTC,
		"created_at":           attempt.CreatedAt,
		"updated_at":           attempt.UpdatedAt,
	}
}

func calendarWritebackStatusResponse(
	slug string,
	state calendarWritebackIntegrationState,
	featureEnabled bool,
	eventLocked bool,
	lastAttempt *calendarWritebackAttemptState,
) gin.H {
	response := gin.H{
		"slug":                       slug,
		"feature_enabled":            featureEnabled,
		"event_locked":               eventLocked,
		"writeback_enabled":          state.WritebackEnabled,
		"auto_writeback_on_finalize": state.AutoWritebackOnFinalize,
		"preferred_provider":         state.PreferredProvider,
		"updated_at":                 state.UpdatedAt,
		"last_writeback":             nil,
	}
	if lastAttempt != nil {
		response["last_writeback"] = calendarWritebackAttemptResponse(*lastAttempt)
	}
	return response
}

func (h *Handler) updateCalendarWritebackIntegration(c *gin.Context) {
	slug := c.Param("slug")
	var req updateCalendarWritebackIntegrationRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid JSON body"})
		return
	}
	view, err := h.loadOrganizerEventView(c.Request.Context(), slug, req.OrganizerToken)
	if err != nil {
		h.handleErr(c, err)
		return
	}

	state := h.calendarWB.getSettings(slug)
	if req.WritebackEnabled != nil {
		state.WritebackEnabled = *req.WritebackEnabled
	}
	if req.AutoWritebackOnFinalize != nil {
		state.AutoWritebackOnFinalize = *req.AutoWritebackOnFinalize
	}
	if req.PreferredProvider != nil {
		normalized, ok := normalizeWritebackProvider(*req.PreferredProvider)
		if !ok {
			c.JSON(http.StatusBadRequest, gin.H{"error": "preferred_provider must be auto, google, or outlook"})
			return
		}
		state.PreferredProvider = normalized
	}
	state.UpdatedAt = time.Now().UTC()
	state = h.calendarWB.setSettings(slug, state)

	var lastAttemptPtr *calendarWritebackAttemptState
	if lastAttempt, ok := h.calendarWB.getLast(slug); ok {
		lastAttemptPtr = &lastAttempt
	}
	c.JSON(http.StatusOK, calendarWritebackStatusResponse(slug, state, calendarWritebackFeatureEnabled(), view.Event.IsLocked, lastAttemptPtr))
}

func (h *Handler) getCalendarWritebackStatus(c *gin.Context) {
	slug := c.Param("slug")
	organizerToken := organizerTokenFromHeaderOrQuery(c)
	view, err := h.loadOrganizerEventView(c.Request.Context(), slug, organizerToken)
	if err != nil {
		h.handleErr(c, err)
		return
	}
	state := h.calendarWB.getSettings(slug)
	var lastAttemptPtr *calendarWritebackAttemptState
	if lastAttempt, ok := h.calendarWB.getLast(slug); ok {
		lastAttemptPtr = &lastAttempt
	}
	c.JSON(http.StatusOK, calendarWritebackStatusResponse(slug, state, calendarWritebackFeatureEnabled(), view.Event.IsLocked, lastAttemptPtr))
}

func (h *Handler) triggerCalendarWriteback(c *gin.Context) {
	slug := c.Param("slug")
	if !calendarWritebackFeatureEnabled() {
		c.JSON(http.StatusServiceUnavailable, gin.H{"error": "calendar writeback is disabled (set GO_CALENDAR_WRITEBACK_ENABLED=true)"})
		return
	}
	var req triggerCalendarWritebackRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid JSON body"})
		return
	}
	view, err := h.loadOrganizerEventView(c.Request.Context(), slug, req.OrganizerToken)
	if err != nil {
		h.handleErr(c, err)
		return
	}
	if !view.Event.IsLocked {
		c.JSON(http.StatusBadRequest, gin.H{"error": "event must be locked before calendar writeback"})
		return
	}
	state := h.calendarWB.getSettings(slug)
	if !state.WritebackEnabled {
		c.JSON(http.StatusBadRequest, gin.H{"error": "calendar writeback is not enabled for this event"})
		return
	}
	provider, ok := normalizeWritebackProvider(req.Provider)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "provider must be auto, google, or outlook"})
		return
	}

	writebackCtx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
	defer cancel()
	attempt, err := h.executeCalendarWriteback(writebackCtx, slug, view, provider, calendarWritebackTriggerManual)
	if err != nil {
		var wbErr calendarWritebackFailure
		if errors.As(err, &wbErr) {
			c.JSON(wbErr.Code, gin.H{
				"error":     wbErr.Message,
				"writeback": calendarWritebackAttemptResponse(attempt),
			})
			return
		}
		c.JSON(http.StatusInternalServerError, gin.H{
			"error":     "failed to write finalized slot to calendar",
			"writeback": calendarWritebackAttemptResponse(attempt),
		})
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"status":    "success",
		"writeback": calendarWritebackAttemptResponse(attempt),
	})
}

func (h *Handler) tryAutoCalendarWriteback(slug string, organizerToken string) {
	if !calendarWritebackFeatureEnabled() {
		return
	}
	state := h.calendarWB.getSettings(slug)
	if !state.WritebackEnabled || !state.AutoWritebackOnFinalize {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	view, err := h.loadOrganizerEventView(ctx, slug, organizerToken)
	if err != nil || !view.Event.IsLocked {
		return
	}
	_, _ = h.executeCalendarWriteback(ctx, slug, view, "auto", calendarWritebackTriggerAutoFinalize)
}

func firstLockedSlotForWriteback(view service.EventView) (time.Time, time.Time, error) {
	startRaw := ""
	if len(view.Event.LockedSlotStartUTCList) > 0 {
		startRaw = strings.TrimSpace(view.Event.LockedSlotStartUTCList[0])
	} else if view.Event.LockedSlotStartUTC != nil {
		startRaw = strings.TrimSpace(*view.Event.LockedSlotStartUTC)
	}
	if startRaw == "" {
		return time.Time{}, time.Time{}, calendarWritebackFailure{
			Code:    http.StatusBadRequest,
			Message: "event has no locked slot to write back",
		}
	}
	startUTC, err := time.Parse(time.RFC3339, startRaw)
	if err != nil {
		return time.Time{}, time.Time{}, calendarWritebackFailure{
			Code:    http.StatusBadRequest,
			Message: "invalid locked slot start",
		}
	}
	endUTC := startUTC.Add(time.Duration(view.Event.SlotDurationMins) * time.Minute)
	if view.Event.LockedSlotEndUTC != nil {
		if parsedEnd, parseErr := time.Parse(time.RFC3339, strings.TrimSpace(*view.Event.LockedSlotEndUTC)); parseErr == nil && parsedEnd.After(startUTC) {
			endUTC = parsedEnd
		}
	}
	return startUTC.UTC(), endUTC.UTC(), nil
}

func (h *Handler) executeCalendarWriteback(
	ctx context.Context,
	slug string,
	view service.EventView,
	providerOverride string,
	trigger string,
) (calendarWritebackAttemptState, error) {
	startUTC, endUTC, err := firstLockedSlotForWriteback(view)
	if err != nil {
		var wbErr calendarWritebackFailure
		if errors.As(err, &wbErr) {
			attempt := calendarWritebackAttemptState{
				Status:       "failed",
				Error:        wbErr.Message,
				Trigger:      trigger,
				SlotStartUTC: "",
				SlotEndUTC:   "",
				CreatedAt:    time.Now().UTC(),
				UpdatedAt:    time.Now().UTC(),
			}
			h.calendarWB.setLast(slug, attempt)
			return attempt, wbErr
		}
		return calendarWritebackAttemptState{}, err
	}

	integrationState := h.calendarWB.getSettings(slug)
	target, err := h.resolveCalendarWritebackTarget(ctx, view.Event.ID, providerOverride, integrationState.PreferredProvider)
	if err != nil {
		var wbErr calendarWritebackFailure
		if errors.As(err, &wbErr) {
			attempt := calendarWritebackAttemptState{
				Provider:     providerOverride,
				Status:       "failed",
				Error:        wbErr.Message,
				Trigger:      trigger,
				SlotStartUTC: startUTC.Format(time.RFC3339),
				SlotEndUTC:   endUTC.Format(time.RFC3339),
				CreatedAt:    time.Now().UTC(),
				UpdatedAt:    time.Now().UTC(),
			}
			h.calendarWB.setLast(slug, attempt)
			return attempt, wbErr
		}
		return calendarWritebackAttemptState{}, err
	}

	now := time.Now().UTC()
	attempt := calendarWritebackAttemptState{
		Provider:           target.Provider,
		ProviderCalendarID: target.Calendar.ProviderCalendarID,
		Status:             "pending",
		Error:              "",
		Trigger:            trigger,
		SlotStartUTC:       startUTC.Format(time.RFC3339),
		SlotEndUTC:         endUTC.Format(time.RFC3339),
		CreatedAt:          now,
		UpdatedAt:          now,
	}
	h.calendarWB.setLast(slug, attempt)

	providerEventID, err := h.createCalendarWritebackEvent(ctx, slug, view, target, startUTC, endUTC)
	if err != nil {
		attempt.Status = "failed"
		attempt.Error = err.Error()
		attempt.UpdatedAt = time.Now().UTC()
		h.calendarWB.setLast(slug, attempt)
		return attempt, calendarWritebackFailure{
			Code:    http.StatusBadGateway,
			Message: err.Error(),
		}
	}

	attempt.Status = "success"
	attempt.Error = ""
	attempt.ProviderEventID = providerEventID
	attempt.UpdatedAt = time.Now().UTC()
	h.calendarWB.setLast(slug, attempt)
	return attempt, nil
}

func (h *Handler) resolveCalendarWritebackTarget(
	ctx context.Context,
	eventID string,
	providerOverride string,
	preferredProvider string,
) (calendarWritebackTarget, error) {
	override, ok := normalizeWritebackProvider(providerOverride)
	if !ok {
		return calendarWritebackTarget{}, calendarWritebackFailure{
			Code:    http.StatusBadRequest,
			Message: "provider must be auto, google, or outlook",
		}
	}
	preferred, ok := normalizeWritebackProvider(preferredProvider)
	if !ok {
		preferred = "auto"
	}

	candidates := make([]string, 0, 2)
	addCandidate := func(provider string) {
		normalized := strings.TrimSpace(provider)
		if normalized == "" || normalized == "auto" {
			return
		}
		for _, existing := range candidates {
			if existing == normalized {
				return
			}
		}
		candidates = append(candidates, normalized)
	}
	addCandidate(override)
	if override == "auto" {
		addCandidate(preferred)
	}
	addCandidate(oauthProviderGoogle)
	addCandidate(oauthProviderOutlook)

	type providerConnectionState struct {
		Provider                   string
		Status                     string
		HasSelectedWritebackTarget bool
	}
	inactiveConnections := make([]providerConnectionState, 0, len(candidates))

	findByProvider := func(provider string) (calendarWritebackTarget, providerConnectionState, error) {
		connection, err := h.svc.GetCalendarConnection(ctx, eventID, provider)
		if err != nil {
			return calendarWritebackTarget{}, providerConnectionState{}, err
		}
		calendars, err := h.svc.ListCalendarConnectionCalendars(ctx, connection.ID)
		if err != nil {
			return calendarWritebackTarget{}, providerConnectionState{}, err
		}
		state := providerConnectionState{
			Provider: provider,
			Status:   strings.ToLower(strings.TrimSpace(connection.Status)),
		}
		for _, calendar := range calendars {
			if calendar.SelectedForWriteback {
				state.HasSelectedWritebackTarget = true
				if state.Status == "active" {
					return calendarWritebackTarget{
						Connection: connection,
						Calendar:   calendar,
						Provider:   provider,
					}, state, nil
				}
				return calendarWritebackTarget{}, state, repository.ErrNotFound
			}
		}
		return calendarWritebackTarget{}, state, repository.ErrNotFound
	}

	for _, provider := range candidates {
		target, state, err := findByProvider(provider)
		if err == nil {
			return target, nil
		}
		if errors.Is(err, repository.ErrNotFound) {
			if state.Provider != "" && state.Status != "" && state.Status != "active" && state.HasSelectedWritebackTarget {
				inactiveConnections = append(inactiveConnections, state)
			}
			continue
		}
		return calendarWritebackTarget{}, err
	}

	if len(inactiveConnections) > 0 {
		providers := make([]string, 0, len(inactiveConnections))
		for _, state := range inactiveConnections {
			providers = append(providers, state.Provider)
		}
		return calendarWritebackTarget{}, calendarWritebackFailure{
			Code:    http.StatusConflict,
			Message: fmt.Sprintf("calendar connection requires reconnect (%s)", strings.Join(providers, ", ")),
		}
	}

	return calendarWritebackTarget{}, calendarWritebackFailure{
		Code:    http.StatusBadRequest,
		Message: "no active calendar connection with selected write-back calendar",
	}
}

func (h *Handler) createCalendarWritebackEvent(
	ctx context.Context,
	slug string,
	view service.EventView,
	target calendarWritebackTarget,
	startUTC time.Time,
	endUTC time.Time,
) (string, error) {
	switch target.Provider {
	case oauthProviderGoogle:
		return h.createGoogleCalendarWritebackEvent(ctx, slug, view, target, startUTC, endUTC)
	case oauthProviderOutlook:
		return h.createOutlookCalendarWritebackEvent(ctx, slug, view, target, startUTC, endUTC)
	default:
		return "", fmt.Errorf("unsupported calendar provider")
	}
}

func (h *Handler) createGoogleCalendarWritebackEvent(
	ctx context.Context,
	slug string,
	view service.EventView,
	target calendarWritebackTarget,
	startUTC time.Time,
	endUTC time.Time,
) (string, error) {
	location := time.UTC
	if tz := strings.TrimSpace(view.Event.EventTimezone); tz != "" {
		if loaded, err := time.LoadLocation(tz); err == nil {
			location = loaded
		}
	}
	startLocal := startUTC.In(location)
	endLocal := endUTC.In(location)

	body := map[string]any{
		"summary":     view.Event.Title,
		"description": fmt.Sprintf("Finalized via whenwemeet.io: %s", slug),
		"start": map[string]string{
			"dateTime": startLocal.Format(time.RFC3339),
			"timeZone": location.String(),
		},
		"end": map[string]string{
			"dateTime": endLocal.Format(time.RFC3339),
			"timeZone": location.String(),
		},
	}
	rawBody, _ := json.Marshal(body)
	endpoint := fmt.Sprintf(googleCalendarWritebackURLTemplate, url.PathEscape(target.Calendar.ProviderCalendarID))
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(rawBody))
	if err != nil {
		return "", err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+target.Connection.AccessToken)

	client := h.calendarOAuth.http
	if client == nil {
		client = &http.Client{Timeout: 10 * time.Second}
	}
	resp, err := client.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		bodyText, _ := io.ReadAll(io.LimitReader(resp.Body, 4096))
		h.markCalendarConnectionStatus(ctx, target.Connection, resp.StatusCode)
		return "", fmt.Errorf("google calendar writeback failed with status %d: %s", resp.StatusCode, strings.TrimSpace(string(bodyText)))
	}

	var payload struct {
		ID string `json:"id"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&payload); err != nil {
		return "", err
	}
	if strings.TrimSpace(payload.ID) == "" {
		return "", fmt.Errorf("google calendar writeback returned no event id")
	}
	return strings.TrimSpace(payload.ID), nil
}

func (h *Handler) createOutlookCalendarWritebackEvent(
	ctx context.Context,
	slug string,
	view service.EventView,
	target calendarWritebackTarget,
	startUTC time.Time,
	endUTC time.Time,
) (string, error) {
	body := map[string]any{
		"subject": view.Event.Title,
		"body": map[string]string{
			"contentType": "text",
			"content":     fmt.Sprintf("Finalized via whenwemeet.io: %s", slug),
		},
		"start": map[string]string{
			"dateTime": startUTC.UTC().Format("2006-01-02T15:04:05"),
			"timeZone": "UTC",
		},
		"end": map[string]string{
			"dateTime": endUTC.UTC().Format("2006-01-02T15:04:05"),
			"timeZone": "UTC",
		},
	}
	rawBody, _ := json.Marshal(body)
	endpoint := fmt.Sprintf(outlookCalendarWritebackURLTemplate, url.PathEscape(target.Calendar.ProviderCalendarID))
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(rawBody))
	if err != nil {
		return "", err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+target.Connection.AccessToken)

	client := h.calendarOAuth.http
	if client == nil {
		client = &http.Client{Timeout: 10 * time.Second}
	}
	resp, err := client.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		bodyText, _ := io.ReadAll(io.LimitReader(resp.Body, 4096))
		h.markCalendarConnectionStatus(ctx, target.Connection, resp.StatusCode)
		return "", fmt.Errorf("outlook calendar writeback failed with status %d: %s", resp.StatusCode, strings.TrimSpace(string(bodyText)))
	}

	var payload struct {
		ID string `json:"id"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&payload); err != nil {
		return "", err
	}
	if strings.TrimSpace(payload.ID) == "" {
		return "", fmt.Errorf("outlook calendar writeback returned no event id")
	}
	return strings.TrimSpace(payload.ID), nil
}

func (h *Handler) markCalendarConnectionStatus(ctx context.Context, connection repository.CalendarConnection, statusCode int) {
	status := "error"
	if statusCode == http.StatusUnauthorized || statusCode == http.StatusForbidden {
		status = "revoked"
	}
	_, _ = h.svc.UpsertCalendarConnection(ctx, repository.UpsertCalendarConnectionInput{
		EventID:      connection.EventID,
		Provider:     connection.Provider,
		AccountEmail: connection.AccountEmail,
		AccessToken:  connection.AccessToken,
		RefreshToken: connection.RefreshToken,
		TokenExpires: connection.TokenExpires,
		Scopes:       connection.Scopes,
		Status:       status,
	})
}
