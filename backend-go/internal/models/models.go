package models

import "time"

type Event struct {
	ID                     string    `json:"id"`
	Slug                   string    `json:"slug"`
	Title                  string    `json:"title"`
	BackgroundImageDataURL string    `json:"background_image_data_url,omitempty"`
	EventType              string    `json:"event_type"`
	EventTimezone          string    `json:"event_timezone"`
	SlotDurationMins       int       `json:"slot_duration_minutes"`
	AllowIfNeeded          bool      `json:"allow_if_needed"`
	AnonymousMode          bool      `json:"anonymous_mode"`
	RequireContact         bool      `json:"require_contact"`
	ContactLabel           string    `json:"contact_label"`
	RequireComment         bool      `json:"require_comment"`
	CommentLabel           string    `json:"comment_label"`
	AnyTime                bool      `json:"any_time"`
	OneTimeDates           []string  `json:"one_time_dates,omitempty"`
	RecurringWeekdays      []int     `json:"recurring_weekdays,omitempty"`
	AccessPasscodeHash     string    `json:"-"`
	AccessPasscodeRequired bool      `json:"access_passcode_required"`
	StartDate              string    `json:"start_date"`
	EndDate                string    `json:"end_date"`
	DailyStartTime         string    `json:"daily_start_time"`
	DailyEndTime           string    `json:"daily_end_time"`
	IsLocked               bool      `json:"is_locked"`
	LockedSlotStartUTC     *string   `json:"locked_slot_start_utc"`
	LockedSlotEndUTC       *string   `json:"locked_slot_end_utc"`
	LockedSlotStartUTCList []string  `json:"locked_slot_start_utc_list,omitempty"`
	CreatedAt              time.Time `json:"created_at"`
	ExpiresAt              time.Time `json:"expires_at"`
	LastAccessedAt         time.Time `json:"last_accessed_at"`
}

type Participant struct {
	ID                string    `json:"id"`
	EventID           string    `json:"event_id"`
	Name              string    `json:"name"`
	Timezone          string    `json:"timezone"`
	ContactValue      string    `json:"contact_value,omitempty"`
	OrganizerNote     string    `json:"organizer_note,omitempty"`
	NotificationEmail string    `json:"-"`
	NotifyOnFinalize  bool      `json:"-"`
	CreatedAt         time.Time `json:"created_at"`
}

type HeatmapSlot struct {
	SlotStartUTC    string `json:"slot_start_utc"`
	SlotEndUTC      string `json:"slot_end_utc"`
	Count           int    `json:"count"`
	AvailableCount  int    `json:"available_count"`
	IfNeededCount   int    `json:"if_needed_count"`
	CannotMakeCount int    `json:"cannot_make_count"`
}

type EventSlot struct {
	SlotStartUTC string `json:"slot_start_utc"`
	SlotEndUTC   string `json:"slot_end_utc"`
	DayKey       string `json:"day_key"`
	DayLabel     string `json:"day_label"`
	DaySort      int    `json:"day_sort"`
	TimeKey      string `json:"time_key"`
	TimeLabel    string `json:"time_label"`
	TimeSort     int    `json:"time_sort"`
}
