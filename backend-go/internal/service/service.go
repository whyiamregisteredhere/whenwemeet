package service

import (
	"context"
	"crypto/subtle"
	"errors"
	"fmt"
	"net/mail"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"commontime-go/internal/models"
	"commontime-go/internal/repository"
	"commontime-go/internal/utils"
)

const (
	defaultFallbackTimezone = "UTC"
	defaultSlotDurationMins = 30
	minSlotDurationMins     = 15
	maxSlotDurationMins     = 24 * 60
	slotStartStepMins       = 15
	eventTypeOneTime        = "one_time"
	eventTypeRecurring      = "recurring"
	voteTypeAvailable       = "available"
	voteTypeIfNeeded        = "if_needed"
	voteTypeCannotMake      = "cannot_make"
	minCustomSlugLen        = 3
	maxCustomSlugLen        = 64
	minPasscodeLen          = 8
	maxPasscodeLen          = 128
	maxBackgroundDataURLLen = 450000
	maxSlugCreateAttempts   = 5
	defaultEventTitle       = "Untitled event"
	defaultExpirationDays   = 14
	minExpirationDays       = 1
	maxExpirationDays       = 30
	maxParticipantsPerEvent = 100
	maxTitleLen             = 200
	maxNameLen              = 100
	maxContactValueLen      = 200
	maxOrganizerNoteLen     = 500
	maxSlotVotesPerRequest  = 500
	eventReadCacheTTL       = 2 * time.Second
)

var (
	customSlugPattern      = regexp.MustCompile(`^[a-z0-9]+(?:-[a-z0-9]+)*$`)
	allowedDataURLPrefixes = []string{
		"data:image/png;base64,",
		"data:image/jpeg;base64,",
		"data:image/jpg;base64,",
		"data:image/webp;base64,",
		"data:image/gif;base64,",
	}
	reservedEventSlugs = map[string]struct{}{
		"about":        {},
		"admin":        {},
		"alternatives": {},
		"api":          {},
		"e":            {},
		"guides":       {},
		"groups":       {},
		"healthz":      {},
		"og":           {},
		"s":            {},
	}
)

type Service struct {
	repo    repository.EventRepository
	cacheMu sync.RWMutex
	cache   map[string]cachedEventReadModel
}

func New(repo repository.EventRepository) *Service {
	return &Service{
		repo:  repo,
		cache: map[string]cachedEventReadModel{},
	}
}

type cachedEventReadModel struct {
	loadedAt     time.Time
	eventSlots   []models.EventSlot
	participants []models.Participant
	heatmap      []models.HeatmapSlot
	lockedSlots  []repository.LockedSlot
	slotVotes    map[string][]SlotVoteParticipant
}

type ProposedSlotInput struct {
	Date    string `json:"date,omitempty"`
	Weekday *int   `json:"weekday,omitempty"`
	Time    string `json:"time"`
}

type CreateEventInput struct {
	Title               string              `json:"title"`
	CustomSlug          string              `json:"custom_slug,omitempty"`
	AccessPasscode      string              `json:"access_passcode,omitempty"`
	ExpirationDays      int                 `json:"expiration_days,omitempty"`
	BackgroundImageData string              `json:"background_image_data_url,omitempty"`
	EventType           string              `json:"event_type"`
	EventTimezone       string              `json:"event_timezone"`
	SlotDurationMinutes int                 `json:"slot_duration_minutes"`
	AllowIfNeeded       bool                `json:"allow_if_needed"`
	AnonymousMode       bool                `json:"anonymous_mode"`
	RequireContact      bool                `json:"require_contact"`
	ContactLabel        string              `json:"contact_label,omitempty"`
	RequireComment      bool                `json:"require_comment"`
	CommentLabel        string              `json:"comment_label,omitempty"`
	ProposedSlots       []ProposedSlotInput `json:"proposed_slots"`
	AnyTime             bool                `json:"any_time"`
	LegacyStartDate     string              `json:"start_date,omitempty"`
	LegacyEndDate       string              `json:"end_date,omitempty"`
	OneTimeDates        []string            `json:"one_time_dates,omitempty"`
	RecurringWeekdays   []int               `json:"recurring_weekdays,omitempty"`
	DailyStartTime      string              `json:"daily_start_time,omitempty"`
	DailyEndTime        string              `json:"daily_end_time,omitempty"`
}

type CreateEventOutput struct {
	Event          models.Event `json:"event"`
	Slug           string       `json:"slug"`
	OrganizerToken string       `json:"organizer_token"`
}

type EventView struct {
	Event                    models.Event                     `json:"event"`
	EventSlots               []models.EventSlot               `json:"event_slots"`
	Participants             []models.Participant             `json:"participants"`
	ParticipantCount         int                              `json:"participant_count"`
	Heatmap                  []models.HeatmapSlot             `json:"heatmap"`
	MyAvailability           []string                         `json:"my_availability,omitempty"`
	MyIfNeededAvailability   []string                         `json:"my_if_needed_availability,omitempty"`
	MyCannotMakeAvailability []string                         `json:"my_cannot_make_availability,omitempty"`
	SlotVotes                map[string][]SlotVoteParticipant `json:"slot_votes,omitempty"`
	IsOrganizerView          bool                             `json:"is_organizer_view"`
}

func ensureEventViewSlices(out *EventView) {
	if out == nil {
		return
	}
	if out.EventSlots == nil {
		out.EventSlots = []models.EventSlot{}
	}
	if out.Participants == nil {
		out.Participants = []models.Participant{}
	}
	if out.Heatmap == nil {
		out.Heatmap = []models.HeatmapSlot{}
	}
	if out.MyAvailability == nil {
		out.MyAvailability = []string{}
	}
	if out.MyIfNeededAvailability == nil {
		out.MyIfNeededAvailability = []string{}
	}
	if out.MyCannotMakeAvailability == nil {
		out.MyCannotMakeAvailability = []string{}
	}
	if out.SlotVotes == nil {
		out.SlotVotes = map[string][]SlotVoteParticipant{}
	}
}

type CreateParticipantInput struct {
	Name              string `json:"name"`
	Timezone          string `json:"timezone"`
	Anonymous         bool   `json:"anonymous"`
	AccessPasscode    string `json:"access_passcode,omitempty"`
	OrganizerToken    string `json:"organizer_token,omitempty"`
	ContactValue      string `json:"contact_value,omitempty"`
	OrganizerNote     string `json:"organizer_note,omitempty"`
	NotificationEmail string `json:"notification_email"`
	NotifyOnFinalize  bool   `json:"notify_on_finalize"`
}

type DeleteEventInput struct {
	OrganizerToken string `json:"organizer_token"`
}

type UpdateEventInput struct {
	OrganizerToken string `json:"organizer_token"`
	Title          string `json:"title"`
}

type UpdateEventOutput struct {
	Event models.Event `json:"event"`
}

type SlotVoteParticipant struct {
	ParticipantID string `json:"participant_id"`
	Name          string `json:"name"`
	Anonymous     bool   `json:"anonymous"`
}

type CreateParticipantOutput struct {
	Participant models.Participant `json:"participant"`
	EditToken   string             `json:"edit_token"`
}

type ReplaceAvailabilityInput struct {
	Timezone                string   `json:"timezone"`
	EditToken               string   `json:"edit_token"`
	SlotStartsUTC           []string `json:"slot_start_utc"`
	IfNeededSlotStartsUTC   []string `json:"if_needed_slot_start_utc"`
	CannotMakeSlotStartsUTC []string `json:"cannot_make_slot_start_utc"`
}

type ReplaceAvailabilityOutput struct {
	UpdatedSlots int                  `json:"updated_slots"`
	Heatmap      []models.HeatmapSlot `json:"heatmap"`
}

type HideParticipantInput struct {
	EditToken string `json:"edit_token"`
}

type UpdateParticipantInput struct {
	Name      string `json:"name"`
	EditToken string `json:"edit_token"`
}

type UpdateParticipantOutput struct {
	Participant models.Participant `json:"participant"`
}

