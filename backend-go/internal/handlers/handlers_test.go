package handlers

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"image/png"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"commontime-go/internal/middleware"
	"commontime-go/internal/models"
	"commontime-go/internal/repository"
	"commontime-go/internal/service"

	"github.com/gin-gonic/gin"
	"github.com/gin-gonic/gin/binding"
)

const (
	testVoteAvailable  = "available"
	testVoteIfNeeded   = "if_needed"
	testVoteCannotMake = "cannot_make"
)

type handlersFakeRepo struct {
	mu sync.Mutex

	eventBySlug         map[string]models.Event
	eventIDToSlug       map[string]string
	eventSlotsByEventID map[string][]models.EventSlot
	organizerHashBySlug map[string]string

	participantsByID      map[string]models.Participant
	participantTokenHash  map[string]string
	availabilityByPartID  map[string]map[string]string
	hiddenByParticipant   map[string]map[string]bool
	lockedSlotsByEventID  map[string][]repository.LockedSlot
	calendarConnections   map[string]repository.CalendarConnection
	calendarCalendars     map[string][]repository.CalendarConnectionCalendar
	deletedSlug           string
	deletedOrganizerToken string
	deleteErr             error

	nextEventID       int
	nextParticipantID int

	getEventBySlugCalls int
	getEventSlotsCalls  int
	getParticipantsCall int
	getHeatmapCalls     int
}

func newHandlersFakeRepo() *handlersFakeRepo {
	return &handlersFakeRepo{
		eventBySlug:          map[string]models.Event{},
		eventIDToSlug:        map[string]string{},
		eventSlotsByEventID:  map[string][]models.EventSlot{},
		organizerHashBySlug:  map[string]string{},
		participantsByID:     map[string]models.Participant{},
		participantTokenHash: map[string]string{},
		availabilityByPartID: map[string]map[string]string{},
		hiddenByParticipant:  map[string]map[string]bool{},
		lockedSlotsByEventID: map[string][]repository.LockedSlot{},
		calendarConnections:  map[string]repository.CalendarConnection{},
		calendarCalendars:    map[string][]repository.CalendarConnectionCalendar{},
	}
}

func (r *handlersFakeRepo) CleanupExpired(context.Context) error { return nil }
func (r *handlersFakeRepo) DeleteExpiredBySlug(_ context.Context, slug string) error {
	r.deletedSlug = slug
	return r.deleteErr
}
func (r *handlersFakeRepo) DeleteEvent(_ context.Context, slug string, organizerTokenHash string) error {
	r.deletedSlug = slug
	r.deletedOrganizerToken = organizerTokenHash
	return r.deleteErr
}

func (r *handlersFakeRepo) UpdateEventTitle(_ context.Context, slug string, organizerTokenHash string, title string) (models.Event, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	ev, ok := r.eventBySlug[slug]
	if !ok {
		return models.Event{}, repository.ErrNotFound
	}
	if r.organizerHashBySlug[slug] != organizerTokenHash {
		return models.Event{}, repository.ErrUnauthorized
	}
	ev.Title = strings.TrimSpace(title)
	r.eventBySlug[slug] = ev
	return ev, nil
}
func (r *handlersFakeRepo) TouchEventAccess(context.Context, string) error { return nil }

func (r *handlersFakeRepo) CreateEvent(_ context.Context, in repository.CreateEventInput) (models.Event, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if _, exists := r.eventBySlug[in.Slug]; exists {
		return models.Event{}, repository.ErrConflict
	}

	r.nextEventID++
	eventID := fmt.Sprintf("e-%d", r.nextEventID)

	ev := models.Event{
		ID:                     eventID,
		Slug:                   in.Slug,
		Title:                  in.Title,
		BackgroundImageDataURL: in.BackgroundImage,
		EventType:              in.EventType,
		EventTimezone:          in.EventTimezone,
		SlotDurationMins:       in.SlotDurationMins,
		AllowIfNeeded:          in.AllowIfNeeded,
		AnonymousMode:          in.AnonymousMode,
		AccessPasscodeHash:     strings.TrimSpace(in.AccessPasscodeHash),
		AccessPasscodeRequired: strings.TrimSpace(in.AccessPasscodeHash) != "",
		StartDate:              in.StartDate,
		EndDate:                in.EndDate,
		DailyStartTime:         in.DailyStartTime,
		DailyEndTime:           in.DailyEndTime,
		IsLocked:               false,
		CreatedAt:              time.Now().UTC(),
		ExpiresAt:              in.ExpiresAt.UTC(),
		LastAccessedAt:         time.Now().UTC(),
	}

	slots := make([]models.EventSlot, 0, len(in.ProposedSlots))
	for _, slot := range in.ProposedSlots {
		slots = append(slots, models.EventSlot{
			SlotStartUTC: slot.SlotStartUTC.UTC().Format(time.RFC3339),
			SlotEndUTC:   slot.SlotEndUTC.UTC().Format(time.RFC3339),
			DayKey:       slot.DayKey,
			DayLabel:     slot.DayLabel,
			DaySort:      slot.DaySort,
			TimeKey:      slot.TimeKey,
			TimeLabel:    slot.TimeLabel,
			TimeSort:     slot.TimeSort,
		})
	}

	r.eventBySlug[in.Slug] = ev
	r.eventIDToSlug[eventID] = in.Slug
	r.eventSlotsByEventID[eventID] = slots
	r.organizerHashBySlug[in.Slug] = in.OrganizerTokenHash

	return ev, nil
}

func (r *handlersFakeRepo) EventSlugExists(_ context.Context, slug string) (bool, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	_, ok := r.eventBySlug[slug]
	return ok, nil
}

func (r *handlersFakeRepo) GetEventBySlug(_ context.Context, slug string) (models.Event, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.getEventBySlugCalls++
	ev, ok := r.eventBySlug[slug]
	if !ok {
		return models.Event{}, repository.ErrNotFound
	}
	return ev, nil
}

func (r *handlersFakeRepo) VerifyOrganizerToken(_ context.Context, slug string, tokenHash string) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.organizerHashBySlug[slug] != tokenHash {
		return repository.ErrUnauthorized
	}
	return nil
}

func (r *handlersFakeRepo) GetEventSlots(_ context.Context, eventID string) ([]models.EventSlot, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.getEventSlotsCalls++
	slots, ok := r.eventSlotsByEventID[eventID]
	if !ok {
		return nil, repository.ErrNotFound
	}
	out := make([]models.EventSlot, len(slots))
	copy(out, slots)
	return out, nil
}

func (r *handlersFakeRepo) CreateParticipant(_ context.Context, in repository.CreateParticipantInput) (models.Participant, error) {
	r.mu.Lock()
	defer r.mu.Unlock()

	if _, ok := r.eventIDToSlug[in.EventID]; !ok {
		return models.Participant{}, repository.ErrNotFound
	}

	r.nextParticipantID++
	participantID := fmt.Sprintf("p-%d", r.nextParticipantID)
	p := models.Participant{
		ID:                participantID,
		EventID:           in.EventID,
		Name:              in.Name,
		Timezone:          in.Timezone,
		NotificationEmail: in.NotificationEmail,
		NotifyOnFinalize:  in.NotifyOnFinalize,
		CreatedAt:         time.Now().UTC(),
	}

	r.participantsByID[participantID] = p
	r.participantTokenHash[participantID] = in.EditTokenHash
	r.availabilityByPartID[participantID] = map[string]string{}

	return p, nil
}

func (r *handlersFakeRepo) CountParticipantsByEvent(_ context.Context, eventID string) (int, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	count := 0
	for _, participant := range r.participantsByID {
		if participant.EventID == eventID {
			count++
		}
	}
	return count, nil
}

func (r *handlersFakeRepo) ParticipantBelongsToEvent(_ context.Context, participantID string, eventID string) (bool, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	p, ok := r.participantsByID[participantID]
	if !ok {
		return false, nil
	}
	return p.EventID == eventID, nil
}

func (r *handlersFakeRepo) VerifyParticipantToken(_ context.Context, participantID string, tokenHash string) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.participantTokenHash[participantID] != tokenHash {
		return repository.ErrUnauthorized
	}
	return nil
}

func (r *handlersFakeRepo) UpdateParticipantTimezone(_ context.Context, participantID string, timezone string) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	p, ok := r.participantsByID[participantID]
	if !ok {
		return repository.ErrNotFound
	}
	p.Timezone = timezone
	r.participantsByID[participantID] = p
	return nil
}

func (r *handlersFakeRepo) UpdateParticipantName(_ context.Context, participantID string, name string) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	p, ok := r.participantsByID[participantID]
	if !ok {
		return repository.ErrNotFound
	}
	p.Name = name
	r.participantsByID[participantID] = p
	return nil
}

func (r *handlersFakeRepo) ReplaceAvailability(_ context.Context, participantID string, votes []repository.AvailabilityVote) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	if _, ok := r.participantsByID[participantID]; !ok {
		return repository.ErrNotFound
	}

	next := map[string]string{}
	for _, vote := range votes {
		next[vote.SlotStartUTC.UTC().Format(time.RFC3339)] = vote.VoteType
	}
	r.availabilityByPartID[participantID] = next
	return nil
}

func (r *handlersFakeRepo) UpdateParticipantTimezoneAndReplaceAvailability(_ context.Context, participantID string, timezone string, votes []repository.AvailabilityVote) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	p, ok := r.participantsByID[participantID]
	if !ok {
		return repository.ErrNotFound
	}
	p.Timezone = timezone
	r.participantsByID[participantID] = p

	next := map[string]string{}
	for _, vote := range votes {
		next[vote.SlotStartUTC.UTC().Format(time.RFC3339)] = vote.VoteType
	}
	r.availabilityByPartID[participantID] = next
	return nil
}

func (r *handlersFakeRepo) GetHeatmap(_ context.Context, eventID string) ([]models.HeatmapSlot, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.getHeatmapCalls++

	slotEndByStart := map[string]string{}
	for _, slot := range r.eventSlotsByEventID[eventID] {
		slotEndByStart[slot.SlotStartUTC] = slot.SlotEndUTC
	}

	type voteCounts struct {
		available  int
		ifNeeded   int
		cannotMake int
	}
	countBySlot := map[string]voteCounts{}

	for participantID, votes := range r.availabilityByPartID {
		p, ok := r.participantsByID[participantID]
		if !ok || p.EventID != eventID {
			continue
		}
		if r.hiddenByParticipant[participantID][eventID] {
			continue
		}
		for slotStart, voteType := range votes {
			row := countBySlot[slotStart]
			if voteType == testVoteIfNeeded {
				row.ifNeeded++
			} else if voteType == testVoteCannotMake {
				row.cannotMake++
			} else {
				row.available++
			}
			countBySlot[slotStart] = row
		}
	}

	out := make([]models.HeatmapSlot, 0, len(countBySlot))
	for slotStart, counts := range countBySlot {
		slotEnd := slotEndByStart[slotStart]
		out = append(out, models.HeatmapSlot{
			SlotStartUTC:    slotStart,
			SlotEndUTC:      slotEnd,
			Count:           counts.available + counts.ifNeeded,
			AvailableCount:  counts.available,
			IfNeededCount:   counts.ifNeeded,
			CannotMakeCount: counts.cannotMake,
		})
	}
	return out, nil
}

func (r *handlersFakeRepo) GetSlotVoters(_ context.Context, eventID string) ([]repository.SlotVoter, error) {
	r.mu.Lock()
	defer r.mu.Unlock()

	out := []repository.SlotVoter{}
	for participantID, votes := range r.availabilityByPartID {
		p, ok := r.participantsByID[participantID]
		if !ok || p.EventID != eventID {
			continue
		}
		if r.hiddenByParticipant[participantID][eventID] {
			continue
		}
		for slotStart, voteType := range votes {
			if voteType == testVoteCannotMake {
				continue
			}
			out = append(out, repository.SlotVoter{
				SlotStartUTC:    slotStart,
				ParticipantID:   p.ID,
				ParticipantName: p.Name,
			})
		}
	}
	return out, nil
}

func (r *handlersFakeRepo) GetParticipants(_ context.Context, eventID string) ([]models.Participant, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.getParticipantsCall++

	out := []models.Participant{}
	for _, participant := range r.participantsByID {
		if participant.EventID != eventID {
			continue
		}
		if r.hiddenByParticipant[participant.ID][eventID] {
			continue
		}
		out = append(out, participant)
	}
	return out, nil
}

func (r *handlersFakeRepo) GetParticipantByID(_ context.Context, participantID string) (models.Participant, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	participant, ok := r.participantsByID[participantID]
	if !ok {
		return models.Participant{}, repository.ErrNotFound
	}
	return participant, nil
}

func (r *handlersFakeRepo) GetParticipantAvailability(_ context.Context, participantID string) ([]string, error) {
	r.mu.Lock()
	defer r.mu.Unlock()

	votes := r.availabilityByPartID[participantID]
	out := []string{}
	for slotStart, voteType := range votes {
		if voteType == testVoteAvailable {
			out = append(out, slotStart)
		}
	}
	return out, nil
}

func (r *handlersFakeRepo) GetParticipantIfNeededAvailability(_ context.Context, participantID string) ([]string, error) {
	r.mu.Lock()
	defer r.mu.Unlock()

	votes := r.availabilityByPartID[participantID]
	out := []string{}
	for slotStart, voteType := range votes {
		if voteType == testVoteIfNeeded {
			out = append(out, slotStart)
		}
	}
	return out, nil
}

func (r *handlersFakeRepo) GetParticipantCannotMakeAvailability(_ context.Context, participantID string) ([]string, error) {
	r.mu.Lock()
	defer r.mu.Unlock()

	votes := r.availabilityByPartID[participantID]
	out := []string{}
	for slotStart, voteType := range votes {
		if voteType == testVoteCannotMake {
			out = append(out, slotStart)
		}
	}
	return out, nil
}

func (r *handlersFakeRepo) HideParticipantEvent(_ context.Context, participantID string, eventID string) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	if _, ok := r.hiddenByParticipant[participantID]; !ok {
		r.hiddenByParticipant[participantID] = map[string]bool{}
	}
	r.hiddenByParticipant[participantID][eventID] = true
	return nil
}

func (r *handlersFakeRepo) IsParticipantEventHidden(_ context.Context, participantID string, eventID string) (bool, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	byEvent, ok := r.hiddenByParticipant[participantID]
	if !ok {
		return false, nil
	}
	return byEvent[eventID], nil
}

func (r *handlersFakeRepo) GetLockedSlots(_ context.Context, eventID string) ([]repository.LockedSlot, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	out := make([]repository.LockedSlot, len(r.lockedSlotsByEventID[eventID]))
	copy(out, r.lockedSlotsByEventID[eventID])
	return out, nil
}

func (r *handlersFakeRepo) LockEvent(_ context.Context, slug string, organizerTokenHash string, slots []repository.LockedSlot) (models.Event, error) {
	r.mu.Lock()
	defer r.mu.Unlock()

	ev, ok := r.eventBySlug[slug]
	if !ok {
		return models.Event{}, repository.ErrNotFound
	}
	if r.organizerHashBySlug[slug] != organizerTokenHash {
		return models.Event{}, repository.ErrUnauthorized
	}
	if ev.IsLocked {
		return models.Event{}, repository.ErrAlreadyLocked
	}

	ev.IsLocked = true
	ev.LockedSlotStartUTCList = make([]string, 0, len(slots))
	for _, slot := range slots {
		ev.LockedSlotStartUTCList = append(ev.LockedSlotStartUTCList, slot.SlotStartUTC)
	}
	if len(slots) > 0 {
		start := slots[0].SlotStartUTC
		end := slots[0].SlotEndUTC
		ev.LockedSlotStartUTC = &start
		ev.LockedSlotEndUTC = &end
	} else {
		ev.LockedSlotStartUTC = nil
		ev.LockedSlotEndUTC = nil
	}
	r.lockedSlotsByEventID[ev.ID] = slots
	r.eventBySlug[slug] = ev
	return ev, nil
}

