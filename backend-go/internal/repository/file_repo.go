package repository

import (
	"bufio"
	"bytes"
	"compress/gzip"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"slices"
	"sort"
	"strings"
	"sync"
	"time"

	"commontime-go/internal/models"

	"github.com/google/uuid"
)

const (
	defaultFileRepoMaxEvents              = 1000
	defaultFileRepoWALMax                 = 8 * 1024 * 1024
	defaultSnapshotEveryMutationsInFileDB = 120
)

var defaultSnapshotEveryDurationInFileDB = 15 * time.Second

type FileRepoOptions struct {
	WALPath     string
	WALMaxBytes int64
}

type fileAvailabilityVote struct {
	SlotEndUTC string `json:"slot_end_utc"`
	VoteType   string `json:"vote_type"`
}

type fileEventRecord struct {
	Event              models.Event `json:"event"`
	OrganizerTokenHash string       `json:"organizer_token_hash"`
	AccessPasscodeHash string       `json:"access_passcode_hash"`
}

type fileRepoState struct {
	Events               map[string]fileEventRecord                 `json:"events"`
	EventSlots           map[string][]models.EventSlot              `json:"event_slots"`
	Participants         map[string]models.Participant              `json:"participants"`
	ParticipantTokenHash map[string]string                          `json:"participant_token_hash"`
	Availability         map[string]map[string]fileAvailabilityVote `json:"availability"`
	HiddenEvents         map[string]map[string]bool                 `json:"hidden_events"`
	LockedSlots          map[string][]LockedSlot                    `json:"locked_slots"`
	CalendarConnections  map[string]CalendarConnection              `json:"calendar_connections"`
	CalendarCalendars    map[string][]CalendarConnectionCalendar    `json:"calendar_calendars"`
}

type FileRepo struct {
	mu                     sync.RWMutex
	statePath              string
	walPath                string
	walMax                 int64
	revision               uint64
	maxEvents              int
	snapshotEveryMutations int
	snapshotEveryDuration  time.Duration
	mutationsSinceSnapshot int
	lastSnapshotAt         time.Time
	state                  fileRepoState
	eventSlugByID          map[string]string
	participantIDsByEvent  map[string]map[string]struct{}
	hiddenByEvent          map[string]map[string]struct{}
}

func NewFileRepo(statePath string, maxEvents int, opts FileRepoOptions) (*FileRepo, error) {
	cleanPath := strings.TrimSpace(statePath)
	if cleanPath == "" {
		cleanPath = filepath.Join("data", "events-store.json")
	}
	cleanWALPath := strings.TrimSpace(opts.WALPath)
	if cleanWALPath == "" {
		cleanWALPath = cleanPath + ".wal"
	}
	if maxEvents <= 0 {
		maxEvents = defaultFileRepoMaxEvents
	}
	walMax := opts.WALMaxBytes
	if walMax <= 0 {
		walMax = defaultFileRepoWALMax
	}

	repo := &FileRepo{
		statePath:              cleanPath,
		walPath:                cleanWALPath,
		walMax:                 walMax,
		maxEvents:              maxEvents,
		snapshotEveryMutations: defaultSnapshotEveryMutationsInFileDB,
		snapshotEveryDuration:  defaultSnapshotEveryDurationInFileDB,
		lastSnapshotAt:         time.Now().UTC(),
		state:                  newEmptyFileRepoState(),
		eventSlugByID:          map[string]string{},
		participantIDsByEvent:  map[string]map[string]struct{}{},
		hiddenByEvent:          map[string]map[string]struct{}{},
	}

	if err := repo.load(); err != nil {
		return nil, err
	}
	repo.pruneToMaxEventsLocked()
	if err := repo.persistSnapshotLocked(); err != nil {
		return nil, err
	}
	if err := repo.truncateWALLocked(); err != nil {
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
		CalendarConnections:  map[string]CalendarConnection{},
		CalendarCalendars:    map[string][]CalendarConnectionCalendar{},
	}
}

func (r *FileRepo) load() error {
	r.mu.Lock()
	defer r.mu.Unlock()

	if err := os.MkdirAll(filepath.Dir(r.statePath), 0o700); err != nil {
		return fmt.Errorf("create state directory: %w", err)
	}

	raw, err := os.ReadFile(r.statePath)
	if err != nil {
		if os.IsNotExist(err) {
			r.rebuildIndexesLocked()
			return nil
		}
		return fmt.Errorf("read state file: %w", err)
	}
	if len(strings.TrimSpace(string(raw))) == 0 {
		if err := r.replayWALLocked(); err != nil {
			return err
		}
		r.rebuildIndexesLocked()
		return nil
	}

	var loaded fileRepoState
	if err := json.Unmarshal(raw, &loaded); err != nil {
		return fmt.Errorf("decode state file: %w", err)
	}
	r.state = normalizeFileRepoState(loaded)
	if err := r.replayWALLocked(); err != nil {
		return err
	}
	r.rebuildIndexesLocked()
	return nil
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
	if out.CalendarConnections == nil {
		out.CalendarConnections = map[string]CalendarConnection{}
	}
	if out.CalendarCalendars == nil {
		out.CalendarCalendars = map[string][]CalendarConnectionCalendar{}
	}
	for slug, rec := range out.Events {
		rec.AccessPasscodeHash = strings.TrimSpace(rec.AccessPasscodeHash)
		rec.Event.AccessPasscodeHash = rec.AccessPasscodeHash
		rec.Event.AccessPasscodeRequired = rec.AccessPasscodeHash != ""
		out.Events[slug] = rec
	}
	return out
}

func (r *FileRepo) persistSnapshotLocked() error {
	if err := os.MkdirAll(filepath.Dir(r.statePath), 0o700); err != nil {
		return fmt.Errorf("create state directory: %w", err)
	}
	payload, err := json.MarshalIndent(r.state, "", "  ")
	if err != nil {
		return fmt.Errorf("encode state file: %w", err)
	}
	tmpPath := r.statePath + ".tmp"
	if err := os.WriteFile(tmpPath, payload, 0o600); err != nil {
		return fmt.Errorf("write temp state file: %w", err)
	}
	if err := os.Rename(tmpPath, r.statePath); err != nil {
		return fmt.Errorf("rename state file: %w", err)
	}
	r.mutationsSinceSnapshot = 0
	r.lastSnapshotAt = time.Now().UTC()
	return nil
}

