package repository

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"commontime-go/internal/models"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

var (
	ErrNotFound      = errors.New("not found")
	ErrUnauthorized  = errors.New("unauthorized")
	ErrAlreadyLocked = errors.New("already locked")
	ErrConflict      = errors.New("conflict")
	ErrValidation    = errors.New("validation error")
	ErrLimitReached  = errors.New("limit reached")
)

// Validation wraps a message as a validation error so handlers can use
// errors.Is(err, ErrValidation) instead of string matching.
func Validation(msg string) error {
	return fmt.Errorf("%w: %s", ErrValidation, msg)
}

// LimitReached wraps a message as a limit-reached error.
func LimitReached(msg string) error {
	return fmt.Errorf("%w: %s", ErrLimitReached, msg)
}

type CreateEventSlotInput struct {
	SlotStartUTC time.Time
	SlotEndUTC   time.Time
	DayKey       string
	DayLabel     string
	DaySort      int
	TimeKey      string
	TimeLabel    string
	TimeSort     int
}

type CreateEventInput struct {
	Slug               string
	Title              string
	BackgroundImage    string
	EventType          string
	EventTimezone      string
	SlotDurationMins   int
	AllowIfNeeded      bool
	AnonymousMode      bool
	RequireContact     bool
	ContactLabel       string
	RequireComment     bool
	CommentLabel       string
	AnyTime            bool
	OneTimeDates       []string
	RecurringWeekdays  []int
	AccessPasscodeHash string
	StartDate          string
	EndDate            string
	DailyStartTime     string
	DailyEndTime       string
	OrganizerTokenHash string
	ExpiresAt          time.Time
	ProposedSlots      []CreateEventSlotInput
}

type CreateParticipantInput struct {
	EventID           string
	Name              string
	Timezone          string
	ContactValue      string
	OrganizerNote     string
	NotificationEmail string
	NotifyOnFinalize  bool
	EditTokenHash     string
}

type SlotVoter struct {
	SlotStartUTC    string
	ParticipantID   string
	ParticipantName string
}

type LockedSlot struct {
	SlotStartUTC string
	SlotEndUTC   string
}

type AvailabilityVote struct {
	SlotStartUTC time.Time
	SlotEndUTC   time.Time
	VoteType     string
}

type UpsertCalendarConnectionInput struct {
	EventID      string
	Provider     string
	AccountEmail string
	AccessToken  string
	RefreshToken string
	TokenExpires *time.Time
	Scopes       []string
	Status       string
}

type CalendarConnection struct {
	ID           string
	EventID      string
	Provider     string
	AccountEmail string
	AccessToken  string
	RefreshToken string
	TokenExpires *time.Time
	Scopes       []string
	Status       string
	CreatedAt    time.Time
	UpdatedAt    time.Time
}

type CalendarConnectionCalendar struct {
	ProviderCalendarID   string
	Name                 string
	IsPrimary            bool
	SelectedForConflicts bool
	SelectedForWriteback bool
}

type EventRepository interface {
	CleanupExpired(ctx context.Context) error
	DeleteExpiredBySlug(ctx context.Context, slug string) error
	DeleteEvent(ctx context.Context, slug string, organizerTokenHash string) error
	UpdateEventTitle(ctx context.Context, slug string, organizerTokenHash string, title string) (models.Event, error)
	TouchEventAccess(ctx context.Context, eventID string) error
	CreateEvent(ctx context.Context, in CreateEventInput) (models.Event, error)
	EventSlugExists(ctx context.Context, slug string) (bool, error)
	GetEventBySlug(ctx context.Context, slug string) (models.Event, error)
	VerifyOrganizerToken(ctx context.Context, slug string, tokenHash string) error
	GetEventSlots(ctx context.Context, eventID string) ([]models.EventSlot, error)
	CreateParticipant(ctx context.Context, in CreateParticipantInput) (models.Participant, error)
	CountParticipantsByEvent(ctx context.Context, eventID string) (int, error)
	ParticipantBelongsToEvent(ctx context.Context, participantID string, eventID string) (bool, error)
	VerifyParticipantToken(ctx context.Context, participantID string, tokenHash string) error
	UpdateParticipantName(ctx context.Context, participantID string, name string) error
	UpdateParticipantTimezone(ctx context.Context, participantID string, timezone string) error
	UpdateParticipantTimezoneAndReplaceAvailability(ctx context.Context, participantID string, timezone string, votes []AvailabilityVote) error
	ReplaceAvailability(ctx context.Context, participantID string, votes []AvailabilityVote) error
	GetHeatmap(ctx context.Context, eventID string) ([]models.HeatmapSlot, error)
	GetSlotVoters(ctx context.Context, eventID string) ([]SlotVoter, error)
	GetParticipants(ctx context.Context, eventID string) ([]models.Participant, error)
	GetParticipantByID(ctx context.Context, participantID string) (models.Participant, error)
	GetParticipantAvailability(ctx context.Context, participantID string) ([]string, error)
	GetParticipantIfNeededAvailability(ctx context.Context, participantID string) ([]string, error)
	GetParticipantCannotMakeAvailability(ctx context.Context, participantID string) ([]string, error)
	HideParticipantEvent(ctx context.Context, participantID string, eventID string) error
	IsParticipantEventHidden(ctx context.Context, participantID string, eventID string) (bool, error)
	GetLockedSlots(ctx context.Context, eventID string) ([]LockedSlot, error)
	LockEvent(ctx context.Context, slug string, organizerTokenHash string, slots []LockedSlot) (models.Event, error)
	UpdateLockedSlots(ctx context.Context, slug string, organizerTokenHash string, slots []LockedSlot) (models.Event, error)
	UpsertCalendarConnection(ctx context.Context, in UpsertCalendarConnectionInput) (CalendarConnection, error)
	ListCalendarConnections(ctx context.Context, eventID string) ([]CalendarConnection, error)
	GetCalendarConnection(ctx context.Context, eventID string, provider string) (CalendarConnection, error)
	DeleteCalendarConnection(ctx context.Context, eventID string, provider string) error
	ReplaceCalendarConnectionCalendars(ctx context.Context, connectionID string, calendars []CalendarConnectionCalendar) error
	ListCalendarConnectionCalendars(ctx context.Context, connectionID string) ([]CalendarConnectionCalendar, error)
	UpdateCalendarConnectionSelections(ctx context.Context, connectionID string, conflictCalendarIDs []string, writebackCalendarID string) error
}