func handlersCalendarConnectionKey(eventID string, provider string) string {
	return eventID + "|" + strings.ToLower(strings.TrimSpace(provider))
}

func (r *handlersFakeRepo) UpsertCalendarConnection(_ context.Context, in repository.UpsertCalendarConnectionInput) (repository.CalendarConnection, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	key := handlersCalendarConnectionKey(in.EventID, in.Provider)
	existing, exists := r.calendarConnections[key]
	if !exists {
		existing.ID = fmt.Sprintf("conn-%d", len(r.calendarConnections)+1)
		existing.CreatedAt = time.Now().UTC()
	}
	existing.EventID = in.EventID
	existing.Provider = strings.ToLower(strings.TrimSpace(in.Provider))
	existing.AccountEmail = in.AccountEmail
	existing.AccessToken = in.AccessToken
	existing.RefreshToken = in.RefreshToken
	existing.TokenExpires = in.TokenExpires
	existing.Scopes = append([]string{}, in.Scopes...)
	if strings.TrimSpace(in.Status) == "" {
		existing.Status = "active"
	} else {
		existing.Status = strings.TrimSpace(in.Status)
	}
	existing.UpdatedAt = time.Now().UTC()
	r.calendarConnections[key] = existing
	return existing, nil
}

func (r *handlersFakeRepo) ListCalendarConnections(_ context.Context, eventID string) ([]repository.CalendarConnection, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	out := make([]repository.CalendarConnection, 0, len(r.calendarConnections))
	for _, conn := range r.calendarConnections {
		if conn.EventID != eventID {
			continue
		}
		out = append(out, conn)
	}
	return out, nil
}

func (r *handlersFakeRepo) GetCalendarConnection(_ context.Context, eventID string, provider string) (repository.CalendarConnection, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	conn, ok := r.calendarConnections[handlersCalendarConnectionKey(eventID, provider)]
	if !ok {
		return repository.CalendarConnection{}, repository.ErrNotFound
	}
	return conn, nil
}

func (r *handlersFakeRepo) DeleteCalendarConnection(_ context.Context, eventID string, provider string) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	key := handlersCalendarConnectionKey(eventID, provider)
	conn, ok := r.calendarConnections[key]
	if !ok {
		return repository.ErrNotFound
	}
	delete(r.calendarConnections, key)
	delete(r.calendarCalendars, conn.ID)
	return nil
}

func (r *handlersFakeRepo) ReplaceCalendarConnectionCalendars(_ context.Context, connectionID string, calendars []repository.CalendarConnectionCalendar) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	dup := make([]repository.CalendarConnectionCalendar, len(calendars))
	copy(dup, calendars)
	r.calendarCalendars[connectionID] = dup
	return nil
}

func (r *handlersFakeRepo) ListCalendarConnectionCalendars(_ context.Context, connectionID string) ([]repository.CalendarConnectionCalendar, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	calendars := r.calendarCalendars[connectionID]
	dup := make([]repository.CalendarConnectionCalendar, len(calendars))
	copy(dup, calendars)
	return dup, nil
}

func (r *handlersFakeRepo) UpdateCalendarConnectionSelections(_ context.Context, connectionID string, conflictCalendarIDs []string, writebackCalendarID string) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	cals, ok := r.calendarCalendars[connectionID]
	if !ok {
		return repository.ErrNotFound
	}
	conflictSet := map[string]struct{}{}
	for _, id := range conflictCalendarIDs {
		conflictSet[id] = struct{}{}
	}
	foundWriteback := strings.TrimSpace(writebackCalendarID) == ""
	for i := range cals {
		_, selectedConflict := conflictSet[cals[i].ProviderCalendarID]
		cals[i].SelectedForConflicts = selectedConflict
		cals[i].SelectedForWriteback = strings.TrimSpace(writebackCalendarID) != "" && cals[i].ProviderCalendarID == strings.TrimSpace(writebackCalendarID)
		if cals[i].SelectedForWriteback {
			foundWriteback = true
		}
	}
	if !foundWriteback {
		return repository.ErrNotFound
	}
	r.calendarCalendars[connectionID] = cals
	return nil
}

func newHandlersTestRouter() *gin.Engine {
	binding.EnableDecoderDisallowUnknownFields = true
	gin.SetMode(gin.TestMode)
	repo := newHandlersFakeRepo()
	svc := service.New(repo)
	h := New(svc)
	r := gin.New()
	h.Register(r)
	return r
}

func newHandlersTestRouterWithRepo() (*gin.Engine, *handlersFakeRepo) {
	binding.EnableDecoderDisallowUnknownFields = true
	gin.SetMode(gin.TestMode)
	repo := newHandlersFakeRepo()
	svc := service.New(repo)
	h := New(svc)
	r := gin.New()
	h.Register(r)
	return r, repo
}

func newHandlersTestRouterWithHandler() (*gin.Engine, *handlersFakeRepo, *Handler) {
	binding.EnableDecoderDisallowUnknownFields = true
	gin.SetMode(gin.TestMode)
	repo := newHandlersFakeRepo()
	svc := service.New(repo)
	h := New(svc)
	r := gin.New()
	h.Register(r)
	return r, repo, h
}

func newHandlersTestRouterWithOptions(opts HandlerOptions) (*gin.Engine, *handlersFakeRepo, *Handler) {
	binding.EnableDecoderDisallowUnknownFields = true
	gin.SetMode(gin.TestMode)
	repo := newHandlersFakeRepo()
	svc := service.New(repo)
	h := NewWithOptions(svc, opts)
	r := gin.New()
	if opts.RuntimeMetrics != nil {
		r.Use(opts.RuntimeMetrics.Middleware())
	}
	h.Register(r)
	return r, repo, h
}

func performRequest(r *gin.Engine, method string, path string, body string) *httptest.ResponseRecorder {
	return performRequestWithHeaders(r, method, path, body, nil)
}

func performRequestWithHeaders(r *gin.Engine, method string, path string, body string, headers map[string]string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	if body != "" {
		req.Header.Set("Content-Type", "application/json")
	}
	for key, value := range headers {
		req.Header.Set(key, value)
	}
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	return w
}

func createEventForHandlersTest(t *testing.T, r *gin.Engine) (slug string, organizerToken string) {
	t.Helper()
	payload := `{
		"title":"API validation event",
		"event_type":"one_time",
		"event_timezone":"UTC",
		"slot_duration_minutes":30,
		"proposed_slots":[
			{"date":"2026-01-10","time":"09:00"},
			{"date":"2026-01-10","time":"09:30"}
		]
	}`
	resp := performRequest(r, http.MethodPost, "/api/events", payload)
	if resp.Code != http.StatusCreated {
		t.Fatalf("create event expected 201, got %d: %s", resp.Code, resp.Body.String())
	}

	var parsed struct {
		Slug           string `json:"slug"`
		OrganizerToken string `json:"organizer_token"`
	}
	if err := json.Unmarshal(resp.Body.Bytes(), &parsed); err != nil {
		t.Fatalf("decode create event response: %v", err)
	}
	if parsed.Slug == "" || parsed.OrganizerToken == "" {
		t.Fatalf("create event missing slug or organizer_token: %+v", parsed)
	}
	return parsed.Slug, parsed.OrganizerToken
}

func createParticipantForHandlersTest(t *testing.T, r *gin.Engine, slug string, name string, timezone string) (participantID string, editToken string) {
	t.Helper()
	payload := fmt.Sprintf(`{"name":%q,"timezone":%q}`, name, timezone)
	resp := performRequest(r, http.MethodPost, fmt.Sprintf("/api/events/%s/participants", slug), payload)
	if resp.Code != http.StatusCreated {
		t.Fatalf("create participant expected 201, got %d: %s", resp.Code, resp.Body.String())
	}

	var parsed struct {
		Participant struct {
			ID string `json:"id"`
		} `json:"participant"`
		EditToken string `json:"edit_token"`
	}
	if err := json.Unmarshal(resp.Body.Bytes(), &parsed); err != nil {
		t.Fatalf("decode create participant response: %v", err)
	}
	if parsed.Participant.ID == "" || parsed.EditToken == "" {
		t.Fatalf("create participant missing id or token: %+v", parsed)
	}
	return parsed.Participant.ID, parsed.EditToken
}

func firstSlotStartForHandlersTest(t *testing.T, r *gin.Engine, slug string, organizerToken string) string {
	t.Helper()
	resp := performRequestWithHeaders(
		r,
		http.MethodGet,
		fmt.Sprintf("/api/events/%s", slug),
		"",
		map[string]string{"X-Organizer-Token": organizerToken},
	)
	if resp.Code != http.StatusOK {
		t.Fatalf("expected 200 event get, got %d body=%s", resp.Code, resp.Body.String())
	}
	var parsed struct {
		EventSlots []struct {
			SlotStartUTC string `json:"slot_start_utc"`
		} `json:"event_slots"`
	}
	if err := json.Unmarshal(resp.Body.Bytes(), &parsed); err != nil {
		t.Fatalf("decode event response: %v", err)
	}
	if len(parsed.EventSlots) == 0 || strings.TrimSpace(parsed.EventSlots[0].SlotStartUTC) == "" {
		t.Fatalf("expected event slots in response, body=%s", resp.Body.String())
	}
	return parsed.EventSlots[0].SlotStartUTC
}

func lockFirstSlotForHandlersTest(t *testing.T, r *gin.Engine, slug string, organizerToken string) string {
	t.Helper()
	slotStart := firstSlotStartForHandlersTest(t, r, slug, organizerToken)
	lockResp := performRequest(
		r,
		http.MethodPost,
		fmt.Sprintf("/api/events/%s/lock", slug),
		fmt.Sprintf(`{"organizer_token":%q,"slot_start_utc_list":[%q]}`, organizerToken, slotStart),
	)
	if lockResp.Code != http.StatusOK {
		t.Fatalf("expected 200 lock response, got %d body=%s", lockResp.Code, lockResp.Body.String())
	}
	return slotStart
}

func seedCalendarConnectionWithStatusForHandlersTest(
	t *testing.T,
	repo *handlersFakeRepo,
	slug string,
	provider string,
	status string,
) repository.CalendarConnection {
	t.Helper()
	event, err := repo.GetEventBySlug(context.Background(), slug)
	if err != nil {
		t.Fatalf("failed to load event by slug: %v", err)
	}
	normalizedStatus := strings.TrimSpace(status)
	if normalizedStatus == "" {
		normalizedStatus = "active"
	}
	connection, err := repo.UpsertCalendarConnection(context.Background(), repository.UpsertCalendarConnectionInput{
		EventID:      event.ID,
		Provider:     provider,
		AccountEmail: "owner@example.com",
		AccessToken:  "access-token",
		RefreshToken: "refresh-token",
		Scopes:       []string{"Calendars.Read"},
		Status:       normalizedStatus,
	})
	if err != nil {
		t.Fatalf("failed to upsert calendar connection: %v", err)
	}
	err = repo.ReplaceCalendarConnectionCalendars(context.Background(), connection.ID, []repository.CalendarConnectionCalendar{
		{
			ProviderCalendarID:   "primary",
			Name:                 "Primary",
			IsPrimary:            true,
			SelectedForConflicts: true,
			SelectedForWriteback: true,
		},
		{
			ProviderCalendarID:   "team",
			Name:                 "Team",
			IsPrimary:            false,
			SelectedForConflicts: true,
			SelectedForWriteback: false,
		},
	})
	if err != nil {
		t.Fatalf("failed to seed calendars: %v", err)
	}
	return connection
}

func seedCalendarConnectionForHandlersTest(t *testing.T, repo *handlersFakeRepo, slug string, provider string) repository.CalendarConnection {
	t.Helper()
	return seedCalendarConnectionWithStatusForHandlersTest(t, repo, slug, provider, "active")
}

func TestCreateEvent_InvalidJSONBody_Returns400(t *testing.T) {
	r := newHandlersTestRouter()
	resp := performRequest(r, http.MethodPost, "/api/events", `{"title":"bad"`)
	if resp.Code != http.StatusBadRequest {
		t.Fatalf("expected 400, got %d, body=%s", resp.Code, resp.Body.String())
	}
}

func TestCreateEvent_InvalidTimezone_Returns400(t *testing.T) {
	r := newHandlersTestRouter()
	payload := `{
		"title":"Bad TZ",
		"event_type":"one_time",
		"event_timezone":"Mars/Phobos",
		"proposed_slots":[{"date":"2026-01-10","time":"09:00"}]
	}`
	resp := performRequest(r, http.MethodPost, "/api/events", payload)
	if resp.Code != http.StatusBadRequest {
		t.Fatalf("expected 400, got %d, body=%s", resp.Code, resp.Body.String())
	}
	if !strings.Contains(resp.Body.String(), "invalid timezone") {
		t.Fatalf("expected invalid timezone error, got %s", resp.Body.String())
	}
}

func TestCreateEvent_CustomSlugConflict_Returns409(t *testing.T) {
	r := newHandlersTestRouter()
	first := `{
		"title":"Team Sync",
		"custom_slug":"team-sync",
		"event_type":"one_time",
		"event_timezone":"UTC",
		"slot_duration_minutes":30,
		"proposed_slots":[{"date":"2026-01-10","time":"09:00"}]
	}`
	firstResp := performRequest(r, http.MethodPost, "/api/events", first)
	if firstResp.Code != http.StatusCreated {
		t.Fatalf("expected first create 201, got %d, body=%s", firstResp.Code, firstResp.Body.String())
	}

	secondResp := performRequest(r, http.MethodPost, "/api/events", first)
	if secondResp.Code != http.StatusConflict {
		t.Fatalf("expected conflict 409, got %d, body=%s", secondResp.Code, secondResp.Body.String())
	}
	if !strings.Contains(secondResp.Body.String(), "already taken") {
		t.Fatalf("expected already taken message, got %s", secondResp.Body.String())
	}
}

func TestEventSlugAvailability_ReflectsExistingEvents(t *testing.T) {
	r := newHandlersTestRouter()

	initialResp := performRequest(r, http.MethodGet, "/api/events/slug-availability?slug=Team-Sync", "")
	if initialResp.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d body=%s", initialResp.Code, initialResp.Body.String())
	}
	if !strings.Contains(initialResp.Body.String(), `"slug":"team-sync"`) {
		t.Fatalf("expected normalized slug, body=%s", initialResp.Body.String())
	}
	if !strings.Contains(initialResp.Body.String(), `"available":true`) {
		t.Fatalf("expected available=true before create, body=%s", initialResp.Body.String())
	}

	createResp := performRequest(r, http.MethodPost, "/api/events", `{
		"title":"Team Sync",
		"custom_slug":"team-sync",
		"event_type":"one_time",
		"event_timezone":"UTC",
		"slot_duration_minutes":30,
		"proposed_slots":[{"date":"2026-01-10","time":"09:00"}]
	}`)
	if createResp.Code != http.StatusCreated {
		t.Fatalf("expected create 201, got %d, body=%s", createResp.Code, createResp.Body.String())
	}

	afterResp := performRequest(r, http.MethodGet, "/api/events/slug-availability?slug=team-sync", "")
	if afterResp.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d body=%s", afterResp.Code, afterResp.Body.String())
	}
	if !strings.Contains(afterResp.Body.String(), `"available":false`) {
		t.Fatalf("expected available=false after create, body=%s", afterResp.Body.String())
	}
}