type fileRepoWALEntry struct {
	Revision      uint64            `json:"revision"`
	PersistedAt   string            `json:"persisted_at"`
	Delta         *fileRepoWALDelta `json:"delta,omitempty"`
	StateGzipBase string            `json:"state_gzip_base64,omitempty"` // legacy snapshot WAL support
}

type fileRepoWALDelta struct {
	Type                 string                          `json:"type"`
	EventID              string                          `json:"event_id,omitempty"`
	ParticipantID        string                          `json:"participant_id,omitempty"`
	Participant          *models.Participant             `json:"participant,omitempty"`
	ParticipantTokenHash string                          `json:"participant_token_hash,omitempty"`
	Timezone             string                          `json:"timezone,omitempty"`
	Name                 string                          `json:"name,omitempty"`
	LastAccessedAt       string                          `json:"last_accessed_at,omitempty"`
	Votes                map[string]fileAvailabilityVote `json:"votes,omitempty"`
	HiddenEventID        string                          `json:"hidden_event_id,omitempty"`
}

const (
	walDeltaTouchEventAccess       = "touch_event_access"
	walDeltaUpdateParticipantTZ    = "update_participant_timezone"
	walDeltaUpdateParticipantName  = "update_participant_name"
	walDeltaReplaceAvailability    = "replace_availability"
	walDeltaCreateParticipant      = "create_participant"
	walDeltaHideParticipantByEvent = "hide_participant_event"
)

func (r *FileRepo) appendWALRecordLocked(delta *fileRepoWALDelta) error {
	if strings.TrimSpace(r.walPath) == "" || r.walMax <= 0 {
		return nil
	}
	if err := os.MkdirAll(filepath.Dir(r.walPath), 0o700); err != nil {
		return fmt.Errorf("create WAL directory: %w", err)
	}
	r.revision++
	entry := fileRepoWALEntry{
		Revision:    r.revision,
		PersistedAt: time.Now().UTC().Format(time.RFC3339Nano),
		Delta:       delta,
	}
	line, err := json.Marshal(entry)
	if err != nil {
		return fmt.Errorf("encode WAL entry: %w", err)
	}
	line = append(line, '\n')

	f, err := os.OpenFile(r.walPath, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o600)
	if err != nil {
		return fmt.Errorf("open WAL file: %w", err)
	}
	if _, err := f.Write(line); err != nil {
		_ = f.Close()
		return fmt.Errorf("append WAL entry: %w", err)
	}
	if err := f.Close(); err != nil {
		return fmt.Errorf("close WAL file: %w", err)
	}

	return nil
}

func (r *FileRepo) walNeedsCompactionLocked() bool {
	info, err := os.Stat(r.walPath)
	if err != nil {
		return false
	}
	return info.Size() >= r.walMax
}

func (r *FileRepo) shouldSnapshotLocked(force bool) bool {
	if force {
		return true
	}
	if strings.TrimSpace(r.walPath) == "" || r.walMax <= 0 {
		return true
	}
	if r.walNeedsCompactionLocked() {
		return true
	}
	if r.mutationsSinceSnapshot >= r.snapshotEveryMutations {
		return true
	}
	return time.Since(r.lastSnapshotAt) >= r.snapshotEveryDuration
}

func (r *FileRepo) truncateWALLocked() error {
	if strings.TrimSpace(r.walPath) == "" || r.walMax <= 0 {
		return nil
	}
	if err := os.MkdirAll(filepath.Dir(r.walPath), 0o700); err != nil {
		return fmt.Errorf("create WAL directory: %w", err)
	}
	return os.WriteFile(r.walPath, []byte{}, 0o600)
}

func (r *FileRepo) persistMutationLocked(delta *fileRepoWALDelta, forceSnapshot bool) error {
	if delta != nil {
		if err := r.appendWALRecordLocked(delta); err != nil {
			return err
		}
		r.mutationsSinceSnapshot++
	}
	if !r.shouldSnapshotLocked(forceSnapshot) {
		return nil
	}
	if err := r.persistSnapshotLocked(); err != nil {
		return err
	}
	return r.truncateWALLocked()
}

func (r *FileRepo) replayWALLocked() error {
	if strings.TrimSpace(r.walPath) == "" || r.walMax <= 0 {
		return nil
	}
	raw, err := os.ReadFile(r.walPath)
	if err != nil {
		if os.IsNotExist(err) {
			return nil
		}
		return fmt.Errorf("read WAL file: %w", err)
	}
	if len(strings.TrimSpace(string(raw))) == 0 {
		return nil
	}
	scanner := bufio.NewScanner(bytes.NewReader(raw))
	maxCapacity := 16 * 1024 * 1024
	scanner.Buffer(make([]byte, 0, 64*1024), maxCapacity)
	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if line == "" {
			continue
		}
		var entry fileRepoWALEntry
		if err := json.Unmarshal([]byte(line), &entry); err != nil {
			continue
		}
		if entry.Revision > r.revision {
			r.revision = entry.Revision
		}
		if entry.Delta != nil {
			r.applyWALDeltaLocked(*entry.Delta)
			continue
		}
		// Backward compatibility with old WAL format that stored compressed full-state snapshots.
		if strings.TrimSpace(entry.StateGzipBase) != "" {
			decodedState, err := decodeLegacyStateFromWALEntry(entry.StateGzipBase)
			if err != nil {
				continue
			}
			r.state = normalizeFileRepoState(decodedState)
		}
	}
	if err := scanner.Err(); err != nil {
		return fmt.Errorf("scan WAL file: %w", err)
	}
	return nil
}

