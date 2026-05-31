package service

import (
	"context"
	"fmt"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"commontime-go/internal/models"
	"commontime-go/internal/repository"
	"commontime-go/internal/utils"
)

type fakeRepo struct {
	mu              sync.Mutex
	event           models.Event
	eventSlots      []models.EventSlot
	organizerHash   string
	createEventIn   []repository.CreateEventInput
	participants    map[string]models.Participant
	participantHash map[string]string
	availability    map[string]map[string]string
	hiddenEvents    map[string]map[string]bool
	lockedSlots     []repository.LockedSlot
	nextPartID      int
}

func newFakeRepo(event models.Event, eventSlots []models.EventSlot, organizerToken string) *fakeRepo {
	return &fakeRepo{
		event:           event,
		eventSlots:      eventSlots,
		organizerHash:   utils.HashToken(organizerToken),
		participants:    map[string]models.Participant{},
		participantHash: map[string]string{},
		availability:    map[string]map[string]string{},
		hiddenEvents:    map[string]map[string]bool{},
	}
}

func (r *fakeRepo) CleanupExpired(context.Context) error              { return nil }
func (r *fakeRepo) DeleteExpiredBySlug(context.Context, string) error { return nil }
func (r *fakeRepo) DeleteEvent(context.Context, string, string) error { return nil }
func (r *fakeRepo) UpdateEventTitle(_ context.Context, slug string, organizerTokenHash string, title string) (models.Event, error) {
	if slug != r.event.Slug {
		return models.Event{}, repository.ErrNotFound
	}
	if organizerTokenHash != r.organizerHash {
		return models.Event{}, repository.ErrUnauthorized
	}
	r.event.Title = strings.TrimSpace(title)
	return r.event, nil
}
func (r *fakeRepo) TouchEventAccess(context.Context, string) error { return nil }
func (r *fakeRepo) CreateEvent(_ context.Context, in repository.CreateEventInput) (models.Event, error) {
	r.mu.Lock()
	r.createEventIn = append(r.createEventIn, in)
	r.mu.Unlock()
	return r.event, nil
}
func (r *fakeRepo) EventSlugExists(_ context.Context, slug string) (bool, error) {
	return slug == r.event.Slug, nil
}
func (r *fakeRepo) GetEventBySlug(context.Context, string) (models.Event, error) { return r.event, nil }
func (r *fakeRepo) VerifyOrganizerToken(_ context.Context, slug string, tokenHash string) error {
	if slug != r.event.Slug || tokenHash != r.organizerHash {
		return repository.ErrUnauthorized
	}
	return nil
}
func (r *fakeRepo) GetEventSlots(context.Context, string) ([]models.EventSlot, error) {
	return r.eventSlots, nil
}
func (r *fakeRepo) CreateParticipant(_ context.Context, in repository.CreateParticipantInput) (models.Participant, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.nextPartID++
	id := fmt.Sprintf("p-%s-%d", in.EventID, r.nextPartID)
	p := models.Participant{
		ID:                id,
		EventID:           in.EventID,
		Name:              in.Name,
		Timezone:          in.Timezone,
		NotificationEmail: in.NotificationEmail,
		NotifyOnFinalize:  in.NotifyOnFinalize,
		CreatedAt:         time.Now(),
	}
	r.participants[p.ID] = p
	r.participantHash[p.ID] = in.EditTokenHash
	r.availability[p.ID] = map[string]string{}
	return p, nil
}
func (r *fakeRepo) CountParticipantsByEvent(_ context.Context, eventID string) (int, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	count := 0
	for _, p := range r.participants {
		if p.EventID == eventID {
			count++
		}
	}
	return count, nil
}
func (r *fakeRepo) ParticipantBelongsToEvent(_ context.Context, participantID string, eventID string) (bool, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	p, ok := r.participants[participantID]
	return ok && p.EventID == eventID, nil
}
func (r *fakeRepo) VerifyParticipantToken(_ context.Context, participantID string, tokenHash string) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.participantHash[participantID] != tokenHash {
		return repository.ErrUnauthorized
	}
	return nil
}
func (r *fakeRepo) UpdateParticipantTimezone(_ context.Context, participantID string, timezone string) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	p, ok := r.participants[participantID]
	if !ok {
		return repository.ErrNotFound
	}
	p.Timezone = timezone
	r.participants[participantID] = p
	return nil
}

func (r *fakeRepo) UpdateParticipantName(_ context.Context, participantID string, name string) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	p, ok := r.participants[participantID]
	if !ok {
		return repository.ErrNotFound
	}
	p.Name = name
	r.participants[participantID] = p
	return nil
}

func (r *fakeRepo) ReplaceAvailability(_ context.Context, participantID string, votes []repository.AvailabilityVote) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	set := map[string]string{}
	for _, vote := range votes {
		set[vote.SlotStartUTC.UTC().Format(time.RFC3339)] = vote.VoteType
	}
	r.availability[participantID] = set
	return nil
}
func (r *fakeRepo) UpdateParticipantTimezoneAndReplaceAvailability(_ context.Context, participantID string, timezone string, votes []repository.AvailabilityVote) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	p, ok := r.participants[participantID]
	if !ok {
		return repository.ErrNotFound
	}
	p.Timezone = timezone
	r.participants[participantID] = p
	set := map[string]string{}
	for _, vote := range votes {
		set[vote.SlotStartUTC.UTC().Format(time.RFC3339)] = vote.VoteType
	}
	r.availability[participantID] = set
	return nil
}
func (r *fakeRepo) GetHeatmap(_ context.Context, eventID string) ([]models.HeatmapSlot, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	type counts struct {
		available  int
		ifNeeded   int
		cannotMake int
	}
	slotEndByStart := map[string]string{}
	for _, slot := range r.eventSlots {
		slotEndByStart[slot.SlotStartUTC] = slot.SlotEndUTC
	}
	counter := map[string]counts{}
	for pid, votes := range r.availability {
		if r.hiddenEvents[pid][eventID] {
			continue
		}
		if p, ok := r.participants[pid]; ok && p.EventID == eventID {
			for start, voteType := range votes {
				row := counter[start]
				if voteType == voteTypeIfNeeded {
					row.ifNeeded++
				} else if voteType == voteTypeCannotMake {
					row.cannotMake++
				} else {
					row.available++
				}
				counter[start] = row
			}
		}
	}
	out := make([]models.HeatmapSlot, 0, len(counter))
	for start, row := range counter {
		t, _ := time.Parse(time.RFC3339, start)
		end := t.Add(30 * time.Minute).Format(time.RFC3339)
		if rawEnd, ok := slotEndByStart[start]; ok {
			end = rawEnd
		} else if r.event.SlotDurationMins >= 15 {
			end = t.Add(time.Duration(r.event.SlotDurationMins) * time.Minute).Format(time.RFC3339)
		}
		out = append(out, models.HeatmapSlot{
			SlotStartUTC:    start,
			SlotEndUTC:      end,
			Count:           row.available + row.ifNeeded,
			AvailableCount:  row.available,
			IfNeededCount:   row.ifNeeded,
			CannotMakeCount: row.cannotMake,
		})
	}
	return out, nil
}
func (r *fakeRepo) GetSlotVoters(_ context.Context, eventID string) ([]repository.SlotVoter, error) {
	r.mu.Lock()
	defer r.mu.Unlock()

	out := []repository.SlotVoter{}
	for pid, votes := range r.availability {
		p, ok := r.participants[pid]
		if !ok || p.EventID != eventID {
			continue
		}
		if r.hiddenEvents[pid][eventID] {
			continue
		}
		for start, voteType := range votes {
			if voteType == voteTypeCannotMake {
				continue
			}
			out = append(out, repository.SlotVoter{
				SlotStartUTC:    start,
				ParticipantID:   p.ID,
				ParticipantName: p.Name,
			})
		}
	}
	return out, nil
}
func (r *fakeRepo) GetParticipants(_ context.Context, eventID string) ([]models.Participant, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	out := []models.Participant{}
	for _, p := range r.participants {
		if p.EventID != eventID {
			continue
		}
		if r.hiddenEvents[p.ID][eventID] {
			continue
		}
		out = append(out, p)
	}
	return out, nil
}
func (r *fakeRepo) GetParticipantByID(_ context.Context, participantID string) (models.Participant, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	participant, ok := r.participants[participantID]
	if !ok {
		return models.Participant{}, repository.ErrNotFound
	}
	return participant, nil
}
func (r *fakeRepo) GetParticipantAvailability(_ context.Context, participantID string) ([]string, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	out := []string{}
	for start, voteType := range r.availability[participantID] {
		if voteType == voteTypeAvailable {
			out = append(out, start)
		}
	}
	return out, nil
}
func (r *fakeRepo) GetParticipantIfNeededAvailability(_ context.Context, participantID string) ([]string, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	out := []string{}
	for start, voteType := range r.availability[participantID] {
		if voteType == voteTypeIfNeeded {
			out = append(out, start)
		}
	}
	return out, nil
}