type PostgresRepo struct {
	pool *pgxpool.Pool
}

func NewPostgresRepo(pool *pgxpool.Pool) *PostgresRepo {
	return &PostgresRepo{pool: pool}
}

func (r *PostgresRepo) CleanupExpired(ctx context.Context) error {
	_, err := r.pool.Exec(ctx, `DELETE FROM events WHERE expires_at < NOW()`)
	return err
}

func (r *PostgresRepo) DeleteExpiredBySlug(ctx context.Context, slug string) error {
	_, err := r.pool.Exec(ctx, `DELETE FROM events WHERE slug = $1 AND expires_at < NOW()`, slug)
	return err
}

func (r *PostgresRepo) DeleteEvent(ctx context.Context, slug string, organizerTokenHash string) error {
	cmd, err := r.pool.Exec(ctx, `DELETE FROM events WHERE slug = $1 AND organizer_token_hash = $2`, slug, organizerTokenHash)
	if err != nil {
		return err
	}
	if cmd.RowsAffected() > 0 {
		return nil
	}
	var exists bool
	if err := r.pool.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM events WHERE slug = $1)`, slug).Scan(&exists); err != nil {
		return err
	}
	if exists {
		return ErrUnauthorized
	}
	return ErrNotFound
}

func (r *PostgresRepo) UpdateEventTitle(ctx context.Context, slug string, organizerTokenHash string, title string) (models.Event, error) {
	row := r.pool.QueryRow(ctx, `
		UPDATE events
		SET title = $3
		WHERE slug = $1 AND organizer_token_hash = $2
		RETURNING id, slug, title, background_image_data_url, event_type, event_timezone, allow_if_needed, anonymous_mode,
			require_contact, contact_label, require_comment, comment_label, any_time, one_time_dates, recurring_weekdays,
			start_date::text, end_date::text,
			daily_start_time::text, daily_end_time::text, slot_duration_minutes, is_locked,
			locked_slot_start_utc, locked_slot_end_utc, created_at, expires_at, last_accessed_at, access_passcode_hash
	`, slug, organizerTokenHash, title)
	updated, err := scanEvent(row)
	if err == nil {
		return updated, nil
	}
	if !errors.Is(err, ErrNotFound) {
		return models.Event{}, err
	}
	var exists bool
	if err := r.pool.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM events WHERE slug = $1)`, slug).Scan(&exists); err != nil {
		return models.Event{}, mapPgErr(err)
	}
	if exists {
		return models.Event{}, ErrUnauthorized
	}
	return models.Event{}, ErrNotFound
}

func (r *PostgresRepo) TouchEventAccess(ctx context.Context, eventID string) error {
	_, err := r.pool.Exec(ctx, `
		UPDATE events
		SET last_accessed_at = NOW()
		WHERE id = $1
			AND last_accessed_at < NOW() - INTERVAL '2 minutes'
	`, eventID)
	return err
}

func (r *PostgresRepo) CreateEvent(ctx context.Context, in CreateEventInput) (models.Event, error) {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return models.Event{}, err
	}
	defer tx.Rollback(ctx)

	id := uuid.NewString()
	row := tx.QueryRow(ctx, `
		INSERT INTO events (
			id, slug, title, background_image_data_url, event_type, event_timezone, slot_duration_minutes, start_date, end_date, daily_start_time, daily_end_time,
			allow_if_needed, anonymous_mode, require_contact, contact_label, require_comment, comment_label,
			any_time, one_time_dates, recurring_weekdays,
			access_passcode_hash, organizer_token_hash, expires_at
		) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23)
		RETURNING id, slug, title, background_image_data_url, event_type, event_timezone, allow_if_needed, anonymous_mode,
			require_contact, contact_label, require_comment, comment_label, any_time, one_time_dates, recurring_weekdays,
			start_date::text, end_date::text, daily_start_time::text, daily_end_time::text, slot_duration_minutes, is_locked,
			locked_slot_start_utc, locked_slot_end_utc, created_at, expires_at, last_accessed_at, access_passcode_hash
	`, id, in.Slug, in.Title, in.BackgroundImage, in.EventType, in.EventTimezone, in.SlotDurationMins, in.StartDate, in.EndDate, in.DailyStartTime, in.DailyEndTime, in.AllowIfNeeded, in.AnonymousMode, in.RequireContact, in.ContactLabel, in.RequireComment, in.CommentLabel, in.AnyTime, in.OneTimeDates, in.RecurringWeekdays, in.AccessPasscodeHash, in.OrganizerTokenHash, in.ExpiresAt)

	ev, err := scanEvent(row)
	if err != nil {
		return models.Event{}, err
	}

	if len(in.ProposedSlots) > 0 {
		batch := &pgx.Batch{}
		for _, slot := range in.ProposedSlots {
			batch.Queue(`
				INSERT INTO event_slots (
					id, event_id, slot_start_utc, slot_end_utc,
					day_key, day_label, day_sort, time_key, time_label, time_sort
				) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
			`, uuid.NewString(), id, slot.SlotStartUTC.UTC(), slot.SlotEndUTC.UTC(), slot.DayKey, slot.DayLabel, slot.DaySort, slot.TimeKey, slot.TimeLabel, slot.TimeSort)
		}
		results := tx.SendBatch(ctx, batch)
		for i := 0; i < len(in.ProposedSlots); i++ {
			if _, err := results.Exec(); err != nil {
				results.Close()
				return models.Event{}, err
			}
		}
		if err := results.Close(); err != nil {
			return models.Event{}, err
		}
	}

	if err := tx.Commit(ctx); err != nil {
		return models.Event{}, err
	}
	return ev, nil
}