func decodeLegacyStateFromWALEntry(payloadBase64 string) (fileRepoState, error) {
	compressed, err := base64.StdEncoding.DecodeString(payloadBase64)
	if err != nil {
		return fileRepoState{}, err
	}
	gzr, err := gzip.NewReader(bytes.NewReader(compressed))
	if err != nil {
		return fileRepoState{}, err
	}
	defer gzr.Close()
	decoded, err := io.ReadAll(gzr)
	if err != nil {
		return fileRepoState{}, err
	}
	var state fileRepoState
	if err := json.Unmarshal(decoded, &state); err != nil {
		return fileRepoState{}, err
	}
	return state, nil
}

func (r *FileRepo) applyWALDeltaLocked(delta fileRepoWALDelta) {
	switch delta.Type {
	case walDeltaTouchEventAccess:
		slug, ok := r.findSlugByEventIDLocked(delta.EventID)
		if !ok {
			return
		}
		rec := r.state.Events[slug]
		parsed, err := time.Parse(time.RFC3339Nano, delta.LastAccessedAt)
		if err != nil {
			return
		}
		if parsed.After(rec.Event.LastAccessedAt) {
			rec.Event.LastAccessedAt = parsed.UTC()
			r.state.Events[slug] = rec
		}
	case walDeltaUpdateParticipantTZ:
		p, ok := r.state.Participants[delta.ParticipantID]
		if !ok {
			return
		}
		p.Timezone = delta.Timezone
		r.state.Participants[delta.ParticipantID] = p
	case walDeltaUpdateParticipantName:
		p, ok := r.state.Participants[delta.ParticipantID]
		if !ok {
			return
		}
		p.Name = delta.Name
		r.state.Participants[delta.ParticipantID] = p
	case walDeltaReplaceAvailability:
		if _, ok := r.state.Participants[delta.ParticipantID]; !ok {
			return
		}
		next := make(map[string]fileAvailabilityVote, len(delta.Votes))
		for k, v := range delta.Votes {
			next[k] = v
		}
		r.state.Availability[delta.ParticipantID] = next
	case walDeltaCreateParticipant:
		if delta.Participant == nil {
			return
		}
		r.state.Participants[delta.ParticipantID] = *delta.Participant
		r.state.ParticipantTokenHash[delta.ParticipantID] = delta.ParticipantTokenHash
		if _, ok := r.state.Availability[delta.ParticipantID]; !ok {
			r.state.Availability[delta.ParticipantID] = map[string]fileAvailabilityVote{}
		}
	case walDeltaHideParticipantByEvent:
		if _, ok := r.state.HiddenEvents[delta.ParticipantID]; !ok {
			r.state.HiddenEvents[delta.ParticipantID] = map[string]bool{}
		}
		r.state.HiddenEvents[delta.ParticipantID][delta.HiddenEventID] = true
	}
}

func (r *FileRepo) StatePath() string {
	return r.statePath
}

func (r *FileRepo) WALPath() string {
	return r.walPath
}

func fileConnectionKey(eventID string, provider string) string {
	return eventID + "|" + strings.ToLower(strings.TrimSpace(provider))
}

func (r *FileRepo) findSlugByEventIDLocked(eventID string) (string, bool) {
	if slug := strings.TrimSpace(r.eventSlugByID[eventID]); slug != "" {
		if _, ok := r.state.Events[slug]; ok {
			return slug, true
		}
	}
	for slug, rec := range r.state.Events {
		if rec.Event.ID == eventID {
			r.eventSlugByID[eventID] = slug
			return slug, true
		}
	}
	return "", false
}

func (r *FileRepo) findSlugByEventIDReadLocked(eventID string) (string, bool) {
	if slug := strings.TrimSpace(r.eventSlugByID[eventID]); slug != "" {
		if _, ok := r.state.Events[slug]; ok {
			return slug, true
		}
	}
	for slug, rec := range r.state.Events {
		if rec.Event.ID == eventID {
			return slug, true
		}
	}
	return "", false
}

func (r *FileRepo) rebuildIndexesLocked() {
	r.eventSlugByID = make(map[string]string, len(r.state.Events))
	r.participantIDsByEvent = make(map[string]map[string]struct{}, len(r.state.Events))
	r.hiddenByEvent = make(map[string]map[string]struct{}, len(r.state.Events))
	for slug, rec := range r.state.Events {
		r.eventSlugByID[rec.Event.ID] = slug
	}
	for participantID, participant := range r.state.Participants {
		if _, ok := r.participantIDsByEvent[participant.EventID]; !ok {
			r.participantIDsByEvent[participant.EventID] = map[string]struct{}{}
		}
		r.participantIDsByEvent[participant.EventID][participantID] = struct{}{}
		for hiddenEventID, hidden := range r.state.HiddenEvents[participantID] {
			if !hidden {
				continue
			}
			if _, ok := r.hiddenByEvent[hiddenEventID]; !ok {
				r.hiddenByEvent[hiddenEventID] = map[string]struct{}{}
			}
			r.hiddenByEvent[hiddenEventID][participantID] = struct{}{}
		}
	}
}

func (r *FileRepo) ensureParticipantEventIndexLocked(eventID string) map[string]struct{} {
	ids, ok := r.participantIDsByEvent[eventID]
	if !ok {
		ids = map[string]struct{}{}
		r.participantIDsByEvent[eventID] = ids
	}
	return ids
}

func (r *FileRepo) ensureHiddenEventIndexLocked(eventID string) map[string]struct{} {
	hidden, ok := r.hiddenByEvent[eventID]
	if !ok {
		hidden = map[string]struct{}{}
		r.hiddenByEvent[eventID] = hidden
	}
	return hidden
}