func TestCreateParticipant_RequiresNameWhenNotAnonymous(t *testing.T) {
	r := newHandlersTestRouter()
	slug, _ := createEventForHandlersTest(t, r)

	resp := performRequest(r, http.MethodPost, fmt.Sprintf("/api/events/%s/participants", slug), `{"name":"","timezone":"UTC","anonymous":false}`)
	if resp.Code != http.StatusBadRequest {
		t.Fatalf("expected 400, got %d, body=%s", resp.Code, resp.Body.String())
	}
	if !strings.Contains(resp.Body.String(), "name is required") {
		t.Fatalf("expected name validation error, got %s", resp.Body.String())
	}
}

func TestCreateParticipant_EnforcesPerEventParticipantLimit(t *testing.T) {
	r := newHandlersTestRouter()
	slug, _ := createEventForHandlersTest(t, r)

	for i := 0; i < 100; i++ {
		resp := performRequest(
			r,
			http.MethodPost,
			fmt.Sprintf("/api/events/%s/participants", slug),
			fmt.Sprintf(`{"name":"User %d","timezone":"UTC"}`, i+1),
		)
		if resp.Code != http.StatusCreated {
			t.Fatalf("expected participant create 201 at index %d, got %d body=%s", i, resp.Code, resp.Body.String())
		}
	}

	overflowResp := performRequest(
		r,
		http.MethodPost,
		fmt.Sprintf("/api/events/%s/participants", slug),
		`{"name":"Overflow","timezone":"UTC"}`,
	)
	if overflowResp.Code != http.StatusTooManyRequests {
		t.Fatalf("expected 429 after participant cap reached, got %d body=%s", overflowResp.Code, overflowResp.Body.String())
	}
	if !strings.Contains(strings.ToLower(overflowResp.Body.String()), "limit reached") {
		t.Fatalf("expected limit reached error message, got %s", overflowResp.Body.String())
	}
}

func TestCreateParticipant_AllowsEmptyNameWhenEventAnonymousModeEnabled(t *testing.T) {
	r := newHandlersTestRouter()
	createResp := performRequest(r, http.MethodPost, "/api/events", `{
		"title":"Anonymous event",
		"event_type":"one_time",
		"event_timezone":"UTC",
		"slot_duration_minutes":30,
		"anonymous_mode":true,
		"proposed_slots":[{"date":"2026-01-10","time":"09:00"}]
	}`)
	if createResp.Code != http.StatusCreated {
		t.Fatalf("expected create 201, got %d, body=%s", createResp.Code, createResp.Body.String())
	}
	var created struct {
		Slug string `json:"slug"`
	}
	if err := json.Unmarshal(createResp.Body.Bytes(), &created); err != nil {
		t.Fatalf("decode create response: %v", err)
	}

	resp := performRequest(r, http.MethodPost, fmt.Sprintf("/api/events/%s/participants", created.Slug), `{"name":"","timezone":"UTC","anonymous":false}`)
	if resp.Code != http.StatusCreated {
		t.Fatalf("expected 201, got %d, body=%s", resp.Code, resp.Body.String())
	}
}

func TestCreateParticipant_RequiresValidEventPasscodeWhenConfigured(t *testing.T) {
	r := newHandlersTestRouter()
	createResp := performRequest(r, http.MethodPost, "/api/events", `{
		"title":"Protected event",
		"event_type":"one_time",
		"event_timezone":"UTC",
		"slot_duration_minutes":30,
		"access_passcode":"team-secret",
		"proposed_slots":[{"date":"2026-01-10","time":"09:00"}]
	}`)
	if createResp.Code != http.StatusCreated {
		t.Fatalf("expected create 201, got %d, body=%s", createResp.Code, createResp.Body.String())
	}
	var created struct {
		Slug string `json:"slug"`
	}
	if err := json.Unmarshal(createResp.Body.Bytes(), &created); err != nil {
		t.Fatalf("decode create response: %v", err)
	}

	missingPasscode := performRequest(r, http.MethodPost, fmt.Sprintf("/api/events/%s/participants", created.Slug), `{"name":"Alice","timezone":"UTC"}`)
	if missingPasscode.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for missing passcode, got %d, body=%s", missingPasscode.Code, missingPasscode.Body.String())
	}
	if !strings.Contains(missingPasscode.Body.String(), "invalid access_passcode") {
		t.Fatalf("expected invalid access_passcode message, got %s", missingPasscode.Body.String())
	}

	wrongPasscode := performRequest(r, http.MethodPost, fmt.Sprintf("/api/events/%s/participants", created.Slug), `{"name":"Alice","timezone":"UTC","access_passcode":"wrong"}`)
	if wrongPasscode.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for wrong passcode, got %d, body=%s", wrongPasscode.Code, wrongPasscode.Body.String())
	}
	if !strings.Contains(wrongPasscode.Body.String(), "invalid access_passcode") {
		t.Fatalf("expected invalid access_passcode message, got %s", wrongPasscode.Body.String())
	}

	okResp := performRequest(r, http.MethodPost, fmt.Sprintf("/api/events/%s/participants", created.Slug), `{"name":"Alice","timezone":"UTC","access_passcode":"team-secret"}`)
	if okResp.Code != http.StatusCreated {
		t.Fatalf("expected 201 with correct passcode, got %d, body=%s", okResp.Code, okResp.Body.String())
	}
}

func TestCreateParticipant_FinalizeNotificationRequiresValidEmail(t *testing.T) {
	r := newHandlersTestRouter()
	slug, _ := createEventForHandlersTest(t, r)

	missingEmail := performRequest(
		r,
		http.MethodPost,
		fmt.Sprintf("/api/events/%s/participants", slug),
		`{"name":"Alice","timezone":"UTC","notify_on_finalize":true}`,
	)
	if missingEmail.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for missing notification email, got %d, body=%s", missingEmail.Code, missingEmail.Body.String())
	}
	if !strings.Contains(missingEmail.Body.String(), "notification_email is required") {
		t.Fatalf("expected notification_email required message, got %s", missingEmail.Body.String())
	}

	invalidEmail := performRequest(
		r,
		http.MethodPost,
		fmt.Sprintf("/api/events/%s/participants", slug),
		`{"name":"Alice","timezone":"UTC","notify_on_finalize":true,"notification_email":"not-an-email"}`,
	)
	if invalidEmail.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for invalid notification email, got %d, body=%s", invalidEmail.Code, invalidEmail.Body.String())
	}
	if !strings.Contains(invalidEmail.Body.String(), "invalid notification_email") {
		t.Fatalf("expected invalid notification_email message, got %s", invalidEmail.Body.String())
	}
}

func TestReplaceAvailability_InvalidToken_Returns401(t *testing.T) {
	r := newHandlersTestRouter()
	slug, _ := createEventForHandlersTest(t, r)
	participantID, _ := createParticipantForHandlersTest(t, r, slug, "Alice", "UTC")

	resp := performRequest(
		r,
		http.MethodPut,
		fmt.Sprintf("/api/events/%s/participants/%s/availability", slug, participantID),
		`{"timezone":"UTC","edit_token":"wrong-token","slot_start_utc":["2026-01-10T09:00:00Z"]}`,
	)
	if resp.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401, got %d, body=%s", resp.Code, resp.Body.String())
	}
}

func TestReplaceAvailability_InvalidTimestamp_Returns400(t *testing.T) {
	r := newHandlersTestRouter()
	slug, _ := createEventForHandlersTest(t, r)
	participantID, editToken := createParticipantForHandlersTest(t, r, slug, "Alice", "UTC")

	resp := performRequest(
		r,
		http.MethodPut,
		fmt.Sprintf("/api/events/%s/participants/%s/availability", slug, participantID),
		fmt.Sprintf(`{"timezone":"UTC","edit_token":%q,"slot_start_utc":["not-a-timestamp"]}`, editToken),
	)
	if resp.Code != http.StatusBadRequest {
		t.Fatalf("expected 400, got %d, body=%s", resp.Code, resp.Body.String())
	}
	if !strings.Contains(resp.Body.String(), "invalid slot_start_utc") {
		t.Fatalf("expected invalid slot_start_utc validation error, got %s", resp.Body.String())
	}
}

func TestReplaceAvailability_OutOfEventRange_Returns400(t *testing.T) {
	r := newHandlersTestRouter()
	slug, _ := createEventForHandlersTest(t, r)
	participantID, editToken := createParticipantForHandlersTest(t, r, slug, "Alice", "UTC")

	resp := performRequest(
		r,
		http.MethodPut,
		fmt.Sprintf("/api/events/%s/participants/%s/availability", slug, participantID),
		fmt.Sprintf(`{"timezone":"UTC","edit_token":%q,"slot_start_utc":["2026-01-10T11:00:00Z"]}`, editToken),
	)
	if resp.Code != http.StatusBadRequest {
		t.Fatalf("expected 400, got %d, body=%s", resp.Code, resp.Body.String())
	}
	if !strings.Contains(resp.Body.String(), "slot out of event range") {
		t.Fatalf("expected slot out of range error, got %s", resp.Body.String())
	}
}

func TestReplaceAvailability_WithCannotMakeVotes(t *testing.T) {
	r := newHandlersTestRouter()
	slug, _ := createEventForHandlersTest(t, r)
	participantID, editToken := createParticipantForHandlersTest(t, r, slug, "Alice", "UTC")

	resp := performRequest(
		r,
		http.MethodPut,
		fmt.Sprintf("/api/events/%s/participants/%s/availability", slug, participantID),
		fmt.Sprintf(`{
			"timezone":"UTC",
			"edit_token":%q,
			"slot_start_utc":["2026-01-10T09:00:00Z"],
			"cannot_make_slot_start_utc":["2026-01-10T09:30:00Z"]
		}`, editToken),
	)
	if resp.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d body=%s", resp.Code, resp.Body.String())
	}

	viewResp := performRequestWithHeaders(
		r,
		http.MethodGet,
		fmt.Sprintf("/api/events/%s", slug),
		"",
		map[string]string{
			"X-Participant-Id": participantID,
			"X-Edit-Token":     editToken,
		},
	)
	if viewResp.Code != http.StatusOK {
		t.Fatalf("expected 200 from get event, got %d body=%s", viewResp.Code, viewResp.Body.String())
	}

	var out struct {
		MyCannotMakeAvailability []string `json:"my_cannot_make_availability"`
		Heatmap                  []struct {
			SlotStartUTC    string `json:"slot_start_utc"`
			Count           int    `json:"count"`
			CannotMakeCount int    `json:"cannot_make_count"`
		} `json:"heatmap"`
	}
	if err := json.Unmarshal(viewResp.Body.Bytes(), &out); err != nil {
		t.Fatalf("unmarshal response: %v", err)
	}

	if len(out.MyCannotMakeAvailability) != 1 || out.MyCannotMakeAvailability[0] != "2026-01-10T09:30:00Z" {
		t.Fatalf("expected cannot_make availability for 09:30, got %v", out.MyCannotMakeAvailability)
	}

	heatmapByStart := map[string]struct {
		Count           int
		CannotMakeCount int
	}{}
	for _, row := range out.Heatmap {
		heatmapByStart[row.SlotStartUTC] = struct {
			Count           int
			CannotMakeCount int
		}{
			Count:           row.Count,
			CannotMakeCount: row.CannotMakeCount,
		}
	}
	if got := heatmapByStart["2026-01-10T09:00:00Z"].Count; got != 1 {
		t.Fatalf("expected positive count=1 for 09:00, got %d", got)
	}
	if got := heatmapByStart["2026-01-10T09:30:00Z"].CannotMakeCount; got != 1 {
		t.Fatalf("expected cannot_make_count=1 for 09:30, got %d", got)
	}
	if got := heatmapByStart["2026-01-10T09:30:00Z"].Count; got != 0 {
		t.Fatalf("expected availability count=0 for cannot_make-only slot, got %d", got)
	}
}

func TestLockEvent_InvalidOrganizerToken_Returns401(t *testing.T) {
	r := newHandlersTestRouter()
	slug, _ := createEventForHandlersTest(t, r)

	resp := performRequest(
		r,
		http.MethodPost,
		fmt.Sprintf("/api/events/%s/lock", slug),
		`{"organizer_token":"wrong-token","slot_start_utc":"2026-01-10T09:00:00Z"}`,
	)
	if resp.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401, got %d, body=%s", resp.Code, resp.Body.String())
	}
}

func TestLockEvent_IdempotencyKeyReturnsCachedResponse(t *testing.T) {
	r := newHandlersTestRouter()
	slug, organizerToken := createEventForHandlersTest(t, r)
	payload := fmt.Sprintf(`{"organizer_token":%q,"slot_start_utc_list":["2026-01-10T09:00:00Z"]}`, organizerToken)
	headers := map[string]string{
		"X-Idempotency-Key": "lock:" + slug + ":2026-01-10T09:00:00Z",
	}

	first := performRequestWithHeaders(r, http.MethodPost, fmt.Sprintf("/api/events/%s/lock", slug), payload, headers)
	if first.Code != http.StatusOK {
		t.Fatalf("expected first lock request to succeed, got %d body=%s", first.Code, first.Body.String())
	}

	second := performRequestWithHeaders(r, http.MethodPost, fmt.Sprintf("/api/events/%s/lock", slug), payload, headers)
	if second.Code != http.StatusOK {
		t.Fatalf("expected second idempotent lock request to return cached success, got %d body=%s", second.Code, second.Body.String())
	}
	if second.Body.String() != first.Body.String() {
		t.Fatalf("expected cached idempotent response body to match first response")
	}
}

func TestDownloadICS_RequiresLockedEvent(t *testing.T) {
	r := newHandlersTestRouter()
	slug, _ := createEventForHandlersTest(t, r)

	resp := performRequest(r, http.MethodGet, fmt.Sprintf("/api/events/%s/ics", slug), "")
	if resp.Code != http.StatusBadRequest {
		t.Fatalf("expected 400, got %d, body=%s", resp.Code, resp.Body.String())
	}
	if !strings.Contains(resp.Body.String(), "event is not locked") {
		t.Fatalf("expected event is not locked error, got %s", resp.Body.String())
	}
}

func TestDownloadICS_InteroperabilityFieldsAndMultipleEvents(t *testing.T) {
	r := newHandlersTestRouter()
	slug, organizerToken := createEventForHandlersTest(t, r)

	lockPayload := fmt.Sprintf(`{
		"organizer_token":%q,
		"slot_start_utc_list":["2026-01-10T09:00:00Z","2026-01-10T09:30:00Z"]
	}`, organizerToken)
	lockResp := performRequest(r, http.MethodPost, fmt.Sprintf("/api/events/%s/lock", slug), lockPayload)
	if lockResp.Code != http.StatusOK {
		t.Fatalf("expected 200 lock response, got %d body=%s", lockResp.Code, lockResp.Body.String())
	}

	resp := performRequest(r, http.MethodGet, fmt.Sprintf("/api/events/%s/ics", slug), "")
	if resp.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d body=%s", resp.Code, resp.Body.String())
	}
	body := resp.Body.String()
	if !strings.Contains(body, "METHOD:PUBLISH") {
		t.Fatalf("expected METHOD:PUBLISH in ics payload, body=%s", body)
	}
	if !strings.Contains(body, "X-WHENWEMEET-SLUG:") {
		t.Fatalf("expected slug metadata in ics payload, body=%s", body)
	}
	if !strings.Contains(body, "X-WHENWEMEET-SLOT-DURATION-MINUTES:30") {
		t.Fatalf("expected slot duration metadata in ics payload, body=%s", body)
	}
	if strings.Count(body, "BEGIN:VEVENT") != 2 {
		t.Fatalf("expected 2 VEVENT blocks in ics payload, got %d body=%s", strings.Count(body, "BEGIN:VEVENT"), body)
	}
}