type LockEventInput struct {
	OrganizerToken string   `json:"organizer_token"`
	SlotStartUTC   string   `json:"slot_start_utc"`
	SlotStartsUTC  []string `json:"slot_start_utc_list"`
}

type LockEventOutput struct {
	Event models.Event `json:"event"`
}

type normalizedSlot struct {
	repoSlot repository.CreateEventSlotInput
	dayDate  time.Time
	timeSort int
}

func normalizeCustomSlug(raw string) (string, error) {
	slug := strings.ToLower(strings.TrimSpace(raw))
	if slug == "" {
		return "", nil
	}
	if len(slug) < minCustomSlugLen || len(slug) > maxCustomSlugLen {
		return "", fmt.Errorf("custom_slug must be %d-%d characters", minCustomSlugLen, maxCustomSlugLen)
	}
	if !customSlugPattern.MatchString(slug) {
		return "", fmt.Errorf("custom_slug must use lowercase letters, numbers, and hyphens only")
	}
	if _, reserved := reservedEventSlugs[slug]; reserved {
		return "", fmt.Errorf("custom_slug is reserved")
	}
	return slug, nil
}

func normalizeBackgroundImageDataURL(raw string) (string, error) {
	value := strings.TrimSpace(raw)
	if value == "" {
		return "", nil
	}
	if len(value) > maxBackgroundDataURLLen {
		return "", fmt.Errorf("background_image_data_url is too large")
	}
	for _, prefix := range allowedDataURLPrefixes {
		if strings.HasPrefix(value, prefix) {
			return value, nil
		}
	}
	return "", fmt.Errorf("background_image_data_url must be a base64 image data URL")
}

func normalizeAccessPasscode(raw string) (string, error) {
	passcode := strings.TrimSpace(raw)
	if passcode == "" {
		return "", nil
	}
	if len(passcode) < minPasscodeLen || len(passcode) > maxPasscodeLen {
		return "", fmt.Errorf("access_passcode must be %d-%d characters", minPasscodeLen, maxPasscodeLen)
	}
	return passcode, nil
}

func normalizeExpirationDays(days int) (int, error) {
	if days == 0 {
		return defaultExpirationDays, nil
	}
	if days < minExpirationDays || days > maxExpirationDays {
		return 0, fmt.Errorf("expiration_days must be between %d and %d", minExpirationDays, maxExpirationDays)
	}
	return days, nil
}

func (s *Service) CheckSlugAvailability(ctx context.Context, rawSlug string) (string, bool, error) {
	slug, err := normalizeCustomSlug(rawSlug)
	if err != nil {
		return "", false, err
	}
	if slug == "" {
		return "", false, fmt.Errorf("custom_slug is required")
	}
	exists, err := s.repo.EventSlugExists(ctx, slug)
	if err != nil {
		return "", false, err
	}
	return slug, !exists, nil
}

func (s *Service) CreateEvent(ctx context.Context, in CreateEventInput) (CreateEventOutput, error) {
	mode := normalizeEventType(in.EventType)
	if mode == "" {
		return CreateEventOutput{}, repository.Validation("event_type must be one_time or recurring")
	}

	tz := strings.TrimSpace(in.EventTimezone)
	if tz == "" {
		tz = defaultFallbackTimezone
	}
	loc, err := utils.ParseTimezone(tz)
	if err != nil {
		return CreateEventOutput{}, err
	}
	slotDurationMins, err := normalizeSlotDurationMinutes(in.SlotDurationMinutes)
	if err != nil {
		return CreateEventOutput{}, err
	}

	var slots []repository.CreateEventSlotInput
	var startDate string
	var endDate string
	var dailyStart string
	var dailyEnd string
	anyTime := in.AnyTime && len(in.ProposedSlots) == 0
	var oneTimeDates []string
	var recurringWeekdays []int

	if len(in.ProposedSlots) > 0 {
		var err error
		slots, startDate, endDate, dailyStart, dailyEnd, err = normalizeProposedSlots(in.ProposedSlots, mode, loc, slotDurationMins)
		if err != nil {
			return CreateEventOutput{}, err
		}
	} else if anyTime {
		startMins, err := parseDayTimeAllow24(in.DailyStartTime, false)
		if err != nil {
			return CreateEventOutput{}, err
		}
		endMins, err := parseDayTimeAllow24(in.DailyEndTime, true)
		if err != nil {
			return CreateEventOutput{}, err
		}
		if endMins <= startMins {
			return CreateEventOutput{}, fmt.Errorf("daily_end_time must be after daily_start_time")
		}
		if endMins-startMins < minSlotDurationMins {
			return CreateEventOutput{}, fmt.Errorf("daily time range must be at least %d minutes", minSlotDurationMins)
		}
		dailyStart = formatMinutes(startMins)
		dailyEnd = formatMinutes(endMins)

		if mode == eventTypeOneTime {
			rawDates := make([]string, 0, len(in.OneTimeDates))
			for _, d := range in.OneTimeDates {
				if strings.TrimSpace(d) != "" {
					rawDates = append(rawDates, strings.TrimSpace(d))
				}
			}
			if len(rawDates) == 0 {
				return CreateEventOutput{}, fmt.Errorf("one_time_dates must not be empty")
			}
			if len(rawDates) > 10 {
				return CreateEventOutput{}, fmt.Errorf("one_time events must not exceed 10 days")
			}
			seen := map[string]time.Time{}
			todayLocal := time.Now().In(loc).Truncate(24 * time.Hour)
			for _, d := range rawDates {
				parsed, err := time.ParseInLocation("2006-01-02", d, loc)
				if err != nil {
					return CreateEventOutput{}, fmt.Errorf("invalid date: %s", d)
				}
				if parsed.Before(todayLocal) {
					return CreateEventOutput{}, fmt.Errorf("date must not be in the past: %s", d)
				}
				key := parsed.Format("2006-01-02")
				seen[key] = parsed
			}
			keys := make([]string, 0, len(seen))
			for key := range seen {
				keys = append(keys, key)
			}
			sort.Strings(keys)
			oneTimeDates = keys
			minDate := seen[keys[0]]
			maxDate := seen[keys[0]]
			for _, key := range keys[1:] {
				d := seen[key]
				if d.Before(minDate) {
					minDate = d
				}
				if d.After(maxDate) {
					maxDate = d
				}
			}
			startDate = minDate.Format("2006-01-02")
			endDate = maxDate.Format("2006-01-02")
		} else {
			rawWeekdays := in.RecurringWeekdays
			if len(rawWeekdays) == 0 {
				rawWeekdays = []int{0, 1, 2, 3, 4, 5, 6}
			}
			seen := map[int]struct{}{}
			for _, w := range rawWeekdays {
				if w < 0 || w > 6 {
					return CreateEventOutput{}, fmt.Errorf("weekday must be between 0 and 6")
				}
				seen[w] = struct{}{}
			}
			weekdays := make([]int, 0, len(seen))
			for w := range seen {
				weekdays = append(weekdays, w)
			}
			sort.Ints(weekdays)
			recurringWeekdays = weekdays
			const recurringReferenceMonday = "2026-01-05"
			referenceMonday, _ := time.ParseInLocation("2006-01-02", recurringReferenceMonday, loc)
			minDate := referenceMonday
			maxDate := referenceMonday
			for _, w := range weekdays {
				offsetFromMonday := (w + 6) % 7
				dayDate := referenceMonday.AddDate(0, 0, offsetFromMonday)
				if dayDate.Before(minDate) {
					minDate = dayDate
				}
				if dayDate.After(maxDate) {
					maxDate = dayDate
				}
			}
			startDate = minDate.Format("2006-01-02")
			endDate = maxDate.Format("2006-01-02")
		}
	} else {
		return CreateEventOutput{}, fmt.Errorf("proposed_slots must not be empty")
	}

	if oneTimeDates == nil {
		oneTimeDates = []string{}
	}
	if recurringWeekdays == nil {
		recurringWeekdays = []int{}
	}

	customSlug, err := normalizeCustomSlug(in.CustomSlug)
	if err != nil {
		return CreateEventOutput{}, err
	}
	if customSlug != "" {
		exists, err := s.repo.EventSlugExists(ctx, customSlug)
		if err != nil {
			return CreateEventOutput{}, err
		}
		if exists {
			return CreateEventOutput{}, fmt.Errorf("custom_slug is already taken")
		}
	}
	backgroundImageDataURL, err := normalizeBackgroundImageDataURL(in.BackgroundImageData)
	if err != nil {
		return CreateEventOutput{}, err
	}
	accessPasscode, err := normalizeAccessPasscode(in.AccessPasscode)
	if err != nil {
		return CreateEventOutput{}, err
	}
	expirationDays, err := normalizeExpirationDays(in.ExpirationDays)
	if err != nil {
		return CreateEventOutput{}, err
	}
	accessPasscodeHash := ""
	if accessPasscode != "" {
		accessPasscodeHash = utils.HashToken(accessPasscode)
	}
	contactLabel := strings.TrimSpace(in.ContactLabel)
	if in.RequireContact && contactLabel == "" {
		contactLabel = "Contact"
	}
	commentLabel := strings.TrimSpace(in.CommentLabel)
	if in.RequireComment && commentLabel == "" {
		commentLabel = "Note"
	}

	orgToken, err := utils.NewToken()
	if err != nil {
		return CreateEventOutput{}, err
	}
	organizerTokenHash := utils.HashToken(orgToken)
	title := strings.TrimSpace(in.Title)
	if title == "" {
		title = defaultEventTitle
	}
	if len([]rune(title)) > maxTitleLen {
		return CreateEventOutput{}, fmt.Errorf("title must be at most %d characters", maxTitleLen)
	}
	expiresAt := time.Now().UTC().AddDate(0, 0, expirationDays)

	for attempt := 0; attempt < maxSlugCreateAttempts; attempt++ {
		slug := customSlug
		if slug == "" {
			generatedSlug, genErr := utils.NewSlug()
			if genErr != nil {
				return CreateEventOutput{}, genErr
			}
			slug = generatedSlug
		}

		ev, createErr := s.repo.CreateEvent(ctx, repository.CreateEventInput{
			Slug:               slug,
			Title:              title,
			BackgroundImage:    backgroundImageDataURL,
			EventType:          mode,
			EventTimezone:      tz,
			SlotDurationMins:   slotDurationMins,
			AllowIfNeeded:      in.AllowIfNeeded,
			AnonymousMode:      in.AnonymousMode,
			RequireContact:     in.RequireContact,
			ContactLabel:       contactLabel,
			RequireComment:     in.RequireComment,
			CommentLabel:       commentLabel,
			AnyTime:            anyTime,
			OneTimeDates:       oneTimeDates,
			RecurringWeekdays:  recurringWeekdays,
			AccessPasscodeHash: accessPasscodeHash,
			StartDate:          startDate,
			EndDate:            endDate,
			DailyStartTime:     dailyStart,
			DailyEndTime:       dailyEnd,
			OrganizerTokenHash: organizerTokenHash,
			ExpiresAt:          expiresAt,
			ProposedSlots:      slots,
		})
		if createErr == nil {
			ev.AccessPasscodeRequired = accessPasscodeHash != ""
			return CreateEventOutput{Event: ev, Slug: slug, OrganizerToken: orgToken}, nil
		}
		if errors.Is(createErr, repository.ErrConflict) {
			if customSlug != "" {
				return CreateEventOutput{}, fmt.Errorf("custom_slug is already taken")
			}
			continue
		}
		return CreateEventOutput{}, createErr
	}

	return CreateEventOutput{}, fmt.Errorf("failed to allocate unique slug")
}

