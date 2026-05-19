package handlers

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"image/png"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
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

type fakeTurnstileVerifier struct {
	err       error
	lastInput turnstileVerificationInput
}

func (f *fakeTurnstileVerifier) Verify(_ context.Context, input turnstileVerificationInput) error {
	f.lastInput = input
	return f.err
}

func enableDisabledRoutesForHandlersTests() {
	_ = os.Setenv("GO_CALENDAR_OVERLAY_ENABLED", "true")
	_ = os.Setenv("GO_WEBHOOK_INTEGRATIONS_ENABLED", "true")
}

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

func (r *handlersFakeRepo) UpdateLockedSlots(_ context.Context, slug string, organizerTokenHash string, slots []repository.LockedSlot) (models.Event, error) {
	r.mu.Lock()
	defer r.mu.Unlock()

	ev, ok := r.eventBySlug[slug]
	if !ok {
		return models.Event{}, repository.ErrNotFound
	}
	if r.organizerHashBySlug[slug] != organizerTokenHash {
		return models.Event{}, repository.ErrUnauthorized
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
	enableDisabledRoutesForHandlersTests()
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
	enableDisabledRoutesForHandlersTests()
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
	enableDisabledRoutesForHandlersTests()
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
	enableDisabledRoutesForHandlersTests()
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
			{"date":"2027-06-15","time":"09:00"},
			{"date":"2027-06-15","time":"09:30"}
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
		"proposed_slots":[{"date":"2027-06-15","time":"09:00"}]
	}`
	resp := performRequest(r, http.MethodPost, "/api/events", payload)
	if resp.Code != http.StatusBadRequest {
		t.Fatalf("expected 400, got %d, body=%s", resp.Code, resp.Body.String())
	}
	if !strings.Contains(resp.Body.String(), "invalid timezone") {
		t.Fatalf("expected invalid timezone error, got %s", resp.Body.String())
	}
}

func TestCreateEvent_AcceptsLegacyDateRangeFieldsForAnyTimePayload(t *testing.T) {
	r := newHandlersTestRouter()
	payload := `{
		"title":"Legacy compatible create",
		"event_type":"one_time",
		"event_timezone":"UTC",
		"slot_duration_minutes":30,
		"any_time":true,
		"start_date":"2027-01-10",
		"end_date":"2027-01-10",
		"one_time_dates":["2027-01-10"],
		"daily_start_time":"08:00",
		"daily_end_time":"20:00",
		"proposed_slots":[]
	}`
	resp := performRequest(r, http.MethodPost, "/api/events", payload)
	if resp.Code != http.StatusCreated {
		t.Fatalf("expected 201, got %d, body=%s", resp.Code, resp.Body.String())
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
		"proposed_slots":[{"date":"2027-06-15","time":"09:00"}]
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
		"proposed_slots":[{"date":"2027-06-15","time":"09:00"}]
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
		"proposed_slots":[{"date":"2027-06-15","time":"09:00"}]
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
		"proposed_slots":[{"date":"2027-06-15","time":"09:00"}]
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

	wrongPasscode := performRequest(r, http.MethodPost, fmt.Sprintf("/api/events/%s/participants", created.Slug), `{"name":"Alice","timezone":"UTC","access_passcode":"wrong-pass"}`)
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
		`{"timezone":"UTC","edit_token":"wrong-token","slot_start_utc":["2027-06-15T09:00:00Z"]}`,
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
		fmt.Sprintf(`{"timezone":"UTC","edit_token":%q,"slot_start_utc":["2027-06-15T11:00:00Z"]}`, editToken),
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
			"slot_start_utc":["2027-06-15T09:00:00Z"],
			"cannot_make_slot_start_utc":["2027-06-15T09:30:00Z"]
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

	if len(out.MyCannotMakeAvailability) != 1 || out.MyCannotMakeAvailability[0] != "2027-06-15T09:30:00Z" {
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
	if got := heatmapByStart["2027-06-15T09:00:00Z"].Count; got != 1 {
		t.Fatalf("expected positive count=1 for 09:00, got %d", got)
	}
	if got := heatmapByStart["2027-06-15T09:30:00Z"].CannotMakeCount; got != 1 {
		t.Fatalf("expected cannot_make_count=1 for 09:30, got %d", got)
	}
	if got := heatmapByStart["2027-06-15T09:30:00Z"].Count; got != 0 {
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
		`{"organizer_token":"wrong-token","slot_start_utc":"2027-06-15T09:00:00Z"}`,
	)
	if resp.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401, got %d, body=%s", resp.Code, resp.Body.String())
	}
}

func TestLockEvent_IdempotencyKeyReturnsCachedResponse(t *testing.T) {
	r := newHandlersTestRouter()
	slug, organizerToken := createEventForHandlersTest(t, r)
	payload := fmt.Sprintf(`{"organizer_token":%q,"slot_start_utc_list":["2027-06-15T09:00:00Z"]}`, organizerToken)
	headers := map[string]string{
		"X-Idempotency-Key": "lock:" + slug + ":2027-06-15T09:00:00Z",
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
		"slot_start_utc_list":["2027-06-15T09:00:00Z","2027-06-15T09:30:00Z"]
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

func TestHealthz_PublicReturnsLivenessOnly(t *testing.T) {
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
	if parsed["status"] != "ok" {
		t.Fatalf("expected status ok, body=%s", resp.Body.String())
	}
	if _, ok := parsed["runtime"]; ok {
		t.Fatalf("did not expect runtime section in public healthz, body=%s", resp.Body.String())
	}
}

func TestHealthzRuntime_RequiresConfiguredToken(t *testing.T) {
	metrics := middleware.NewRuntimeMetrics(middleware.RuntimeMetricsOptions{})
	r, _, _ := newHandlersTestRouterWithOptions(HandlerOptions{
		RuntimeMetrics:     metrics,
		HealthRuntimeToken: "secret-runtime-token",
	})

	unauthorized := performRequest(r, http.MethodGet, "/healthz/runtime", "")
	if unauthorized.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401, got %d body=%s", unauthorized.Code, unauthorized.Body.String())
	}

	authorized := performRequestWithHeaders(r, http.MethodGet, "/healthz/runtime", "", map[string]string{
		"X-Health-Token": "secret-runtime-token",
	})
	if authorized.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d body=%s", authorized.Code, authorized.Body.String())
	}

	var parsed map[string]any
	if err := json.Unmarshal(authorized.Body.Bytes(), &parsed); err != nil {
		t.Fatalf("decode runtime healthz: %v body=%s", err, authorized.Body.String())
	}
	if _, ok := parsed["runtime"]; !ok {
		t.Fatalf("expected runtime section in private healthz, body=%s", authorized.Body.String())
	}
}

func TestCreateEvent_RequiresTurnstileWhenEnabled(t *testing.T) {
	r, _, _ := newHandlersTestRouterWithOptions(HandlerOptions{
		TurnstileEnabled:         true,
		TurnstileSecretKey:       "secret",
		TurnstileRequireOnCreate: true,
	})

	resp := performRequest(r, http.MethodPost, "/api/events", `{
		"title":"Abuse check",
		"event_type":"recurring",
		"event_timezone":"UTC",
		"slot_duration_minutes":30,
		"allow_if_needed":true,
		"anonymous_mode":false,
		"proposed_slots":[{"weekday":1,"time":"09:00"}]
	}`)
	if resp.Code != http.StatusForbidden {
		t.Fatalf("expected 403, got %d body=%s", resp.Code, resp.Body.String())
	}
}

func TestCreateEvent_AcceptsVerifiedTurnstileToken(t *testing.T) {
	r, _, h := newHandlersTestRouterWithOptions(HandlerOptions{
		TurnstileEnabled:         true,
		TurnstileSecretKey:       "secret",
		TurnstileRequireOnCreate: true,
	})
	verifier := &fakeTurnstileVerifier{}
	h.setTurnstileVerifierForTest(verifier)

	resp := performRequest(r, http.MethodPost, "/api/events", `{
		"title":"Abuse check",
		"turnstile_token":"token-ok",
		"event_type":"recurring",
		"event_timezone":"UTC",
		"slot_duration_minutes":30,
		"allow_if_needed":true,
		"anonymous_mode":false,
		"proposed_slots":[{"weekday":1,"time":"09:00"}]
	}`)
	if resp.Code != http.StatusCreated {
		t.Fatalf("expected 201, got %d body=%s", resp.Code, resp.Body.String())
	}
	if verifier.lastInput.ExpectedAction != "create_event" || verifier.lastInput.Token != "token-ok" {
		t.Fatalf("unexpected verifier input: %#v", verifier.lastInput)
	}
}

func TestCreateParticipant_RequiresTurnstileWhenEnabled(t *testing.T) {
	r, _, _ := newHandlersTestRouterWithOptions(HandlerOptions{
		TurnstileEnabled:       true,
		TurnstileSecretKey:     "secret",
		TurnstileRequireOnJoin: true,
	})
	slug, _ := createEventForHandlersTest(t, r)

	resp := performRequest(r, http.MethodPost, fmt.Sprintf("/api/events/%s/participants", slug), `{
		"name":"Alice",
		"timezone":"UTC"
	}`)
	if resp.Code != http.StatusForbidden {
		t.Fatalf("expected 403, got %d body=%s", resp.Code, resp.Body.String())
	}
}

func TestCreateGroup_RequiresTurnstileWhenEnabled(t *testing.T) {
	r, _, _ := newHandlersTestRouterWithOptions(HandlerOptions{
		TurnstileEnabled:         true,
		TurnstileSecretKey:       "secret",
		TurnstileRequireOnCreate: true,
	})

	resp := performRequest(r, http.MethodPost, "/api/groups", `{"name":"Product Ops"}`)
	if resp.Code != http.StatusForbidden {
		t.Fatalf("expected 403, got %d body=%s", resp.Code, resp.Body.String())
	}
}

func TestCreateGroupEvent_RequiresTurnstileWhenEnabled(t *testing.T) {
	r, _, h := newHandlersTestRouterWithOptions(HandlerOptions{
		TurnstileEnabled:         true,
		TurnstileSecretKey:       "secret",
		TurnstileRequireOnCreate: true,
	})
	group := h.groups.create(createGroupRequest{Name: "Product Ops"})

	resp := performRequest(r, http.MethodPost, fmt.Sprintf("/api/groups/%s/events", group.Slug), `{"title":"Weekly sync"}`)
	if resp.Code != http.StatusForbidden {
		t.Fatalf("expected 403, got %d body=%s", resp.Code, resp.Body.String())
	}
}

func TestCreateGroupEvent_AcceptsVerifiedTurnstileToken(t *testing.T) {
	r, _, h := newHandlersTestRouterWithOptions(HandlerOptions{
		TurnstileEnabled:         true,
		TurnstileSecretKey:       "secret",
		TurnstileRequireOnCreate: true,
	})
	group := h.groups.create(createGroupRequest{Name: "Product Ops"})
	verifier := &fakeTurnstileVerifier{}
	h.setTurnstileVerifierForTest(verifier)

	resp := performRequest(r, http.MethodPost, fmt.Sprintf("/api/groups/%s/events", group.Slug), `{"title":"Weekly sync","turnstile_token":"group-token"}`)
	if resp.Code != http.StatusCreated {
		t.Fatalf("expected 201, got %d body=%s", resp.Code, resp.Body.String())
	}
	if verifier.lastInput.ExpectedAction != "create_group_event" || verifier.lastInput.Token != "group-token" {
		t.Fatalf("unexpected verifier input: %#v", verifier.lastInput)
	}
}

func TestFeedback_RequiresTurnstileWhenEnabled(t *testing.T) {
	feedbackRepo, err := repository.NewFileFeedbackRepo(filepath.Join(t.TempDir(), "feedback.jsonl"))
	if err != nil {
		t.Fatalf("init feedback repo: %v", err)
	}
	svc := service.New(newHandlersFakeRepo())
	h := NewWithOptions(svc, HandlerOptions{
		FeedbackRepo:               feedbackRepo,
		TurnstileEnabled:           true,
		TurnstileSecretKey:         "secret",
		TurnstileRequireOnFeedback: true,
	})
	r := gin.New()
	h.Register(r)

	resp := performRequest(r, http.MethodPost, "/api/feedback", `{
		"category":"broken",
		"source_surface":"create_page",
		"source_moment":"manual_footer",
		"is_organizer_view":false,
		"locale":"en",
		"theme":"auto",
		"viewport_class":"desktop"
	}`)
	if resp.Code != http.StatusForbidden {
		t.Fatalf("expected 403, got %d body=%s", resp.Code, resp.Body.String())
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

func TestRestoreOrganizerAccess_UsesPostBodyAndSetsCookie(t *testing.T) {
	r := newHandlersTestRouter()
	slug, organizerToken := createEventForHandlersTest(t, r)

	resp := performRequest(r, http.MethodPost, fmt.Sprintf("/api/events/%s/restore-organizer", slug), fmt.Sprintf(`{"token":%q}`, organizerToken))
	if resp.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d body=%s", resp.Code, resp.Body.String())
	}
	cookies := resp.Result().Cookies()
	found := false
	for _, cookie := range cookies {
		if cookie.Name == organizerAuthCookieName(slug) {
			found = true
			break
		}
	}
	if !found {
		t.Fatalf("expected organizer auth cookie to be set, cookies=%v", cookies)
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
	if !strings.Contains(body, `window.location.replace`) || !strings.Contains(body, expectedRedirect) {
		t.Fatalf("expected immediate redirect to %s, body=%s", expectedRedirect, body)
	}
	if !strings.Contains(body, "Redirecting to the event now") {
		t.Fatalf("expected redirect helper copy in body=%s", body)
	}
	if !strings.Contains(body, "Continue to event") {
		t.Fatalf("expected share CTA copy in body=%s", body)
	}
	if !strings.Contains(body, "Open the event and vote in your local time") {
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

	availabilityPayload := fmt.Sprintf(`{"timezone":"UTC","edit_token":%q,"slot_start_utc":["2027-06-15T09:00:00Z"]}`, editToken)
	replaceResp := performRequest(
		r,
		http.MethodPut,
		fmt.Sprintf("/api/events/%s/participants/%s/availability", slug, participantID),
		availabilityPayload,
	)
	if replaceResp.Code != http.StatusOK {
		t.Fatalf("expected availability replace 200, got %d, body=%s", replaceResp.Code, replaceResp.Body.String())
	}

	lockPayload := fmt.Sprintf(`{"organizer_token":%q,"slot_start_utc_list":["2027-06-15T09:00:00Z"]}`, organizerToken)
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
	if !strings.Contains(body, "Final answer: Tue Jun 15 09:00-09:30.") {
		t.Fatalf("expected final answer summary in share page, body=%s", body)
	}
	if !strings.Contains(body, "Continue to final answer") {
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

	availabilityPayload := fmt.Sprintf(`{"timezone":"UTC","edit_token":%q,"slot_start_utc":["2027-06-15T09:00:00Z"]}`, editToken)
	replaceResp := performRequest(
		r,
		http.MethodPut,
		fmt.Sprintf("/api/events/%s/participants/%s/availability", slug, participantID),
		availabilityPayload,
	)
	if replaceResp.Code != http.StatusOK {
		t.Fatalf("expected availability replace 200, got %d, body=%s", replaceResp.Code, replaceResp.Body.String())
	}

	lockPayload := fmt.Sprintf(`{"organizer_token":%q,"slot_start_utc_list":["2027-06-15T09:00:00Z"]}`, organizerToken)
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
			StartDate:              "2027-06-15",
			EndDate:                "2027-06-15",
			EventTimezone:          "UTC",
			LockedSlotStartUTCList: []string{"2027-06-15T09:00:00Z"},
		},
		Participants: []models.Participant{{ID: "p-1"}},
	}

	statusLine, summaryLine, chartLabel := resultsImageLines(view, 3)
	if statusLine != "FINAL ANSWER" {
		t.Fatalf("unexpected locked status line: %q", statusLine)
	}
	if !strings.Contains(summaryLine, "Final time:") {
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

	availabilityPayload := fmt.Sprintf(`{"timezone":"UTC","edit_token":%q,"slot_start_utc":["2027-06-15T09:00:00Z"]}`, editToken1)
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
			"proposed_slots":[{"date":"2027-06-15","time":"16:00"}]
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