func (r *fakeRepo) GetParticipantCannotMakeAvailability(_ context.Context, participantID string) ([]string, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	out := []string{}
	for start, voteType := range r.availability[participantID] {
		if voteType == voteTypeCannotMake {
			out = append(out, start)
		}
	}
	return out, nil
}

func (r *fakeRepo) HideParticipantEvent(_ context.Context, participantID string, eventID string) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	if _, ok := r.hiddenEvents[participantID]; !ok {
		r.hiddenEvents[participantID] = map[string]bool{}
	}
	r.hiddenEvents[participantID][eventID] = true
	return nil
}

func (r *fakeRepo) IsParticipantEventHidden(_ context.Context, participantID string, eventID string) (bool, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	byEvent, ok := r.hiddenEvents[participantID]
	if !ok {
		return false, nil
	}
	return byEvent[eventID], nil
}
func (r *fakeRepo) GetLockedSlots(_ context.Context, eventID string) ([]repository.LockedSlot, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.event.ID != eventID {
		return nil, repository.ErrNotFound
	}
	out := make([]repository.LockedSlot, len(r.lockedSlots))
	copy(out, r.lockedSlots)
	return out, nil
}

func (r *fakeRepo) LockEvent(_ context.Context, slug string, organizerTokenHash string, slots []repository.LockedSlot) (models.Event, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if slug != r.event.Slug || organizerTokenHash != r.organizerHash {
		return models.Event{}, repository.ErrUnauthorized
	}
	if r.event.IsLocked {
		return models.Event{}, repository.ErrAlreadyLocked
	}
	r.event.IsLocked = true
	r.lockedSlots = make([]repository.LockedSlot, len(slots))
	copy(r.lockedSlots, slots)
	r.event.LockedSlotStartUTCList = make([]string, 0, len(slots))
	for _, slot := range slots {
		r.event.LockedSlotStartUTCList = append(r.event.LockedSlotStartUTCList, slot.SlotStartUTC)
	}
	if len(slots) > 0 {
		start := slots[0].SlotStartUTC
		end := slots[0].SlotEndUTC
		r.event.LockedSlotStartUTC = &start
		r.event.LockedSlotEndUTC = &end
	} else {
		r.event.LockedSlotStartUTC = nil
		r.event.LockedSlotEndUTC = nil
	}
	return r.event, nil
}

func (r *fakeRepo) UpdateLockedSlots(_ context.Context, slug string, organizerTokenHash string, slots []repository.LockedSlot) (models.Event, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if slug != r.event.Slug || organizerTokenHash != r.organizerHash {
		return models.Event{}, repository.ErrUnauthorized
	}
	r.event.IsLocked = true
	r.lockedSlots = make([]repository.LockedSlot, len(slots))
	copy(r.lockedSlots, slots)
	r.event.LockedSlotStartUTCList = make([]string, 0, len(slots))
	for _, slot := range slots {
		r.event.LockedSlotStartUTCList = append(r.event.LockedSlotStartUTCList, slot.SlotStartUTC)
	}
	if len(slots) > 0 {
		start := slots[0].SlotStartUTC
		end := slots[0].SlotEndUTC
		r.event.LockedSlotStartUTC = &start
		r.event.LockedSlotEndUTC = &end
	} else {
		r.event.LockedSlotStartUTC = nil
		r.event.LockedSlotEndUTC = nil
	}
	return r.event, nil
}

func (r *fakeRepo) UpsertCalendarConnection(_ context.Context, in repository.UpsertCalendarConnectionInput) (repository.CalendarConnection, error) {
	return repository.CalendarConnection{
		ID:           "conn-test",
		EventID:      in.EventID,
		Provider:     in.Provider,
		AccountEmail: in.AccountEmail,
		AccessToken:  in.AccessToken,
		RefreshToken: in.RefreshToken,
		TokenExpires: in.TokenExpires,
		Scopes:       in.Scopes,
		Status:       in.Status,
	}, nil
}

func (r *fakeRepo) ListCalendarConnections(_ context.Context, eventID string) ([]repository.CalendarConnection, error) {
	return []repository.CalendarConnection{}, nil
}

func (r *fakeRepo) GetCalendarConnection(_ context.Context, eventID string, provider string) (repository.CalendarConnection, error) {
	return repository.CalendarConnection{}, repository.ErrNotFound
}

func (r *fakeRepo) DeleteCalendarConnection(_ context.Context, eventID string, provider string) error {
	return nil
}

func (r *fakeRepo) ReplaceCalendarConnectionCalendars(_ context.Context, connectionID string, calendars []repository.CalendarConnectionCalendar) error {
	return nil
}

func (r *fakeRepo) ListCalendarConnectionCalendars(_ context.Context, connectionID string) ([]repository.CalendarConnectionCalendar, error) {
	return []repository.CalendarConnectionCalendar{}, nil
}

func (r *fakeRepo) UpdateCalendarConnectionSelections(_ context.Context, connectionID string, conflictCalendarIDs []string, writebackCalendarID string) error {
	return nil
}

func TestReplaceAvailability_UpdatesHeatmap(t *testing.T) {
	event := models.Event{
		ID:            "e1",
		Slug:          "abc",
		Title:         "Test",
		EventType:     "one_time",
		EventTimezone: "UTC",
	}
	slots := []models.EventSlot{
		{SlotStartUTC: "2027-06-15T09:00:00Z", SlotEndUTC: "2027-06-15T09:30:00Z"},
		{SlotStartUTC: "2027-06-15T09:30:00Z", SlotEndUTC: "2027-06-15T10:00:00Z"},
	}
	repo := newFakeRepo(event, slots, "org")
	svc := New(repo)

	pOut, err := svc.CreateParticipant(context.Background(), "abc", CreateParticipantInput{Name: "Alice", Timezone: "UTC"})
	if err != nil {
		t.Fatalf("create participant: %v", err)
	}

	_, err = svc.ReplaceAvailability(context.Background(), "abc", pOut.Participant.ID, ReplaceAvailabilityInput{
		Timezone:      "UTC",
		EditToken:     pOut.EditToken,
		SlotStartsUTC: []string{"2027-06-15T09:00:00Z", "2027-06-15T09:30:00Z"},
	})
	if err != nil {
		t.Fatalf("replace availability: %v", err)
	}

	result, err := svc.GetEvent(context.Background(), "abc", pOut.Participant.ID, pOut.EditToken, "", "expanded")
	if err != nil {
		t.Fatalf("get event: %v", err)
	}
	if len(result.Heatmap) != 2 {
		t.Fatalf("expected 2 heatmap slots, got %d", len(result.Heatmap))
	}
}