func (s *Service) GetEvent(ctx context.Context, slug string, participantID string, editToken string, organizerToken string, responseMode string) (EventView, error) {
	ev, err := s.repo.GetEventBySlug(ctx, slug)
	if err != nil {
		return EventView{}, err
	}
	ev.AccessPasscodeRequired = strings.TrimSpace(ev.AccessPasscodeHash) != ""
	if err := s.repo.TouchEventAccess(ctx, ev.ID); err != nil {
		return EventView{}, err
	}

	isOrganizerView := false
	if strings.TrimSpace(organizerToken) != "" {
		if err := s.repo.VerifyOrganizerToken(ctx, slug, utils.HashToken(organizerToken)); err == nil {
			isOrganizerView = true
		}
	}

	trimmedMode := strings.ToLower(strings.TrimSpace(responseMode))
	compactRequested := trimmedMode == "compact"
	compactMode := !isOrganizerView && compactRequested

	includeParticipants := isOrganizerView || !compactMode
	readModel, err := s.getCachedEventReadModel(ctx, ev, includeParticipants, isOrganizerView)
	if err != nil {
		return EventView{}, err
	}

	out := EventView{
		Event:           ev,
		EventSlots:      readModel.eventSlots,
		Participants:    readModel.participants,
		Heatmap:         readModel.heatmap,
		IsOrganizerView: isOrganizerView,
	}

	if !isOrganizerView {
		for index := range out.Participants {
			out.Participants[index].ContactValue = ""
			out.Participants[index].OrganizerNote = ""
		}
	}

	lockedSlots := readModel.lockedSlots
	if len(lockedSlots) > 0 {
		out.Event.LockedSlotStartUTCList = make([]string, 0, len(lockedSlots))
		for _, slot := range lockedSlots {
			out.Event.LockedSlotStartUTCList = append(out.Event.LockedSlotStartUTCList, slot.SlotStartUTC)
		}
	}

	authorizedParticipantID := ""

	if participantID != "" && editToken != "" {
		if err := s.repo.VerifyParticipantToken(ctx, participantID, utils.HashToken(editToken)); err == nil {
			hidden, err := s.repo.IsParticipantEventHidden(ctx, participantID, ev.ID)
			if err != nil {
				return EventView{}, err
			}
			if hidden {
				return EventView{}, repository.ErrNotFound
			}
			authorizedParticipantID = participantID
			avail, err := s.repo.GetParticipantAvailability(ctx, participantID)
			if err != nil {
				return EventView{}, err
			}
			out.MyAvailability = avail
			ifNeededAvail, err := s.repo.GetParticipantIfNeededAvailability(ctx, participantID)
			if err != nil {
				return EventView{}, err
			}
			out.MyIfNeededAvailability = ifNeededAvail
			cannotMakeAvail, err := s.repo.GetParticipantCannotMakeAvailability(ctx, participantID)
			if err != nil {
				return EventView{}, err
			}
			out.MyCannotMakeAvailability = cannotMakeAvail
		}
	}

	if compactMode {
		participantCount, countErr := s.repo.CountParticipantsByEvent(ctx, ev.ID)
		if countErr != nil {
			return EventView{}, countErr
		}
		out.ParticipantCount = participantCount
		if authorizedParticipantID != "" {
			currentParticipant, participantErr := s.repo.GetParticipantByID(ctx, authorizedParticipantID)
			if participantErr == nil && currentParticipant.EventID == ev.ID {
				out.Participants = []models.Participant{currentParticipant}
			}
		} else {
			out.Participants = []models.Participant{}
		}
	} else if !isOrganizerView {
		redacted := make([]models.Participant, len(out.Participants))
		copy(redacted, out.Participants)
		for i := range redacted {
			if redacted[i].ID == authorizedParticipantID {
				continue
			}
			redacted[i].Name = ""
		}
		out.Participants = redacted
	}
	if out.ParticipantCount == 0 {
		out.ParticipantCount = len(out.Participants)
	}

	if isOrganizerView {
		out.SlotVotes = cloneSlotVotesMap(readModel.slotVotes)
	}

	ensureEventViewSlices(&out)

	return out, nil
}

func (s *Service) ValidateEventStream(ctx context.Context, slug string) error {
	_, err := s.repo.GetEventBySlug(ctx, slug)
	return err
}