func TestHealthz_IncludesRuntimeMetricsWhenConfigured(t *testing.T) {
	metrics := middleware.NewRuntimeMetrics(middleware.RuntimeMetricsOptions{})
	r, _, _ := newHandlersTestRouterWithOptions(HandlerOptions{
		RuntimeMetrics: metrics,
	})

	resp := performRequest(r, http.MethodGet, "/healthz", "")
	if resp.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d body=%s", resp.Code, resp.Body.String())
	}
	var parsed map[string]any
	if err := json.Unmarshal(resp.Body.Bytes(), &parsed); err != nil {
		t.Fatalf("decode healthz: %v body=%s", err, resp.Body.String())
	}
	if _, ok := parsed["runtime"]; !ok {
		t.Fatalf("expected runtime section in healthz, body=%s", resp.Body.String())
	}
}

func TestGetEvent_PublicViewRedactsParticipantNames(t *testing.T) {
	r := newHandlersTestRouter()
	slug, _ := createEventForHandlersTest(t, r)
	_, _ = createParticipantForHandlersTest(t, r, slug, "Visible Name", "UTC")

	resp := performRequest(r, http.MethodGet, fmt.Sprintf("/api/events/%s", slug), "")
	if resp.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d, body=%s", resp.Code, resp.Body.String())
	}

	var parsed struct {
		Participants []struct {
			Name string `json:"name"`
		} `json:"participants"`
	}
	if err := json.Unmarshal(resp.Body.Bytes(), &parsed); err != nil {
		t.Fatalf("decode get event response: %v", err)
	}
	if len(parsed.Participants) != 1 {
		t.Fatalf("expected one participant, got %d", len(parsed.Participants))
	}
	if parsed.Participants[0].Name != "" {
		t.Fatalf("public view should redact participant names, got %q", parsed.Participants[0].Name)
	}
}

func TestGetEvent_ParticipantHeadersAuthorizeWithoutQueryTokens(t *testing.T) {
	r := newHandlersTestRouter()
	slug, _ := createEventForHandlersTest(t, r)
	participantID, editToken := createParticipantForHandlersTest(t, r, slug, "Visible Name", "UTC")

	resp := performRequestWithHeaders(
		r,
		http.MethodGet,
		fmt.Sprintf("/api/events/%s", slug),
		"",
		map[string]string{
			"X-Participant-Id": participantID,
			"X-Edit-Token":     editToken,
		},
	)
	if resp.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d, body=%s", resp.Code, resp.Body.String())
	}

	var parsed struct {
		Participants []struct {
			Name string `json:"name"`
		} `json:"participants"`
		MyAvailability []string `json:"my_availability"`
	}
	if err := json.Unmarshal(resp.Body.Bytes(), &parsed); err != nil {
		t.Fatalf("decode get event response: %v", err)
	}
	if len(parsed.Participants) != 1 {
		t.Fatalf("expected one participant, got %d", len(parsed.Participants))
	}
	if parsed.Participants[0].Name != "Visible Name" {
		t.Fatalf("expected authorized view to keep participant name, got %q", parsed.Participants[0].Name)
	}
}

func TestGetEvent_QueryCredentialsDoNotAuthorizePrivateView(t *testing.T) {
	r := newHandlersTestRouter()
	slug, _ := createEventForHandlersTest(t, r)
	participantID, editToken := createParticipantForHandlersTest(t, r, slug, "Visible Name", "UTC")

	resp := performRequest(
		r,
		http.MethodGet,
		fmt.Sprintf("/api/events/%s?participant_id=%s&edit_token=%s", slug, participantID, editToken),
		"",
	)
	if resp.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d, body=%s", resp.Code, resp.Body.String())
	}

	var parsed struct {
		Participants []struct {
			Name string `json:"name"`
		} `json:"participants"`
	}
	if err := json.Unmarshal(resp.Body.Bytes(), &parsed); err != nil {
		t.Fatalf("decode get event response: %v", err)
	}
	if len(parsed.Participants) != 1 {
		t.Fatalf("expected one participant, got %d", len(parsed.Participants))
	}
	if parsed.Participants[0].Name != "" {
		t.Fatalf("query credentials must not authorize private view, got participant name %q", parsed.Participants[0].Name)
	}
}

func TestGetEvent_ParticipantViewRedactsOtherParticipantNames(t *testing.T) {
	r := newHandlersTestRouter()
	slug, _ := createEventForHandlersTest(t, r)
	participantID, editToken := createParticipantForHandlersTest(t, r, slug, "Alice", "UTC")
	_, _ = createParticipantForHandlersTest(t, r, slug, "Bob", "UTC")

	resp := performRequestWithHeaders(
		r,
		http.MethodGet,
		fmt.Sprintf("/api/events/%s", slug),
		"",
		map[string]string{
			"X-Participant-Id": participantID,
			"X-Edit-Token":     editToken,
		},
	)
	if resp.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d, body=%s", resp.Code, resp.Body.String())
	}

	var parsed struct {
		Participants []struct {
			ID   string `json:"id"`
			Name string `json:"name"`
		} `json:"participants"`
	}
	if err := json.Unmarshal(resp.Body.Bytes(), &parsed); err != nil {
		t.Fatalf("decode get event response: %v", err)
	}
	if len(parsed.Participants) != 2 {
		t.Fatalf("expected two participants, got %d", len(parsed.Participants))
	}
	for _, participant := range parsed.Participants {
		if participant.ID == participantID {
			if participant.Name != "Alice" {
				t.Fatalf("expected current participant name to remain available, got %q", participant.Name)
			}
			continue
		}
		if participant.Name != "" {
			t.Fatalf("expected other participant names to be redacted, got %q", participant.Name)
		}
	}
}

func TestStreamEvent_UsesLightweightValidationPath(t *testing.T) {
	r, repo := newHandlersTestRouterWithRepo()
	slug, _ := createEventForHandlersTest(t, r)

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	req := httptest.NewRequest(http.MethodGet, fmt.Sprintf("/api/events/%s/stream", slug), nil).WithContext(ctx)
	w := httptest.NewRecorder()
	done := make(chan struct{})

	go func() {
		r.ServeHTTP(w, req)
		close(done)
	}()

	time.Sleep(80 * time.Millisecond)
	cancel()

	select {
	case <-done:
	case <-time.After(2 * time.Second):
		t.Fatal("stream handler did not stop after context cancel")
	}

	if w.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d, body=%s", w.Code, w.Body.String())
	}
	if !strings.Contains(w.Body.String(), "event: ready") {
		t.Fatalf("expected SSE ready event, got %s", w.Body.String())
	}
	if repo.getEventBySlugCalls == 0 {
		t.Fatal("expected stream validation to check event existence")
	}
	if repo.getEventSlotsCalls != 0 {
		t.Fatalf("expected no event slot load on stream setup, got %d calls", repo.getEventSlotsCalls)
	}
	if repo.getParticipantsCall != 0 {
		t.Fatalf("expected no participant load on stream setup, got %d calls", repo.getParticipantsCall)
	}
	if repo.getHeatmapCalls != 0 {
		t.Fatalf("expected no heatmap load on stream setup, got %d calls", repo.getHeatmapCalls)
	}
}

func TestLongPollEvent_UsesLightweightValidationPath(t *testing.T) {
	r, repo := newHandlersTestRouterWithRepo()
	slug, _ := createEventForHandlersTest(t, r)

	startedAt := time.Now()
	resp := performRequest(
		r,
		http.MethodGet,
		fmt.Sprintf("/api/events/%s/long-poll?timeout_ms=20", slug),
		"",
	)
	if resp.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d body=%s", resp.Code, resp.Body.String())
	}
	if time.Since(startedAt) < 20*time.Millisecond {
		t.Fatalf("expected long-poll timeout wait, duration=%s", time.Since(startedAt))
	}

	var parsed struct {
		Updated bool   `json:"updated"`
		Reason  string `json:"reason"`
	}
	if err := json.Unmarshal(resp.Body.Bytes(), &parsed); err != nil {
		t.Fatalf("decode long-poll response: %v body=%s", err, resp.Body.String())
	}
	if parsed.Updated {
		t.Fatalf("expected timeout long-poll result, body=%s", resp.Body.String())
	}
	if parsed.Reason != "timeout" {
		t.Fatalf("expected timeout reason, got %q", parsed.Reason)
	}
	if repo.getEventBySlugCalls == 0 {
		t.Fatal("expected long-poll validation to check event existence")
	}
	if repo.getEventSlotsCalls != 0 {
		t.Fatalf("expected no event slot load on long-poll setup, got %d calls", repo.getEventSlotsCalls)
	}
	if repo.getParticipantsCall != 0 {
		t.Fatalf("expected no participant load on long-poll setup, got %d calls", repo.getParticipantsCall)
	}
	if repo.getHeatmapCalls != 0 {
		t.Fatalf("expected no heatmap load on long-poll setup, got %d calls", repo.getHeatmapCalls)
	}
}