func TestReplaceAvailability_ManyParticipantsAggregationAndOverwrite(t *testing.T) {
	event := models.Event{
		ID:            "e1",
		Slug:          "abc",
		Title:         "Scale Test",
		EventType:     "one_time",
		EventTimezone: "UTC",
	}
	slots := []models.EventSlot{
		{SlotStartUTC: "2027-06-15T09:00:00Z", SlotEndUTC: "2027-06-15T09:30:00Z"},
		{SlotStartUTC: "2027-06-15T09:30:00Z", SlotEndUTC: "2027-06-15T10:00:00Z"},
		{SlotStartUTC: "2027-06-15T10:00:00Z", SlotEndUTC: "2027-06-15T10:30:00Z"},
		{SlotStartUTC: "2027-06-15T10:30:00Z", SlotEndUTC: "2027-06-15T11:00:00Z"},
	}
	repo := newFakeRepo(event, slots, "org")
	svc := New(repo)

	type participantCreds struct {
		id    string
		token string
	}
	participants := make([]participantCreds, 0, 24)

	for i := 0; i < 24; i++ {
		tz := "UTC"
		if i%2 == 1 {
			tz = "America/New_York"
		}
		pOut, err := svc.CreateParticipant(context.Background(), "abc", CreateParticipantInput{
			Name:     "User",
			Timezone: tz,
		})
		if err != nil {
			t.Fatalf("create participant %d: %v", i, err)
		}
		participants = append(participants, participantCreds{id: pOut.Participant.ID, token: pOut.EditToken})

		selection := []string{"2027-06-15T09:00:00Z"}
		if i < 18 {
			selection = append(selection, "2027-06-15T09:30:00Z")
		}
		if i%2 == 0 {
			selection = append(selection, "2027-06-15T10:00:00Z")
		}
		if i%3 == 0 {
			selection = append(selection, "2027-06-15T10:30:00Z")
		}

		if _, err := svc.ReplaceAvailability(context.Background(), "abc", pOut.Participant.ID, ReplaceAvailabilityInput{
			Timezone:      tz,
			EditToken:     pOut.EditToken,
			SlotStartsUTC: selection,
		}); err != nil {
			t.Fatalf("replace availability for participant %d: %v", i, err)
		}
	}

	first := participants[0]
	initial, err := svc.GetEvent(context.Background(), "abc", first.id, first.token, "", "expanded")
	if err != nil {
		t.Fatalf("get event after mass voting: %v", err)
	}

	countByStart := map[string]int{}
	for _, slot := range initial.Heatmap {
		countByStart[slot.SlotStartUTC] = slot.Count
	}
	if got := countByStart["2027-06-15T09:00:00Z"]; got != 24 {
		t.Fatalf("slot 09:00 expected 24 votes, got %d", got)
	}
	if got := countByStart["2027-06-15T09:30:00Z"]; got != 18 {
		t.Fatalf("slot 09:30 expected 18 votes, got %d", got)
	}
	if got := countByStart["2027-06-15T10:00:00Z"]; got != 12 {
		t.Fatalf("slot 10:00 expected 12 votes, got %d", got)
	}
	if got := countByStart["2027-06-15T10:30:00Z"]; got != 8 {
		t.Fatalf("slot 10:30 expected 8 votes, got %d", got)
	}

	overwrite, err := svc.ReplaceAvailability(context.Background(), "abc", first.id, ReplaceAvailabilityInput{
		Timezone:      "Europe/Berlin",
		EditToken:     first.token,
		SlotStartsUTC: []string{"2027-06-15T09:30:00Z"},
	})
	if err != nil {
		t.Fatalf("overwrite availability: %v", err)
	}
	if overwrite.UpdatedSlots != 1 {
		t.Fatalf("expected overwrite updated_slots=1, got %d", overwrite.UpdatedSlots)
	}

	updated, err := svc.GetEvent(context.Background(), "abc", first.id, first.token, "", "expanded")
	if err != nil {
		t.Fatalf("get event after overwrite: %v", err)
	}
	updatedCounts := map[string]int{}
	for _, slot := range updated.Heatmap {
		updatedCounts[slot.SlotStartUTC] = slot.Count
	}
	if got := updatedCounts["2027-06-15T09:00:00Z"]; got != 23 {
		t.Fatalf("slot 09:00 after overwrite expected 23 votes, got %d", got)
	}
	if got := updatedCounts["2027-06-15T09:30:00Z"]; got != 18 {
		t.Fatalf("slot 09:30 after overwrite expected 18 votes, got %d", got)
	}
	if got := updatedCounts["2027-06-15T10:00:00Z"]; got != 11 {
		t.Fatalf("slot 10:00 after overwrite expected 11 votes, got %d", got)
	}
	if got := updatedCounts["2027-06-15T10:30:00Z"]; got != 7 {
		t.Fatalf("slot 10:30 after overwrite expected 7 votes, got %d", got)
	}

	if len(updated.MyAvailability) != 1 || updated.MyAvailability[0] != "2027-06-15T09:30:00Z" {
		t.Fatalf("expected participant my_availability to be overwritten to slot 09:30 only, got %v", updated.MyAvailability)
	}
}

func TestReplaceAvailability_WithIfNeededVotes(t *testing.T) {
	event := models.Event{
		ID:            "e1",
		Slug:          "abc",
		Title:         "If Needed Test",
		EventType:     "one_time",
		EventTimezone: "UTC",
		AllowIfNeeded: true,
	}
	slots := []models.EventSlot{
		{SlotStartUTC: "2027-06-15T09:00:00Z", SlotEndUTC: "2027-06-15T09:30:00Z"},
		{SlotStartUTC: "2027-06-15T09:30:00Z", SlotEndUTC: "2027-06-15T10:00:00Z"},
	}
	repo := newFakeRepo(event, slots, "org")
	svc := New(repo)

	pOut, err := svc.CreateParticipant(context.Background(), "abc", CreateParticipantInput{Name: "Alice", Timezone: "UTC"})
	if err != nil {
		t.Fatalf("create participant: %v", err)
	}

	_, err = svc.ReplaceAvailability(context.Background(), "abc", pOut.Participant.ID, ReplaceAvailabilityInput{
		Timezone:              "UTC",
		EditToken:             pOut.EditToken,
		SlotStartsUTC:         []string{"2027-06-15T09:00:00Z"},
		IfNeededSlotStartsUTC: []string{"2027-06-15T09:30:00Z"},
	})
	if err != nil {
		t.Fatalf("replace availability with if needed: %v", err)
	}

	result, err := svc.GetEvent(context.Background(), "abc", pOut.Participant.ID, pOut.EditToken, "", "expanded")
	if err != nil {
		t.Fatalf("get event: %v", err)
	}
	if len(result.MyAvailability) != 1 || len(result.MyIfNeededAvailability) != 1 {
		t.Fatalf("expected 1 available and 1 if-needed, got %d and %d", len(result.MyAvailability), len(result.MyIfNeededAvailability))
	}
}