func (r *PostgresRepo) EventSlugExists(ctx context.Context, slug string) (bool, error) {
	var exists bool
	if err := r.pool.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM events WHERE slug = $1)`, slug).Scan(&exists); err != nil {
		return false, err
	}
	return exists, nil
}

func (r *PostgresRepo) GetEventBySlug(ctx context.Context, slug string) (models.Event, error) {
	row := r.pool.QueryRow(ctx, `
		SELECT id, slug, title, background_image_data_url, event_type, event_timezone, allow_if_needed, anonymous_mode,
			require_contact, contact_label, require_comment, comment_label, any_time, one_time_dates, recurring_weekdays,
			start_date::text, end_date::text, daily_start_time::text, daily_end_time::text, slot_duration_minutes, is_locked,
			locked_slot_start_utc, locked_slot_end_utc, created_at, expires_at, last_accessed_at, access_passcode_hash
		FROM events
		WHERE slug = $1
	`, slug)
	return scanEvent(row)
}

func (r *PostgresRepo) VerifyOrganizerToken(ctx context.Context, slug string, tokenHash string) error {
	var found bool
	err := r.pool.QueryRow(ctx, `
		SELECT EXISTS(
			SELECT 1 FROM events WHERE slug = $1 AND organizer_token_hash = $2
		)
	`, slug, tokenHash).Scan(&found)
	if err != nil {
		return err
	}
	if !found {
		return ErrUnauthorized
	}
	return nil
}

func (r *PostgresRepo) GetEventSlots(ctx context.Context, eventID string) ([]models.EventSlot, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT slot_start_utc, slot_end_utc, day_key, day_label, day_sort, time_key, time_label, time_sort
		FROM event_slots
		WHERE event_id = $1
		ORDER BY day_sort ASC, time_sort ASC, slot_start_utc ASC
	`, eventID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]models.EventSlot, 0)
	for rows.Next() {
		var start time.Time
		var end time.Time
		var slot models.EventSlot
		if err := rows.Scan(&start, &end, &slot.DayKey, &slot.DayLabel, &slot.DaySort, &slot.TimeKey, &slot.TimeLabel, &slot.TimeSort); err != nil {
			return nil, err
		}
		slot.SlotStartUTC = start.UTC().Format(time.RFC3339)
		slot.SlotEndUTC = end.UTC().Format(time.RFC3339)
		out = append(out, slot)
	}
	return out, rows.Err()
}

func (r *PostgresRepo) CreateParticipant(ctx context.Context, in CreateParticipantInput) (models.Participant, error) {
	id := uuid.NewString()
	row := r.pool.QueryRow(ctx, `
		INSERT INTO participants (id, event_id, name, timezone, contact_value, organizer_note, notification_email, notify_on_finalize, edit_token_hash)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
		RETURNING id, event_id, name, timezone, contact_value, organizer_note, notification_email, notify_on_finalize, created_at
	`, id, in.EventID, in.Name, in.Timezone, in.ContactValue, in.OrganizerNote, in.NotificationEmail, in.NotifyOnFinalize, in.EditTokenHash)

	var p models.Participant
	if err := row.Scan(&p.ID, &p.EventID, &p.Name, &p.Timezone, &p.ContactValue, &p.OrganizerNote, &p.NotificationEmail, &p.NotifyOnFinalize, &p.CreatedAt); err != nil {
		return models.Participant{}, mapPgErr(err)
	}
	return p, nil
}

func (r *PostgresRepo) CountParticipantsByEvent(ctx context.Context, eventID string) (int, error) {
	var count int
	if err := r.pool.QueryRow(ctx, `SELECT COUNT(*) FROM participants WHERE event_id = $1`, eventID).Scan(&count); err != nil {
		return 0, err
	}
	return count, nil
}

func (r *PostgresRepo) ParticipantBelongsToEvent(ctx context.Context, participantID string, eventID string) (bool, error) {
	var ok bool
	err := r.pool.QueryRow(ctx, `
		SELECT EXISTS(
			SELECT 1 FROM participants WHERE id = $1 AND event_id = $2
		)
	`, participantID, eventID).Scan(&ok)
	return ok, err
}

func (r *PostgresRepo) VerifyParticipantToken(ctx context.Context, participantID string, tokenHash string) error {
	var found bool
	err := r.pool.QueryRow(ctx, `
		SELECT EXISTS(
			SELECT 1 FROM participants WHERE id = $1 AND edit_token_hash = $2
		)
	`, participantID, tokenHash).Scan(&found)
	if err != nil {
		return err
	}
	if !found {
		return ErrUnauthorized
	}
	return nil
}

func (r *PostgresRepo) UpdateParticipantTimezone(ctx context.Context, participantID string, timezone string) error {
	cmd, err := r.pool.Exec(ctx, `UPDATE participants SET timezone = $2 WHERE id = $1`, participantID, timezone)
	if err != nil {
		return err
	}
	if cmd.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}

func (r *PostgresRepo) UpdateParticipantName(ctx context.Context, participantID string, name string) error {
	cmd, err := r.pool.Exec(ctx, `UPDATE participants SET name = $2 WHERE id = $1`, participantID, name)
	if err != nil {
		return err
	}
	if cmd.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}

func (r *PostgresRepo) ReplaceAvailability(ctx context.Context, participantID string, votes []AvailabilityVote) error {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)

	if err := diffReplaceAvailability(ctx, tx, participantID, votes); err != nil {
		return err
	}

	return tx.Commit(ctx)
}

func (r *PostgresRepo) UpdateParticipantTimezoneAndReplaceAvailability(ctx context.Context, participantID string, timezone string, votes []AvailabilityVote) error {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)

	if _, err := tx.Exec(ctx, `UPDATE participants SET timezone = $2 WHERE id = $1`, participantID, timezone); err != nil {
		return err
	}
	if err := diffReplaceAvailability(ctx, tx, participantID, votes); err != nil {
		return err
	}

	return tx.Commit(ctx)
}