func TestLongPollEvent_ReturnsUpdatedWhenPublished(t *testing.T) {
	r, repo, h := newHandlersTestRouterWithHandler()
	slug, _ := createEventForHandlersTest(t, r)

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	req := httptest.NewRequest(http.MethodGet, fmt.Sprintf("/api/events/%s/long-poll?timeout_ms=3000", slug), nil).WithContext(ctx)
	w := httptest.NewRecorder()
	done := make(chan struct{})

	go func() {
		r.ServeHTTP(w, req)
		close(done)
	}()

	time.Sleep(80 * time.Millisecond)
	h.streams.Publish(slug)

	select {
	case <-done:
	case <-time.After(2 * time.Second):
		t.Fatal("long-poll handler did not return after publish")
	}

	if w.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d body=%s", w.Code, w.Body.String())
	}
	var parsed struct {
		Updated bool   `json:"updated"`
		Reason  string `json:"reason"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &parsed); err != nil {
		t.Fatalf("decode long-poll response: %v body=%s", err, w.Body.String())
	}
	if !parsed.Updated {
		t.Fatalf("expected updated=true, body=%s", w.Body.String())
	}
	if parsed.Reason != "event_updated" {
		t.Fatalf("expected event_updated reason, got %q", parsed.Reason)
	}
	if repo.getEventBySlugCalls == 0 {
		t.Fatal("expected long-poll validation to check event existence")
	}
}

func TestLongPollEvent_ReturnsManualRefreshWhenLiveUpdatesDisabled(t *testing.T) {
	r, _, _ := newHandlersTestRouterWithOptions(HandlerOptions{
		StreamForceDisableLive: true,
	})
	slug, _ := createEventForHandlersTest(t, r)

	resp := performRequest(r, http.MethodGet, fmt.Sprintf("/api/events/%s/long-poll?timeout_ms=20", slug), "")
	if resp.Code != http.StatusServiceUnavailable {
		t.Fatalf("expected 503, got %d body=%s", resp.Code, resp.Body.String())
	}
	if retryAfter := resp.Header().Get("Retry-After"); retryAfter == "" {
		t.Fatalf("expected Retry-After header, got empty")
	}

	var parsed struct {
		Error                 string `json:"error"`
		ManualRefreshRequired bool   `json:"manual_refresh_required"`
		RetryAfterMS          int    `json:"retry_after_ms"`
	}
	if err := json.Unmarshal(resp.Body.Bytes(), &parsed); err != nil {
		t.Fatalf("decode response: %v body=%s", err, resp.Body.String())
	}
	if !parsed.ManualRefreshRequired {
		t.Fatalf("expected manual_refresh_required=true, body=%s", resp.Body.String())
	}
	if parsed.RetryAfterMS <= 0 {
		t.Fatalf("expected positive retry_after_ms, body=%s", resp.Body.String())
	}
	if !strings.Contains(parsed.Error, "disabled") {
		t.Fatalf("expected disabled error message, got %q", parsed.Error)
	}
}

func TestStreamEvent_ReturnsManualRefreshWhenLiveUpdatesDisabled(t *testing.T) {
	r, _, _ := newHandlersTestRouterWithOptions(HandlerOptions{
		StreamForceDisableLive: true,
	})
	slug, _ := createEventForHandlersTest(t, r)

	resp := performRequest(r, http.MethodGet, fmt.Sprintf("/api/events/%s/stream", slug), "")
	if resp.Code != http.StatusServiceUnavailable {
		t.Fatalf("expected 503, got %d body=%s", resp.Code, resp.Body.String())
	}
	if retryAfter := resp.Header().Get("Retry-After"); retryAfter == "" {
		t.Fatalf("expected Retry-After header, got empty")
	}
}

func TestLongPollEvent_ReturnsManualRefreshWhenShedModeEnabled(t *testing.T) {
	metrics := middleware.NewRuntimeMetrics(middleware.RuntimeMetricsOptions{
		StreamShedInFlightThreshold: 1,
	})
	r, _, _ := newHandlersTestRouterWithOptions(HandlerOptions{
		RuntimeMetrics:         metrics,
		RuntimeStreamShedRetry: 6 * time.Second,
	})
	slug, _ := createEventForHandlersTest(t, r)

	resp := performRequest(r, http.MethodGet, fmt.Sprintf("/api/events/%s/long-poll?timeout_ms=20", slug), "")
	if resp.Code != http.StatusServiceUnavailable {
		t.Fatalf("expected 503, got %d body=%s", resp.Code, resp.Body.String())
	}
	if retryAfter := resp.Header().Get("Retry-After"); retryAfter != "6" {
		t.Fatalf("expected Retry-After=6, got %q", retryAfter)
	}
	var parsed struct {
		ManualRefreshRequired bool   `json:"manual_refresh_required"`
		DegradedReason        string `json:"degraded_reason"`
	}
	if err := json.Unmarshal(resp.Body.Bytes(), &parsed); err != nil {
		t.Fatalf("decode response: %v body=%s", err, resp.Body.String())
	}
	if !parsed.ManualRefreshRequired {
		t.Fatalf("expected manual_refresh_required=true, body=%s", resp.Body.String())
	}
	if parsed.DegradedReason != "inflight_shed" {
		t.Fatalf("expected inflight_shed reason, got %q", parsed.DegradedReason)
	}
}

func TestSharePage_RendersOGTagsAndRedirect(t *testing.T) {
	r := newHandlersTestRouter()
	slug, _ := createEventForHandlersTest(t, r)

	req := httptest.NewRequest(http.MethodGet, fmt.Sprintf("/s/%s", slug), nil)
	req.Host = "whenwemeet.io"
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d, body=%s", w.Code, w.Body.String())
	}

	body := w.Body.String()
	expectedCanonical := fmt.Sprintf("http://whenwemeet.io/s/%s", slug)
	expectedRedirect := fmt.Sprintf("http://whenwemeet.io/e/%s", slug)
	if !strings.Contains(body, `property="og:title"`) {
		t.Fatalf("expected og:title meta tag, body=%s", body)
	}
	if !strings.Contains(body, `property="og:url"`) || !strings.Contains(body, expectedCanonical) {
		t.Fatalf("expected og:url canonical %s, body=%s", expectedCanonical, body)
	}
	if !strings.Contains(body, `property="og:image"`) || !strings.Contains(body, "/og/events/") {
		t.Fatalf("expected og:image metadata, body=%s", body)
	}
	if !strings.Contains(body, `window.setTimeout`) || !strings.Contains(body, expectedRedirect) {
		t.Fatalf("expected delayed redirect to %s, body=%s", expectedRedirect, body)
	}
	if !strings.Contains(body, "Opening poll now") {
		t.Fatalf("expected share landing copy in body=%s", body)
	}
	if !strings.Contains(body, "Open poll and vote") {
		t.Fatalf("expected share CTA copy in body=%s", body)
	}
	if !strings.Contains(body, "Vote in your local time") {
		t.Fatalf("expected local-time reassurance in share page body=%s", body)
	}
	if !strings.Contains(body, `name="robots"`) || !strings.Contains(body, `noindex,nofollow,noarchive`) {
		t.Fatalf("expected noindex robots meta, body=%s", body)
	}
	if got := w.Header().Get("X-Robots-Tag"); got != "noindex,nofollow,noarchive" {
		t.Fatalf("expected X-Robots-Tag noindex,nofollow,noarchive, got %q", got)
	}
}

func TestSharePage_NotFoundReturnsNoindex(t *testing.T) {
	r := newHandlersTestRouter()
	resp := performRequest(r, http.MethodGet, "/s/missing-slug", "")
	if resp.Code != http.StatusNotFound {
		t.Fatalf("expected 404, got %d, body=%s", resp.Code, resp.Body.String())
	}
	if !strings.Contains(resp.Body.String(), `noindex,nofollow,noarchive`) {
		t.Fatalf("expected noindex robots on missing share page, body=%s", resp.Body.String())
	}
	if got := resp.Header().Get("X-Robots-Tag"); got != "noindex,nofollow,noarchive" {
		t.Fatalf("expected X-Robots-Tag noindex,nofollow,noarchive, got %q", got)
	}
}

func TestSharePage_LockedPollIncludesFinalAnswerSummary(t *testing.T) {
	r := newHandlersTestRouter()
	slug, organizerToken := createEventForHandlersTest(t, r)
	participantID, editToken := createParticipantForHandlersTest(t, r, slug, "Alice", "UTC")

	availabilityPayload := fmt.Sprintf(`{"timezone":"UTC","edit_token":%q,"slot_start_utc":["2026-01-10T09:00:00Z"]}`, editToken)
	replaceResp := performRequest(
		r,
		http.MethodPut,
		fmt.Sprintf("/api/events/%s/participants/%s/availability", slug, participantID),
		availabilityPayload,
	)
	if replaceResp.Code != http.StatusOK {
		t.Fatalf("expected availability replace 200, got %d, body=%s", replaceResp.Code, replaceResp.Body.String())
	}

	lockPayload := fmt.Sprintf(`{"organizer_token":%q,"slot_start_utc_list":["2026-01-10T09:00:00Z"]}`, organizerToken)
	lockResp := performRequest(r, http.MethodPost, fmt.Sprintf("/api/events/%s/lock", slug), lockPayload)
	if lockResp.Code != http.StatusOK {
		t.Fatalf("expected lock 200, got %d, body=%s", lockResp.Code, lockResp.Body.String())
	}

	req := httptest.NewRequest(http.MethodGet, fmt.Sprintf("/s/%s", slug), nil)
	req.Host = "whenwemeet.io"
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d, body=%s", w.Code, w.Body.String())
	}
	body := w.Body.String()
	if !strings.Contains(body, "Final answer ready") {
		t.Fatalf("expected finalized status line, body=%s", body)
	}
	if !strings.Contains(body, "Final answer: Sat Jan 10 09:00-09:30.") {
		t.Fatalf("expected final answer summary in share page, body=%s", body)
	}
	if !strings.Contains(body, "View final answer") {
		t.Fatalf("expected final answer CTA, body=%s", body)
	}
	if !strings.Contains(body, "add it to calendar") {
		t.Fatalf("expected calendar-forward copy in locked share page, body=%s", body)
	}
}

func TestOGEventImage_ReturnsPNGWithCacheHeaders(t *testing.T) {
	r := newHandlersTestRouter()
	slug, _ := createEventForHandlersTest(t, r)
	_, _ = createParticipantForHandlersTest(t, r, slug, "Alice", "UTC")

	resp := performRequest(r, http.MethodGet, fmt.Sprintf("/og/events/%s.png", slug), "")
	if resp.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d, body=%s", resp.Code, resp.Body.String())
	}
	if got := resp.Header().Get("Content-Type"); !strings.Contains(got, "image/png") {
		t.Fatalf("expected image/png content type, got %q", got)
	}
	if got := resp.Header().Get("Cache-Control"); !strings.Contains(got, "max-age=300") {
		t.Fatalf("expected cache header max-age=300, got %q", got)
	}
	if _, err := png.Decode(bytes.NewReader(resp.Body.Bytes())); err != nil {
		t.Fatalf("expected valid png payload, decode error: %v", err)
	}
}

func TestOGEventImage_NotFound(t *testing.T) {
	r := newHandlersTestRouter()
	resp := performRequest(r, http.MethodGet, "/og/events/missing.png", "")
	if resp.Code != http.StatusNotFound {
		t.Fatalf("expected 404, got %d, body=%s", resp.Code, resp.Body.String())
	}
}

func TestResultsImage_ReturnsPNGWithCacheHeaders(t *testing.T) {
	r := newHandlersTestRouter()
	slug, organizerToken := createEventForHandlersTest(t, r)
	participantID, editToken := createParticipantForHandlersTest(t, r, slug, "Alice", "UTC")

	availabilityPayload := fmt.Sprintf(`{"timezone":"UTC","edit_token":%q,"slot_start_utc":["2026-01-10T09:00:00Z"]}`, editToken)
	replaceResp := performRequest(
		r,
		http.MethodPut,
		fmt.Sprintf("/api/events/%s/participants/%s/availability", slug, participantID),
		availabilityPayload,
	)
	if replaceResp.Code != http.StatusOK {
		t.Fatalf("expected availability replace 200, got %d, body=%s", replaceResp.Code, replaceResp.Body.String())
	}

	lockPayload := fmt.Sprintf(`{"organizer_token":%q,"slot_start_utc_list":["2026-01-10T09:00:00Z"]}`, organizerToken)
	lockResp := performRequest(r, http.MethodPost, fmt.Sprintf("/api/events/%s/lock", slug), lockPayload)
	if lockResp.Code != http.StatusOK {
		t.Fatalf("expected lock 200, got %d, body=%s", lockResp.Code, lockResp.Body.String())
	}

	resp := performRequest(r, http.MethodGet, fmt.Sprintf("/api/events/%s/results.png", slug), "")
	if resp.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d, body=%s", resp.Code, resp.Body.String())
	}
	if got := resp.Header().Get("Content-Type"); !strings.Contains(got, "image/png") {
		t.Fatalf("expected image/png content type, got %q", got)
	}
	if got := resp.Header().Get("Cache-Control"); !strings.Contains(got, "max-age=60") {
		t.Fatalf("expected cache header max-age=60, got %q", got)
	}
	if _, err := png.Decode(bytes.NewReader(resp.Body.Bytes())); err != nil {
		t.Fatalf("expected valid png payload, decode error: %v", err)
	}
}

func TestResultsImageLines_UsesFinalAnswerCopyForLockedEvents(t *testing.T) {
	view := service.EventView{
		Event: models.Event{
			Title:                  "Team sync",
			IsLocked:               true,
			StartDate:              "2026-01-10",
			EndDate:                "2026-01-10",
			EventTimezone:          "UTC",
			LockedSlotStartUTCList: []string{"2026-01-10T09:00:00Z"},
		},
		Participants: []models.Participant{{ID: "p-1"}},
	}

	statusLine, subtitleLine, summaryLine, chartLabel := resultsImageLines(view, 3)
	if statusLine != "Final answer ready | 1 responses" {
		t.Fatalf("unexpected locked status line: %q", statusLine)
	}
	if subtitleLine != "Final answer card" {
		t.Fatalf("unexpected locked subtitle line: %q", subtitleLine)
	}
	if !strings.Contains(summaryLine, "Final slot:") {
		t.Fatalf("expected final slot summary, got %q", summaryLine)
	}
	if chartLabel != "Availability snapshot" {
		t.Fatalf("unexpected locked chart label: %q", chartLabel)
	}
}

func TestResultsImage_NotFound(t *testing.T) {
	r := newHandlersTestRouter()
	resp := performRequest(r, http.MethodGet, "/api/events/missing/results.png", "")
	if resp.Code != http.StatusNotFound {
		t.Fatalf("expected 404, got %d, body=%s", resp.Code, resp.Body.String())
	}
}

func TestListTemplates_ReturnsStarterTemplates(t *testing.T) {
	r := newHandlersTestRouter()
	resp := performRequest(r, http.MethodGet, "/api/templates", "")
	if resp.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d, body=%s", resp.Code, resp.Body.String())
	}

	var parsed struct {
		Templates []struct {
			ID            string `json:"id"`
			Name          string `json:"name"`
			EventType     string `json:"event_type"`
			ProposedSlots []struct {
				Time string `json:"time"`
			} `json:"proposed_slots"`
		} `json:"templates"`
	}
	if err := json.Unmarshal(resp.Body.Bytes(), &parsed); err != nil {
		t.Fatalf("decode templates response: %v", err)
	}
	if len(parsed.Templates) < 4 {
		t.Fatalf("expected at least 4 templates, got %d", len(parsed.Templates))
	}
	ids := map[string]bool{}
	for _, tpl := range parsed.Templates {
		ids[tpl.ID] = true
		if tpl.Name == "" {
			t.Fatalf("template name should not be empty: %+v", tpl)
		}
		if tpl.EventType == "" {
			t.Fatalf("template event_type should not be empty: %+v", tpl)
		}
		if len(tpl.ProposedSlots) == 0 {
			t.Fatalf("template should include proposed slots: %+v", tpl)
		}
	}
	for _, expected := range []string{"study-group", "standup", "dnd-night", "interview-loop"} {
		if !ids[expected] {
			t.Fatalf("missing template id %q", expected)
		}
	}
}

func TestDuplicateEvent_CreatesCopy(t *testing.T) {
	r := newHandlersTestRouter()
	slug, _ := createEventForHandlersTest(t, r)

	resp := performRequest(r, http.MethodPost, fmt.Sprintf("/api/events/%s/duplicate", slug), `{}`)
	if resp.Code != http.StatusCreated {
		t.Fatalf("expected 201, got %d, body=%s", resp.Code, resp.Body.String())
	}

	var parsed struct {
		Slug  string `json:"slug"`
		Event struct {
			Title string `json:"title"`
		} `json:"event"`
		SourceSlug string `json:"source_slug"`
	}
	if err := json.Unmarshal(resp.Body.Bytes(), &parsed); err != nil {
		t.Fatalf("decode duplicate response: %v", err)
	}
	if parsed.Slug == "" {
		t.Fatalf("duplicate slug should not be empty")
	}
	if parsed.Slug == slug {
		t.Fatalf("expected a new slug, got original slug %q", parsed.Slug)
	}
	if parsed.SourceSlug != slug {
		t.Fatalf("expected source_slug=%q, got %q", slug, parsed.SourceSlug)
	}
	if !strings.Contains(parsed.Event.Title, "(copy)") {
		t.Fatalf("expected duplicated title to include copy marker, got %q", parsed.Event.Title)
	}

	getResp := performRequest(r, http.MethodGet, fmt.Sprintf("/api/events/%s", parsed.Slug), "")
	if getResp.Code != http.StatusOK {
		t.Fatalf("expected duplicated event to load, got %d body=%s", getResp.Code, getResp.Body.String())
	}
}

func TestDuplicateEvent_NotFound(t *testing.T) {
	r := newHandlersTestRouter()
	resp := performRequest(r, http.MethodPost, "/api/events/missing/duplicate", `{}`)
	if resp.Code != http.StatusNotFound {
		t.Fatalf("expected 404, got %d, body=%s", resp.Code, resp.Body.String())
	}
}

func TestUpdateEventTitle_SucceedsForOrganizer(t *testing.T) {
	r := newHandlersTestRouter()
	slug, organizerToken := createEventForHandlersTest(t, r)

	resp := performRequest(r, http.MethodPatch, fmt.Sprintf("/api/events/%s", slug), fmt.Sprintf(`{
		"organizer_token": %q,
		"title": "Renamed planning sync"
	}`, organizerToken))
	if resp.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d body=%s", resp.Code, resp.Body.String())
	}
	if !strings.Contains(resp.Body.String(), `"title":"Renamed planning sync"`) {
		t.Fatalf("expected updated title in response, body=%s", resp.Body.String())
	}

	getResp := performRequestWithHeaders(
		r,
		http.MethodGet,
		fmt.Sprintf("/api/events/%s", slug),
		"",
		map[string]string{
			"X-Organizer-Token": organizerToken,
		},
	)
	if getResp.Code != http.StatusOK {
		t.Fatalf("expected 200 on get after rename, got %d body=%s", getResp.Code, getResp.Body.String())
	}
	if !strings.Contains(getResp.Body.String(), `"title":"Renamed planning sync"`) {
		t.Fatalf("expected persisted updated title, body=%s", getResp.Body.String())
	}
}

func TestUpdateEventTitle_RejectsInvalidToken(t *testing.T) {
	r := newHandlersTestRouter()
	slug, _ := createEventForHandlersTest(t, r)

	resp := performRequest(r, http.MethodPatch, fmt.Sprintf("/api/events/%s", slug), `{
		"organizer_token": "wrong-token",
		"title": "Renamed planning sync"
	}`)
	if resp.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401, got %d body=%s", resp.Code, resp.Body.String())
	}
}

func TestReminders_ConfigStatusAndSend(t *testing.T) {
	r := newHandlersTestRouter()
	slug, organizerToken := createEventForHandlersTest(t, r)
	participantID1, editToken1 := createParticipantForHandlersTest(t, r, slug, "Alice", "UTC")
	_, _ = createParticipantForHandlersTest(t, r, slug, "Bob", "UTC")

	availabilityPayload := fmt.Sprintf(`{"timezone":"UTC","edit_token":%q,"slot_start_utc":["2026-01-10T09:00:00Z"]}`, editToken1)
	availabilityResp := performRequest(
		r,
		http.MethodPut,
		fmt.Sprintf("/api/events/%s/participants/%s/availability", slug, participantID1),
		availabilityPayload,
	)
	if availabilityResp.Code != http.StatusOK {
		t.Fatalf("expected 200 for availability update, got %d body=%s", availabilityResp.Code, availabilityResp.Body.String())
	}

	deadline := time.Now().UTC().Add(2 * time.Hour).Format(time.RFC3339)
	configPayload := fmt.Sprintf(`{"organizer_token":%q,"deadline_utc":%q,"cadence":"daily","enabled":true}`, organizerToken, deadline)
	configResp := performRequest(r, http.MethodPatch, fmt.Sprintf("/api/events/%s/reminders", slug), configPayload)
	if configResp.Code != http.StatusOK {
		t.Fatalf("expected 200 for reminders config, got %d body=%s", configResp.Code, configResp.Body.String())
	}

	statusResp := performRequestWithHeaders(
		r,
		http.MethodGet,
		fmt.Sprintf("/api/events/%s/reminders/status", slug),
		"",
		map[string]string{"X-Organizer-Token": organizerToken},
	)
	if statusResp.Code != http.StatusOK {
		t.Fatalf("expected 200 for reminders status, got %d body=%s", statusResp.Code, statusResp.Body.String())
	}
	if !strings.Contains(statusResp.Body.String(), `"non_respondent_count":1`) {
		t.Fatalf("expected one non-respondent, body=%s", statusResp.Body.String())
	}

	sendPayload := fmt.Sprintf(`{"organizer_token":%q}`, organizerToken)
	sendResp := performRequest(r, http.MethodPost, fmt.Sprintf("/api/events/%s/reminders/send", slug), sendPayload)
	if sendResp.Code != http.StatusOK {
		t.Fatalf("expected 200 for reminders send, got %d body=%s", sendResp.Code, sendResp.Body.String())
	}
	if !strings.Contains(sendResp.Body.String(), `"sent_count":1`) {
		t.Fatalf("expected sent_count=1, body=%s", sendResp.Body.String())
	}
	if !strings.Contains(sendResp.Body.String(), `"non_respondents_notified":1`) {
		t.Fatalf("expected one recipient notified, body=%s", sendResp.Body.String())
	}
}

func TestReminders_RequiresOrganizerToken(t *testing.T) {
	r := newHandlersTestRouter()
	slug, _ := createEventForHandlersTest(t, r)

	configResp := performRequest(
		r,
		http.MethodPatch,
		fmt.Sprintf("/api/events/%s/reminders", slug),
		`{"deadline_utc":"2026-02-28T10:00:00Z"}`,
	)
	if configResp.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 for missing organizer token, got %d body=%s", configResp.Code, configResp.Body.String())
	}
}

func TestReminders_StatusRejectsQueryOrganizerToken(t *testing.T) {
	r := newHandlersTestRouter()
	slug, organizerToken := createEventForHandlersTest(t, r)

	statusResp := performRequest(
		r,
		http.MethodGet,
		fmt.Sprintf("/api/events/%s/reminders/status?organizer_token=%s", slug, organizerToken),
		"",
	)
	if statusResp.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 when organizer token is provided via query, got %d body=%s", statusResp.Code, statusResp.Body.String())
	}
}

func TestCalendarOverlayICS_ParsesBusyAndSuggestions(t *testing.T) {
	r := newHandlersTestRouter()
	ics := strings.Join([]string{
		"BEGIN:VCALENDAR",
		"VERSION:2.0",
		"BEGIN:VEVENT",
		"UID:test-1",
		"DTSTART:20260115T090000Z",
		"DTEND:20260115T100000Z",
		"END:VEVENT",
		"END:VCALENDAR",
	}, "\r\n")

	payload := fmt.Sprintf(`{
		"ics_text": %q,
		"event_type":"one_time",
		"day_keys":["2026-01-15"],
		"event_timezone":"UTC",
		"slot_duration_minutes":30,
		"range_start":"08:00",
		"range_end":"12:00"
	}`, ics)

	resp := performRequest(r, http.MethodPost, "/api/calendar/overlay/ics", payload)
	if resp.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d body=%s", resp.Code, resp.Body.String())
	}

	var parsed struct {
		ParsedEvents int `json:"parsed_events"`
		BusyBlocks   []struct {
			DayKey  string `json:"day_key"`
			TimeKey string `json:"time_key"`
		} `json:"busy_blocks"`
		SuggestedSlots []struct {
			DayKey  string `json:"day_key"`
			TimeKey string `json:"time_key"`
		} `json:"suggested_slots"`
	}
	if err := json.Unmarshal(resp.Body.Bytes(), &parsed); err != nil {
		t.Fatalf("decode response: %v", err)
	}
	if parsed.ParsedEvents != 1 {
		t.Fatalf("expected parsed_events=1, got %d", parsed.ParsedEvents)
	}

	foundBusy0900 := false
	for _, block := range parsed.BusyBlocks {
		if block.DayKey == "2026-01-15" && block.TimeKey == "09:00" {
			foundBusy0900 = true
			break
		}
	}
	if !foundBusy0900 {
		t.Fatalf("expected busy slot 2026-01-15 09:00, busy_blocks=%v", parsed.BusyBlocks)
	}

	foundSuggested1000 := false
	for _, slot := range parsed.SuggestedSlots {
		if slot.DayKey == "2026-01-15" && slot.TimeKey == "10:00" {
			foundSuggested1000 = true
			break
		}
	}
	if !foundSuggested1000 {
		t.Fatalf("expected suggested slot 2026-01-15 10:00, suggested_slots=%v", parsed.SuggestedSlots)
	}
}

func TestCalendarOverlayICS_RequiresDayKeys(t *testing.T) {
	r := newHandlersTestRouter()
	resp := performRequest(r, http.MethodPost, "/api/calendar/overlay/ics", `{
		"ics_text":"BEGIN:VCALENDAR\r\nEND:VCALENDAR"
	}`)
	if resp.Code != http.StatusBadRequest {
		t.Fatalf("expected 400, got %d body=%s", resp.Code, resp.Body.String())
	}
}

func TestCalendarOverlayProviders_DefaultDisabled(t *testing.T) {
	r := newHandlersTestRouter()
	resp := performRequest(r, http.MethodGet, "/api/calendar/overlay/providers", "")
	if resp.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d body=%s", resp.Code, resp.Body.String())
	}
	var payload struct {
		Providers map[string]struct {
			Enabled            bool     `json:"enabled"`
			Status             string   `json:"status"`
			DisplayName        string   `json:"display_name"`
			SetupHint          string   `json:"setup_hint"`
			MissingRequiredEnv []string `json:"missing_required_env"`
		} `json:"providers"`
	}
	if err := json.Unmarshal(resp.Body.Bytes(), &payload); err != nil {
		t.Fatalf("expected valid JSON response, err=%v body=%s", err, resp.Body.String())
	}
	google, ok := payload.Providers["google"]
	if !ok {
		t.Fatalf("expected google provider in response, body=%s", resp.Body.String())
	}
	if google.Enabled {
		t.Fatalf("expected google provider disabled, body=%s", resp.Body.String())
	}
	if google.Status != "not_configured" {
		t.Fatalf("expected google status not_configured, got %q body=%s", google.Status, resp.Body.String())
	}
	if google.DisplayName != "Google Calendar" {
		t.Fatalf("expected google display_name, got %q", google.DisplayName)
	}
	if len(google.MissingRequiredEnv) == 0 {
		t.Fatalf("expected google missing env list, body=%s", resp.Body.String())
	}

	outlook, ok := payload.Providers["outlook"]
	if !ok {
		t.Fatalf("expected outlook provider in response, body=%s", resp.Body.String())
	}
	if outlook.Enabled {
		t.Fatalf("expected outlook provider disabled, body=%s", resp.Body.String())
	}
	if outlook.Status != "not_configured" {
		t.Fatalf("expected outlook status not_configured, got %q body=%s", outlook.Status, resp.Body.String())
	}
	if outlook.DisplayName != "Outlook Calendar" {
		t.Fatalf("expected outlook display_name, got %q", outlook.DisplayName)
	}
	if len(outlook.MissingRequiredEnv) == 0 {
		t.Fatalf("expected outlook missing env list, body=%s", resp.Body.String())
	}
}

func TestCalendarOverlayOAuthStart_RequiresConfiguredProvider(t *testing.T) {
	r := newHandlersTestRouter()
	resp := performRequest(r, http.MethodPost, "/api/calendar/overlay/oauth/google/start", `{
		"event_type":"one_time",
		"day_keys":["2026-01-15"],
		"event_timezone":"UTC",
		"slot_duration_minutes":30,
		"range_start":"08:00",
		"range_end":"20:00"
	}`)
	if resp.Code != http.StatusServiceUnavailable {
		t.Fatalf("expected 503, got %d body=%s", resp.Code, resp.Body.String())
	}
}

func TestCalendarOverlayProviders_ConfiguredProviderIncludesReadyStatus(t *testing.T) {
	t.Setenv("GO_CALENDAR_GOOGLE_CLIENT_ID", "google-client-id")
	t.Setenv("GO_CALENDAR_GOOGLE_CLIENT_SECRET", "google-client-secret")
	t.Setenv("GO_CALENDAR_GOOGLE_REDIRECT_URI", "http://localhost:8080/api/calendar/overlay/oauth/google/callback")

	r := newHandlersTestRouter()
	resp := performRequest(r, http.MethodGet, "/api/calendar/overlay/providers", "")
	if resp.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d body=%s", resp.Code, resp.Body.String())
	}
	var payload struct {
		Providers map[string]struct {
			Enabled            bool     `json:"enabled"`
			Status             string   `json:"status"`
			MissingRequiredEnv []string `json:"missing_required_env"`
		} `json:"providers"`
	}
	if err := json.Unmarshal(resp.Body.Bytes(), &payload); err != nil {
		t.Fatalf("expected valid JSON response, err=%v body=%s", err, resp.Body.String())
	}
	google, ok := payload.Providers["google"]
	if !ok {
		t.Fatalf("expected google provider in response, body=%s", resp.Body.String())
	}
	if !google.Enabled {
		t.Fatalf("expected google provider enabled, body=%s", resp.Body.String())
	}
	if google.Status != "ready" {
		t.Fatalf("expected google status ready, got %q body=%s", google.Status, resp.Body.String())
	}
	if len(google.MissingRequiredEnv) != 0 {
		t.Fatalf("expected no missing env for configured provider, body=%s", resp.Body.String())
	}
}

func TestCalendarOverlayOAuthStart_ReturnsAuthorizationURLWhenConfigured(t *testing.T) {
	t.Setenv("GO_CALENDAR_GOOGLE_CLIENT_ID", "google-client-id")
	t.Setenv("GO_CALENDAR_GOOGLE_CLIENT_SECRET", "google-client-secret")
	t.Setenv("GO_CALENDAR_GOOGLE_REDIRECT_URI", "http://localhost:8080/api/calendar/overlay/oauth/google/callback")

	r := newHandlersTestRouter()
	resp := performRequest(r, http.MethodPost, "/api/calendar/overlay/oauth/google/start", `{
		"event_type":"recurring",
		"day_keys":["1","2","3"],
		"event_timezone":"UTC",
		"slot_duration_minutes":30,
		"range_start":"08:00",
		"range_end":"20:00"
	}`)
	if resp.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d body=%s", resp.Code, resp.Body.String())
	}
	if !strings.Contains(resp.Body.String(), `"provider":"google"`) {
		t.Fatalf("expected provider=google in response, body=%s", resp.Body.String())
	}
	if !strings.Contains(resp.Body.String(), "accounts.google.com/o/oauth2/v2/auth") {
		t.Fatalf("expected google authorization URL, body=%s", resp.Body.String())
	}
	if !strings.Contains(resp.Body.String(), "state=") {
		t.Fatalf("expected authorization URL to include state, body=%s", resp.Body.String())
	}
}

func TestCalendarOverlayOAuthCallback_InvalidStateReturnsPopupPayload(t *testing.T) {
	t.Setenv("GO_CALENDAR_GOOGLE_CLIENT_ID", "google-client-id")
	t.Setenv("GO_CALENDAR_GOOGLE_CLIENT_SECRET", "google-client-secret")
	t.Setenv("GO_CALENDAR_GOOGLE_REDIRECT_URI", "http://localhost:8080/api/calendar/overlay/oauth/google/callback")

	r := newHandlersTestRouter()
	resp := performRequest(r, http.MethodGet, "/api/calendar/overlay/oauth/google/callback?state=missing&code=test-code", "")
	if resp.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d body=%s", resp.Code, resp.Body.String())
	}
	body := resp.Body.String()
	if !strings.Contains(body, "when2plan_calendar_overlay_oauth") {
		t.Fatalf("expected oauth popup payload marker, body=%s", body)
	}
	if !strings.Contains(body, "invalid or expired calendar connection state") {
		t.Fatalf("expected invalid-state error in popup payload, body=%s", body)
	}
}

func TestCalendarConnections_ListRequiresOrganizerToken(t *testing.T) {
	r := newHandlersTestRouter()
	slug, _ := createEventForHandlersTest(t, r)

	resp := performRequest(r, http.MethodGet, fmt.Sprintf("/api/events/%s/integrations/calendar/connections", slug), "")
	if resp.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401, got %d body=%s", resp.Code, resp.Body.String())
	}
}

func TestCalendarConnections_ListRejectsQueryOrganizerToken(t *testing.T) {
	r := newHandlersTestRouter()
	slug, organizerToken := createEventForHandlersTest(t, r)

	resp := performRequest(
		r,
		http.MethodGet,
		fmt.Sprintf("/api/events/%s/integrations/calendar/connections?organizer_token=%s", slug, organizerToken),
		"",
	)
	if resp.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401, got %d body=%s", resp.Code, resp.Body.String())
	}
}

func TestCalendarConnections_ListCalendarsUpdateAndDeleteLifecycle(t *testing.T) {
	r, repo := newHandlersTestRouterWithRepo()
	slug, organizerToken := createEventForHandlersTest(t, r)
	seedCalendarConnectionForHandlersTest(t, repo, slug, oauthProviderGoogle)

	headers := map[string]string{"X-Organizer-Token": organizerToken}
	listResp := performRequestWithHeaders(
		r,
		http.MethodGet,
		fmt.Sprintf("/api/events/%s/integrations/calendar/connections", slug),
		"",
		headers,
	)
	if listResp.Code != http.StatusOK {
		t.Fatalf("expected 200 connection list, got %d body=%s", listResp.Code, listResp.Body.String())
	}
	if !strings.Contains(listResp.Body.String(), `"provider":"google"`) {
		t.Fatalf("expected google provider in connection list, body=%s", listResp.Body.String())
	}

	calendarsResp := performRequestWithHeaders(
		r,
		http.MethodGet,
		fmt.Sprintf("/api/events/%s/integrations/calendar/connections/google/calendars", slug),
		"",
		headers,
	)
	if calendarsResp.Code != http.StatusOK {
		t.Fatalf("expected 200 calendars list, got %d body=%s", calendarsResp.Code, calendarsResp.Body.String())
	}

	var calendarsPayload struct {
		Calendars []struct {
			ID                   string `json:"id"`
			SelectedForConflicts bool   `json:"selected_for_conflicts"`
			SelectedForWriteback bool   `json:"selected_for_writeback"`
		} `json:"calendars"`
	}
	if err := json.Unmarshal(calendarsResp.Body.Bytes(), &calendarsPayload); err != nil {
		t.Fatalf("failed to decode calendars response: %v body=%s", err, calendarsResp.Body.String())
	}
	if len(calendarsPayload.Calendars) != 2 {
		t.Fatalf("expected 2 calendars, got %d body=%s", len(calendarsPayload.Calendars), calendarsResp.Body.String())
	}

	updateResp := performRequest(
		r,
		http.MethodPatch,
		fmt.Sprintf("/api/events/%s/integrations/calendar/connections/google/config", slug),
		fmt.Sprintf(`{
			"organizer_token":%q,
			"conflict_calendar_ids":["team"],
			"writeback_calendar_id":"team"
		}`, organizerToken),
	)
	if updateResp.Code != http.StatusOK {
		t.Fatalf("expected 200 config update, got %d body=%s", updateResp.Code, updateResp.Body.String())
	}

	var updatePayload struct {
		Connection struct {
			SelectedConflictCalendarCount int    `json:"selected_conflict_calendar_count"`
			SelectedWritebackCalendarID   string `json:"selected_writeback_calendar_id"`
		} `json:"connection"`
		Calendars []struct {
			ID                   string `json:"id"`
			SelectedForConflicts bool   `json:"selected_for_conflicts"`
			SelectedForWriteback bool   `json:"selected_for_writeback"`
		} `json:"calendars"`
	}
	if err := json.Unmarshal(updateResp.Body.Bytes(), &updatePayload); err != nil {
		t.Fatalf("failed to decode update response: %v body=%s", err, updateResp.Body.String())
	}
	if updatePayload.Connection.SelectedConflictCalendarCount != 1 {
		t.Fatalf("expected selected_conflict_calendar_count=1, got %d body=%s", updatePayload.Connection.SelectedConflictCalendarCount, updateResp.Body.String())
	}
	if updatePayload.Connection.SelectedWritebackCalendarID != "team" {
		t.Fatalf("expected writeback calendar id team, got %q body=%s", updatePayload.Connection.SelectedWritebackCalendarID, updateResp.Body.String())
	}

	deleteResp := performRequest(
		r,
		http.MethodDelete,
		fmt.Sprintf("/api/events/%s/integrations/calendar/connections/google", slug),
		fmt.Sprintf(`{"organizer_token":%q}`, organizerToken),
	)
	if deleteResp.Code != http.StatusNoContent {
		t.Fatalf("expected 204 delete, got %d body=%s", deleteResp.Code, deleteResp.Body.String())
	}

	afterDelete := performRequestWithHeaders(
		r,
		http.MethodGet,
		fmt.Sprintf("/api/events/%s/integrations/calendar/connections", slug),
		"",
		headers,
	)
	if afterDelete.Code != http.StatusOK {
		t.Fatalf("expected 200 list after delete, got %d body=%s", afterDelete.Code, afterDelete.Body.String())
	}
	if strings.Contains(afterDelete.Body.String(), `"provider":"google"`) {
		t.Fatalf("expected provider removed after delete, body=%s", afterDelete.Body.String())
	}
}

func TestCalendarConnections_ConfigRejectsUnknownCalendarID(t *testing.T) {
	r, repo := newHandlersTestRouterWithRepo()
	slug, organizerToken := createEventForHandlersTest(t, r)
	seedCalendarConnectionForHandlersTest(t, repo, slug, oauthProviderGoogle)

	resp := performRequest(
		r,
		http.MethodPatch,
		fmt.Sprintf("/api/events/%s/integrations/calendar/connections/google/config", slug),
		fmt.Sprintf(`{
			"organizer_token":%q,
			"conflict_calendar_ids":["missing-calendar"],
			"writeback_calendar_id":"primary"
		}`, organizerToken),
	)
	if resp.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 invalid config, got %d body=%s", resp.Code, resp.Body.String())
	}
	if !strings.Contains(resp.Body.String(), "invalid conflict_calendar_ids") {
		t.Fatalf("expected conflict calendar validation error, body=%s", resp.Body.String())
	}
}

func TestCalendarWritebackStatus_UpdatesIntegrationSettings(t *testing.T) {
	r := newHandlersTestRouter()
	slug, organizerToken := createEventForHandlersTest(t, r)

	patchResp := performRequest(
		r,
		http.MethodPatch,
		fmt.Sprintf("/api/events/%s/integrations/calendar", slug),
		fmt.Sprintf(`{
			"organizer_token":%q,
			"writeback_enabled":true,
			"auto_writeback_on_finalize":true,
			"preferred_provider":"google"
		}`, organizerToken),
	)
	if patchResp.Code != http.StatusOK {
		t.Fatalf("expected 200 integration patch, got %d body=%s", patchResp.Code, patchResp.Body.String())
	}
	if !strings.Contains(patchResp.Body.String(), `"writeback_enabled":true`) {
		t.Fatalf("expected writeback_enabled=true, body=%s", patchResp.Body.String())
	}
	if !strings.Contains(patchResp.Body.String(), `"preferred_provider":"google"`) {
		t.Fatalf("expected preferred_provider=google, body=%s", patchResp.Body.String())
	}

	statusResp := performRequestWithHeaders(
		r,
		http.MethodGet,
		fmt.Sprintf("/api/events/%s/calendar/writeback/status", slug),
		"",
		map[string]string{"X-Organizer-Token": organizerToken},
	)
	if statusResp.Code != http.StatusOK {
		t.Fatalf("expected 200 writeback status, got %d body=%s", statusResp.Code, statusResp.Body.String())
	}
	if !strings.Contains(statusResp.Body.String(), `"auto_writeback_on_finalize":true`) {
		t.Fatalf("expected auto_writeback_on_finalize=true, body=%s", statusResp.Body.String())
	}
}

func TestCalendarWriteback_RequiresFeatureFlag(t *testing.T) {
	r := newHandlersTestRouter()
	slug, organizerToken := createEventForHandlersTest(t, r)
	lockFirstSlotForHandlersTest(t, r, slug, organizerToken)

	resp := performRequest(
		r,
		http.MethodPost,
		fmt.Sprintf("/api/events/%s/calendar/writeback", slug),
		fmt.Sprintf(`{"organizer_token":%q}`, organizerToken),
	)
	if resp.Code != http.StatusServiceUnavailable {
		t.Fatalf("expected 503 when feature flag disabled, got %d body=%s", resp.Code, resp.Body.String())
	}
	if !strings.Contains(resp.Body.String(), "GO_CALENDAR_WRITEBACK_ENABLED") {
		t.Fatalf("expected feature flag hint in response, body=%s", resp.Body.String())
	}
}

func TestCalendarWriteback_ManualGoogleSuccess(t *testing.T) {
	t.Setenv("GO_CALENDAR_WRITEBACK_ENABLED", "true")
	originalGoogleTemplate := googleCalendarWritebackURLTemplate
	defer func() {
		googleCalendarWritebackURLTemplate = originalGoogleTemplate
	}()

	var (
		mu          sync.Mutex
		requestHits int
	)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			w.WriteHeader(http.StatusMethodNotAllowed)
			return
		}
		if r.Header.Get("Authorization") != "Bearer access-token" {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		mu.Lock()
		requestHits++
		mu.Unlock()
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"id":"google-event-1"}`))
	}))
	defer server.Close()
	googleCalendarWritebackURLTemplate = server.URL + "/google/%s/events"

	r, repo, h := newHandlersTestRouterWithHandler()
	h.calendarOAuth.http = server.Client()

	slug, organizerToken := createEventForHandlersTest(t, r)
	seedCalendarConnectionForHandlersTest(t, repo, slug, oauthProviderGoogle)
	lockFirstSlotForHandlersTest(t, r, slug, organizerToken)

	patchResp := performRequest(
		r,
		http.MethodPatch,
		fmt.Sprintf("/api/events/%s/integrations/calendar", slug),
		fmt.Sprintf(`{
			"organizer_token":%q,
			"writeback_enabled":true,
			"auto_writeback_on_finalize":false,
			"preferred_provider":"google"
		}`, organizerToken),
	)
	if patchResp.Code != http.StatusOK {
		t.Fatalf("expected 200 integration patch, got %d body=%s", patchResp.Code, patchResp.Body.String())
	}

	writebackResp := performRequest(
		r,
		http.MethodPost,
		fmt.Sprintf("/api/events/%s/calendar/writeback", slug),
		fmt.Sprintf(`{"organizer_token":%q}`, organizerToken),
	)
	if writebackResp.Code != http.StatusOK {
		t.Fatalf("expected 200 writeback trigger, got %d body=%s", writebackResp.Code, writebackResp.Body.String())
	}
	if !strings.Contains(writebackResp.Body.String(), `"status":"success"`) {
		t.Fatalf("expected success status, body=%s", writebackResp.Body.String())
	}
	if !strings.Contains(writebackResp.Body.String(), `"provider_event_id":"google-event-1"`) {
		t.Fatalf("expected provider_event_id in response, body=%s", writebackResp.Body.String())
	}

	statusResp := performRequestWithHeaders(
		r,
		http.MethodGet,
		fmt.Sprintf("/api/events/%s/calendar/writeback/status", slug),
		"",
		map[string]string{"X-Organizer-Token": organizerToken},
	)
	if statusResp.Code != http.StatusOK {
		t.Fatalf("expected 200 writeback status, got %d body=%s", statusResp.Code, statusResp.Body.String())
	}
	if !strings.Contains(statusResp.Body.String(), `"last_writeback":`) ||
		!strings.Contains(statusResp.Body.String(), `"provider":"google"`) ||
		!strings.Contains(statusResp.Body.String(), `"provider_event_id":"google-event-1"`) {
		t.Fatalf("expected writeback details in status response, body=%s", statusResp.Body.String())
	}

	mu.Lock()
	defer mu.Unlock()
	if requestHits != 1 {
		t.Fatalf("expected exactly 1 provider request, got %d", requestHits)
	}
}