func (r *FileRepo) removeEventDataLocked(eventID string, slug string) {
	delete(r.state.EventSlots, eventID)
	delete(r.state.LockedSlots, eventID)
	delete(r.eventSlugByID, eventID)
	delete(r.participantIDsByEvent, eventID)
	delete(r.hiddenByEvent, eventID)

	for participantID, p := range r.state.Participants {
		if p.EventID != eventID {
			continue
		}
		delete(r.state.Participants, participantID)
		delete(r.state.ParticipantTokenHash, participantID)
		delete(r.state.Availability, participantID)
		delete(r.state.HiddenEvents, participantID)
	}

	for connKey, conn := range r.state.CalendarConnections {
		if conn.EventID != eventID {
			continue
		}
		delete(r.state.CalendarConnections, connKey)
		delete(r.state.CalendarCalendars, conn.ID)
	}

	delete(r.state.Events, slug)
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
	meta := make([]eventMeta, 0, len(r.state.Events))
	for slug, rec := range r.state.Events {
		meta = append(meta, eventMeta{
			slug:         slug,
			eventID:      rec.Event.ID,
			lastAccessed: rec.Event.LastAccessedAt,
			createdAt:    rec.Event.CreatedAt,
		})
	}
	sort.Slice(meta, func(i, j int) bool {
		if !meta[i].lastAccessed.Equal(meta[j].lastAccessed) {
			return meta[i].lastAccessed.After(meta[j].lastAccessed)
		}
		return meta[i].createdAt.After(meta[j].createdAt)
	})

	for i := r.maxEvents; i < len(meta); i++ {
		r.removeEventDataLocked(meta[i].eventID, meta[i].slug)
	}
}

func (r *FileRepo) CleanupExpired(_ context.Context) error {
	now := time.Now().UTC()
	r.mu.Lock()
	defer r.mu.Unlock()

	changed := false
	for slug, rec := range r.state.Events {
		if rec.Event.ExpiresAt.Before(now) {
			r.removeEventDataLocked(rec.Event.ID, slug)
			changed = true
		}
	}
	if !changed {
		return nil
	}
	return r.persistMutationLocked(nil, true)
}

func (r *FileRepo) DeleteExpiredBySlug(_ context.Context, slug string) error {
	r.mu.Lock()
	defer r.mu.Unlock()

	rec, ok := r.state.Events[slug]
	if !ok {
		return nil
	}
	if !rec.Event.ExpiresAt.Before(time.Now().UTC()) {
		return nil
	}
	r.removeEventDataLocked(rec.Event.ID, slug)
	return r.persistMutationLocked(nil, true)
}

func (r *FileRepo) DeleteEvent(_ context.Context, slug string, organizerTokenHash string) error {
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
	return r.persistMutationLocked(nil, true)
}

func (r *FileRepo) UpdateEventTitle(_ context.Context, slug string, organizerTokenHash string, title string) (models.Event, error) {
	r.mu.Lock()
	defer r.mu.Unlock()

	rec, ok := r.state.Events[slug]
	if !ok {
		return models.Event{}, ErrNotFound
	}
	if rec.OrganizerTokenHash != organizerTokenHash {
		return models.Event{}, ErrUnauthorized
	}
	rec.Event.Title = strings.TrimSpace(title)
	r.state.Events[slug] = rec
	if err := r.persistMutationLocked(nil, true); err != nil {
		return models.Event{}, err
	}
	rec.Event.AccessPasscodeHash = strings.TrimSpace(rec.AccessPasscodeHash)
	rec.Event.AccessPasscodeRequired = rec.Event.AccessPasscodeHash != ""
	return rec.Event, nil
}

func (r *FileRepo) TouchEventAccess(_ context.Context, eventID string) error {
	now := time.Now().UTC()
	cutoff := now.Add(-2 * time.Minute)

	r.mu.RLock()
	slug, ok := r.findSlugByEventIDReadLocked(eventID)
	if !ok {
		r.mu.RUnlock()
		return ErrNotFound
	}
	rec := r.state.Events[slug]
	if rec.Event.LastAccessedAt.After(cutoff) {
		r.mu.RUnlock()
		return nil
	}
	r.mu.RUnlock()

	r.mu.Lock()
	defer r.mu.Unlock()

	slug, ok = r.findSlugByEventIDLocked(eventID)
	if !ok {
		return ErrNotFound
	}
	rec = r.state.Events[slug]
	now = time.Now().UTC()
	if rec.Event.LastAccessedAt.After(now.Add(-2 * time.Minute)) {
		return nil
	}
	rec.Event.LastAccessedAt = now
	r.state.Events[slug] = rec
	return r.persistMutationLocked(&fileRepoWALDelta{
		Type:           walDeltaTouchEventAccess,
		EventID:        eventID,
		LastAccessedAt: now.Format(time.RFC3339Nano),
	}, false)
}