func TestReplaceAvailability_WithCannotMakeVotes(t *testing.T) {
	event := models.Event{
		ID:            "e1",
		Slug:          "abc",
		Title:         "Cannot make test",
		EventType:     "one_time",
		EventTimezone: "UTC",
	}
	slots := []models.EventSlot{
		{SlotStartUTC: "2027-06-15T09:00:00Z", SlotEndUTC: "2027-06-15T09:30:00Z"},
		{SlotStartUTC: "2027-06-15T09:30:00Z", SlotEndUTC: "2027-06-15T10:00:00Z"},
	}
	repo := newFakeRepo(event, slots, "org")
	svc := New(repo)

	pOut, err := svc.CreateParticipant(context.Background(), "abc", CreateParticipantInput{Name: "Alice", Timezone: "UTC"})
	if err != nil {
		t.Fatalf("create participant: %v", err)
	}

	_, err = svc.ReplaceAvailability(context.Background(), "abc", pOut.Participant.ID, ReplaceAvailabilityInput{
		Timezone:                "UTC",
		EditToken:               pOut.EditToken,
		SlotStartsUTC:           []string{"2027-06-15T09:00:00Z"},
		CannotMakeSlotStartsUTC: []string{"2027-06-15T09:30:00Z"},
	})
	if err != nil {
		t.Fatalf("replace availability with cannot_make: %v", err)
	}

	result, err := svc.GetEvent(context.Background(), "abc", pOut.Participant.ID, pOut.EditToken, "", "expanded")
	if err != nil {
		t.Fatalf("get event: %v", err)
	}
	if len(result.MyAvailability) != 1 {
		t.Fatalf("expected 1 available vote, got %d", len(result.MyAvailability))
	}
	if len(result.MyCannotMakeAvailability) != 1 {
		t.Fatalf("expected 1 cannot-make vote, got %d", len(result.MyCannotMakeAvailability))
	}

	heatmapByStart := map[string]models.HeatmapSlot{}
	for _, slot := range result.Heatmap {
		heatmapByStart[slot.SlotStartUTC] = slot
	}
	if got := heatmapByStart["2027-06-15T09:00:00Z"].Count; got != 1 {
		t.Fatalf("expected positive count for available slot, got %d", got)
	}
	if got := heatmapByStart["2027-06-15T09:30:00Z"].CannotMakeCount; got != 1 {
		t.Fatalf("expected cannot_make_count=1, got %d", got)
	}
	if got := heatmapByStart["2027-06-15T09:30:00Z"].Count; got != 0 {
		t.Fatalf("expected availability count to stay 0 for cannot_make-only slot, got %d", got)
	}
}

func TestLockEvent_AtomicBehavior(t *testing.T) {
	event := models.Event{
		ID:            "e1",
		Slug:          "abc",
		Title:         "Lock Test",
		EventType:     "one_time",
		EventTimezone: "UTC",
	}
	slots := []models.EventSlot{
		{SlotStartUTC: "2027-06-15T09:00:00Z", SlotEndUTC: "2027-06-15T09:30:00Z"},
		{SlotStartUTC: "2027-06-15T09:30:00Z", SlotEndUTC: "2027-06-15T10:00:00Z"},
	}
	repo := newFakeRepo(event, slots, "org-token")
	svc := New(repo)

	_, err := svc.LockEvent(context.Background(), "abc", LockEventInput{OrganizerToken: "org-token", SlotStartUTC: "2027-06-15T09:00:00Z"})
	if err != nil {
		t.Fatalf("first lock should succeed: %v", err)
	}

	_, err = svc.LockEvent(context.Background(), "abc", LockEventInput{OrganizerToken: "org-token", SlotStartUTC: "2027-06-15T09:30:00Z"})
	if err == nil {
		t.Fatalf("second lock should fail")
	}
	if !errorsIs(err, repository.ErrAlreadyLocked) {
		t.Fatalf("expected ErrAlreadyLocked, got %v", err)
	}
}

func TestCreateParticipant_AnonymousWithoutName(t *testing.T) {
	event := models.Event{
		ID:            "e1",
		Slug:          "abc",
		Title:         "Anonymous Test",
		EventType:     "one_time",
		EventTimezone: "UTC",
	}
	repo := newFakeRepo(event, nil, "org")
	svc := New(repo)

	out, err := svc.CreateParticipant(context.Background(), "abc", CreateParticipantInput{
		Name:      "",
		Timezone:  "UTC",
		Anonymous: true,
	})
	if err != nil {
		t.Fatalf("create anonymous participant: %v", err)
	}
	if out.Participant.Name != "" {
		t.Fatalf("expected stored anonymous name to be empty, got %q", out.Participant.Name)
	}
}

func TestCreateParticipant_EventAnonymousModeIgnoresProvidedName(t *testing.T) {
	event := models.Event{
		ID:            "e1",
		Slug:          "abc",
		Title:         "Anonymous Event",
		EventType:     "one_time",
		EventTimezone: "UTC",
		AnonymousMode: true,
	}
	repo := newFakeRepo(event, nil, "org")
	svc := New(repo)

	out, err := svc.CreateParticipant(context.Background(), "abc", CreateParticipantInput{
		Name:      "Alice",
		Timezone:  "UTC",
		Anonymous: false,
	})
	if err != nil {
		t.Fatalf("create participant for anonymous event: %v", err)
	}
	if out.Participant.Name != "" {
		t.Fatalf("expected name to be suppressed in anonymous event mode, got %q", out.Participant.Name)
	}
}

func TestCreateParticipant_EnforcesParticipantLimitPerEvent(t *testing.T) {
	event := models.Event{
		ID:            "e1",
		Slug:          "abc",
		Title:         "Limit Test",
		EventType:     "one_time",
		EventTimezone: "UTC",
	}
	repo := newFakeRepo(event, nil, "org")
	svc := New(repo)

	for i := 0; i < maxParticipantsPerEvent; i++ {
		_, err := svc.CreateParticipant(context.Background(), "abc", CreateParticipantInput{
			Name:     fmt.Sprintf("User %d", i+1),
			Timezone: "UTC",
		})
		if err != nil {
			t.Fatalf("create participant %d: %v", i+1, err)
		}
	}

	_, err := svc.CreateParticipant(context.Background(), "abc", CreateParticipantInput{
		Name:     "Overflow",
		Timezone: "UTC",
	})
	if err == nil {
		t.Fatalf("expected participant limit error")
	}
	if !strings.Contains(strings.ToLower(err.Error()), "limit reached") {
		t.Fatalf("expected limit reached error, got %v", err)
	}
}

func TestCreateParticipant_RequiresValidEventPasscodeWhenConfigured(t *testing.T) {
	event := models.Event{
		ID:                 "e1",
		Slug:               "abc",
		Title:              "Protected event",
		EventType:          "one_time",
		EventTimezone:      "UTC",
		AccessPasscodeHash: utils.HashToken("team-secret"),
	}
	repo := newFakeRepo(event, nil, "org")
	svc := New(repo)

	_, err := svc.CreateParticipant(context.Background(), "abc", CreateParticipantInput{
		Name:     "Alice",
		Timezone: "UTC",
	})
	if err == nil || !strings.Contains(err.Error(), "invalid access_passcode") {
		t.Fatalf("expected missing access_passcode to fail, got %v", err)
	}

	_, err = svc.CreateParticipant(context.Background(), "abc", CreateParticipantInput{
		Name:           "Alice",
		Timezone:       "UTC",
		AccessPasscode: "wrong-pass",
	})
	if err == nil || !strings.Contains(err.Error(), "invalid access_passcode") {
		t.Fatalf("expected wrong access_passcode to fail, got %v", err)
	}

	out, err := svc.CreateParticipant(context.Background(), "abc", CreateParticipantInput{
		Name:           "Alice",
		Timezone:       "UTC",
		AccessPasscode: "team-secret",
	})
	if err != nil {
		t.Fatalf("expected valid access_passcode, got %v", err)
	}
	if out.Participant.Name != "Alice" {
		t.Fatalf("expected participant name to be stored, got %q", out.Participant.Name)
	}
}

