package repository

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"

	"commontime-go/internal/models"

	"github.com/google/uuid"
)

const defaultFileRepoMaxEvents = 1000

type fileAvailabilityVote struct {
	SlotEndUTC string `json:"slot_end_utc"`
	VoteType   string `json:"vote_type"`
}

type fileEventRecord struct {
	Event              models.Event `json:"event"`
	OrganizerTokenHash string       `json:"organizer_token_hash"`
}

type fileRepoState struct {
	Events               map[string]fileEventRecord                 `json:"events"`
	EventSlots           map[string][]models.EventSlot              `json:"event_slots"`
	Participants         map[string]models.Participant              `json:"participants"`
	ParticipantTokenHash map[string]string                          `json:"participant_token_hash"`
	Availability         map[string]map[string]fileAvailabilityVote `json:"availability"`
	HiddenEvents         map[string]map[string]bool                 `json:"hidden_events"`
	LockedSlots          map[string][]LockedSlot                    `json:"locked_slots"`
}

type FileRepo struct {
	mu        sync.RWMutex
	statePath string
	maxEvents int
	state     fileRepoState
}

func NewFileRepo(statePath string, maxEvents int) (*FileRepo, error) {
	cleanPath := strings.TrimSpace(statePath)
	if cleanPath == "" {
		cleanPath = filepath.Join("data", "events-store.json")
	}
	if maxEvents <= 0 {
		maxEvents = defaultFileRepoMaxEvents
	}

	repo := &FileRepo{
		statePath: cleanPath,
		maxEvents: maxEvents,
		state:     newEmptyFileRepoState(),
	}
	if err := repo.load(); err != nil {
		return nil, err
	}
	repo.pruneToMaxEventsLocked()
	if err := repo.persistLocked(); err != nil {
		return nil, err
	}
	return repo, nil
}

func newEmptyFileRepoState() fileRepoState {
	return fileRepoState{
		Events:               map[string]fileEventRecord{},
		EventSlots:           map[string][]models.EventSlot{},
		Participants:         map[string]models.Participant{},
		ParticipantTokenHash: map[string]string{},
		Availability:         map[string]map[string]fileAvailabilityVote{},
		HiddenEvents:         map[string]map[string]bool{},
		LockedSlots:          map[string][]LockedSlot{},
	}
}

func normalizeFileRepoState(in fileRepoState) fileRepoState {
	out := in
	if out.Events == nil {
		out.Events = map[string]fileEventRecord{}
	}
	if out.EventSlots == nil {
		out.EventSlots = map[string][]models.EventSlot{}
	}
	if out.Participants == nil {
		out.Participants = map[string]models.Participant{}
	}
	if out.ParticipantTokenHash == nil {
		out.ParticipantTokenHash = map[string]string{}
	}
	if out.Availability == nil {
		out.Availability = map[string]map[string]fileAvailabilityVote{}
	}
	if out.HiddenEvents == nil {
		out.HiddenEvents = map[string]map[string]bool{}
	}
	if out.LockedSlots == nil {
		out.LockedSlots = map[string][]LockedSlot{}
	}
	return out
}

func (r *FileRepo) load() error {
	r.mu.Lock()
	defer r.mu.Unlock()

	if err := os.MkdirAll(filepath.Dir(r.statePath), 0o755); err != nil {
		return fmt.Errorf("create state directory: %w", err)
	}

	raw, err := os.ReadFile(r.statePath)
	if err != nil {
		if os.IsNotExist(err) {
			return nil
		}
		return fmt.Errorf("read state file: %w", err)
	}
	if len(strings.TrimSpace(string(raw))) == 0 {
		return nil
	}

	var loaded fileRepoState
	if err := json.Unmarshal(raw, &loaded); err != nil {
		return fmt.Errorf("decode state file: %w", err)
	}
	r.state = normalizeFileRepoState(loaded)
	return nil
}

func (r *FileRepo) persistLocked() error {
	if err := os.MkdirAll(filepath.Dir(r.statePath), 0o755); err != nil {
		return fmt.Errorf("create state directory: %w", err)
	}
	payload, err := json.MarshalIndent(r.state, "", "  ")
	if err != nil {
		return fmt.Errorf("encode state file: %w", err)
	}
	tmpPath := r.statePath + ".tmp"
	if err := os.WriteFile(tmpPath, payload, 0o644); err != nil {
		return fmt.Errorf("write temp state file: %w", err)
	}
	if err := os.Rename(tmpPath, r.statePath); err != nil {
		return fmt.Errorf("rename state file: %w", err)
	}
	return nil
}