func (r *FileRepo) CreateEvent(_ context.Context, in CreateEventInput) (models.Event, error) {
	r.mu.Lock()
	defer r.mu.Unlock()

	if _, exists := r.state.Events[in.Slug]; exists {
		return models.Event{}, ErrConflict
	}

	now := time.Now().UTC()
	ev := models.Event{
		ID:                     uuid.NewString(),
		Slug:                   in.Slug,
		Title:                  in.Title,
		BackgroundImageDataURL: in.BackgroundImage,
		EventType:              in.EventType,
		EventTimezone:          in.EventTimezone,
		SlotDurationMins:       in.SlotDurationMins,
		AllowIfNeeded:          in.AllowIfNeeded,
		AnonymousMode:          in.AnonymousMode,
		RequireContact:         in.RequireContact,
		ContactLabel:           strings.TrimSpace(in.ContactLabel),
		RequireComment:         in.RequireComment,
		CommentLabel:           strings.TrimSpace(in.CommentLabel),
		AnyTime:                in.AnyTime,
		OneTimeDates:           in.OneTimeDates,
		RecurringWeekdays:      in.RecurringWeekdays,
		AccessPasscodeRequired: strings.TrimSpace(in.AccessPasscodeHash) != "",
		StartDate:              in.StartDate,
		EndDate:                in.EndDate,
		DailyStartTime:         in.DailyStartTime,
		DailyEndTime:           in.DailyEndTime,
		IsLocked:               false,
		CreatedAt:              now,
		ExpiresAt:              in.ExpiresAt.UTC(),
		LastAccessedAt:         now,
	}

	rec := fileEventRecord{
		Event:              ev,
		OrganizerTokenHash: in.OrganizerTokenHash,
		AccessPasscodeHash: strings.TrimSpace(in.AccessPasscodeHash),
	}
	rec.Event.AccessPasscodeHash = rec.AccessPasscodeHash
	r.state.Events[in.Slug] = rec
	r.eventSlugByID[ev.ID] = in.Slug

	eventSlots := make([]models.EventSlot, 0, len(in.ProposedSlots))
	for _, slot := range in.ProposedSlots {
		eventSlots = append(eventSlots, models.EventSlot{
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
	sort.Slice(eventSlots, func(i, j int) bool {
		if eventSlots[i].DaySort != eventSlots[j].DaySort {
			return eventSlots[i].DaySort < eventSlots[j].DaySort
		}
		if eventSlots[i].TimeSort != eventSlots[j].TimeSort {
			return eventSlots[i].TimeSort < eventSlots[j].TimeSort
		}
		return eventSlots[i].SlotStartUTC < eventSlots[j].SlotStartUTC
	})
	r.state.EventSlots[ev.ID] = eventSlots

	r.pruneToMaxEventsLocked()
	if err := r.persistMutationLocked(nil, true); err != nil {
		return models.Event{}, err
	}
	return ev, nil
}

func (r *FileRepo) EventSlugExists(_ context.Context, slug string) (bool, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	_, ok := r.state.Events[slug]
	return ok, nil
}

func (r *FileRepo) GetEventBySlug(_ context.Context, slug string) (models.Event, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	rec, ok := r.state.Events[slug]
	if !ok {
		return models.Event{}, ErrNotFound
	}
	ev := rec.Event
	ev.AccessPasscodeHash = strings.TrimSpace(rec.AccessPasscodeHash)
	ev.AccessPasscodeRequired = ev.AccessPasscodeHash != ""
	return ev, nil
}

func (r *FileRepo) VerifyOrganizerToken(_ context.Context, slug string, tokenHash string) error {
	r.mu.RLock()
	defer r.mu.RUnlock()
	rec, ok := r.state.Events[slug]
	if !ok || rec.OrganizerTokenHash != tokenHash {
		return ErrUnauthorized
	}
	return nil
}

func (r *FileRepo) GetEventSlots(_ context.Context, eventID string) ([]models.EventSlot, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	slots, ok := r.state.EventSlots[eventID]
	if !ok {
		return nil, ErrNotFound
	}
	out := make([]models.EventSlot, len(slots))
	copy(out, slots)
	return out, nil
}

func (r *FileRepo) CreateParticipant(_ context.Context, in CreateParticipantInput) (models.Participant, error) {
	r.mu.Lock()
	defer r.mu.Unlock()

	if _, ok := r.findSlugByEventIDLocked(in.EventID); !ok {
		return models.Participant{}, ErrNotFound
	}
	p := models.Participant{
		ID:                uuid.NewString(),
		EventID:           in.EventID,
		Name:              in.Name,
		Timezone:          in.Timezone,
		ContactValue:      in.ContactValue,
		OrganizerNote:     in.OrganizerNote,
		NotificationEmail: in.NotificationEmail,
		NotifyOnFinalize:  in.NotifyOnFinalize,
		CreatedAt:         time.Now().UTC(),
	}
	r.state.Participants[p.ID] = p
	r.state.ParticipantTokenHash[p.ID] = in.EditTokenHash
	r.ensureParticipantEventIndexLocked(in.EventID)[p.ID] = struct{}{}
	if _, ok := r.state.Availability[p.ID]; !ok {
		r.state.Availability[p.ID] = map[string]fileAvailabilityVote{}
	}
	if err := r.persistMutationLocked(&fileRepoWALDelta{
		Type:                 walDeltaCreateParticipant,
		ParticipantID:        p.ID,
		Participant:          &p,
		ParticipantTokenHash: in.EditTokenHash,
	}, false); err != nil {
		return models.Participant{}, err
	}
	return p, nil
}

func (r *FileRepo) CountParticipantsByEvent(_ context.Context, eventID string) (int, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	return len(r.participantIDsByEvent[eventID]), nil
}

func (r *FileRepo) ParticipantBelongsToEvent(_ context.Context, participantID string, eventID string) (bool, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	p, ok := r.state.Participants[participantID]
	return ok && p.EventID == eventID, nil
}

func (r *FileRepo) VerifyParticipantToken(_ context.Context, participantID string, tokenHash string) error {
	r.mu.RLock()
	defer r.mu.RUnlock()
	if r.state.ParticipantTokenHash[participantID] != tokenHash {
		return ErrUnauthorized
	}
	return nil
}

func (r *FileRepo) UpdateParticipantName(_ context.Context, participantID string, name string) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	p, ok := r.state.Participants[participantID]
	if !ok {
		return ErrNotFound
	}
	p.Name = name
	r.state.Participants[participantID] = p
	return r.persistMutationLocked(&fileRepoWALDelta{
		Type:          walDeltaUpdateParticipantName,
		ParticipantID: participantID,
		Name:          name,
	}, false)
}

func (r *FileRepo) UpdateParticipantTimezone(_ context.Context, participantID string, timezone string) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	p, ok := r.state.Participants[participantID]
	if !ok {
		return ErrNotFound
	}
	p.Timezone = timezone
	r.state.Participants[participantID] = p
	return r.persistMutationLocked(&fileRepoWALDelta{
		Type:          walDeltaUpdateParticipantTZ,
		ParticipantID: participantID,
		Timezone:      timezone,
	}, false)
}

func (r *FileRepo) ReplaceAvailability(_ context.Context, participantID string, votes []AvailabilityVote) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	if _, ok := r.state.Participants[participantID]; !ok {
		return ErrNotFound
	}
	next := make(map[string]fileAvailabilityVote, len(votes))
	for _, vote := range votes {
		slotStart := vote.SlotStartUTC.UTC().Format(time.RFC3339)
		next[slotStart] = fileAvailabilityVote{
			SlotEndUTC: vote.SlotEndUTC.UTC().Format(time.RFC3339),
			VoteType:   vote.VoteType,
		}
	}
	r.state.Availability[participantID] = next
	return r.persistMutationLocked(&fileRepoWALDelta{
		Type:          walDeltaReplaceAvailability,
		ParticipantID: participantID,
		Votes:         next,
	}, false)
}