func (s *Service) getCachedEventReadModel(ctx context.Context, ev models.Event, includeParticipants bool, includeOrganizerVotes bool) (cachedEventReadModel, error) {
	s.cacheMu.RLock()
	cached, ok := s.cache[ev.ID]
	if ok && time.Since(cached.loadedAt) < eventReadCacheTTL && (!includeOrganizerVotes || cached.slotVotes != nil) && (!includeParticipants || cached.participants != nil) {
		s.cacheMu.RUnlock()
		return cloneCachedEventReadModel(cached), nil
	}
	s.cacheMu.RUnlock()

	eventSlots, err := s.getEventSlotsForEvent(ctx, ev)
	if err != nil {
		return cachedEventReadModel{}, err
	}
	participants := []models.Participant(nil)
	if includeParticipants {
		participants, err = s.repo.GetParticipants(ctx, ev.ID)
		if err != nil {
			return cachedEventReadModel{}, err
		}
	}
	heatmap, err := s.repo.GetHeatmap(ctx, ev.ID)
	if err != nil {
		return cachedEventReadModel{}, err
	}
	lockedSlots, err := s.repo.GetLockedSlots(ctx, ev.ID)
	if err != nil {
		return cachedEventReadModel{}, err
	}
	var votes map[string][]SlotVoteParticipant
	if includeOrganizerVotes {
		slotVoters, err := s.repo.GetSlotVoters(ctx, ev.ID)
		if err != nil {
			return cachedEventReadModel{}, err
		}
		votes = make(map[string][]SlotVoteParticipant)
		for _, voter := range slotVoters {
			name := strings.TrimSpace(voter.ParticipantName)
			anonymous := name == ""
			if anonymous {
				name = "Anonymous"
			}
			votes[voter.SlotStartUTC] = append(votes[voter.SlotStartUTC], SlotVoteParticipant{
				ParticipantID: voter.ParticipantID,
				Name:          name,
				Anonymous:     anonymous,
			})
		}
	}

	fresh := cachedEventReadModel{
		loadedAt:     time.Now(),
		eventSlots:   append([]models.EventSlot(nil), eventSlots...),
		participants: append([]models.Participant(nil), participants...),
		heatmap:      append([]models.HeatmapSlot(nil), heatmap...),
		lockedSlots:  append([]repository.LockedSlot(nil), lockedSlots...),
		slotVotes:    cloneSlotVotesMap(votes),
	}

	s.cacheMu.Lock()
	existing, exists := s.cache[ev.ID]
	if exists && time.Since(existing.loadedAt) < eventReadCacheTTL && (!includeOrganizerVotes || existing.slotVotes != nil) {
		s.cacheMu.Unlock()
		return cloneCachedEventReadModel(existing), nil
	}
	s.cache[ev.ID] = fresh
	s.cacheMu.Unlock()
	return cloneCachedEventReadModel(fresh), nil
}

func cloneSlotVotesMap(in map[string][]SlotVoteParticipant) map[string][]SlotVoteParticipant {
	if in == nil {
		return nil
	}
	out := make(map[string][]SlotVoteParticipant, len(in))
	for key, voters := range in {
		row := make([]SlotVoteParticipant, len(voters))
		copy(row, voters)
		out[key] = row
	}
	return out
}

func cloneCachedEventReadModel(in cachedEventReadModel) cachedEventReadModel {
	return cachedEventReadModel{
		loadedAt:     in.loadedAt,
		eventSlots:   append([]models.EventSlot(nil), in.eventSlots...),
		participants: append([]models.Participant(nil), in.participants...),
		heatmap:      append([]models.HeatmapSlot(nil), in.heatmap...),
		lockedSlots:  append([]repository.LockedSlot(nil), in.lockedSlots...),
		slotVotes:    cloneSlotVotesMap(in.slotVotes),
	}
}

func (s *Service) getEventSlotsForEvent(ctx context.Context, ev models.Event) ([]models.EventSlot, error) {
	if ev.AnyTime {
		return buildAnyTimeSlots(ev)
	}
	return s.repo.GetEventSlots(ctx, ev.ID)
}

func (s *Service) invalidateEventCache(eventID string) {
	if strings.TrimSpace(eventID) == "" {
		return
	}
	s.cacheMu.Lock()
	delete(s.cache, eventID)
	s.cacheMu.Unlock()
}

func (s *Service) CreateParticipant(ctx context.Context, slug string, in CreateParticipantInput) (CreateParticipantOutput, error) {
	trimmedName := strings.TrimSpace(in.Name)
	notificationEmail := strings.ToLower(strings.TrimSpace(in.NotificationEmail))
	notifyOnFinalize := in.NotifyOnFinalize || notificationEmail != ""
	if notifyOnFinalize && notificationEmail == "" {
		return CreateParticipantOutput{}, fmt.Errorf("notification_email is required when notify_on_finalize is enabled")
	}
	if notificationEmail != "" {
		if _, err := mail.ParseAddress(notificationEmail); err != nil {
			return CreateParticipantOutput{}, fmt.Errorf("invalid notification_email")
		}
	}
	if _, err := utils.ParseTimezone(in.Timezone); err != nil {
		return CreateParticipantOutput{}, err
	}

	ev, err := s.repo.GetEventBySlug(ctx, slug)
	if err != nil {
		return CreateParticipantOutput{}, err
	}
	ev.AccessPasscodeRequired = strings.TrimSpace(ev.AccessPasscodeHash) != ""
	organizerBypass := false
	if token := strings.TrimSpace(in.OrganizerToken); token != "" {
		if err := s.repo.VerifyOrganizerToken(ctx, slug, utils.HashToken(token)); err == nil {
			organizerBypass = true
		}
	}
	if !organizerBypass && ev.AccessPasscodeHash != "" {
		accessPasscode, err := normalizeAccessPasscode(in.AccessPasscode)
		if err != nil {
			return CreateParticipantOutput{}, err
		}
		candidateHash := utils.HashToken(accessPasscode)
		if subtle.ConstantTimeCompare([]byte(candidateHash), []byte(ev.AccessPasscodeHash)) != 1 {
			return CreateParticipantOutput{}, fmt.Errorf("invalid access_passcode")
		}
	}
	if err := s.repo.TouchEventAccess(ctx, ev.ID); err != nil {
		return CreateParticipantOutput{}, err
	}
	participantCount, err := s.repo.CountParticipantsByEvent(ctx, ev.ID)
	if err != nil {
		return CreateParticipantOutput{}, err
	}
	if participantCount >= maxParticipantsPerEvent {
		return CreateParticipantOutput{}, repository.LimitReached("participant limit reached for this event")
	}
	effectiveAnonymous := in.Anonymous || ev.AnonymousMode
	if !effectiveAnonymous && trimmedName == "" {
		return CreateParticipantOutput{}, repository.Validation("name is required")
	}
	if len([]rune(trimmedName)) > maxNameLen {
		return CreateParticipantOutput{}, repository.Validation(fmt.Sprintf("name must be at most %d characters", maxNameLen))
	}
	contactValue := strings.TrimSpace(in.ContactValue)
	if !organizerBypass && ev.RequireContact && contactValue == "" {
		return CreateParticipantOutput{}, fmt.Errorf("contact_value is required")
	}
	if len([]rune(contactValue)) > maxContactValueLen {
		return CreateParticipantOutput{}, fmt.Errorf("contact_value must be at most %d characters", maxContactValueLen)
	}
	organizerNote := strings.TrimSpace(in.OrganizerNote)
	if !organizerBypass && ev.RequireComment && organizerNote == "" {
		return CreateParticipantOutput{}, fmt.Errorf("organizer_note is required")
	}
	if len([]rune(organizerNote)) > maxOrganizerNoteLen {
		return CreateParticipantOutput{}, fmt.Errorf("organizer_note must be at most %d characters", maxOrganizerNoteLen)
	}

	token, err := utils.NewToken()
	if err != nil {
		return CreateParticipantOutput{}, err
	}

	storedName := trimmedName
	if effectiveAnonymous {
		storedName = ""
	}

	p, err := s.repo.CreateParticipant(ctx, repository.CreateParticipantInput{
		EventID:           ev.ID,
		Name:              storedName,
		Timezone:          in.Timezone,
		ContactValue:      contactValue,
		OrganizerNote:     organizerNote,
		NotificationEmail: notificationEmail,
		NotifyOnFinalize:  notifyOnFinalize,
		EditTokenHash:     utils.HashToken(token),
	})
	if err != nil {
		return CreateParticipantOutput{}, err
	}
	s.invalidateEventCache(ev.ID)

	return CreateParticipantOutput{Participant: p, EditToken: token}, nil
}