func (r *FileRepo) findSlugByEventIDLocked(eventID string) (string, bool) {
	for slug, rec := range r.state.Events {
		if rec.Event.ID == eventID {
			return slug, true
		}
	}
	return "", false
}

func (r *FileRepo) removeEventDataLocked(eventID string, slug string) {
	delete(r.state.Events, slug)
	delete(r.state.EventSlots, eventID)
	delete(r.state.LockedSlots, eventID)

	for participantID, p := range r.state.Participants {
		if p.EventID != eventID {
			continue
		}
		delete(r.state.Participants, participantID)
		delete(r.state.ParticipantTokenHash, participantID)
		delete(r.state.Availability, participantID)
		delete(r.state.HiddenEvents, participantID)
	}
}

func (r *FileRepo) pruneToMaxEventsLocked() {
	if r.maxEvents <= 0 || len(r.state.Events) <= r.maxEvents {
		return
	}

	type eventMeta struct {
		slug         string
		eventID      string
		lastAccessed time.Time
		createdAt    time.Time
	}

	metas := make([]eventMeta, 0, len(r.state.Events))
	for slug, rec := range r.state.Events {
		metas = append(metas, eventMeta{
			slug:         slug,
			eventID:      rec.Event.ID,
			lastAccessed: rec.Event.LastAccessedAt,
			createdAt:    rec.Event.CreatedAt,
		})
	}

	sort.Slice(metas, func(i, j int) bool {
		if metas[i].lastAccessed.Equal(metas[j].lastAccessed) {
			return metas[i].createdAt.Before(metas[j].createdAt)
		}
		return metas[i].lastAccessed.Before(metas[j].lastAccessed)
	})

	excess := len(metas) - r.maxEvents
	for i := 0; i < excess; i++ {
		r.removeEventDataLocked(metas[i].eventID, metas[i].slug)
	}
}

func cloneEventSlots(in []models.EventSlot) []models.EventSlot {
	out := make([]models.EventSlot, len(in))
	copy(out, in)
	return out
}

func cloneLockedSlots(in []LockedSlot) []LockedSlot {
	out := make([]LockedSlot, len(in))
	copy(out, in)
	return out
}

func sortEventSlots(slots []models.EventSlot) {
	sort.Slice(slots, func(i, j int) bool {
		if slots[i].DaySort != slots[j].DaySort {
			return slots[i].DaySort < slots[j].DaySort
		}
		if slots[i].TimeSort != slots[j].TimeSort {
			return slots[i].TimeSort < slots[j].TimeSort
		}
		return slots[i].SlotStartUTC < slots[j].SlotStartUTC
	})
}

func sortParticipantsByCreated(in []models.Participant) {
	sort.Slice(in, func(i, j int) bool {
		if in[i].CreatedAt.Equal(in[j].CreatedAt) {
			return in[i].ID < in[j].ID
		}
		return in[i].CreatedAt.Before(in[j].CreatedAt)
	})
}

func (r *FileRepo) CleanupExpired(ctx context.Context) error {
	now := time.Now().UTC()
	r.mu.Lock()
	defer r.mu.Unlock()

	for slug, rec := range r.state.Events {
		if rec.Event.ExpiresAt.Before(now) {
			r.removeEventDataLocked(rec.Event.ID, slug)
		}
	}
	return r.persistLocked()
}

func (r *FileRepo) DeleteExpiredBySlug(ctx context.Context, slug string) error {
	r.mu.Lock()
	defer r.mu.Unlock()

	rec, ok := r.state.Events[slug]
	if !ok {
		return nil
	}
	if rec.Event.ExpiresAt.After(time.Now().UTC()) {
		return nil
	}
	r.removeEventDataLocked(rec.Event.ID, slug)
	return r.persistLocked()
}

func (r *FileRepo) DeleteEvent(ctx context.Context, slug string, organizerTokenHash string) error {
	r.mu.Lock()
	defer r.mu.Unlock()

	rec, ok := r.state.Events[slug]
	if !ok {
		return ErrNotFound
	}
	if rec.OrganizerTokenHash != organizerTokenHash {
		return ErrUnauthorized
	}
	r.removeEventDataLocked(rec.Event.ID, slug)
	return r.persistLocked()
}