func (r *FileRepo) UpdateParticipantTimezoneAndReplaceAvailability(_ context.Context, participantID string, timezone string, votes []AvailabilityVote) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	p, ok := r.state.Participants[participantID]
	if !ok {
		return ErrNotFound
	}
	p.Timezone = timezone
	r.state.Participants[participantID] = p
	next := make(map[string]fileAvailabilityVote, len(votes))
	for _, vote := range votes {
		slotStart := vote.SlotStartUTC.UTC().Format(time.RFC3339)
		next[slotStart] = fileAvailabilityVote{
			SlotEndUTC: vote.SlotEndUTC.UTC().Format(time.RFC3339),
			VoteType:   vote.VoteType,
		}
	}
	r.state.Availability[participantID] = next
	if err := r.appendWALRecordLocked(&fileRepoWALDelta{
		Type:          walDeltaUpdateParticipantTZ,
		ParticipantID: participantID,
		Timezone:      timezone,
	}); err != nil {
		return err
	}
	r.mutationsSinceSnapshot++
	return r.persistMutationLocked(&fileRepoWALDelta{
		Type:          walDeltaReplaceAvailability,
		ParticipantID: participantID,
		Votes:         next,
	}, false)
}

func (r *FileRepo) GetHeatmap(_ context.Context, eventID string) ([]models.HeatmapSlot, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()

	type voteCounts struct {
		available  int
		ifNeeded   int
		cannotMake int
		slotEndUTC string
	}
	countsBySlot := map[string]voteCounts{}
	hiddenByParticipant := r.hiddenByEvent[eventID]
	for participantID := range r.participantIDsByEvent[eventID] {
		if _, hidden := hiddenByParticipant[participantID]; hidden {
			continue
		}
		votes := r.state.Availability[participantID]
		if len(votes) == 0 {
			continue
		}
		for slotStart, vote := range votes {
			row := countsBySlot[slotStart]
			row.slotEndUTC = vote.SlotEndUTC
			switch vote.VoteType {
			case "if_needed":
				row.ifNeeded++
			case "cannot_make":
				row.cannotMake++
			default:
				row.available++
			}
			countsBySlot[slotStart] = row
		}
	}

	out := make([]models.HeatmapSlot, 0, len(countsBySlot))
	for slotStart, counts := range countsBySlot {
		out = append(out, models.HeatmapSlot{
			SlotStartUTC:    slotStart,
			SlotEndUTC:      counts.slotEndUTC,
			Count:           counts.available + counts.ifNeeded,
			AvailableCount:  counts.available,
			IfNeededCount:   counts.ifNeeded,
			CannotMakeCount: counts.cannotMake,
		})
	}
	sort.Slice(out, func(i, j int) bool {
		return out[i].SlotStartUTC < out[j].SlotStartUTC
	})
	return out, nil
}

func (r *FileRepo) GetSlotVoters(_ context.Context, eventID string) ([]SlotVoter, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()

	out := make([]SlotVoter, 0)
	hiddenByParticipant := r.hiddenByEvent[eventID]
	for participantID := range r.participantIDsByEvent[eventID] {
		if _, hidden := hiddenByParticipant[participantID]; hidden {
			continue
		}
		p, ok := r.state.Participants[participantID]
		if !ok {
			continue
		}
		votes := r.state.Availability[participantID]
		if len(votes) == 0 {
			continue
		}
		for slotStart, vote := range votes {
			if vote.VoteType == "cannot_make" {
				continue
			}
			out = append(out, SlotVoter{
				SlotStartUTC:    slotStart,
				ParticipantID:   p.ID,
				ParticipantName: p.Name,
			})
		}
	}

	sort.Slice(out, func(i, j int) bool {
		if out[i].SlotStartUTC != out[j].SlotStartUTC {
			return out[i].SlotStartUTC < out[j].SlotStartUTC
		}
		p1 := r.state.Participants[out[i].ParticipantID]
		p2 := r.state.Participants[out[j].ParticipantID]
		if !p1.CreatedAt.Equal(p2.CreatedAt) {
			return p1.CreatedAt.Before(p2.CreatedAt)
		}
		return out[i].ParticipantID < out[j].ParticipantID
	})
	return out, nil
}

func (r *FileRepo) GetParticipants(_ context.Context, eventID string) ([]models.Participant, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	out := make([]models.Participant, 0)
	hiddenByParticipant := r.hiddenByEvent[eventID]
	for participantID := range r.participantIDsByEvent[eventID] {
		if _, hidden := hiddenByParticipant[participantID]; hidden {
			continue
		}
		p, ok := r.state.Participants[participantID]
		if !ok {
			continue
		}
		out = append(out, p)
	}
	sort.Slice(out, func(i, j int) bool {
		if !out[i].CreatedAt.Equal(out[j].CreatedAt) {
			return out[i].CreatedAt.Before(out[j].CreatedAt)
		}
		return out[i].ID < out[j].ID
	})
	return out, nil
}

func (r *FileRepo) GetParticipantByID(_ context.Context, participantID string) (models.Participant, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	participant, ok := r.state.Participants[participantID]
	if !ok {
		return models.Participant{}, ErrNotFound
	}
	return participant, nil
}

func (r *FileRepo) getParticipantAvailabilityByTypeLocked(participantID string, voteType string) []string {
	votes := r.state.Availability[participantID]
	if len(votes) == 0 {
		return []string{}
	}
	out := make([]string, 0, len(votes))
	for slotStart, vote := range votes {
		if vote.VoteType == voteType {
			out = append(out, slotStart)
		}
	}
	sort.Strings(out)
	return out
}