func (s *Service) DeleteEvent(ctx context.Context, slug string, in DeleteEventInput) error {
	if strings.TrimSpace(in.OrganizerToken) == "" {
		return fmt.Errorf("organizer_token is required")
	}
	return s.repo.DeleteEvent(ctx, slug, utils.HashToken(in.OrganizerToken))
}

func (s *Service) UpdateEvent(ctx context.Context, slug string, in UpdateEventInput) (UpdateEventOutput, error) {
	if strings.TrimSpace(in.OrganizerToken) == "" {
		return UpdateEventOutput{}, fmt.Errorf("organizer_token is required")
	}
	title := strings.TrimSpace(in.Title)
	if title == "" {
		return UpdateEventOutput{}, fmt.Errorf("title is required")
	}
	if len([]rune(title)) > maxTitleLen {
		return UpdateEventOutput{}, fmt.Errorf("title must be at most %d characters", maxTitleLen)
	}
	updated, err := s.repo.UpdateEventTitle(ctx, slug, utils.HashToken(in.OrganizerToken), title)
	if err != nil {
		return UpdateEventOutput{}, err
	}
	s.invalidateEventCache(updated.ID)
	return UpdateEventOutput{Event: updated}, nil
}

func (s *Service) ReplaceAvailability(ctx context.Context, slug string, participantID string, in ReplaceAvailabilityInput) (ReplaceAvailabilityOutput, error) {
	if in.EditToken == "" {
		return ReplaceAvailabilityOutput{}, repository.Validation("edit_token is required")
	}
	if _, err := utils.ParseTimezone(in.Timezone); err != nil {
		return ReplaceAvailabilityOutput{}, err
	}

	ev, err := s.repo.GetEventBySlug(ctx, slug)
	if err != nil {
		return ReplaceAvailabilityOutput{}, err
	}
	if err := s.repo.TouchEventAccess(ctx, ev.ID); err != nil {
		return ReplaceAvailabilityOutput{}, err
	}

	belongs, err := s.repo.ParticipantBelongsToEvent(ctx, participantID, ev.ID)
	if err != nil {
		return ReplaceAvailabilityOutput{}, err
	}
	if !belongs {
		return ReplaceAvailabilityOutput{}, repository.ErrNotFound
	}

	if err := s.repo.VerifyParticipantToken(ctx, participantID, utils.HashToken(in.EditToken)); err != nil {
		return ReplaceAvailabilityOutput{}, err
	}
	hidden, err := s.repo.IsParticipantEventHidden(ctx, participantID, ev.ID)
	if err != nil {
		return ReplaceAvailabilityOutput{}, err
	}
	if hidden {
		return ReplaceAvailabilityOutput{}, repository.ErrNotFound
	}

	eventSlots, err := s.getEventSlotsForEvent(ctx, ev)
	if err != nil {
		return ReplaceAvailabilityOutput{}, err
	}
	allowed := map[string]time.Time{}
	for _, slot := range eventSlots {
		slotEnd, err := time.Parse(time.RFC3339, slot.SlotEndUTC)
		if err != nil {
			return ReplaceAvailabilityOutput{}, fmt.Errorf("invalid event slot")
		}
		allowed[slot.SlotStartUTC] = slotEnd.UTC()
	}

	totalSlotVotes := len(in.SlotStartsUTC) + len(in.IfNeededSlotStartsUTC) + len(in.CannotMakeSlotStartsUTC)
	if totalSlotVotes > maxSlotVotesPerRequest {
		return ReplaceAvailabilityOutput{}, fmt.Errorf("slot_start_utc must contain at most %d entries", maxSlotVotesPerRequest)
	}
	votesBySlot := make(map[string]string, totalSlotVotes)
	parseAndValidate := func(raw string) (string, time.Time, error) {
		t, err := time.Parse(time.RFC3339, raw)
		if err != nil {
			return "", time.Time{}, fmt.Errorf("invalid slot_start_utc timestamp")
		}
		rfc := t.UTC().Format(time.RFC3339)
		slotEnd, ok := allowed[rfc]
		if !ok {
			return "", time.Time{}, fmt.Errorf("slot out of event range")
		}
		return rfc, slotEnd, nil
	}

	for _, v := range in.SlotStartsUTC {
		rfc, _, err := parseAndValidate(v)
		if err != nil {
			return ReplaceAvailabilityOutput{}, err
		}
		votesBySlot[rfc] = voteTypeAvailable
	}

	if ev.AllowIfNeeded {
		for _, v := range in.IfNeededSlotStartsUTC {
			rfc, _, err := parseAndValidate(v)
			if err != nil {
				return ReplaceAvailabilityOutput{}, err
			}
			if _, exists := votesBySlot[rfc]; !exists {
				votesBySlot[rfc] = voteTypeIfNeeded
			}
		}
	}

	for _, v := range in.CannotMakeSlotStartsUTC {
		rfc, _, err := parseAndValidate(v)
		if err != nil {
			return ReplaceAvailabilityOutput{}, err
		}
		if _, exists := votesBySlot[rfc]; !exists {
			votesBySlot[rfc] = voteTypeCannotMake
		}
	}

	votes := make([]repository.AvailabilityVote, 0, len(votesBySlot))
	for startUTC, voteType := range votesBySlot {
		ts, err := time.Parse(time.RFC3339, startUTC)
		if err != nil {
			return ReplaceAvailabilityOutput{}, fmt.Errorf("invalid slot_start_utc timestamp")
		}
		votes = append(votes, repository.AvailabilityVote{
			SlotStartUTC: ts.UTC(),
			SlotEndUTC:   allowed[startUTC].UTC(),
			VoteType:     voteType,
		})
	}
	sort.Slice(votes, func(i, j int) bool {
		return votes[i].SlotStartUTC.Before(votes[j].SlotStartUTC)
	})

	if err := s.repo.UpdateParticipantTimezoneAndReplaceAvailability(ctx, participantID, in.Timezone, votes); err != nil {
		return ReplaceAvailabilityOutput{}, err
	}
	s.invalidateEventCache(ev.ID)

	heatmap, err := s.repo.GetHeatmap(ctx, ev.ID)
	if err != nil {
		return ReplaceAvailabilityOutput{}, err
	}

	return ReplaceAvailabilityOutput{UpdatedSlots: len(votes), Heatmap: heatmap}, nil
}

func (s *Service) HideParticipantEvent(ctx context.Context, slug string, participantID string, in HideParticipantInput) error {
	if in.EditToken == "" {
		return fmt.Errorf("edit_token is required")
	}

	ev, err := s.repo.GetEventBySlug(ctx, slug)
	if err != nil {
		return err
	}
	if err := s.repo.TouchEventAccess(ctx, ev.ID); err != nil {
		return err
	}

	belongs, err := s.repo.ParticipantBelongsToEvent(ctx, participantID, ev.ID)
	if err != nil {
		return err
	}
	if !belongs {
		return repository.ErrNotFound
	}

	if err := s.repo.VerifyParticipantToken(ctx, participantID, utils.HashToken(in.EditToken)); err != nil {
		return err
	}

	if err := s.repo.HideParticipantEvent(ctx, participantID, ev.ID); err != nil {
		return err
	}
	s.invalidateEventCache(ev.ID)
	return nil
}