func TestCreateParticipant_AllowsOrganizerBypassForProtectedEvent(t *testing.T) {
	event := models.Event{
		ID:                 "e1",
		Slug:               "abc",
		Title:              "Protected event",
		EventType:          "one_time",
		EventTimezone:      "UTC",
		AccessPasscodeHash: utils.HashToken("team-secret"),
		RequireContact:     true,
		RequireComment:     true,
	}
	repo := newFakeRepo(event, nil, "org-token")
	svc := New(repo)

	out, err := svc.CreateParticipant(context.Background(), "abc", CreateParticipantInput{
		Name:           "Organizer",
		Timezone:       "UTC",
		OrganizerToken: "org-token",
	})
	if err != nil {
		t.Fatalf("expected organizer bypass to succeed, got %v", err)
	}
	if out.Participant.Name != "Organizer" {
		t.Fatalf("expected organizer participant name to be stored, got %q", out.Participant.Name)
	}
}

func TestCreateEvent_RejectsTooShortAccessPasscode(t *testing.T) {
	event := models.Event{
		ID:            "e1",
		Slug:          "abc",
		Title:         "Create test",
		EventType:     "one_time",
		EventTimezone: "UTC",
	}
	repo := newFakeRepo(event, nil, "org")
	svc := New(repo)

	_, err := svc.CreateEvent(context.Background(), CreateEventInput{
		Title:               "Passcode too short",
		AccessPasscode:      "1234567",
		EventType:           "one_time",
		EventTimezone:       "UTC",
		SlotDurationMinutes: 30,
		ProposedSlots: []ProposedSlotInput{
			{Date: "2027-06-15", Time: "09:00"},
		},
	})
	if err == nil || !strings.Contains(err.Error(), "access_passcode must be") {
		t.Fatalf("expected access_passcode validation error, got %v", err)
	}
}

func TestCreateEvent_UsesDefaultTitleWhenBlank(t *testing.T) {
	event := models.Event{
		ID:            "e1",
		Slug:          "abc",
		Title:         "Untitled event",
		EventType:     "one_time",
		EventTimezone: "UTC",
	}
	repo := newFakeRepo(event, nil, "org")
	svc := New(repo)

	_, err := svc.CreateEvent(context.Background(), CreateEventInput{
		Title:               "   ",
		EventType:           "one_time",
		EventTimezone:       "UTC",
		SlotDurationMinutes: 30,
		ProposedSlots: []ProposedSlotInput{
			{Date: "2027-06-15", Time: "09:00"},
		},
	})
	if err != nil {
		t.Fatalf("expected blank title to be accepted, got %v", err)
	}
	if len(repo.createEventIn) != 1 {
		t.Fatalf("expected one create call, got %d", len(repo.createEventIn))
	}
	if got := repo.createEventIn[0].Title; got != "Untitled event" {
		t.Fatalf("expected default title, got %q", got)
	}
}

func TestCreateEvent_UsesDefaultExpirationDaysWhenMissing(t *testing.T) {
	event := models.Event{
		ID:            "e1",
		Slug:          "abc",
		Title:         "Untitled event",
		EventType:     "one_time",
		EventTimezone: "UTC",
	}
	repo := newFakeRepo(event, nil, "org")
	svc := New(repo)
	before := time.Now().UTC()

	_, err := svc.CreateEvent(context.Background(), CreateEventInput{
		EventType:           "one_time",
		EventTimezone:       "UTC",
		SlotDurationMinutes: 30,
		ProposedSlots: []ProposedSlotInput{
			{Date: "2027-06-15", Time: "09:00"},
		},
	})
	if err != nil {
		t.Fatalf("expected default expiration, got %v", err)
	}
	if len(repo.createEventIn) != 1 {
		t.Fatalf("expected one create call, got %d", len(repo.createEventIn))
	}
	expiresAt := repo.createEventIn[0].ExpiresAt
	minExpected := before.AddDate(0, 0, 13)
	maxExpected := before.AddDate(0, 0, 15)
	if expiresAt.Before(minExpected) || expiresAt.After(maxExpected) {
		t.Fatalf("expected expires_at around 14 days out, got %s", expiresAt.Format(time.RFC3339))
	}
}

func TestCreateEvent_RejectsOutOfRangeExpirationDays(t *testing.T) {
	event := models.Event{
		ID:            "e1",
		Slug:          "abc",
		Title:         "Untitled event",
		EventType:     "one_time",
		EventTimezone: "UTC",
	}
	repo := newFakeRepo(event, nil, "org")
	svc := New(repo)

	_, err := svc.CreateEvent(context.Background(), CreateEventInput{
		Title:               "Expiration test",
		EventType:           "one_time",
		EventTimezone:       "UTC",
		ExpirationDays:      31,
		SlotDurationMinutes: 30,
		ProposedSlots: []ProposedSlotInput{
			{Date: "2027-06-15", Time: "09:00"},
		},
	})
	if err == nil || !strings.Contains(err.Error(), "expiration_days must be between") {
		t.Fatalf("expected expiration_days validation error, got %v", err)
	}
}

func TestCreateParticipant_RequiresEmailWhenFinalizeNotificationEnabled(t *testing.T) {
	event := models.Event{
		ID:            "e1",
		Slug:          "abc",
		Title:         "Notify test",
		EventType:     "one_time",
		EventTimezone: "UTC",
	}
	repo := newFakeRepo(event, nil, "org")
	svc := New(repo)

	_, err := svc.CreateParticipant(context.Background(), "abc", CreateParticipantInput{
		Name:             "Alice",
		Timezone:         "UTC",
		NotifyOnFinalize: true,
	})
	if err == nil || !strings.Contains(err.Error(), "notification_email is required") {
		t.Fatalf("expected notification_email required error, got %v", err)
	}
}

func TestCreateParticipant_StoresFinalizeNotificationPreferences(t *testing.T) {
	event := models.Event{
		ID:            "e1",
		Slug:          "abc",
		Title:         "Notify test",
		EventType:     "one_time",
		EventTimezone: "UTC",
	}
	repo := newFakeRepo(event, nil, "org")
	svc := New(repo)

	out, err := svc.CreateParticipant(context.Background(), "abc", CreateParticipantInput{
		Name:              "Alice",
		Timezone:          "UTC",
		NotificationEmail: "Alice+poll@example.com",
		NotifyOnFinalize:  true,
	})
	if err != nil {
		t.Fatalf("create participant with finalize notification: %v", err)
	}
	if got := out.Participant.NotificationEmail; got != "alice+poll@example.com" {
		t.Fatalf("expected normalized notification email, got %q", got)
	}
	if !out.Participant.NotifyOnFinalize {
		t.Fatalf("expected notify_on_finalize=true")
	}
}