// diffReplaceAvailability fetches the participant's current votes, computes
// the diff, then only deletes removed slots and upserts changed/added ones.
func diffReplaceAvailability(ctx context.Context, tx pgx.Tx, participantID string, votes []AvailabilityVote) error {
	// Build desired state keyed by slot_start_utc.
	type desired struct {
		SlotEndUTC time.Time
		VoteType   string
	}
	want := make(map[time.Time]desired, len(votes))
	for _, v := range votes {
		want[v.SlotStartUTC.UTC()] = desired{SlotEndUTC: v.SlotEndUTC.UTC(), VoteType: v.VoteType}
	}

	// Fetch current state.
	rows, err := tx.Query(ctx,
		`SELECT slot_start_utc, slot_end_utc, vote_type FROM availability WHERE participant_id = $1`,
		participantID)
	if err != nil {
		return err
	}
	defer rows.Close()

	toDelete := make([]time.Time, 0)
	for rows.Next() {
		var startUTC, endUTC time.Time
		var voteType string
		if err := rows.Scan(&startUTC, &endUTC, &voteType); err != nil {
			return err
		}
		if d, ok := want[startUTC]; ok && d.SlotEndUTC.Equal(endUTC) && d.VoteType == voteType {
			delete(want, startUTC) // unchanged — skip
		} else if !ok {
			toDelete = append(toDelete, startUTC)
		}
		// If ok but changed, leave in `want` — it will be upserted below.
	}
	if err := rows.Err(); err != nil {
		return err
	}

	// Delete removed slots.
	if len(toDelete) > 0 {
		batch := &pgx.Batch{}
		for _, startUTC := range toDelete {
			batch.Queue(`DELETE FROM availability WHERE participant_id = $1 AND slot_start_utc = $2`,
				participantID, startUTC)
		}
		results := tx.SendBatch(ctx, batch)
		for i := 0; i < len(toDelete); i++ {
			if _, err := results.Exec(); err != nil {
				results.Close()
				return err
			}
		}
		if err := results.Close(); err != nil {
			return err
		}
	}

	// Upsert added or changed slots.
	if len(want) > 0 {
		batch := &pgx.Batch{}
		for startUTC, d := range want {
			batch.Queue(`
				INSERT INTO availability (id, participant_id, slot_start_utc, slot_end_utc, vote_type)
				VALUES ($1,$2,$3,$4,$5)
				ON CONFLICT (participant_id, slot_start_utc) DO UPDATE
				SET slot_end_utc = EXCLUDED.slot_end_utc, vote_type = EXCLUDED.vote_type
			`, uuid.NewString(), participantID, startUTC, d.SlotEndUTC, d.VoteType)
		}
		results := tx.SendBatch(ctx, batch)
		for i := 0; i < len(want); i++ {
			if _, err := results.Exec(); err != nil {
				results.Close()
				return err
			}
		}
		if err := results.Close(); err != nil {
			return err
		}
	}

	return nil
}

func (r *PostgresRepo) GetHeatmap(ctx context.Context, eventID string) ([]models.HeatmapSlot, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT
			a.slot_start_utc,
			a.slot_end_utc,
			COUNT(*) FILTER (WHERE a.vote_type = 'available') AS available_count,
			COUNT(*) FILTER (WHERE a.vote_type = 'if_needed') AS if_needed_count,
			COUNT(*) FILTER (WHERE a.vote_type = 'cannot_make') AS cannot_make_count,
			COUNT(*) FILTER (WHERE a.vote_type IN ('available', 'if_needed')) AS c
		FROM availability a
		JOIN participants p ON p.id = a.participant_id
		LEFT JOIN participant_event_hides h
			ON h.participant_id = p.id AND h.event_id = p.event_id
		WHERE p.event_id = $1 AND h.participant_id IS NULL
		GROUP BY a.slot_start_utc, a.slot_end_utc
		ORDER BY a.slot_start_utc ASC
	`, eventID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]models.HeatmapSlot, 0)
	for rows.Next() {
		var start, end time.Time
		var availableCount int
		var ifNeededCount int
		var cannotMakeCount int
		var count int
		if err := rows.Scan(&start, &end, &availableCount, &ifNeededCount, &cannotMakeCount, &count); err != nil {
			return nil, err
		}
		out = append(out, models.HeatmapSlot{
			SlotStartUTC:    start.UTC().Format(time.RFC3339),
			SlotEndUTC:      end.UTC().Format(time.RFC3339),
			Count:           count,
			AvailableCount:  availableCount,
			IfNeededCount:   ifNeededCount,
			CannotMakeCount: cannotMakeCount,
		})
	}
	return out, rows.Err()
}

func (r *PostgresRepo) GetSlotVoters(ctx context.Context, eventID string) ([]SlotVoter, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT a.slot_start_utc, p.id, p.name
		FROM availability a
		JOIN participants p ON p.id = a.participant_id
		LEFT JOIN participant_event_hides h
			ON h.participant_id = p.id AND h.event_id = p.event_id
		WHERE p.event_id = $1 AND h.participant_id IS NULL AND a.vote_type IN ('available', 'if_needed')
		ORDER BY a.slot_start_utc ASC, p.created_at ASC
	`, eventID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]SlotVoter, 0)
	for rows.Next() {
		var start time.Time
		var voter SlotVoter
		if err := rows.Scan(&start, &voter.ParticipantID, &voter.ParticipantName); err != nil {
			return nil, err
		}
		voter.SlotStartUTC = start.UTC().Format(time.RFC3339)
		out = append(out, voter)
	}
	return out, rows.Err()
}