func (r *FileRepo) TouchEventAccess(ctx context.Context, eventID string) error {
	r.mu.Lock()
	defer r.mu.Unlock()

	slug, ok := r.findSlugByEventIDLocked(eventID)
	if !ok {
		return ErrNotFound
	}
	rec := r.state.Events[slug]
	now := time.Now().UTC()
	if rec.Event.LastAccessedAt.After(now.Add(-2 * time.Minute)) {
		return nil
	}
	rec.Event.LastAccessedAt = now
	r.state.Events[slug] = rec
	return r.persistLocked()
}

func (r *FileRepo) CreateEvent(ctx context.Context, in CreateEventInput) (models.Event, error) {
	r.mu.Lock()
	defer r.mu.Unlock()

	if _, exists := r.state.Events[in.Slug]; exists {
		return models.Event{}, ErrConflict
	}

	now := time.Now().UTC()
	event := models.Event{
		ID:                     uuid.NewString(),
		Slug:                   in.Slug,
		Title:                  in.Title,
		BackgroundImageDataURL: in.BackgroundImage,
		EventType:              in.EventType,
		EventTimezone:          in.EventTimezone,
		SlotDurationMins:       in.SlotDurationMins,
		AllowIfNeeded:          in.AllowIfNeeded,
		StartDate:              in.StartDate,
		EndDate:                in.EndDate,
		DailyStartTime:         in.DailyStartTime,
		DailyEndTime:           in.DailyEndTime,
		IsLocked:               false,
		LockedSlotStartUTC:     nil,
		LockedSlotEndUTC:       nil,
		CreatedAt:              now,
		ExpiresAt:              in.ExpiresAt.UTC(),
		LastAccessedAt:         now,
	}

	r.state.Events[in.Slug] = fileEventRecord{
		Event:              event,
		OrganizerTokenHash: in.OrganizerTokenHash,
	}

	slots := make([]models.EventSlot, 0, len(in.ProposedSlots))
	for _, proposed := range in.ProposedSlots {
		slots = append(slots, models.EventSlot{
			SlotStartUTC: proposed.SlotStartUTC.UTC().Format(time.RFC3339),
			SlotEndUTC:   proposed.SlotEndUTC.UTC().Format(time.RFC3339),
			DayKey:       proposed.DayKey,
			DayLabel:     proposed.DayLabel,
			DaySort:      proposed.DaySort,
			TimeKey:      proposed.TimeKey,
			TimeLabel:    proposed.TimeLabel,
			TimeSort:     proposed.TimeSort,
		})
	}
	sortEventSlots(slots)
	r.state.EventSlots[event.ID] = slots

	r.pruneToMaxEventsLocked()
	if err := r.persistLocked(); err != nil {
		return models.Event{}, err
	}
	return event, nil
}

func (r *FileRepo) EventSlugExists(ctx context.Context, slug string) (bool, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	_, exists := r.state.Events[slug]
	return exists, nil
}

func (r *FileRepo) GetEventBySlug(ctx context.Context, slug string) (models.Event, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	rec, ok := r.state.Events[slug]
	if !ok {
		return models.Event{}, ErrNotFound
	}
	return rec.Event, nil
}

func (r *FileRepo) VerifyOrganizerToken(ctx context.Context, slug string, tokenHash string) error {
	r.mu.RLock()
	defer r.mu.RUnlock()
	rec, ok := r.state.Events[slug]
	if !ok || rec.OrganizerTokenHash != tokenHash {
		return ErrUnauthorized
	}
	return nil
}

func (r *FileRepo) GetEventSlots(ctx context.Context, eventID string) ([]models.EventSlot, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	slots, ok := r.state.EventSlots[eventID]
	if !ok {
		return []models.EventSlot{}, nil
	}
	out := cloneEventSlots(slots)
	sortEventSlots(out)
	return out, nil
}

func (r *FileRepo) CreateParticipant(ctx context.Context, in CreateParticipantInput) (models.Participant, error) {
	r.mu.Lock()
	defer r.mu.Unlock()

	if _, ok := r.findSlugByEventIDLocked(in.EventID); !ok {
		return models.Participant{}, ErrNotFound
	}

	participant := models.Participant{
		ID:        uuid.NewString(),
		EventID:   in.EventID,
		Name:      in.Name,
		Timezone:  in.Timezone,
		CreatedAt: time.Now().UTC(),
	}
	r.state.Participants[participant.ID] = participant
	r.state.ParticipantTokenHash[participant.ID] = in.EditTokenHash
	if _, exists := r.state.Availability[participant.ID]; !exists {
		r.state.Availability[participant.ID] = map[string]fileAvailabilityVote{}
	}
	if err := r.persistLocked(); err != nil {
		return models.Participant{}, err
	}
	return participant, nil
}