func TestCreateParticipant_RejectsInvalidFinalizeNotificationEmail(t *testing.T) {
	event := models.Event{
		ID:            "e1",
		Slug:          "abc",
		Title:         "Notify test",
		EventType:     "one_time",
		EventTimezone: "UTC",
	}
	repo := newFakeRepo(event, nil, "org")
	svc := New(repo)

	_, err := svc.CreateParticipant(context.Background(), "abc", CreateParticipantInput{
		Name:              "Alice",
		Timezone:          "UTC",
		NotificationEmail: "not-an-email",
		NotifyOnFinalize:  true,
	})
	if err == nil || !strings.Contains(err.Error(), "invalid notification_email") {
		t.Fatalf("expected invalid notification email error, got %v", err)
	}
}

func TestReplaceAvailability_CrossTimezoneParticipantUsesEventUTCSlots(t *testing.T) {
	event := models.Event{
		ID:            "e1",
		Slug:          "abc",
		Title:         "Cross timezone",
		EventType:     "one_time",
		EventTimezone: "Europe/Berlin",
	}
	// Organizer slot 09:00 Berlin in winter corresponds to 08:00 UTC.
	slots := []models.EventSlot{
		{SlotStartUTC: "2027-06-15T08:00:00Z", SlotEndUTC: "2027-06-15T08:30:00Z"},
	}
	repo := newFakeRepo(event, slots, "org")
	svc := New(repo)

	pOut, err := svc.CreateParticipant(context.Background(), "abc", CreateParticipantInput{
		Name:     "West Coast",
		Timezone: "America/Los_Angeles",
	})
	if err != nil {
		t.Fatalf("create participant: %v", err)
	}

	_, err = svc.ReplaceAvailability(context.Background(), "abc", pOut.Participant.ID, ReplaceAvailabilityInput{
		Timezone:      "America/Los_Angeles",
		EditToken:     pOut.EditToken,
		SlotStartsUTC: []string{"2027-06-15T08:00:00Z"},
	})
	if err != nil {
		t.Fatalf("replace availability should accept event UTC slot: %v", err)
	}

	_, err = svc.ReplaceAvailability(context.Background(), "abc", pOut.Participant.ID, ReplaceAvailabilityInput{
		Timezone:      "America/Los_Angeles",
		EditToken:     pOut.EditToken,
		SlotStartsUTC: []string{"2027-06-15T09:00:00Z"},
	})
	if err == nil {
		t.Fatalf("expected slot out of event range for non-event UTC slot")
	}
}

func TestCreateEvent_OneTimeDayLimit(t *testing.T) {
	event := models.Event{ID: "e1", Slug: "abc", Title: "X", EventType: "one_time", EventTimezone: "UTC"}
	repo := newFakeRepo(event, nil, "org")
	svc := New(repo)

	inputs := make([]ProposedSlotInput, 0, 11)
	for i := 0; i < 11; i++ {
		inputs = append(inputs, ProposedSlotInput{Date: time.Date(2026, 1, 1+i, 0, 0, 0, 0, time.UTC).Format("2006-01-02"), Time: "09:00"})
	}

	_, err := svc.CreateEvent(context.Background(), CreateEventInput{
		Title:         "Too many",
		EventType:     "one_time",
		EventTimezone: "UTC",
		ProposedSlots: inputs,
	})
	if err == nil {
		t.Fatalf("expected validation error for >10 days")
	}
}

func TestCheckSlugAvailability(t *testing.T) {
	event := models.Event{ID: "e1", Slug: "taken-slug", Title: "X", EventType: "one_time", EventTimezone: "UTC"}
	repo := newFakeRepo(event, nil, "org")
	svc := New(repo)

	slug, available, err := svc.CheckSlugAvailability(context.Background(), "Taken-Slug")
	if err != nil {
		t.Fatalf("check slug availability error: %v", err)
	}
	if slug != "taken-slug" {
		t.Fatalf("expected normalized slug, got %q", slug)
	}
	if available {
		t.Fatalf("expected slug to be unavailable")
	}
}

func TestCheckSlugAvailability_InvalidSlug(t *testing.T) {
	event := models.Event{ID: "e1", Slug: "existing", Title: "X", EventType: "one_time", EventTimezone: "UTC"}
	repo := newFakeRepo(event, nil, "org")
	svc := New(repo)

	_, _, err := svc.CheckSlugAvailability(context.Background(), "bad slug!")
	if err == nil {
		t.Fatalf("expected validation error for invalid slug")
	}
}

func TestCreateEvent_InvalidBackgroundImageDataURL(t *testing.T) {
	event := models.Event{ID: "e1", Slug: "abc", Title: "X", EventType: "one_time", EventTimezone: "UTC"}
	repo := newFakeRepo(event, nil, "org")
	svc := New(repo)

	_, err := svc.CreateEvent(context.Background(), CreateEventInput{
		Title:               "Bad background",
		EventType:           "one_time",
		EventTimezone:       "UTC",
		BackgroundImageData: "https://example.com/background.png",
		ProposedSlots: []ProposedSlotInput{
			{Date: "2027-06-15", Time: "09:00"},
		},
	})
	if err == nil {
		t.Fatalf("expected background image validation error")
	}
}

func TestNormalizeProposedSlots_CustomDuration(t *testing.T) {
	slots, startDate, endDate, dailyStart, dailyEnd, err := normalizeProposedSlots(
		[]ProposedSlotInput{{Date: "2027-06-15", Time: "09:15"}},
		eventTypeOneTime,
		time.UTC,
		45,
	)
	if err != nil {
		t.Fatalf("normalizeProposedSlots error: %v", err)
	}
	if len(slots) != 1 {
		t.Fatalf("expected 1 slot, got %d", len(slots))
	}
	if got := slots[0].SlotStartUTC.Format(time.RFC3339); got != "2027-06-15T09:15:00Z" {
		t.Fatalf("unexpected slot start: %s", got)
	}
	if got := slots[0].SlotEndUTC.Format(time.RFC3339); got != "2027-06-15T10:00:00Z" {
		t.Fatalf("unexpected slot end: %s", got)
	}
	if startDate != "2027-06-15" || endDate != "2027-06-15" {
		t.Fatalf("unexpected date bounds: %s %s", startDate, endDate)
	}
	if dailyStart != "09:15" || dailyEnd != "10:00" {
		t.Fatalf("unexpected daily window: %s-%s", dailyStart, dailyEnd)
	}
}

func TestNormalizeProposedSlots_RejectsCrossDaySlot(t *testing.T) {
	_, _, _, _, _, err := normalizeProposedSlots(
		[]ProposedSlotInput{{Date: "2027-06-15", Time: "23:30"}},
		eventTypeOneTime,
		time.UTC,
		45,
	)
	if err == nil {
		t.Fatalf("expected cross-day slot validation error")
	}
}

func TestNormalizeSlotDurationMinutes_Validation(t *testing.T) {
	if got, err := normalizeSlotDurationMinutes(0); err != nil || got != 30 {
		t.Fatalf("expected default duration 30, got %d, err=%v", got, err)
	}
	if _, err := normalizeSlotDurationMinutes(20); err == nil {
		t.Fatalf("expected invalid duration for 20")
	}
	if got, err := normalizeSlotDurationMinutes(75); err != nil || got != 75 {
		t.Fatalf("expected 75 to be valid, got %d, err=%v", got, err)
	}
}