func (r *PostgresRepo) GetParticipants(ctx context.Context, eventID string) ([]models.Participant, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT participants.id, participants.event_id, participants.name, participants.timezone,
			participants.contact_value, participants.organizer_note,
			participants.notification_email, participants.notify_on_finalize, participants.created_at
		FROM participants
		LEFT JOIN participant_event_hides h
			ON h.participant_id = participants.id AND h.event_id = participants.event_id
		WHERE participants.event_id = $1 AND h.participant_id IS NULL
		ORDER BY created_at ASC
	`, eventID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]models.Participant, 0)
	for rows.Next() {
		var p models.Participant
		if err := rows.Scan(&p.ID, &p.EventID, &p.Name, &p.Timezone, &p.ContactValue, &p.OrganizerNote, &p.NotificationEmail, &p.NotifyOnFinalize, &p.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, p)
	}
	return out, rows.Err()
}

func (r *PostgresRepo) GetParticipantByID(ctx context.Context, participantID string) (models.Participant, error) {
	row := r.pool.QueryRow(ctx, `
		SELECT id, event_id, name, timezone, contact_value, organizer_note, notification_email, notify_on_finalize, created_at
		FROM participants
		WHERE id = $1
	`, participantID)
	var p models.Participant
	if err := row.Scan(&p.ID, &p.EventID, &p.Name, &p.Timezone, &p.ContactValue, &p.OrganizerNote, &p.NotificationEmail, &p.NotifyOnFinalize, &p.CreatedAt); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return models.Participant{}, ErrNotFound
		}
		return models.Participant{}, err
	}
	return p, nil
}

func (r *PostgresRepo) GetParticipantAvailability(ctx context.Context, participantID string) ([]string, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT slot_start_utc
		FROM availability
		WHERE participant_id = $1 AND vote_type = 'available'
		ORDER BY slot_start_utc ASC
	`, participantID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]string, 0)
	for rows.Next() {
		var start time.Time
		if err := rows.Scan(&start); err != nil {
			return nil, err
		}
		out = append(out, start.UTC().Format(time.RFC3339))
	}
	return out, rows.Err()
}

func (r *PostgresRepo) GetParticipantIfNeededAvailability(ctx context.Context, participantID string) ([]string, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT slot_start_utc
		FROM availability
		WHERE participant_id = $1 AND vote_type = 'if_needed'
		ORDER BY slot_start_utc ASC
	`, participantID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]string, 0)
	for rows.Next() {
		var start time.Time
		if err := rows.Scan(&start); err != nil {
			return nil, err
		}
		out = append(out, start.UTC().Format(time.RFC3339))
	}
	return out, rows.Err()
}

func (r *PostgresRepo) GetParticipantCannotMakeAvailability(ctx context.Context, participantID string) ([]string, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT slot_start_utc
		FROM availability
		WHERE participant_id = $1 AND vote_type = 'cannot_make'
		ORDER BY slot_start_utc ASC
	`, participantID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]string, 0)
	for rows.Next() {
		var start time.Time
		if err := rows.Scan(&start); err != nil {
			return nil, err
		}
		out = append(out, start.UTC().Format(time.RFC3339))
	}
	return out, rows.Err()
}

func (r *PostgresRepo) HideParticipantEvent(ctx context.Context, participantID string, eventID string) error {
	_, err := r.pool.Exec(ctx, `
		INSERT INTO participant_event_hides (participant_id, event_id)
		VALUES ($1, $2)
		ON CONFLICT (participant_id, event_id) DO UPDATE SET hidden_at = NOW()
	`, participantID, eventID)
	return err
}

func (r *PostgresRepo) IsParticipantEventHidden(ctx context.Context, participantID string, eventID string) (bool, error) {
	var hidden bool
	err := r.pool.QueryRow(ctx, `
		SELECT EXISTS(
			SELECT 1 FROM participant_event_hides WHERE participant_id = $1 AND event_id = $2
		)
	`, participantID, eventID).Scan(&hidden)
	if err != nil {
		return false, err
	}
	return hidden, nil
}