func (r *FileRepo) ParticipantBelongsToEvent(ctx context.Context, participantID string, eventID string) (bool, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	p, ok := r.state.Participants[participantID]
	if !ok {
		return false, nil
	}
	return p.EventID == eventID, nil
}

func (r *FileRepo) VerifyParticipantToken(ctx context.Context, participantID string, tokenHash string) error {
	r.mu.RLock()
	defer r.mu.RUnlock()
	hash, ok := r.state.ParticipantTokenHash[participantID]
	if !ok || hash != tokenHash {
		return ErrUnauthorized
	}
	return nil
}

func (r *FileRepo) UpdateParticipantName(ctx context.Context, participantID string, name string) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	participant, ok := r.state.Participants[participantID]
	if !ok {
		return ErrNotFound
	}
	participant.Name = name
	r.state.Participants[participantID] = participant
	return r.persistLocked()
}

func (r *FileRepo) UpdateParticipantTimezone(ctx context.Context, participantID string, timezone string) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	participant, ok := r.state.Participants[participantID]
	if !ok {
		return ErrNotFound
	}
	participant.Timezone = timezone
	r.state.Participants[participantID] = participant
	return r.persistLocked()
}

func (r *FileRepo) ReplaceAvailability(ctx context.Context, participantID string, votes []AvailabilityVote) error {
	r.mu.Lock()
	defer r.mu.Unlock()

	if _, ok := r.state.Participants[participantID]; !ok {
		return ErrNotFound
	}

	next := make(map[string]fileAvailabilityVote, len(votes))
	for _, vote := range votes {
		slotStartUTC := vote.SlotStartUTC.UTC().Format(time.RFC3339)
		next[slotStartUTC] = fileAvailabilityVote{
			SlotEndUTC: vote.SlotEndUTC.UTC().Format(time.RFC3339),
			VoteType:   vote.VoteType,
		}
	}
	r.state.Availability[participantID] = next
	return r.persistLocked()
}

func (r *FileRepo) GetHeatmap(ctx context.Context, eventID string) ([]models.HeatmapSlot, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()

	type agg struct {
		slotEndUTC     string
		count          int
		availableCount int
		ifNeededCount  int
	}
	bySlot := map[string]*agg{}

	for participantID, participant := range r.state.Participants {
		if participant.EventID != eventID {
			continue
		}
		if hiddenMap, ok := r.state.HiddenEvents[participantID]; ok && hiddenMap[eventID] {
			continue
		}
		for slotStartUTC, vote := range r.state.Availability[participantID] {
			entry, exists := bySlot[slotStartUTC]
			if !exists {
				entry = &agg{slotEndUTC: vote.SlotEndUTC}
				bySlot[slotStartUTC] = entry
			}
			entry.count++
			switch vote.VoteType {
			case "if_needed":
				entry.ifNeededCount++
			default:
				entry.availableCount++
			}
		}
	}

	slotStarts := make([]string, 0, len(bySlot))
	for slotStartUTC := range bySlot {
		slotStarts = append(slotStarts, slotStartUTC)
	}
	sort.Strings(slotStarts)

	out := make([]models.HeatmapSlot, 0, len(slotStarts))
	for _, slotStartUTC := range slotStarts {
		entry := bySlot[slotStartUTC]
		out = append(out, models.HeatmapSlot{
			SlotStartUTC:   slotStartUTC,
			SlotEndUTC:     entry.slotEndUTC,
			Count:          entry.count,
			AvailableCount: entry.availableCount,
			IfNeededCount:  entry.ifNeededCount,
		})
	}
	return out, nil
}