func TestCalendarWriteback_ManualRejectsRevokedConnection(t *testing.T) {
	t.Setenv("GO_CALENDAR_WRITEBACK_ENABLED", "true")
	r, repo, _ := newHandlersTestRouterWithHandler()
	slug, organizerToken := createEventForHandlersTest(t, r)
	seedCalendarConnectionWithStatusForHandlersTest(t, repo, slug, oauthProviderGoogle, "revoked")
	lockFirstSlotForHandlersTest(t, r, slug, organizerToken)

	patchResp := performRequest(
		r,
		http.MethodPatch,
		fmt.Sprintf("/api/events/%s/integrations/calendar", slug),
		fmt.Sprintf(`{
			"organizer_token":%q,
			"writeback_enabled":true,
			"auto_writeback_on_finalize":false,
			"preferred_provider":"google"
		}`, organizerToken),
	)
	if patchResp.Code != http.StatusOK {
		t.Fatalf("expected 200 integration patch, got %d body=%s", patchResp.Code, patchResp.Body.String())
	}

	writebackResp := performRequest(
		r,
		http.MethodPost,
		fmt.Sprintf("/api/events/%s/calendar/writeback", slug),
		fmt.Sprintf(`{"organizer_token":%q}`, organizerToken),
	)
	if writebackResp.Code != http.StatusConflict {
		t.Fatalf("expected 409 writeback trigger for revoked connection, got %d body=%s", writebackResp.Code, writebackResp.Body.String())
	}
	if !strings.Contains(writebackResp.Body.String(), "requires reconnect") {
		t.Fatalf("expected reconnect hint, body=%s", writebackResp.Body.String())
	}
	if !strings.Contains(writebackResp.Body.String(), `"status":"failed"`) {
		t.Fatalf("expected failed writeback state in response, body=%s", writebackResp.Body.String())
	}
}