func TestLockEvent_ConcurrentOnlyOneSucceeds(t *testing.T) {
	event := models.Event{
		ID:            "e1",
		Slug:          "abc",
		Title:         "Concurrent lock",
		EventType:     "one_time",
		EventTimezone: "UTC",
	}
	slots := []models.EventSlot{
		{SlotStartUTC: "2027-06-15T09:00:00Z", SlotEndUTC: "2027-06-15T09:30:00Z"},
	}
	repo := newFakeRepo(event, slots, "org-token")
	svc := New(repo)

	const workers = 16
	var success atomic.Int32
	errCh := make(chan error, workers)
	var wg sync.WaitGroup

	for i := 0; i < workers; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, err := svc.LockEvent(context.Background(), "abc", LockEventInput{
				OrganizerToken: "org-token",
				SlotStartUTC:   "2027-06-15T09:00:00Z",
			})
			if err == nil {
				success.Add(1)
				return
			}
			if !errorsIs(err, repository.ErrAlreadyLocked) {
				errCh <- err
			}
		}()
	}

	wg.Wait()
	close(errCh)
	for err := range errCh {
		t.Fatalf("unexpected lock error: %v", err)
	}

	if got := success.Load(); got != 1 {
		t.Fatalf("expected exactly one successful lock, got %d", got)
	}
}

func TestReplaceAvailability_ConcurrentParticipants(t *testing.T) {
	event := models.Event{
		ID:            "e1",
		Slug:          "abc",
		Title:         "Concurrent availability",
		EventType:     "one_time",
		EventTimezone: "UTC",
	}
	slots := []models.EventSlot{
		{SlotStartUTC: "2027-06-15T09:00:00Z", SlotEndUTC: "2027-06-15T09:30:00Z"},
		{SlotStartUTC: "2027-06-15T09:30:00Z", SlotEndUTC: "2027-06-15T10:00:00Z"},
	}
	repo := newFakeRepo(event, slots, "org")
	svc := New(repo)

	type participantCreds struct {
		id    string
		token string
	}
	const participantCount = 30
	participants := make([]participantCreds, 0, participantCount)
	for i := 0; i < participantCount; i++ {
		out, err := svc.CreateParticipant(context.Background(), "abc", CreateParticipantInput{
			Name:     "User",
			Timezone: "UTC",
		})
		if err != nil {
			t.Fatalf("create participant %d: %v", i, err)
		}
		participants = append(participants, participantCreds{
			id:    out.Participant.ID,
			token: out.EditToken,
		})
	}

	errCh := make(chan error, participantCount)
	var wg sync.WaitGroup
	for _, participant := range participants {
		p := participant
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, err := svc.ReplaceAvailability(context.Background(), "abc", p.id, ReplaceAvailabilityInput{
				Timezone:      "UTC",
				EditToken:     p.token,
				SlotStartsUTC: []string{"2027-06-15T09:00:00Z"},
			})
			if err != nil {
				errCh <- err
			}
		}()
	}
	wg.Wait()
	close(errCh)
	for err := range errCh {
		t.Fatalf("unexpected replace availability error: %v", err)
	}

	first := participants[0]
	view, err := svc.GetEvent(context.Background(), "abc", first.id, first.token, "", "expanded")
	if err != nil {
		t.Fatalf("get event after concurrent updates: %v", err)
	}
	countByStart := map[string]int{}
	for _, slot := range view.Heatmap {
		countByStart[slot.SlotStartUTC] = slot.Count
	}
	if got := countByStart["2027-06-15T09:00:00Z"]; got != participantCount {
		t.Fatalf("expected %d votes on 09:00, got %d", participantCount, got)
	}
}

func TestReplaceAvailability_IdempotentSamePayload(t *testing.T) {
	event := models.Event{
		ID:            "e1",
		Slug:          "abc",
		Title:         "Idempotent replace",
		EventType:     "one_time",
		EventTimezone: "UTC",
	}
	slots := []models.EventSlot{
		{SlotStartUTC: "2027-06-15T09:00:00Z", SlotEndUTC: "2027-06-15T09:30:00Z"},
		{SlotStartUTC: "2027-06-15T09:30:00Z", SlotEndUTC: "2027-06-15T10:00:00Z"},
	}
	repo := newFakeRepo(event, slots, "org")
	svc := New(repo)

	pOut, err := svc.CreateParticipant(context.Background(), "abc", CreateParticipantInput{
		Name:     "Alice",
		Timezone: "UTC",
	})
	if err != nil {
		t.Fatalf("create participant: %v", err)
	}

	input := ReplaceAvailabilityInput{
		Timezone:      "UTC",
		EditToken:     pOut.EditToken,
		SlotStartsUTC: []string{"2027-06-15T09:00:00Z"},
	}
	first, err := svc.ReplaceAvailability(context.Background(), "abc", pOut.Participant.ID, input)
	if err != nil {
		t.Fatalf("first replace availability: %v", err)
	}
	second, err := svc.ReplaceAvailability(context.Background(), "abc", pOut.Participant.ID, input)
	if err != nil {
		t.Fatalf("second replace availability: %v", err)
	}
	if first.UpdatedSlots != 1 || second.UpdatedSlots != 1 {
		t.Fatalf("expected updated_slots=1 for both calls, got %d and %d", first.UpdatedSlots, second.UpdatedSlots)
	}

	view, err := svc.GetEvent(context.Background(), "abc", pOut.Participant.ID, pOut.EditToken, "", "expanded")
	if err != nil {
		t.Fatalf("get event: %v", err)
	}
	countByStart := map[string]int{}
	for _, slot := range view.Heatmap {
		countByStart[slot.SlotStartUTC] = slot.Count
	}
	if got := countByStart["2027-06-15T09:00:00Z"]; got != 1 {
		t.Fatalf("expected a single vote after idempotent replaces, got %d", got)
	}
}

func TestGetEvent_ZeroParticipantsAndZeroVotes(t *testing.T) {
	event := models.Event{
		ID:            "e1",
		Slug:          "abc",
		Title:         "No votes yet",
		EventType:     "one_time",
		EventTimezone: "UTC",
	}
	slots := []models.EventSlot{
		{SlotStartUTC: "2027-06-15T09:00:00Z", SlotEndUTC: "2027-06-15T09:30:00Z"},
		{SlotStartUTC: "2027-06-15T09:30:00Z", SlotEndUTC: "2027-06-15T10:00:00Z"},
	}
	repo := newFakeRepo(event, slots, "org")
	svc := New(repo)

	view, err := svc.GetEvent(context.Background(), "abc", "", "", "", "expanded")
	if err != nil {
		t.Fatalf("get event: %v", err)
	}
	if len(view.Participants) != 0 {
		t.Fatalf("expected no participants, got %d", len(view.Participants))
	}
	if view.Participants == nil {
		t.Fatalf("expected participants slice to be initialized")
	}
	if len(view.Heatmap) != 0 {
		t.Fatalf("expected no heatmap rows, got %d", len(view.Heatmap))
	}
	if view.Heatmap == nil {
		t.Fatalf("expected heatmap slice to be initialized")
	}
}