func (r *FileRepo) GetParticipantAvailability(_ context.Context, participantID string) ([]string, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	return r.getParticipantAvailabilityByTypeLocked(participantID, "available"), nil
}

func (r *FileRepo) GetParticipantIfNeededAvailability(_ context.Context, participantID string) ([]string, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	return r.getParticipantAvailabilityByTypeLocked(participantID, "if_needed"), nil
}

func (r *FileRepo) GetParticipantCannotMakeAvailability(_ context.Context, participantID string) ([]string, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	return r.getParticipantAvailabilityByTypeLocked(participantID, "cannot_make"), nil
}

func (r *FileRepo) HideParticipantEvent(_ context.Context, participantID string, eventID string) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	if _, ok := r.state.HiddenEvents[participantID]; !ok {
		r.state.HiddenEvents[participantID] = map[string]bool{}
	}
	r.state.HiddenEvents[participantID][eventID] = true
	r.ensureHiddenEventIndexLocked(eventID)[participantID] = struct{}{}
	return r.persistMutationLocked(&fileRepoWALDelta{
		Type:          walDeltaHideParticipantByEvent,
		ParticipantID: participantID,
		HiddenEventID: eventID,
	}, false)
}

func (r *FileRepo) IsParticipantEventHidden(_ context.Context, participantID string, eventID string) (bool, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	return r.state.HiddenEvents[participantID][eventID], nil
}

func (r *FileRepo) GetLockedSlots(_ context.Context, eventID string) ([]LockedSlot, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	slots, ok := r.state.LockedSlots[eventID]
	if !ok {
		return []LockedSlot{}, nil
	}
	out := make([]LockedSlot, len(slots))
	copy(out, slots)
	sort.Slice(out, func(i, j int) bool {
		return out[i].SlotStartUTC < out[j].SlotStartUTC
	})
	return out, nil
}

func (r *FileRepo) LockEvent(_ context.Context, slug string, organizerTokenHash string, slots []LockedSlot) (models.Event, error) {
	r.mu.Lock()
	defer r.mu.Unlock()

	rec, ok := r.state.Events[slug]
	if !ok || rec.OrganizerTokenHash != organizerTokenHash {
		return models.Event{}, ErrUnauthorized
	}
	if rec.Event.IsLocked {
		return models.Event{}, ErrAlreadyLocked
	}

	normalized := make([]LockedSlot, 0, len(slots))
	for _, slot := range slots {
		start, err := time.Parse(time.RFC3339, slot.SlotStartUTC)
		if err != nil {
			return models.Event{}, fmt.Errorf("invalid locked slot start")
		}
		end, err := time.Parse(time.RFC3339, slot.SlotEndUTC)
		if err != nil {
			return models.Event{}, fmt.Errorf("invalid locked slot end")
		}
		normalized = append(normalized, LockedSlot{
			SlotStartUTC: start.UTC().Format(time.RFC3339),
			SlotEndUTC:   end.UTC().Format(time.RFC3339),
		})
	}
	sort.Slice(normalized, func(i, j int) bool {
		return normalized[i].SlotStartUTC < normalized[j].SlotStartUTC
	})
	r.state.LockedSlots[rec.Event.ID] = normalized

	rec.Event.IsLocked = true
	rec.Event.LockedSlotStartUTCList = make([]string, 0, len(normalized))
	for _, slot := range normalized {
		rec.Event.LockedSlotStartUTCList = append(rec.Event.LockedSlotStartUTCList, slot.SlotStartUTC)
	}
	if len(normalized) > 0 {
		firstStart := normalized[0].SlotStartUTC
		firstEnd := normalized[0].SlotEndUTC
		rec.Event.LockedSlotStartUTC = &firstStart
		rec.Event.LockedSlotEndUTC = &firstEnd
	} else {
		rec.Event.LockedSlotStartUTC = nil
		rec.Event.LockedSlotEndUTC = nil
	}
	r.state.Events[slug] = rec
	if err := r.persistMutationLocked(nil, true); err != nil {
		return models.Event{}, err
	}
	rec.Event.AccessPasscodeHash = strings.TrimSpace(rec.AccessPasscodeHash)
	rec.Event.AccessPasscodeRequired = rec.Event.AccessPasscodeHash != ""
	return rec.Event, nil
}

func (r *FileRepo) UpdateLockedSlots(_ context.Context, slug string, organizerTokenHash string, slots []LockedSlot) (models.Event, error) {
	r.mu.Lock()
	defer r.mu.Unlock()

	rec, ok := r.state.Events[slug]
	if !ok || rec.OrganizerTokenHash != organizerTokenHash {
		return models.Event{}, ErrUnauthorized
	}

	normalized := make([]LockedSlot, 0, len(slots))
	for _, slot := range slots {
		start, err := time.Parse(time.RFC3339, slot.SlotStartUTC)
		if err != nil {
			return models.Event{}, fmt.Errorf("invalid locked slot start")
		}
		end, err := time.Parse(time.RFC3339, slot.SlotEndUTC)
		if err != nil {
			return models.Event{}, fmt.Errorf("invalid locked slot end")
		}
		normalized = append(normalized, LockedSlot{
			SlotStartUTC: start.UTC().Format(time.RFC3339),
			SlotEndUTC:   end.UTC().Format(time.RFC3339),
		})
	}
	sort.Slice(normalized, func(i, j int) bool {
		return normalized[i].SlotStartUTC < normalized[j].SlotStartUTC
	})
	r.state.LockedSlots[rec.Event.ID] = normalized

	rec.Event.IsLocked = true
	rec.Event.LockedSlotStartUTCList = make([]string, 0, len(normalized))
	for _, slot := range normalized {
		rec.Event.LockedSlotStartUTCList = append(rec.Event.LockedSlotStartUTCList, slot.SlotStartUTC)
	}
	if len(normalized) > 0 {
		firstStart := normalized[0].SlotStartUTC
		firstEnd := normalized[0].SlotEndUTC
		rec.Event.LockedSlotStartUTC = &firstStart
		rec.Event.LockedSlotEndUTC = &firstEnd
	} else {
		rec.Event.LockedSlotStartUTC = nil
		rec.Event.LockedSlotEndUTC = nil
	}
	r.state.Events[slug] = rec
	if err := r.persistMutationLocked(nil, true); err != nil {
		return models.Event{}, err
	}
	rec.Event.AccessPasscodeHash = strings.TrimSpace(rec.AccessPasscodeHash)
	rec.Event.AccessPasscodeRequired = rec.Event.AccessPasscodeHash != ""
	return rec.Event, nil
}