func TestWebhookIntegration_ConfigStatusAndLifecycleDelivery(t *testing.T) {
	var (
		mu        sync.Mutex
		eventsHit []string
	)
	webhookServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		defer r.Body.Close()
		var payload struct {
			Event string `json:"event"`
		}
		_ = json.NewDecoder(r.Body).Decode(&payload)
		mu.Lock()
		eventsHit = append(eventsHit, payload.Event)
		mu.Unlock()
		w.WriteHeader(http.StatusNoContent)
	}))
	defer webhookServer.Close()

	r, _, h := newHandlersTestRouterWithHandler()
	h.webhookHTTP = webhookServer.Client()

	slug, organizerToken := createEventForHandlersTest(t, r)

	configPayload := fmt.Sprintf(`{"organizer_token":%q,"url":%q,"enabled":true}`, organizerToken, webhookServer.URL)
	configResp := performRequest(r, http.MethodPatch, fmt.Sprintf("/api/events/%s/integrations/webhook", slug), configPayload)
	if configResp.Code != http.StatusOK {
		t.Fatalf("expected 200 webhook config, got %d body=%s", configResp.Code, configResp.Body.String())
	}

	participantID, editToken := createParticipantForHandlersTest(t, r, slug, "Webhook User", "UTC")
	availabilityPayload := fmt.Sprintf(`{"timezone":"UTC","edit_token":%q,"slot_start_utc":["2026-01-10T09:00:00Z"]}`, editToken)
	availabilityResp := performRequest(
		r,
		http.MethodPut,
		fmt.Sprintf("/api/events/%s/participants/%s/availability", slug, participantID),
		availabilityPayload,
	)
	if availabilityResp.Code != http.StatusOK {
		t.Fatalf("expected 200 availability, got %d body=%s", availabilityResp.Code, availabilityResp.Body.String())
	}

	lockPayload := fmt.Sprintf(`{"organizer_token":%q,"slot_start_utc_list":["2026-01-10T09:00:00Z"]}`, organizerToken)
	lockResp := performRequest(r, http.MethodPost, fmt.Sprintf("/api/events/%s/lock", slug), lockPayload)
	if lockResp.Code != http.StatusOK {
		t.Fatalf("expected 200 lock response, got %d body=%s", lockResp.Code, lockResp.Body.String())
	}

	testPayload := fmt.Sprintf(`{"organizer_token":%q}`, organizerToken)
	testResp := performRequest(r, http.MethodPost, fmt.Sprintf("/api/events/%s/integrations/webhook/test", slug), testPayload)
	if testResp.Code != http.StatusOK {
		t.Fatalf("expected 200 webhook test, got %d body=%s", testResp.Code, testResp.Body.String())
	}

	statusResp := performRequestWithHeaders(
		r,
		http.MethodGet,
		fmt.Sprintf("/api/events/%s/integrations/webhook/status", slug),
		"",
		map[string]string{"X-Organizer-Token": organizerToken},
	)
	if statusResp.Code != http.StatusOK {
		t.Fatalf("expected 200 webhook status, got %d body=%s", statusResp.Code, statusResp.Body.String())
	}
	if !strings.Contains(statusResp.Body.String(), `"delivery_count":`) {
		t.Fatalf("expected delivery_count in status response, body=%s", statusResp.Body.String())
	}
	if !strings.Contains(statusResp.Body.String(), `"last_status":"delivered"`) {
		t.Fatalf("expected delivered status, body=%s", statusResp.Body.String())
	}

	mu.Lock()
	received := append([]string(nil), eventsHit...)
	mu.Unlock()
	if len(received) < 4 {
		t.Fatalf("expected at least 4 webhook deliveries, got %d events=%v", len(received), received)
	}
	expectedEvents := []string{"participant.created", "availability.updated", "poll.completed", "webhook.test"}
	for _, expected := range expectedEvents {
		found := false
		for _, actual := range received {
			if actual == expected {
				found = true
				break
			}
		}
		if !found {
			t.Fatalf("expected webhook event %q in %v", expected, received)
		}
	}
}

func TestWebhookIntegration_TestRequiresConfiguredWebhook(t *testing.T) {
	r := newHandlersTestRouter()
	slug, organizerToken := createEventForHandlersTest(t, r)

	testPayload := fmt.Sprintf(`{"organizer_token":%q}`, organizerToken)
	resp := performRequest(r, http.MethodPost, fmt.Sprintf("/api/events/%s/integrations/webhook/test", slug), testPayload)
	if resp.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for missing webhook config, got %d body=%s", resp.Code, resp.Body.String())
	}
}

func TestWebhookIntegration_StatusRejectsQueryOrganizerToken(t *testing.T) {
	r := newHandlersTestRouter()
	slug, organizerToken := createEventForHandlersTest(t, r)

	statusResp := performRequest(
		r,
		http.MethodGet,
		fmt.Sprintf("/api/events/%s/integrations/webhook/status?organizer_token=%s", slug, organizerToken),
		"",
	)
	if statusResp.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 for query organizer token, got %d body=%s", statusResp.Code, statusResp.Body.String())
	}
}