func TestHeatmap_FiftyParticipants_AllSameSlot(t *testing.T) {
	event := models.Event{
		ID:            "e1",
		Slug:          "abc",
		Title:         "All same slot",
		EventType:     "one_time",
		EventTimezone: "UTC",
	}
	slots := []models.EventSlot{
		{SlotStartUTC: "2027-06-15T09:00:00Z", SlotEndUTC: "2027-06-15T09:30:00Z"},
		{SlotStartUTC: "2027-06-15T09:30:00Z", SlotEndUTC: "2027-06-15T10:00:00Z"},
	}
	repo := newFakeRepo(event, slots, "org")
	svc := New(repo)

	type participantCreds struct {
		id    string
		token string
	}
	const participantCount = 50
	participants := make([]participantCreds, 0, participantCount)

	for i := 0; i < participantCount; i++ {
		out, err := svc.CreateParticipant(context.Background(), "abc", CreateParticipantInput{
			Name:     "User",
			Timezone: "UTC",
		})
		if err != nil {
			t.Fatalf("create participant %d: %v", i, err)
		}
		participants = append(participants, participantCreds{id: out.Participant.ID, token: out.EditToken})
		_, err = svc.ReplaceAvailability(context.Background(), "abc", out.Participant.ID, ReplaceAvailabilityInput{
			Timezone:      "UTC",
			EditToken:     out.EditToken,
			SlotStartsUTC: []string{"2027-06-15T09:00:00Z"},
		})
		if err != nil {
			t.Fatalf("replace availability for participant %d: %v", i, err)
		}
	}

	view, err := svc.GetEvent(context.Background(), "abc", participants[0].id, participants[0].token, "", "expanded")
	if err != nil {
		t.Fatalf("get event: %v", err)
	}
	countByStart := heatmapCountByStart(view.Heatmap)
	if got := countByStart["2027-06-15T09:00:00Z"]; got != participantCount {
		t.Fatalf("expected %d votes on 09:00, got %d", participantCount, got)
	}
}

func TestHeatmap_FiftyParticipants_AllDifferentSlots(t *testing.T) {
	event := models.Event{
		ID:            "e1",
		Slug:          "abc",
		Title:         "All different slots",
		EventType:     "one_time",
		EventTimezone: "UTC",
	}
	base := time.Date(2026, 1, 10, 0, 0, 0, 0, time.UTC)
	slots := makeSequentialSlots(base, 50, 30)
	repo := newFakeRepo(event, slots, "org")
	svc := New(repo)

	type participantCreds struct {
		id    string
		token string
	}
	participants := make([]participantCreds, 0, 50)
	for i := 0; i < 50; i++ {
		out, err := svc.CreateParticipant(context.Background(), "abc", CreateParticipantInput{
			Name:     "User",
			Timezone: "UTC",
		})
		if err != nil {
			t.Fatalf("create participant %d: %v", i, err)
		}
		participants = append(participants, participantCreds{id: out.Participant.ID, token: out.EditToken})

		slot := slots[i].SlotStartUTC
		_, err = svc.ReplaceAvailability(context.Background(), "abc", out.Participant.ID, ReplaceAvailabilityInput{
			Timezone:      "UTC",
			EditToken:     out.EditToken,
			SlotStartsUTC: []string{slot},
		})
		if err != nil {
			t.Fatalf("replace availability for participant %d: %v", i, err)
		}
	}

	view, err := svc.GetEvent(context.Background(), "abc", participants[0].id, participants[0].token, "", "expanded")
	if err != nil {
		t.Fatalf("get event: %v", err)
	}
	countByStart := heatmapCountByStart(view.Heatmap)
	if len(countByStart) != 50 {
		t.Fatalf("expected 50 unique voted slots, got %d", len(countByStart))
	}
	for slotStart, count := range countByStart {
		if count != 1 {
			t.Fatalf("expected each slot to have exactly 1 vote, slot %s has %d", slotStart, count)
		}
	}
}

func TestHeatmap_FiftyParticipants_OverlappingPatternHighlightsBestSlot(t *testing.T) {
	event := models.Event{
		ID:            "e1",
		Slug:          "abc",
		Title:         "Overlapping pattern",
		EventType:     "one_time",
		EventTimezone: "UTC",
	}
	slots := []models.EventSlot{
		{SlotStartUTC: "2027-06-15T09:00:00Z", SlotEndUTC: "2027-06-15T09:30:00Z"}, // A
		{SlotStartUTC: "2027-06-15T09:30:00Z", SlotEndUTC: "2027-06-15T10:00:00Z"}, // B
		{SlotStartUTC: "2027-06-15T10:00:00Z", SlotEndUTC: "2027-06-15T10:30:00Z"}, // C
		{SlotStartUTC: "2027-06-15T10:30:00Z", SlotEndUTC: "2027-06-15T11:00:00Z"}, // D
	}
	repo := newFakeRepo(event, slots, "org")
	svc := New(repo)

	type participantCreds struct {
		id    string
		token string
	}
	participants := make([]participantCreds, 0, 50)
	for i := 0; i < 50; i++ {
		out, err := svc.CreateParticipant(context.Background(), "abc", CreateParticipantInput{
			Name:     "User",
			Timezone: "UTC",
		})
		if err != nil {
			t.Fatalf("create participant %d: %v", i, err)
		}
		participants = append(participants, participantCreds{id: out.Participant.ID, token: out.EditToken})

		selection := []string{}
		switch {
		case i < 25:
			selection = []string{"2027-06-15T09:00:00Z", "2027-06-15T09:30:00Z"} // A + B
		case i < 40:
			selection = []string{"2027-06-15T09:00:00Z"} // A
		default:
			selection = []string{"2027-06-15T10:00:00Z"} // C
		}

		_, err = svc.ReplaceAvailability(context.Background(), "abc", out.Participant.ID, ReplaceAvailabilityInput{
			Timezone:      "UTC",
			EditToken:     out.EditToken,
			SlotStartsUTC: selection,
		})
		if err != nil {
			t.Fatalf("replace availability for participant %d: %v", i, err)
		}
	}

	view, err := svc.GetEvent(context.Background(), "abc", participants[0].id, participants[0].token, "", "expanded")
	if err != nil {
		t.Fatalf("get event: %v", err)
	}
	countByStart := heatmapCountByStart(view.Heatmap)
	if got := countByStart["2027-06-15T09:00:00Z"]; got != 40 {
		t.Fatalf("expected slot A to have 40 votes, got %d", got)
	}
	if got := countByStart["2027-06-15T09:30:00Z"]; got != 25 {
		t.Fatalf("expected slot B to have 25 votes, got %d", got)
	}
	if got := countByStart["2027-06-15T10:00:00Z"]; got != 10 {
		t.Fatalf("expected slot C to have 10 votes, got %d", got)
	}
	if got := countByStart["2027-06-15T10:30:00Z"]; got != 0 {
		t.Fatalf("expected slot D to have 0 votes, got %d", got)
	}

	bestSlot := ""
	bestCount := -1
	for slotStart, count := range countByStart {
		if count > bestCount {
			bestSlot = slotStart
			bestCount = count
		}
	}
	if bestSlot != "2027-06-15T09:00:00Z" || bestCount != 40 {
		t.Fatalf("expected best slot to be 09:00 with 40 votes, got %s with %d", bestSlot, bestCount)
	}
}

func makeSequentialSlots(start time.Time, count int, stepMinutes int) []models.EventSlot {
	out := make([]models.EventSlot, 0, count)
	for i := 0; i < count; i++ {
		slotStart := start.Add(time.Duration(i*stepMinutes) * time.Minute).UTC()
		slotEnd := slotStart.Add(time.Duration(stepMinutes) * time.Minute)
		out = append(out, models.EventSlot{
			SlotStartUTC: slotStart.Format(time.RFC3339),
			SlotEndUTC:   slotEnd.Format(time.RFC3339),
		})
	}
	return out
}

func heatmapCountByStart(heatmap []models.HeatmapSlot) map[string]int {
	out := make(map[string]int, len(heatmap))
	for _, row := range heatmap {
		out[row.SlotStartUTC] = row.Count
	}
	return out
}

func errorsIs(err error, target error) bool {
	return err != nil && target != nil && err.Error() == target.Error()
}