func (r *FileRepo) UpsertCalendarConnection(_ context.Context, in UpsertCalendarConnectionInput) (CalendarConnection, error) {
	r.mu.Lock()
	defer r.mu.Unlock()

	if strings.TrimSpace(in.EventID) == "" || strings.TrimSpace(in.Provider) == "" {
		return CalendarConnection{}, fmt.Errorf("event_id and provider are required")
	}
	status := strings.TrimSpace(in.Status)
	if status == "" {
		status = "active"
	}

	key := fileConnectionKey(in.EventID, in.Provider)
	now := time.Now().UTC()
	conn, exists := r.state.CalendarConnections[key]
	if !exists {
		conn.ID = uuid.NewString()
		conn.CreatedAt = now
	}
	conn.EventID = in.EventID
	conn.Provider = strings.ToLower(strings.TrimSpace(in.Provider))
	conn.AccountEmail = strings.TrimSpace(in.AccountEmail)
	conn.AccessToken = in.AccessToken
	conn.RefreshToken = in.RefreshToken
	conn.TokenExpires = in.TokenExpires
	conn.Scopes = slices.Clone(in.Scopes)
	conn.Status = status
	conn.UpdatedAt = now
	r.state.CalendarConnections[key] = conn

	if err := r.persistMutationLocked(nil, true); err != nil {
		return CalendarConnection{}, err
	}
	return conn, nil
}

func (r *FileRepo) ListCalendarConnections(_ context.Context, eventID string) ([]CalendarConnection, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	out := make([]CalendarConnection, 0, 4)
	for _, conn := range r.state.CalendarConnections {
		if conn.EventID != eventID {
			continue
		}
		connCopy := conn
		connCopy.Scopes = slices.Clone(conn.Scopes)
		out = append(out, connCopy)
	}
	sort.Slice(out, func(i, j int) bool {
		return out[i].Provider < out[j].Provider
	})
	return out, nil
}

func (r *FileRepo) GetCalendarConnection(_ context.Context, eventID string, provider string) (CalendarConnection, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	conn, ok := r.state.CalendarConnections[fileConnectionKey(eventID, provider)]
	if !ok {
		return CalendarConnection{}, ErrNotFound
	}
	conn.Scopes = slices.Clone(conn.Scopes)
	return conn, nil
}

func (r *FileRepo) DeleteCalendarConnection(_ context.Context, eventID string, provider string) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	key := fileConnectionKey(eventID, provider)
	conn, ok := r.state.CalendarConnections[key]
	if !ok {
		return ErrNotFound
	}
	delete(r.state.CalendarConnections, key)
	delete(r.state.CalendarCalendars, conn.ID)
	return r.persistMutationLocked(nil, true)
}

func (r *FileRepo) ReplaceCalendarConnectionCalendars(_ context.Context, connectionID string, calendars []CalendarConnectionCalendar) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	next := make([]CalendarConnectionCalendar, 0, len(calendars))
	for _, calendar := range calendars {
		next = append(next, calendar)
	}
	sort.Slice(next, func(i, j int) bool {
		if next[i].IsPrimary != next[j].IsPrimary {
			return next[i].IsPrimary && !next[j].IsPrimary
		}
		if next[i].Name != next[j].Name {
			return next[i].Name < next[j].Name
		}
		return next[i].ProviderCalendarID < next[j].ProviderCalendarID
	})
	r.state.CalendarCalendars[connectionID] = next
	return r.persistMutationLocked(nil, true)
}

func (r *FileRepo) ListCalendarConnectionCalendars(_ context.Context, connectionID string) ([]CalendarConnectionCalendar, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	calendars := r.state.CalendarCalendars[connectionID]
	out := make([]CalendarConnectionCalendar, len(calendars))
	copy(out, calendars)
	sort.Slice(out, func(i, j int) bool {
		if out[i].IsPrimary != out[j].IsPrimary {
			return out[i].IsPrimary && !out[j].IsPrimary
		}
		if out[i].Name != out[j].Name {
			return out[i].Name < out[j].Name
		}
		return out[i].ProviderCalendarID < out[j].ProviderCalendarID
	})
	return out, nil
}

func (r *FileRepo) UpdateCalendarConnectionSelections(_ context.Context, connectionID string, conflictCalendarIDs []string, writebackCalendarID string) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	calendars := r.state.CalendarCalendars[connectionID]
	if len(calendars) == 0 {
		return ErrNotFound
	}

	conflictSet := map[string]struct{}{}
	for _, id := range conflictCalendarIDs {
		id = strings.TrimSpace(id)
		if id == "" {
			continue
		}
		conflictSet[id] = struct{}{}
	}
	writebackID := strings.TrimSpace(writebackCalendarID)
	foundWriteback := writebackID == ""

	for i := range calendars {
		_, selectedConflict := conflictSet[calendars[i].ProviderCalendarID]
		calendars[i].SelectedForConflicts = selectedConflict
		calendars[i].SelectedForWriteback = false
		if writebackID != "" && calendars[i].ProviderCalendarID == writebackID {
			calendars[i].SelectedForWriteback = true
			foundWriteback = true
		}
	}
	if !foundWriteback {
		return ErrNotFound
	}

	r.state.CalendarCalendars[connectionID] = calendars
	return r.persistMutationLocked(nil, true)
}