func (r *PostgresRepo) GetLockedSlots(ctx context.Context, eventID string) ([]LockedSlot, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT slot_start_utc, slot_end_utc
		FROM event_locked_slots
		WHERE event_id = $1
		ORDER BY slot_start_utc ASC
	`, eventID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]LockedSlot, 0)
	for rows.Next() {
		var start time.Time
		var end time.Time
		if err := rows.Scan(&start, &end); err != nil {
			return nil, err
		}
		out = append(out, LockedSlot{
			SlotStartUTC: start.UTC().Format(time.RFC3339),
			SlotEndUTC:   end.UTC().Format(time.RFC3339),
		})
	}
	return out, rows.Err()
}

func (r *PostgresRepo) LockEvent(ctx context.Context, slug string, organizerTokenHash string, slots []LockedSlot) (models.Event, error) {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return models.Event{}, err
	}
	defer tx.Rollback(ctx)

	var eventID string
	var isLocked bool
	var eventType string
	var tz string
	var allowIfNeeded bool
	var anonymousMode bool
	var requireContact bool
	var contactLabel string
	var requireComment bool
	var commentLabel string
	var anyTime bool
	var oneTimeDates []string
	var recurringWeekdays []int
	var title string
	var backgroundImageDataURL string
	var startDate string
	var endDate string
	var dailyStart string
	var dailyEnd string
	var slotDurationMins int
	var accessPasscodeHash string
	var createdAt time.Time
	var expiresAt time.Time
	var lastAccessedAt time.Time

	err = tx.QueryRow(ctx, `
			SELECT id, is_locked, locked_slot_start_utc, locked_slot_end_utc,
				title, background_image_data_url, event_type, event_timezone, allow_if_needed, anonymous_mode,
				require_contact, contact_label, require_comment, comment_label, any_time, one_time_dates, recurring_weekdays,
				start_date::text, end_date::text,
				daily_start_time::text, daily_end_time::text, slot_duration_minutes, created_at, expires_at, last_accessed_at, access_passcode_hash
			FROM events
			WHERE slug = $1 AND organizer_token_hash = $2
		FOR UPDATE
	`, slug, organizerTokenHash).Scan(
		&eventID,
		&isLocked,
		new(*time.Time),
		new(*time.Time),
		&title,
		&backgroundImageDataURL,
		&eventType,
		&tz,
		&allowIfNeeded,
		&anonymousMode,
		&requireContact,
		&contactLabel,
		&requireComment,
		&commentLabel,
		&anyTime,
		&oneTimeDates,
		&recurringWeekdays,
		&startDate,
		&endDate,
		&dailyStart,
		&dailyEnd,
		&slotDurationMins,
		&createdAt,
		&expiresAt,
		&lastAccessedAt,
		&accessPasscodeHash,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return models.Event{}, ErrUnauthorized
		}
		return models.Event{}, err
	}

	if isLocked {
		return models.Event{}, ErrAlreadyLocked
	}

	var newLockedStart any = nil
	var newLockedEnd any = nil
	if len(slots) > 0 {
		firstStart, err := time.Parse(time.RFC3339, slots[0].SlotStartUTC)
		if err != nil {
			return models.Event{}, fmt.Errorf("invalid locked slot start")
		}
		firstEnd, err := time.Parse(time.RFC3339, slots[0].SlotEndUTC)
		if err != nil {
			return models.Event{}, fmt.Errorf("invalid locked slot end")
		}
		newLockedStart = firstStart.UTC()
		newLockedEnd = firstEnd.UTC()
	}

	cmd, err := tx.Exec(ctx, `
		UPDATE events
		SET is_locked = TRUE, locked_slot_start_utc = $2, locked_slot_end_utc = $3
		WHERE id = $1 AND is_locked = FALSE
	`, eventID, newLockedStart, newLockedEnd)
	if err != nil {
		return models.Event{}, err
	}
	if cmd.RowsAffected() == 0 {
		return models.Event{}, ErrAlreadyLocked
	}

	for _, slot := range slots {
		start, err := time.Parse(time.RFC3339, slot.SlotStartUTC)
		if err != nil {
			return models.Event{}, fmt.Errorf("invalid locked slot start")
		}
		end, err := time.Parse(time.RFC3339, slot.SlotEndUTC)
		if err != nil {
			return models.Event{}, fmt.Errorf("invalid locked slot end")
		}
		if _, err := tx.Exec(ctx, `
			INSERT INTO event_locked_slots (event_id, slot_start_utc, slot_end_utc)
			VALUES ($1, $2, $3)
		`, eventID, start.UTC(), end.UTC()); err != nil {
			return models.Event{}, err
		}
	}

	if err := tx.Commit(ctx); err != nil {
		return models.Event{}, err
	}

	var startPtr *string
	var endPtr *string
	if len(slots) > 0 {
		startStr := slots[0].SlotStartUTC
		endStr := slots[0].SlotEndUTC
		startPtr = &startStr
		endPtr = &endStr
	}
	return models.Event{
		ID:                     eventID,
		Slug:                   slug,
		Title:                  title,
		BackgroundImageDataURL: backgroundImageDataURL,
		EventType:              eventType,
		EventTimezone:          tz,
		SlotDurationMins:       slotDurationMins,
		AllowIfNeeded:          allowIfNeeded,
		AnonymousMode:          anonymousMode,
		RequireContact:         requireContact,
		ContactLabel:           contactLabel,
		RequireComment:         requireComment,
		CommentLabel:           commentLabel,
		AnyTime:                anyTime,
		OneTimeDates:           oneTimeDates,
		RecurringWeekdays:      recurringWeekdays,
		AccessPasscodeRequired: strings.TrimSpace(accessPasscodeHash) != "",
		StartDate:              startDate,
		EndDate:                endDate,
		DailyStartTime:         dailyStart,
		DailyEndTime:           dailyEnd,
		IsLocked:               true,
		LockedSlotStartUTC:     startPtr,
		LockedSlotEndUTC:       endPtr,
		CreatedAt:              createdAt,
		ExpiresAt:              expiresAt,
		LastAccessedAt:         lastAccessedAt,
	}, nil
}

func (r *PostgresRepo) UpdateLockedSlots(ctx context.Context, slug string, organizerTokenHash string, slots []LockedSlot) (models.Event, error) {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return models.Event{}, err
	}
	defer tx.Rollback(ctx)

	var eventID string
	var eventType string
	var tz string
	var allowIfNeeded bool
	var anonymousMode bool
	var requireContact bool
	var contactLabel string
	var requireComment bool
	var commentLabel string
	var anyTime bool
	var oneTimeDates []string
	var recurringWeekdays []int
	var title string
	var backgroundImageDataURL string
	var startDate string
	var endDate string
	var dailyStart string
	var dailyEnd string
	var slotDurationMins int
	var accessPasscodeHash string
	var createdAt time.Time
	var expiresAt time.Time
	var lastAccessedAt time.Time

	err = tx.QueryRow(ctx, `
			SELECT id, title, background_image_data_url, event_type, event_timezone, allow_if_needed, anonymous_mode,
				require_contact, contact_label, require_comment, comment_label, any_time, one_time_dates, recurring_weekdays,
				start_date::text, end_date::text, daily_start_time::text, daily_end_time::text, slot_duration_minutes,
				created_at, expires_at, last_accessed_at, access_passcode_hash
			FROM events
			WHERE slug = $1 AND organizer_token_hash = $2
		FOR UPDATE
	`, slug, organizerTokenHash).Scan(
		&eventID,
		&title,
		&backgroundImageDataURL,
		&eventType,
		&tz,
		&allowIfNeeded,
		&anonymousMode,
		&requireContact,
		&contactLabel,
		&requireComment,
		&commentLabel,
		&anyTime,
		&oneTimeDates,
		&recurringWeekdays,
		&startDate,
		&endDate,
		&dailyStart,
		&dailyEnd,
		&slotDurationMins,
		&createdAt,
		&expiresAt,
		&lastAccessedAt,
		&accessPasscodeHash,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return models.Event{}, ErrUnauthorized
		}
		return models.Event{}, err
	}

	var newLockedStart any = nil
	var newLockedEnd any = nil
	if len(slots) > 0 {
		firstStart, err := time.Parse(time.RFC3339, slots[0].SlotStartUTC)
		if err != nil {
			return models.Event{}, fmt.Errorf("invalid locked slot start")
		}
		firstEnd, err := time.Parse(time.RFC3339, slots[0].SlotEndUTC)
		if err != nil {
			return models.Event{}, fmt.Errorf("invalid locked slot end")
		}
		newLockedStart = firstStart.UTC()
		newLockedEnd = firstEnd.UTC()
	}

	if _, err := tx.Exec(ctx, `
		UPDATE events
		SET is_locked = TRUE, locked_slot_start_utc = $2, locked_slot_end_utc = $3
		WHERE id = $1
	`, eventID, newLockedStart, newLockedEnd); err != nil {
		return models.Event{}, err
	}

	if _, err := tx.Exec(ctx, `DELETE FROM event_locked_slots WHERE event_id = $1`, eventID); err != nil {
		return models.Event{}, err
	}

	for _, slot := range slots {
		start, err := time.Parse(time.RFC3339, slot.SlotStartUTC)
		if err != nil {
			return models.Event{}, fmt.Errorf("invalid locked slot start")
		}
		end, err := time.Parse(time.RFC3339, slot.SlotEndUTC)
		if err != nil {
			return models.Event{}, fmt.Errorf("invalid locked slot end")
		}
		if _, err := tx.Exec(ctx, `
			INSERT INTO event_locked_slots (event_id, slot_start_utc, slot_end_utc)
			VALUES ($1, $2, $3)
		`, eventID, start.UTC(), end.UTC()); err != nil {
			return models.Event{}, err
		}
	}

	if err := tx.Commit(ctx); err != nil {
		return models.Event{}, err
	}

	var startPtr *string
	var endPtr *string
	if len(slots) > 0 {
		startStr := slots[0].SlotStartUTC
		endStr := slots[0].SlotEndUTC
		startPtr = &startStr
		endPtr = &endStr
	}
	return models.Event{
		ID:                     eventID,
		Slug:                   slug,
		Title:                  title,
		BackgroundImageDataURL: backgroundImageDataURL,
		EventType:              eventType,
		EventTimezone:          tz,
		SlotDurationMins:       slotDurationMins,
		AllowIfNeeded:          allowIfNeeded,
		AnonymousMode:          anonymousMode,
		RequireContact:         requireContact,
		ContactLabel:           contactLabel,
		RequireComment:         requireComment,
		CommentLabel:           commentLabel,
		AnyTime:                anyTime,
		OneTimeDates:           oneTimeDates,
		RecurringWeekdays:      recurringWeekdays,
		StartDate:              startDate,
		EndDate:                endDate,
		DailyStartTime:         dailyStart,
		DailyEndTime:           dailyEnd,
		IsLocked:               true,
		LockedSlotStartUTC:     startPtr,
		LockedSlotEndUTC:       endPtr,
		CreatedAt:              createdAt,
		ExpiresAt:              expiresAt,
		LastAccessedAt:         lastAccessedAt,
		AccessPasscodeHash:     accessPasscodeHash,
	}, nil
}

func encodeScopes(scopes []string) string {
	if len(scopes) == 0 {
		return ""
	}
	normalized := make([]string, 0, len(scopes))
	for _, scope := range scopes {
		value := strings.TrimSpace(scope)
		if value == "" {
			continue
		}
		normalized = append(normalized, value)
	}
	return strings.Join(normalized, " ")
}

func decodeScopes(raw string) []string {
	parts := strings.Fields(strings.TrimSpace(raw))
	if len(parts) == 0 {
		return []string{}
	}
	return parts
}

func scanCalendarConnection(row rowScanner) (CalendarConnection, error) {
	var (
		conn       CalendarConnection
		expiresAt  *time.Time
		scopeValue string
	)
	if err := row.Scan(
		&conn.ID,
		&conn.EventID,
		&conn.Provider,
		&conn.AccountEmail,
		&conn.AccessToken,
		&conn.RefreshToken,
		&expiresAt,
		&scopeValue,
		&conn.Status,
		&conn.CreatedAt,
		&conn.UpdatedAt,
	); err != nil {
		return CalendarConnection{}, mapPgErr(err)
	}
	conn.TokenExpires = expiresAt
	conn.Scopes = decodeScopes(scopeValue)
	return conn, nil
}

func (r *PostgresRepo) UpsertCalendarConnection(ctx context.Context, in UpsertCalendarConnectionInput) (CalendarConnection, error) {
	if strings.TrimSpace(in.EventID) == "" || strings.TrimSpace(in.Provider) == "" {
		return CalendarConnection{}, fmt.Errorf("event_id and provider are required")
	}
	status := strings.TrimSpace(in.Status)
	if status == "" {
		status = "active"
	}
	row := r.pool.QueryRow(ctx, `
		INSERT INTO calendar_connections (
			id,
			event_id,
			provider,
			account_email,
			access_token,
			refresh_token,
			token_expires_at,
			scopes,
			status
		) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
		ON CONFLICT (event_id, provider) DO UPDATE
		SET
			account_email = EXCLUDED.account_email,
			access_token = EXCLUDED.access_token,
			refresh_token = EXCLUDED.refresh_token,
			token_expires_at = EXCLUDED.token_expires_at,
			scopes = EXCLUDED.scopes,
			status = EXCLUDED.status,
			updated_at = NOW()
		RETURNING
			id,
			event_id,
			provider,
			account_email,
			access_token,
			refresh_token,
			token_expires_at,
			scopes,
			status,
			created_at,
			updated_at
	`, uuid.NewString(), in.EventID, in.Provider, strings.TrimSpace(in.AccountEmail), in.AccessToken, in.RefreshToken, in.TokenExpires, encodeScopes(in.Scopes), status)
	return scanCalendarConnection(row)
}

func (r *PostgresRepo) ListCalendarConnections(ctx context.Context, eventID string) ([]CalendarConnection, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT
			id,
			event_id,
			provider,
			account_email,
			access_token,
			refresh_token,
			token_expires_at,
			scopes,
			status,
			created_at,
			updated_at
		FROM calendar_connections
		WHERE event_id = $1
		ORDER BY provider ASC
	`, eventID)
	if err != nil {
		return nil, mapPgErr(err)
	}
	defer rows.Close()

	out := make([]CalendarConnection, 0, 4)
	for rows.Next() {
		conn, err := scanCalendarConnection(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, conn)
	}
	if err := rows.Err(); err != nil {
		return nil, mapPgErr(err)
	}
	return out, nil
}