func (s *Service) UpdateParticipant(ctx context.Context, slug string, participantID string, in UpdateParticipantInput) (UpdateParticipantOutput, error) {
	if in.EditToken == "" {
		return UpdateParticipantOutput{}, fmt.Errorf("edit_token is required")
	}
	name := strings.TrimSpace(in.Name)
	if name == "" {
		return UpdateParticipantOutput{}, fmt.Errorf("name is required")
	}

	ev, err := s.repo.GetEventBySlug(ctx, slug)
	if err != nil {
		return UpdateParticipantOutput{}, err
	}

	belongs, err := s.repo.ParticipantBelongsToEvent(ctx, participantID, ev.ID)
	if err != nil {
		return UpdateParticipantOutput{}, err
	}
	if !belongs {
		return UpdateParticipantOutput{}, repository.ErrNotFound
	}

	if err := s.repo.VerifyParticipantToken(ctx, participantID, utils.HashToken(in.EditToken)); err != nil {
		return UpdateParticipantOutput{}, err
	}
	if err := s.repo.UpdateParticipantName(ctx, participantID, name); err != nil {
		return UpdateParticipantOutput{}, err
	}
	s.invalidateEventCache(ev.ID)

	participants, err := s.repo.GetParticipants(ctx, ev.ID)
	if err != nil {
		return UpdateParticipantOutput{}, err
	}
	for _, participant := range participants {
		if participant.ID == participantID {
			return UpdateParticipantOutput{Participant: participant}, nil
		}
	}

	return UpdateParticipantOutput{}, repository.ErrNotFound
}

func (s *Service) LockEvent(ctx context.Context, slug string, in LockEventInput) (LockEventOutput, error) {
	if in.OrganizerToken == "" {
		return LockEventOutput{}, fmt.Errorf("organizer_token is required")
	}

	ev, err := s.repo.GetEventBySlug(ctx, slug)
	if err != nil {
		return LockEventOutput{}, err
	}
	if err := s.repo.TouchEventAccess(ctx, ev.ID); err != nil {
		return LockEventOutput{}, err
	}

	eventSlots, err := s.getEventSlotsForEvent(ctx, ev)
	if err != nil {
		return LockEventOutput{}, err
	}

	allowedEnds := make(map[string]string, len(eventSlots))
	for _, slot := range eventSlots {
		allowedEnds[slot.SlotStartUTC] = slot.SlotEndUTC
	}

	selectedRaw := make([]string, 0, len(in.SlotStartsUTC)+1)
	if in.SlotStartUTC != "" {
		selectedRaw = append(selectedRaw, in.SlotStartUTC)
	}
	selectedRaw = append(selectedRaw, in.SlotStartsUTC...)

	seen := map[string]struct{}{}
	lockedSlots := make([]repository.LockedSlot, 0, len(selectedRaw))
	for _, raw := range selectedRaw {
		start, err := time.Parse(time.RFC3339, raw)
		if err != nil {
			return LockEventOutput{}, fmt.Errorf("invalid slot_start_utc")
		}
		startRFC := start.UTC().Format(time.RFC3339)
		if _, ok := seen[startRFC]; ok {
			continue
		}
		seen[startRFC] = struct{}{}
		endRFC, ok := allowedEnds[startRFC]
		if !ok {
			return LockEventOutput{}, fmt.Errorf("slot out of event range")
		}
		lockedSlots = append(lockedSlots, repository.LockedSlot{
			SlotStartUTC: startRFC,
			SlotEndUTC:   endRFC,
		})
	}

	locked, err := s.repo.LockEvent(ctx, slug, utils.HashToken(in.OrganizerToken), lockedSlots)
	if err != nil {
		return LockEventOutput{}, err
	}
	s.invalidateEventCache(ev.ID)
	locked.LockedSlotStartUTCList = make([]string, 0, len(lockedSlots))
	for _, slot := range lockedSlots {
		locked.LockedSlotStartUTCList = append(locked.LockedSlotStartUTCList, slot.SlotStartUTC)
	}
	return LockEventOutput{Event: locked}, nil
}

func (s *Service) UpdateLockedEvent(ctx context.Context, slug string, in LockEventInput) (LockEventOutput, error) {
	if in.OrganizerToken == "" {
		return LockEventOutput{}, fmt.Errorf("organizer_token is required")
	}

	ev, err := s.repo.GetEventBySlug(ctx, slug)
	if err != nil {
		return LockEventOutput{}, err
	}
	if !ev.IsLocked {
		return LockEventOutput{}, fmt.Errorf("event is not locked")
	}
	if err := s.repo.TouchEventAccess(ctx, ev.ID); err != nil {
		return LockEventOutput{}, err
	}

	eventSlots, err := s.getEventSlotsForEvent(ctx, ev)
	if err != nil {
		return LockEventOutput{}, err
	}

	allowedEnds := make(map[string]string, len(eventSlots))
	for _, slot := range eventSlots {
		allowedEnds[slot.SlotStartUTC] = slot.SlotEndUTC
	}

	selectedRaw := make([]string, 0, len(in.SlotStartsUTC)+1)
	if in.SlotStartUTC != "" {
		selectedRaw = append(selectedRaw, in.SlotStartUTC)
	}
	selectedRaw = append(selectedRaw, in.SlotStartsUTC...)

	seen := map[string]struct{}{}
	lockedSlots := make([]repository.LockedSlot, 0, len(selectedRaw))
	for _, raw := range selectedRaw {
		start, err := time.Parse(time.RFC3339, raw)
		if err != nil {
			return LockEventOutput{}, fmt.Errorf("invalid slot_start_utc")
		}
		startRFC := start.UTC().Format(time.RFC3339)
		if _, ok := seen[startRFC]; ok {
			continue
		}
		seen[startRFC] = struct{}{}
		endRFC, ok := allowedEnds[startRFC]
		if !ok {
			return LockEventOutput{}, fmt.Errorf("slot out of event range")
		}
		lockedSlots = append(lockedSlots, repository.LockedSlot{
			SlotStartUTC: startRFC,
			SlotEndUTC:   endRFC,
		})
	}

	locked, err := s.repo.UpdateLockedSlots(ctx, slug, utils.HashToken(in.OrganizerToken), lockedSlots)
	if err != nil {
		return LockEventOutput{}, err
	}
	s.invalidateEventCache(ev.ID)
	locked.LockedSlotStartUTCList = make([]string, 0, len(lockedSlots))
	for _, slot := range lockedSlots {
		locked.LockedSlotStartUTCList = append(locked.LockedSlotStartUTCList, slot.SlotStartUTC)
	}
	return LockEventOutput{Event: locked}, nil
}

func (s *Service) BuildICSForEvent(ctx context.Context, slug string) (string, string, error) {
	ev, err := s.repo.GetEventBySlug(ctx, slug)
	if err != nil {
		return "", "", err
	}
	if !ev.IsLocked || ev.LockedSlotStartUTC == nil || ev.LockedSlotEndUTC == nil {
		return "", "", errors.New("event is not locked")
	}
	lockedStarts := make([]string, 0, len(ev.LockedSlotStartUTCList)+1)
	if len(ev.LockedSlotStartUTCList) > 0 {
		lockedStarts = append(lockedStarts, ev.LockedSlotStartUTCList...)
	}
	if len(lockedStarts) == 0 && ev.LockedSlotStartUTC != nil {
		lockedStarts = append(lockedStarts, *ev.LockedSlotStartUTC)
	}

	slots := make([]utils.ICSSlot, 0, len(lockedStarts))
	for index, startRaw := range lockedStarts {
		start, err := time.Parse(time.RFC3339, startRaw)
		if err != nil {
			return "", "", err
		}
		end := start.Add(time.Duration(ev.SlotDurationMins) * time.Minute)
		if index == 0 && ev.LockedSlotEndUTC != nil {
			if parsedEnd, endErr := time.Parse(time.RFC3339, *ev.LockedSlotEndUTC); endErr == nil && parsedEnd.After(start) {
				end = parsedEnd
			}
		}
		slots = append(slots, utils.ICSSlot{
			StartUTC: start,
			EndUTC:   end,
		})
	}
	if len(slots) == 0 {
		return "", "", errors.New("event is not locked")
	}
	filename := fmt.Sprintf("%s.ics", ev.Slug)
	return filename, utils.BuildICSMulti(ev.Title, ev.Slug, slots), nil
}