func (r *FileRepo) GetSlotVoters(ctx context.Context, eventID string) ([]SlotVoter, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()

	participants := make([]models.Participant, 0)
	for participantID, participant := range r.state.Participants {
		if participant.EventID != eventID {
			continue
		}
		if hiddenMap, ok := r.state.HiddenEvents[participantID]; ok && hiddenMap[eventID] {
			continue
		}
		participants = append(participants, participant)
	}
	sortParticipantsByCreated(participants)

	out := make([]SlotVoter, 0)
	for _, participant := range participants {
		availability := r.state.Availability[participant.ID]
		slotStarts := make([]string, 0, len(availability))
		for slotStartUTC := range availability {
			slotStarts = append(slotStarts, slotStartUTC)
		}
		sort.Strings(slotStarts)
		for _, slotStartUTC := range slotStarts {
			out = append(out, SlotVoter{
				SlotStartUTC:    slotStartUTC,
				ParticipantID:   participant.ID,
				ParticipantName: participant.Name,
			})
		}
	}
	return out, nil
}

func (r *FileRepo) GetParticipants(ctx context.Context, eventID string) ([]models.Participant, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()

	out := make([]models.Participant, 0)
	for participantID, participant := range r.state.Participants {
		if participant.EventID != eventID {
			continue
		}
		if hiddenMap, ok := r.state.HiddenEvents[participantID]; ok && hiddenMap[eventID] {
			continue
		}
		out = append(out, participant)
	}
	sortParticipantsByCreated(out)
	return out, nil
}

func (r *FileRepo) GetParticipantAvailability(ctx context.Context, participantID string) ([]string, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	votes, ok := r.state.Availability[participantID]
	if !ok {
		return []string{}, nil
	}
	out := make([]string, 0)
	for slotStartUTC, vote := range votes {
		if vote.VoteType == "available" {
			out = append(out, slotStartUTC)
		}
	}
	sort.Strings(out)
	return out, nil
}

func (r *FileRepo) GetParticipantIfNeededAvailability(ctx context.Context, participantID string) ([]string, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	votes, ok := r.state.Availability[participantID]
	if !ok {
		return []string{}, nil
	}
	out := make([]string, 0)
	for slotStartUTC, vote := range votes {
		if vote.VoteType == "if_needed" {
			out = append(out, slotStartUTC)
		}
	}
	sort.Strings(out)
	return out, nil
}

func (r *FileRepo) HideParticipantEvent(ctx context.Context, participantID string, eventID string) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	if _, ok := r.state.Participants[participantID]; !ok {
		return ErrNotFound
	}
	hidden, ok := r.state.HiddenEvents[participantID]
	if !ok {
		hidden = map[string]bool{}
		r.state.HiddenEvents[participantID] = hidden
	}
	hidden[eventID] = true
	return r.persistLocked()
}

func (r *FileRepo) IsParticipantEventHidden(ctx context.Context, participantID string, eventID string) (bool, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	hidden, ok := r.state.HiddenEvents[participantID]
	if !ok {
		return false, nil
	}
	return hidden[eventID], nil
}

func (r *FileRepo) GetLockedSlots(ctx context.Context, eventID string) ([]LockedSlot, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	locked := cloneLockedSlots(r.state.LockedSlots[eventID])
	sort.Slice(locked, func(i, j int) bool {
		return locked[i].SlotStartUTC < locked[j].SlotStartUTC
	})
	return locked, nil
}

func (r *FileRepo) LockEvent(ctx context.Context, slug string, organizerTokenHash string, slots []LockedSlot) (models.Event, error) {
	r.mu.Lock()
	defer r.mu.Unlock()

	rec, ok := r.state.Events[slug]
	if !ok || rec.OrganizerTokenHash != organizerTokenHash {
		return models.Event{}, ErrUnauthorized
	}
	if rec.Event.IsLocked {
		return models.Event{}, ErrAlreadyLocked
	}

	rec.Event.IsLocked = true
	lockedStarts := make([]string, 0, len(slots))
	if len(slots) > 0 {
		start := slots[0].SlotStartUTC
		end := slots[0].SlotEndUTC
		rec.Event.LockedSlotStartUTC = &start
		rec.Event.LockedSlotEndUTC = &end
		for _, slot := range slots {
			lockedStarts = append(lockedStarts, slot.SlotStartUTC)
		}
	} else {
		rec.Event.LockedSlotStartUTC = nil
		rec.Event.LockedSlotEndUTC = nil
	}
	rec.Event.LockedSlotStartUTCList = lockedStarts
	r.state.Events[slug] = rec
	r.state.LockedSlots[rec.Event.ID] = cloneLockedSlots(slots)

	if err := r.persistLocked(); err != nil {
		return models.Event{}, err
	}
	return rec.Event, nil
}

var _ EventRepository = (*FileRepo)(nil)