func (r *PostgresRepo) GetCalendarConnection(ctx context.Context, eventID string, provider string) (CalendarConnection, error) {
	row := r.pool.QueryRow(ctx, `
		SELECT
			id,
			event_id,
			provider,
			account_email,
			access_token,
			refresh_token,
			token_expires_at,
			scopes,
			status,
			created_at,
			updated_at
		FROM calendar_connections
		WHERE event_id = $1 AND provider = $2
	`, eventID, provider)
	return scanCalendarConnection(row)
}

func (r *PostgresRepo) DeleteCalendarConnection(ctx context.Context, eventID string, provider string) error {
	cmd, err := r.pool.Exec(ctx, `DELETE FROM calendar_connections WHERE event_id = $1 AND provider = $2`, eventID, provider)
	if err != nil {
		return mapPgErr(err)
	}
	if cmd.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}

func (r *PostgresRepo) ReplaceCalendarConnectionCalendars(ctx context.Context, connectionID string, calendars []CalendarConnectionCalendar) error {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return mapPgErr(err)
	}
	defer tx.Rollback(ctx)

	if _, err := tx.Exec(ctx, `DELETE FROM calendar_connection_calendars WHERE connection_id = $1`, connectionID); err != nil {
		return mapPgErr(err)
	}

	if len(calendars) > 0 {
		batch := &pgx.Batch{}
		for _, calendar := range calendars {
			batch.Queue(`
				INSERT INTO calendar_connection_calendars (
					id,
					connection_id,
					provider_calendar_id,
					name,
					selected_for_conflicts,
					selected_for_writeback,
					is_primary
				) VALUES ($1,$2,$3,$4,$5,$6,$7)
			`, uuid.NewString(), connectionID, calendar.ProviderCalendarID, calendar.Name, calendar.SelectedForConflicts, calendar.SelectedForWriteback, calendar.IsPrimary)
		}
		results := tx.SendBatch(ctx, batch)
		for i := 0; i < len(calendars); i++ {
			if _, err := results.Exec(); err != nil {
				results.Close()
				return mapPgErr(err)
			}
		}
		if err := results.Close(); err != nil {
			return mapPgErr(err)
		}
	}

	if err := tx.Commit(ctx); err != nil {
		return mapPgErr(err)
	}
	return nil
}