func normalizeEventType(raw string) string {
	switch strings.TrimSpace(strings.ToLower(raw)) {
	case "", eventTypeOneTime:
		return eventTypeOneTime
	case eventTypeRecurring:
		return eventTypeRecurring
	default:
		return ""
	}
}

func normalizeProposedSlots(inputs []ProposedSlotInput, mode string, loc *time.Location, slotDurationMins int) ([]repository.CreateEventSlotInput, string, string, string, string, error) {
	if len(inputs) == 0 {
		return nil, "", "", "", "", fmt.Errorf("proposed_slots must not be empty")
	}

	normalized := make([]normalizedSlot, 0, len(inputs))
	daySeen := map[string]struct{}{}
	daySortMap := map[string]int{}
	dayLabelMap := map[string]string{}
	timeMin := 24 * 60
	timeMax := -1
	const recurringReferenceMonday = "2026-01-05"
	referenceMonday, _ := time.ParseInLocation("2006-01-02", recurringReferenceMonday, loc)

	for _, slot := range inputs {
		hour, minute, err := parseSlotTime(slot.Time)
		if err != nil {
			return nil, "", "", "", "", err
		}
		timeSort := hour*60 + minute

		var dayDate time.Time
		var dayKey string
		var dayLabel string
		var daySort int

		switch mode {
		case eventTypeOneTime:
			if strings.TrimSpace(slot.Date) == "" {
				return nil, "", "", "", "", fmt.Errorf("date is required for one_time events")
			}
			dayDate, err = time.ParseInLocation("2006-01-02", slot.Date, loc)
			if err != nil {
				return nil, "", "", "", "", fmt.Errorf("invalid date: %s", slot.Date)
			}
			today := time.Now().In(loc).Truncate(24 * time.Hour)
			if dayDate.Before(today) {
				return nil, "", "", "", "", fmt.Errorf("date must not be in the past: %s", slot.Date)
			}
			dayKey = dayDate.Format("2006-01-02")
			dayLabel = dayDate.Format("Mon 2006-01-02")
			daySort = 0
		case eventTypeRecurring:
			if slot.Weekday == nil {
				return nil, "", "", "", "", fmt.Errorf("weekday is required for recurring events")
			}
			if *slot.Weekday < 0 || *slot.Weekday > 6 {
				return nil, "", "", "", "", fmt.Errorf("weekday must be between 0 and 6")
			}
			daySort = *slot.Weekday
			dayKey = strconv.Itoa(*slot.Weekday)
			dayLabel = weekdayLabel(*slot.Weekday)
			offsetFromMonday := (*slot.Weekday + 6) % 7
			dayDate = referenceMonday.AddDate(0, 0, offsetFromMonday)
		default:
			return nil, "", "", "", "", fmt.Errorf("event_type must be one_time or recurring")
		}

		daySeen[dayKey] = struct{}{}
		if mode == eventTypeRecurring {
			daySortMap[dayKey] = daySort
		} else {
			daySortMap[dayKey] = 0
		}
		dayLabelMap[dayKey] = dayLabel
		if timeSort < timeMin {
			timeMin = timeSort
		}
		if timeSort > timeMax {
			timeMax = timeSort
		}

		localStart := time.Date(dayDate.Year(), dayDate.Month(), dayDate.Day(), hour, minute, 0, 0, loc)
		localEnd := localStart.Add(time.Duration(slotDurationMins) * time.Minute)
		if localEnd.Year() != localStart.Year() || localEnd.Month() != localStart.Month() || localEnd.Day() != localStart.Day() {
			if !(localEnd.Hour() == 0 && localEnd.Minute() == 0 && localEnd.Second() == 0) {
				return nil, "", "", "", "", fmt.Errorf("slot duration pushes a slot past day end")
			}
		}
		normalized = append(normalized, normalizedSlot{
			repoSlot: repository.CreateEventSlotInput{
				SlotStartUTC: localStart.UTC(),
				SlotEndUTC:   localEnd.UTC(),
				DayKey:       dayKey,
				DayLabel:     dayLabel,
				DaySort:      daySort,
				TimeKey:      fmt.Sprintf("%02d:%02d", hour, minute),
				TimeLabel:    fmt.Sprintf("%02d:%02d", hour, minute),
				TimeSort:     timeSort,
			},
			dayDate:  dayDate,
			timeSort: timeSort,
		})
	}

	if mode == eventTypeOneTime && len(daySeen) > 10 {
		return nil, "", "", "", "", fmt.Errorf("one_time events must not exceed 10 days")
	}

	if mode == eventTypeOneTime {
		type dayItem struct {
			key  string
			date time.Time
		}
		days := make([]dayItem, 0, len(daySeen))
		for key := range daySeen {
			d, _ := time.ParseInLocation("2006-01-02", key, loc)
			days = append(days, dayItem{key: key, date: d})
		}
		sort.Slice(days, func(i, j int) bool { return days[i].date.Before(days[j].date) })
		for idx, d := range days {
			daySortMap[d.key] = idx
		}
	}

	uniqueByStart := map[string]repository.CreateEventSlotInput{}
	for _, slot := range normalized {
		repoSlot := slot.repoSlot
		repoSlot.DaySort = daySortMap[repoSlot.DayKey]
		repoSlot.DayLabel = dayLabelMap[repoSlot.DayKey]
		uniqueByStart[repoSlot.SlotStartUTC.UTC().Format(time.RFC3339)] = repoSlot
	}

	out := make([]repository.CreateEventSlotInput, 0, len(uniqueByStart))
	for _, slot := range uniqueByStart {
		out = append(out, slot)
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].DaySort == out[j].DaySort {
			if out[i].TimeSort == out[j].TimeSort {
				return out[i].SlotStartUTC.Before(out[j].SlotStartUTC)
			}
			return out[i].TimeSort < out[j].TimeSort
		}
		return out[i].DaySort < out[j].DaySort
	})

	minDate := normalized[0].dayDate
	maxDate := normalized[0].dayDate
	for _, slot := range normalized[1:] {
		if slot.dayDate.Before(minDate) {
			minDate = slot.dayDate
		}
		if slot.dayDate.After(maxDate) {
			maxDate = slot.dayDate
		}
	}

	startDate := minDate.Format("2006-01-02")
	endDate := maxDate.Format("2006-01-02")
	dailyStart := formatMinutes(timeMin)
	dailyEnd := formatMinutes(timeMax + slotDurationMins)

	return out, startDate, endDate, dailyStart, dailyEnd, nil
}