func TestGroupsLifecycle_CreateGetHistoryAndRecurringFilter(t *testing.T) {
	r := newHandlersTestRouter()

	createGroupResp := performRequest(r, http.MethodPost, "/api/groups", `{
		"name":"Product Ops Team",
		"description":"Recurring planning for the product ops pod.",
		"default_event_type":"recurring",
		"event_timezone":"UTC",
		"slot_duration_minutes":30,
		"proposed_slots":[
			{"weekday":2,"time":"18:00"},
			{"weekday":4,"time":"18:00"}
		]
	}`)
	if createGroupResp.Code != http.StatusCreated {
		t.Fatalf("expected 201 group create, got %d body=%s", createGroupResp.Code, createGroupResp.Body.String())
	}

	var createGroupBody struct {
		Group struct {
			Slug string `json:"slug"`
		} `json:"group"`
	}
	if err := json.Unmarshal(createGroupResp.Body.Bytes(), &createGroupBody); err != nil {
		t.Fatalf("failed to decode group create response: %v", err)
	}
	groupSlug := createGroupBody.Group.Slug
	if groupSlug == "" {
		t.Fatalf("expected created group slug, body=%s", createGroupResp.Body.String())
	}

	createRecurringResp := performRequest(
		r,
		http.MethodPost,
		fmt.Sprintf("/api/groups/%s/events", groupSlug),
		`{"title":"Weekly Product Ops Sync"}`,
	)
	if createRecurringResp.Code != http.StatusCreated {
		t.Fatalf("expected 201 recurring event create, got %d body=%s", createRecurringResp.Code, createRecurringResp.Body.String())
	}

	createOneTimeResp := performRequest(
		r,
		http.MethodPost,
		fmt.Sprintf("/api/groups/%s/events", groupSlug),
		`{
			"title":"Quarterly Retro",
			"event_type":"one_time",
			"proposed_slots":[{"date":"2026-01-21","time":"16:00"}]
		}`,
	)
	if createOneTimeResp.Code != http.StatusCreated {
		t.Fatalf("expected 201 one-time event create, got %d body=%s", createOneTimeResp.Code, createOneTimeResp.Body.String())
	}

	getGroupResp := performRequest(r, http.MethodGet, fmt.Sprintf("/api/groups/%s", groupSlug), "")
	if getGroupResp.Code != http.StatusOK {
		t.Fatalf("expected 200 group get, got %d body=%s", getGroupResp.Code, getGroupResp.Body.String())
	}
	if !strings.Contains(getGroupResp.Body.String(), `"event_count":2`) {
		t.Fatalf("expected event_count=2 in group response, body=%s", getGroupResp.Body.String())
	}
	if !strings.Contains(getGroupResp.Body.String(), `"recent_events"`) {
		t.Fatalf("expected recent_events in group response, body=%s", getGroupResp.Body.String())
	}

	historyResp := performRequest(r, http.MethodGet, fmt.Sprintf("/api/groups/%s/history?event_type=recurring", groupSlug), "")
	if historyResp.Code != http.StatusOK {
		t.Fatalf("expected 200 recurring history, got %d body=%s", historyResp.Code, historyResp.Body.String())
	}
	if !strings.Contains(historyResp.Body.String(), `"event_type":"recurring"`) {
		t.Fatalf("expected recurring event_type in filtered history, body=%s", historyResp.Body.String())
	}
	if strings.Contains(historyResp.Body.String(), `"event_type":"one_time"`) {
		t.Fatalf("did not expect one_time events in recurring filter, body=%s", historyResp.Body.String())
	}
}

func TestGroups_CreateRequiresName(t *testing.T) {
	r := newHandlersTestRouter()
	resp := performRequest(r, http.MethodPost, "/api/groups", `{"description":"missing name"}`)
	if resp.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for missing name, got %d body=%s", resp.Code, resp.Body.String())
	}
}

func TestTrafficGateStatus_CountsRollingVisitorsAndEnablesAdsAtThreshold(t *testing.T) {
	t.Setenv("ADS_MIN_UNIQUE_VISITORS_30D", "2")
	r, _, _ := newHandlersTestRouterWithHandler()

	first := performRequestWithHeaders(
		r,
		http.MethodGet,
		"/api/admin/traffic/rolling-30d",
		"",
		map[string]string{"X-Visitor-Id": "visitor-a"},
	)
	if first.Code != http.StatusOK {
		t.Fatalf("expected 200 for first traffic request, got %d body=%s", first.Code, first.Body.String())
	}
	if !strings.Contains(first.Body.String(), `"rolling_30d_unique_visitors":1`) {
		t.Fatalf("expected rolling visitor count 1, body=%s", first.Body.String())
	}
	if !strings.Contains(first.Body.String(), `"ads_enabled":false`) {
		t.Fatalf("expected ads disabled below threshold, body=%s", first.Body.String())
	}

	second := performRequestWithHeaders(
		r,
		http.MethodGet,
		"/api/admin/traffic/rolling-30d",
		"",
		map[string]string{"X-Visitor-Id": "visitor-b"},
	)
	if second.Code != http.StatusOK {
		t.Fatalf("expected 200 for second traffic request, got %d body=%s", second.Code, second.Body.String())
	}
	if !strings.Contains(second.Body.String(), `"rolling_30d_unique_visitors":2`) {
		t.Fatalf("expected rolling visitor count 2, body=%s", second.Body.String())
	}
	if !strings.Contains(second.Body.String(), `"ads_enabled":true`) {
		t.Fatalf("expected ads enabled at threshold, body=%s", second.Body.String())
	}
}

func TestTrafficGateStatus_UsesOverrideForAdGate(t *testing.T) {
	t.Setenv("ADS_MIN_UNIQUE_VISITORS_30D", "100000")
	t.Setenv("TRAFFIC_ROLLING_30D_UNIQUE_VISITORS", "120000")
	r := newHandlersTestRouter()

	resp := performRequest(r, http.MethodGet, "/api/admin/traffic/rolling-30d", "")
	if resp.Code != http.StatusOK {
		t.Fatalf("expected 200 for traffic request, got %d body=%s", resp.Code, resp.Body.String())
	}
	if !strings.Contains(resp.Body.String(), `"rolling_30d_unique_visitors":120000`) {
		t.Fatalf("expected rolling override in response, body=%s", resp.Body.String())
	}
	if !strings.Contains(resp.Body.String(), `"ads_enabled":true`) {
		t.Fatalf("expected ads enabled from override value, body=%s", resp.Body.String())
	}
}

func TestEventViewEndpoint_CompactAndOrganizerModes(t *testing.T) {
	r := newHandlersTestRouter()
	slug, organizerToken := createEventForHandlersTest(t, r)

	compactResp := performRequest(r, http.MethodGet, fmt.Sprintf("/api/events/%s/view?v=compact", slug), "")
	if compactResp.Code != http.StatusOK {
		t.Fatalf("expected 200 for compact event view, got %d body=%s", compactResp.Code, compactResp.Body.String())
	}
	if !strings.Contains(compactResp.Body.String(), `"is_organizer_view":false`) {
		t.Fatalf("expected non-organizer compact view, body=%s", compactResp.Body.String())
	}

	unauthorizedOrganizerResp := performRequest(r, http.MethodGet, fmt.Sprintf("/api/events/%s/view?v=organizer", slug), "")
	if unauthorizedOrganizerResp.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 for organizer view without token, got %d body=%s", unauthorizedOrganizerResp.Code, unauthorizedOrganizerResp.Body.String())
	}

	organizerResp := performRequestWithHeaders(
		r,
		http.MethodGet,
		fmt.Sprintf("/api/events/%s/view?v=organizer", slug),
		"",
		map[string]string{"X-Organizer-Token": organizerToken},
	)
	if organizerResp.Code != http.StatusOK {
		t.Fatalf("expected 200 for organizer event view, got %d body=%s", organizerResp.Code, organizerResp.Body.String())
	}
	if !strings.Contains(organizerResp.Body.String(), `"is_organizer_view":true`) {
		t.Fatalf("expected organizer view to be true, body=%s", organizerResp.Body.String())
	}
}

func TestTopSlotsEndpoint_ReturnsRankedSlotsWithConfidence(t *testing.T) {
	r := newHandlersTestRouter()
	slug, _ := createEventForHandlersTest(t, r)

	slotViewResp := performRequest(r, http.MethodGet, fmt.Sprintf("/api/events/%s", slug), "")
	if slotViewResp.Code != http.StatusOK {
		t.Fatalf("expected 200 for event view, got %d body=%s", slotViewResp.Code, slotViewResp.Body.String())
	}
	var slotViewBody struct {
		EventSlots []struct {
			SlotStartUTC string `json:"slot_start_utc"`
		} `json:"event_slots"`
	}
	if err := json.Unmarshal(slotViewResp.Body.Bytes(), &slotViewBody); err != nil {
		t.Fatalf("decode event slots: %v", err)
	}
	if len(slotViewBody.EventSlots) < 2 {
		t.Fatalf("expected at least 2 slots, body=%s", slotViewResp.Body.String())
	}
	firstSlot := slotViewBody.EventSlots[0].SlotStartUTC
	secondSlot := slotViewBody.EventSlots[1].SlotStartUTC

	p1ID, p1Token := createParticipantForHandlersTest(t, r, slug, "A", "UTC")
	p2ID, p2Token := createParticipantForHandlersTest(t, r, slug, "B", "UTC")

	firstAvailability := fmt.Sprintf(`{"timezone":"UTC","edit_token":%q,"slot_start_utc":[%q],"if_needed_slot_start_utc":[],"cannot_make_slot_start_utc":[]}`, p1Token, firstSlot)
	firstAvailabilityResp := performRequest(r, http.MethodPut, fmt.Sprintf("/api/events/%s/participants/%s/availability", slug, p1ID), firstAvailability)
	if firstAvailabilityResp.Code != http.StatusOK {
		t.Fatalf("expected 200 for first availability, got %d body=%s", firstAvailabilityResp.Code, firstAvailabilityResp.Body.String())
	}

	secondAvailability := fmt.Sprintf(`{"timezone":"UTC","edit_token":%q,"slot_start_utc":[%q],"if_needed_slot_start_utc":[%q],"cannot_make_slot_start_utc":[]}`, p2Token, secondSlot, firstSlot)
	secondAvailabilityResp := performRequest(r, http.MethodPut, fmt.Sprintf("/api/events/%s/participants/%s/availability", slug, p2ID), secondAvailability)
	if secondAvailabilityResp.Code != http.StatusOK {
		t.Fatalf("expected 200 for second availability, got %d body=%s", secondAvailabilityResp.Code, secondAvailabilityResp.Body.String())
	}

	topSlotsResp := performRequest(r, http.MethodGet, fmt.Sprintf("/api/events/%s/top-slots?min_votes=2&limit=2", slug), "")
	if topSlotsResp.Code != http.StatusOK {
		t.Fatalf("expected 200 for top slots, got %d body=%s", topSlotsResp.Code, topSlotsResp.Body.String())
	}

	var parsed struct {
		Ready            bool `json:"ready"`
		ParticipantCount int  `json:"participant_count"`
		TopSlots         []struct {
			SlotStartUTC   string `json:"slot_start_utc"`
			Confidence     string `json:"confidence"`
			AvailableCount int    `json:"available_count"`
		} `json:"top_slots"`
	}
	if err := json.Unmarshal(topSlotsResp.Body.Bytes(), &parsed); err != nil {
		t.Fatalf("decode top slots: %v", err)
	}
	if !parsed.Ready {
		t.Fatalf("expected ready top slots response, body=%s", topSlotsResp.Body.String())
	}
	if parsed.ParticipantCount != 2 {
		t.Fatalf("expected participant_count=2, got %d", parsed.ParticipantCount)
	}
	if len(parsed.TopSlots) != 2 {
		t.Fatalf("expected two top slots, got %d body=%s", len(parsed.TopSlots), topSlotsResp.Body.String())
	}
	if parsed.TopSlots[0].SlotStartUTC != firstSlot {
		t.Fatalf("expected first ranked slot to be %s, got %s", firstSlot, parsed.TopSlots[0].SlotStartUTC)
	}
	if parsed.TopSlots[0].Confidence == "" {
		t.Fatalf("expected confidence metadata on top slot, body=%s", topSlotsResp.Body.String())
	}
}

func TestFinalAnswerCardEndpoint_ReturnsLockedSummary(t *testing.T) {
	r := newHandlersTestRouter()
	slug, organizerToken := createEventForHandlersTest(t, r)
	slotStart := firstSlotStartForHandlersTest(t, r, slug, organizerToken)

	beforeLockResp := performRequest(r, http.MethodGet, fmt.Sprintf("/api/events/%s/final-answer-card", slug), "")
	if beforeLockResp.Code != http.StatusOK {
		t.Fatalf("expected 200 final answer before lock, got %d body=%s", beforeLockResp.Code, beforeLockResp.Body.String())
	}
	if !strings.Contains(beforeLockResp.Body.String(), `"is_locked":false`) {
		t.Fatalf("expected unlocked state before lock, body=%s", beforeLockResp.Body.String())
	}

	lockPayload := fmt.Sprintf(`{"organizer_token":%q,"slot_start_utc_list":[%q]}`, organizerToken, slotStart)
	lockResp := performRequest(r, http.MethodPost, fmt.Sprintf("/api/events/%s/lock", slug), lockPayload)
	if lockResp.Code != http.StatusOK {
		t.Fatalf("expected 200 lock response, got %d body=%s", lockResp.Code, lockResp.Body.String())
	}

	afterLockResp := performRequest(r, http.MethodGet, fmt.Sprintf("/api/events/%s/final-answer-card", slug), "")
	if afterLockResp.Code != http.StatusOK {
		t.Fatalf("expected 200 final answer after lock, got %d body=%s", afterLockResp.Code, afterLockResp.Body.String())
	}
	if !strings.Contains(afterLockResp.Body.String(), `"is_locked":true`) {
		t.Fatalf("expected locked state in final answer response, body=%s", afterLockResp.Body.String())
	}
	if !strings.Contains(afterLockResp.Body.String(), `"has_final_slot":true`) {
		t.Fatalf("expected has_final_slot=true in final answer response, body=%s", afterLockResp.Body.String())
	}
	if !strings.Contains(afterLockResp.Body.String(), slotStart) {
		t.Fatalf("expected locked slot start in final answer response, body=%s", afterLockResp.Body.String())
	}
}

func TestShareMessageEndpoint_ReturnsVariantPayload(t *testing.T) {
	r := newHandlersTestRouter()
	slug, _ := createEventForHandlersTest(t, r)

	invalidVariantResp := performRequest(
		r,
		http.MethodPost,
		fmt.Sprintf("/api/events/%s/share-message", slug),
		`{"locale":"en","variant":"invalid"}`,
	)
	if invalidVariantResp.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 invalid variant, got %d body=%s", invalidVariantResp.Code, invalidVariantResp.Body.String())
	}

	validResp := performRequest(
		r,
		http.MethodPost,
		fmt.Sprintf("/api/events/%s/share-message", slug),
		`{"locale":"uk","variant":"invite"}`,
	)
	if validResp.Code != http.StatusOK {
		t.Fatalf("expected 200 share message response, got %d body=%s", validResp.Code, validResp.Body.String())
	}
	if !strings.Contains(validResp.Body.String(), `"variant":"invite"`) {
		t.Fatalf("expected invite variant in response, body=%s", validResp.Body.String())
	}
	if !strings.Contains(validResp.Body.String(), `"locale":"uk"`) {
		t.Fatalf("expected normalized locale in response, body=%s", validResp.Body.String())
	}
	if !strings.Contains(validResp.Body.String(), `/s/`) {
		t.Fatalf("expected share URL in response, body=%s", validResp.Body.String())
	}
}