func (r *PostgresRepo) ListCalendarConnectionCalendars(ctx context.Context, connectionID string) ([]CalendarConnectionCalendar, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT provider_calendar_id, name, is_primary, selected_for_conflicts, selected_for_writeback
		FROM calendar_connection_calendars
		WHERE connection_id = $1
		ORDER BY is_primary DESC, name ASC, provider_calendar_id ASC
	`, connectionID)
	if err != nil {
		return nil, mapPgErr(err)
	}
	defer rows.Close()

	out := make([]CalendarConnectionCalendar, 0, 8)
	for rows.Next() {
		var calendar CalendarConnectionCalendar
		if err := rows.Scan(
			&calendar.ProviderCalendarID,
			&calendar.Name,
			&calendar.IsPrimary,
			&calendar.SelectedForConflicts,
			&calendar.SelectedForWriteback,
		); err != nil {
			return nil, mapPgErr(err)
		}
		out = append(out, calendar)
	}
	if err := rows.Err(); err != nil {
		return nil, mapPgErr(err)
	}
	return out, nil
}

func (r *PostgresRepo) UpdateCalendarConnectionSelections(ctx context.Context, connectionID string, conflictCalendarIDs []string, writebackCalendarID string) error {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return mapPgErr(err)
	}
	defer tx.Rollback(ctx)

	if _, err := tx.Exec(ctx, `
		UPDATE calendar_connection_calendars
		SET selected_for_conflicts = FALSE, selected_for_writeback = FALSE
		WHERE connection_id = $1
	`, connectionID); err != nil {
		return mapPgErr(err)
	}

	if len(conflictCalendarIDs) > 0 {
		if _, err := tx.Exec(ctx, `
			UPDATE calendar_connection_calendars
			SET selected_for_conflicts = TRUE
			WHERE connection_id = $1 AND provider_calendar_id = ANY($2)
		`, connectionID, conflictCalendarIDs); err != nil {
			return mapPgErr(err)
		}
	}

	writebackID := strings.TrimSpace(writebackCalendarID)
	if writebackID != "" {
		cmd, err := tx.Exec(ctx, `
			UPDATE calendar_connection_calendars
			SET selected_for_writeback = TRUE
			WHERE connection_id = $1 AND provider_calendar_id = $2
		`, connectionID, writebackID)
		if err != nil {
			return mapPgErr(err)
		}
		if cmd.RowsAffected() == 0 {
			return ErrNotFound
		}
	}

	if err := tx.Commit(ctx); err != nil {
		return mapPgErr(err)
	}
	return nil
}

type rowScanner interface {
	Scan(dest ...any) error
}

func scanEvent(row rowScanner) (models.Event, error) {
	var ev models.Event
	var lockedStart *time.Time
	var lockedEnd *time.Time
	var accessPasscodeHash string
	if err := row.Scan(
		&ev.ID,
		&ev.Slug,
		&ev.Title,
		&ev.BackgroundImageDataURL,
		&ev.EventType,
		&ev.EventTimezone,
		&ev.AllowIfNeeded,
		&ev.AnonymousMode,
		&ev.RequireContact,
		&ev.ContactLabel,
		&ev.RequireComment,
		&ev.CommentLabel,
		&ev.AnyTime,
		&ev.OneTimeDates,
		&ev.RecurringWeekdays,
		&ev.StartDate,
		&ev.EndDate,
		&ev.DailyStartTime,
		&ev.DailyEndTime,
		&ev.SlotDurationMins,
		&ev.IsLocked,
		&lockedStart,
		&lockedEnd,
		&ev.CreatedAt,
		&ev.ExpiresAt,
		&ev.LastAccessedAt,
		&accessPasscodeHash,
	); err != nil {
		return models.Event{}, mapPgErr(err)
	}
	ev.AccessPasscodeHash = strings.TrimSpace(accessPasscodeHash)
	ev.AccessPasscodeRequired = ev.AccessPasscodeHash != ""
	if lockedStart != nil {
		v := lockedStart.UTC().Format(time.RFC3339)
		ev.LockedSlotStartUTC = &v
	}
	if lockedEnd != nil {
		v := lockedEnd.UTC().Format(time.RFC3339)
		ev.LockedSlotEndUTC = &v
	}
	return ev, nil
}

func mapPgErr(err error) error {
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrNotFound
	}
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) {
		if pgErr.Code == "23505" {
			return ErrConflict
		}
	}
	return fmt.Errorf("db error: %w", err)
}