func buildAnyTimeSlots(ev models.Event) ([]models.EventSlot, error) {
	loc, err := utils.ParseTimezone(ev.EventTimezone)
	if err != nil {
		return nil, err
	}
	startMins, err := parseDayTimeAllow24(ev.DailyStartTime, false)
	if err != nil {
		return nil, err
	}
	endMins, err := parseDayTimeAllow24(ev.DailyEndTime, true)
	if err != nil {
		return nil, err
	}
	if endMins <= startMins {
		return nil, fmt.Errorf("daily_end_time must be after daily_start_time")
	}
	if endMins-startMins < minSlotDurationMins {
		return nil, fmt.Errorf("daily time range must be at least %d minutes", minSlotDurationMins)
	}
	slotDurationMins := ev.SlotDurationMins
	if slotDurationMins == 0 {
		slotDurationMins = defaultSlotDurationMins
	}

	type dayItem struct {
		key     string
		label   string
		sort    int
		dayDate time.Time
	}
	days := []dayItem{}
	switch ev.EventType {
	case eventTypeOneTime:
		if len(ev.OneTimeDates) == 0 {
			return nil, fmt.Errorf("one_time_dates must not be empty")
		}
		seen := map[string]time.Time{}
		for _, d := range ev.OneTimeDates {
			if strings.TrimSpace(d) == "" {
				continue
			}
			parsed, err := time.ParseInLocation("2006-01-02", d, loc)
			if err != nil {
				return nil, fmt.Errorf("invalid date: %s", d)
			}
			key := parsed.Format("2006-01-02")
			seen[key] = parsed
		}
		keys := make([]string, 0, len(seen))
		for key := range seen {
			keys = append(keys, key)
		}
		sort.Slice(keys, func(i, j int) bool {
			return seen[keys[i]].Before(seen[keys[j]])
		})
		for idx, key := range keys {
			dayDate := seen[key]
			days = append(days, dayItem{
				key:     key,
				label:   dayDate.Format("Mon 2006-01-02"),
				sort:    idx,
				dayDate: dayDate,
			})
		}
	case eventTypeRecurring:
		weekdays := ev.RecurringWeekdays
		if len(weekdays) == 0 {
			weekdays = []int{0, 1, 2, 3, 4, 5, 6}
		}
		seen := map[int]struct{}{}
		for _, w := range weekdays {
			if w < 0 || w > 6 {
				return nil, fmt.Errorf("weekday must be between 0 and 6")
			}
			seen[w] = struct{}{}
		}
		ordered := make([]int, 0, len(seen))
		for w := range seen {
			ordered = append(ordered, w)
		}
		sort.Ints(ordered)
		const recurringReferenceMonday = "2026-01-05"
		referenceMonday, _ := time.ParseInLocation("2006-01-02", recurringReferenceMonday, loc)
		for _, w := range ordered {
			offsetFromMonday := (w + 6) % 7
			dayDate := referenceMonday.AddDate(0, 0, offsetFromMonday)
			days = append(days, dayItem{
				key:     strconv.Itoa(w),
				label:   weekdayLabel(w),
				sort:    w,
				dayDate: dayDate,
			})
		}
	default:
		return nil, fmt.Errorf("event_type must be one_time or recurring")
	}

	out := make([]models.EventSlot, 0)
	for _, day := range days {
		for minutes := startMins; minutes+slotDurationMins <= endMins; minutes += slotStartStepMins {
			hour := minutes / 60
			minute := minutes % 60
			localStart := time.Date(day.dayDate.Year(), day.dayDate.Month(), day.dayDate.Day(), hour, minute, 0, 0, loc)
			localEnd := localStart.Add(time.Duration(slotDurationMins) * time.Minute)
			if localEnd.Year() != localStart.Year() || localEnd.Month() != localStart.Month() || localEnd.Day() != localStart.Day() {
				if !(localEnd.Hour() == 0 && localEnd.Minute() == 0 && localEnd.Second() == 0) {
					return nil, fmt.Errorf("slot duration pushes a slot past day end")
				}
			}
			timeLabel := formatMinutes(minutes)
			out = append(out, models.EventSlot{
				SlotStartUTC: localStart.UTC().Format(time.RFC3339),
				SlotEndUTC:   localEnd.UTC().Format(time.RFC3339),
				DayKey:       day.key,
				DayLabel:     day.label,
				DaySort:      day.sort,
				TimeKey:      timeLabel,
				TimeLabel:    timeLabel,
				TimeSort:     minutes,
			})
		}
	}

	sort.Slice(out, func(i, j int) bool {
		if out[i].DaySort == out[j].DaySort {
			if out[i].TimeSort == out[j].TimeSort {
				return out[i].SlotStartUTC < out[j].SlotStartUTC
			}
			return out[i].TimeSort < out[j].TimeSort
		}
		return out[i].DaySort < out[j].DaySort
	})

	return out, nil
}

func (s *Service) UpsertCalendarConnection(ctx context.Context, in repository.UpsertCalendarConnectionInput) (repository.CalendarConnection, error) {
	return s.repo.UpsertCalendarConnection(ctx, in)
}

func (s *Service) ListCalendarConnections(ctx context.Context, eventID string) ([]repository.CalendarConnection, error) {
	return s.repo.ListCalendarConnections(ctx, eventID)
}

func (s *Service) GetCalendarConnection(ctx context.Context, eventID string, provider string) (repository.CalendarConnection, error) {
	return s.repo.GetCalendarConnection(ctx, eventID, provider)
}

func (s *Service) DeleteCalendarConnection(ctx context.Context, eventID string, provider string) error {
	return s.repo.DeleteCalendarConnection(ctx, eventID, provider)
}

func (s *Service) ReplaceCalendarConnectionCalendars(ctx context.Context, connectionID string, calendars []repository.CalendarConnectionCalendar) error {
	return s.repo.ReplaceCalendarConnectionCalendars(ctx, connectionID, calendars)
}

func (s *Service) ListCalendarConnectionCalendars(ctx context.Context, connectionID string) ([]repository.CalendarConnectionCalendar, error) {
	return s.repo.ListCalendarConnectionCalendars(ctx, connectionID)
}

func (s *Service) UpdateCalendarConnectionSelections(ctx context.Context, connectionID string, conflictCalendarIDs []string, writebackCalendarID string) error {
	return s.repo.UpdateCalendarConnectionSelections(ctx, connectionID, conflictCalendarIDs, writebackCalendarID)
}

func parseSlotTime(raw string) (int, int, error) {
	parts := strings.Split(strings.TrimSpace(raw), ":")
	if len(parts) != 2 {
		return 0, 0, fmt.Errorf("invalid time: %s", raw)
	}
	hour, err := strconv.Atoi(parts[0])
	if err != nil || hour < 0 || hour > 23 {
		return 0, 0, fmt.Errorf("invalid time: %s", raw)
	}
	minute, err := strconv.Atoi(parts[1])
	if err != nil || minute < 0 || minute > 59 {
		return 0, 0, fmt.Errorf("invalid time: %s", raw)
	}
	if minute%slotStartStepMins != 0 {
		return 0, 0, fmt.Errorf("time must be in 15-minute increments")
	}
	return hour, minute, nil
}

func parseDayTimeAllow24(raw string, allow24 bool) (int, error) {
	parts := strings.Split(strings.TrimSpace(raw), ":")
	if len(parts) < 2 || len(parts) > 3 {
		return 0, fmt.Errorf("invalid time: %s", raw)
	}
	hour, err := strconv.Atoi(parts[0])
	if err != nil {
		return 0, fmt.Errorf("invalid time: %s", raw)
	}
	minute, err := strconv.Atoi(parts[1])
	if err != nil {
		return 0, fmt.Errorf("invalid time: %s", raw)
	}
	if hour == 24 && minute == 0 && allow24 {
		return 24 * 60, nil
	}
	if hour < 0 || hour > 23 || minute < 0 || minute > 59 {
		return 0, fmt.Errorf("invalid time: %s", raw)
	}
	if minute%slotStartStepMins != 0 {
		return 0, fmt.Errorf("time must be in 15-minute increments")
	}
	return hour*60 + minute, nil
}

func normalizeSlotDurationMinutes(raw int) (int, error) {
	if raw == 0 {
		return defaultSlotDurationMins, nil
	}
	if raw < minSlotDurationMins {
		return 0, fmt.Errorf("slot_duration_minutes must be at least %d", minSlotDurationMins)
	}
	if raw > maxSlotDurationMins {
		return 0, fmt.Errorf("slot_duration_minutes must be <= %d", maxSlotDurationMins)
	}
	if raw%minSlotDurationMins != 0 {
		return 0, fmt.Errorf("slot_duration_minutes must be in 15-minute increments")
	}
	return raw, nil
}

func weekdayLabel(weekday int) string {
	labels := []string{"Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"}
	if weekday < 0 || weekday >= len(labels) {
		return ""
	}
	return labels[weekday]
}

func formatMinutes(total int) string {
	if total < 0 {
		total = 0
	}
	if total >= 24*60 {
		return "24:00"
	}
	h := total / 60
	m := total % 60
	return fmt.Sprintf("%02d:%02d", h, m)
}
