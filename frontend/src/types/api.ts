export type EventRecord = {
  id: string;
  slug: string;
  title: string;
  background_image_data_url?: string;
  event_type: 'one_time' | 'recurring';
  event_timezone: string;
  slot_duration_minutes: number;
  allow_if_needed: boolean;
  anonymous_mode: boolean;
  require_contact?: boolean;
  contact_label?: string;
  require_comment?: boolean;
  comment_label?: string;
  access_passcode_required?: boolean;
  any_time?: boolean;
  one_time_dates?: string[];
  recurring_weekdays?: number[];
  start_date: string;
  end_date: string;
  daily_start_time: string;
  daily_end_time: string;
  is_locked: boolean;
  locked_slot_start_utc: string | null;
  locked_slot_end_utc: string | null;
  locked_slot_start_utc_list?: string[];
  created_at: string;
  expires_at: string;
  last_accessed_at?: string;
};

export type Participant = {
  id: string;
  event_id: string;
  name: string;
  timezone: string;
  contact_value?: string;
  organizer_note?: string;
  anonymous?: boolean;
  created_at: string;
};

export type HeatmapSlot = {
  slot_start_utc: string;
  slot_end_utc: string;
  count: number;
  available_count?: number;
  if_needed_count?: number;
  cannot_make_count?: number;
};

export type EventSlot = {
  slot_start_utc: string;
  slot_end_utc: string;
  day_key: string;
  day_label: string;
  day_sort: number;
  time_key: string;
  time_label: string;
  time_sort: number;
};

export type EventView = {
  event: EventRecord;
  event_slots: EventSlot[];
  participants: Participant[];
  participant_count?: number;
  heatmap: HeatmapSlot[];
  my_availability: string[];
  my_if_needed_availability?: string[];
  my_cannot_make_availability?: string[];
  slot_votes?: Record<
    string,
    Array<{
      participant_id: string;
      name: string;
      anonymous: boolean;
    }>
  >;
  is_organizer_view?: boolean;
};

export type CompactEventView = EventView & {
  is_organizer_view?: false;
};

export type OrganizerEventView = EventView & {
  is_organizer_view: true;
};

export type TopSlotSummary = {
  slot_start_utc: string;
  slot_end_utc: string;
  day_label: string;
  time_label: string;
  available_count: number;
  if_needed_count: number;
  cannot_make_count: number;
  fit_percent: number;
  risk_percent: number;
  score: number;
  confidence: 'high' | 'medium' | 'low';
};

export type TopSlotsResponse = {
  event_slug: string;
  participant_count: number;
  min_votes: number;
  ready: boolean;
  responses_needed: number;
  limit: number;
  top_slots: TopSlotSummary[];
};

export type ShareMessageVariant = 'invite' | 'reminder' | 'final_answer';

export type ShareMessageRequest = {
  locale?: string;
  variant?: ShareMessageVariant;
};

export type ShareMessageResponse = {
  event_slug: string;
  event_title: string;
  variant: ShareMessageVariant;
  locale: string;
  share_url: string;
  participant_count: number;
  is_locked: boolean;
  text: string;
};

export type FinalAnswerSlotModel = {
  slot_start_utc: string;
  slot_end_utc: string;
  day_label: string;
  time_label: string;
  available_count: number;
  if_needed_count: number;
  cannot_make_count: number;
  total_votes: number;
};

export type FinalAnswerCardModel = {
  event_slug: string;
  event_title: string;
  event_timezone: string;
  participant_count: number;
  is_locked: boolean;
  has_final_slot: boolean;
  locked_without_slot: boolean;
  share_url: string;
  final_slots: FinalAnswerSlotModel[];
};

export type EventLongPollResponse = {
  updated: boolean;
  reason: 'event_updated' | 'timeout';
  server_time: string;
  revision: number;
  client_hint_retry_ms?: number;
  client_hint_timeout_ms?: number;
  degraded_mode_recommended?: boolean;
};

export type CreateEventPayload = {
  title: string;
  custom_slug?: string;
  access_passcode?: string;
  turnstile_token?: string;
  expiration_days?: number;
  background_image_data_url?: string;
  event_type: 'one_time' | 'recurring';
  event_timezone: string;
  slot_duration_minutes?: number;
  allow_if_needed?: boolean;
  anonymous_mode?: boolean;
  require_contact?: boolean;
  contact_label?: string;
  require_comment?: boolean;
  comment_label?: string;
  any_time?: boolean;
  start_date?: string;
  end_date?: string;
  one_time_dates?: string[];
  recurring_weekdays?: number[];
  daily_start_time?: string;
  daily_end_time?: string;
  proposed_slots: Array<{
    date?: string;
    weekday?: number;
    time: string;
  }>;
};

export type SlugAvailabilityResponse = {
  slug: string;
  available: boolean;
};

export type CreateEventResponse = {
  slug: string;
  organizer_token: string;
  share_url: string;
  event: EventRecord;
};

export type CreateParticipantPayload = {
  name: string;
  timezone: string;
  anonymous?: boolean;
  access_passcode?: string;
  organizer_token?: string;
  turnstile_token?: string;
  contact_value?: string;
  organizer_note?: string;
};

export type CreateParticipantResponse = {
  participant: Participant;
  edit_token: string;
};

export type UpdateParticipantPayload = {
  name: string;
  edit_token?: string;
};

export type UpdateParticipantResponse = {
  participant: Participant;
};

export type ReplaceAvailabilityPayload = {
  timezone: string;
  edit_token?: string;
  slot_start_utc: string[];
  if_needed_slot_start_utc?: string[];
  cannot_make_slot_start_utc?: string[];
};

export type ReplaceAvailabilityResponse = {
  updated_slots: number;
  heatmap: HeatmapSlot[];
};

export type TemplateSummary = {
  id: string;
  name: string;
  description: string;
  suggested_title: string;
  event_type: 'one_time' | 'recurring';
  event_timezone: string;
  slot_duration_minutes: number;
  proposed_slots: Array<{
    date?: string;
    weekday?: number;
    time: string;
  }>;
};

export type DuplicateEventRequest = {
  title?: string;
  organizer_token?: string;
};

export type DuplicateEventResponse = CreateEventResponse & {
  source_slug: string;
};

export type UpdateEventRequest = {
  organizer_token?: string;
  title: string;
};

export type UpdateEventResponse = {
  event: EventRecord;
};

export type FeedbackCategory = 'confusing' | 'feature_request' | 'broken';
export type FeedbackSentiment = 'easy' | 'confusing' | 'broken';
export type FeedbackSourceSurface = 'create_page' | 'event_page' | 'promo_page';
export type FeedbackSourceMoment = 'manual_footer' | 'create_success' | 'vote_success' | 'finalize_success';
export type FeedbackViewportClass = 'mobile' | 'tablet' | 'desktop';
export type FeedbackEventState = 'open' | 'locked';

export type FeedbackSubmissionRequest = {
  category?: FeedbackCategory;
  sentiment?: FeedbackSentiment;
  message?: string;
  turnstile_token?: string;
  source_surface: FeedbackSourceSurface;
  source_moment: FeedbackSourceMoment;
  event_slug?: string;
  is_organizer_view: boolean;
  locale: string;
  theme: string;
  viewport_class: FeedbackViewportClass;
  event_state?: FeedbackEventState;
};

export type FeedbackSubmissionResponse = {
  status: 'recorded';
};

export type ReminderConfig = {
  organizer_token?: string;
  deadline_utc: string;
  cadence?: string;
  enabled?: boolean;
};

export type ReminderStatus = {
  slug: string;
  configured: boolean;
  enabled: boolean;
  status: 'none' | 'scheduled' | 'due_soon' | 'overdue';
  non_respondent_count: number;
  sent_count: number;
  last_sent_at: string | null;
  deadline_utc: string;
  cadence: string;
  in_app_reminder_supported: boolean;
};

export type GroupSummary = {
  slug: string;
  name: string;
  description: string;
  default_event_type: 'one_time' | 'recurring';
  event_timezone: string;
  slot_duration_minutes: number;
  allow_if_needed: boolean;
  proposed_slots: Array<{
    date?: string;
    weekday?: number;
    time: string;
  }>;
  event_count: number;
  last_event_slug: string;
  created_at: string;
};

export type GroupHistoryEvent = {
  slug: string;
  title: string;
  event_type: 'one_time' | 'recurring';
  is_locked: boolean;
  participant_count: number;
  created_at: string;
  last_accessed_at: string;
};

export type CreateGroupRequest = {
  name: string;
  description?: string;
  default_event_type?: 'one_time' | 'recurring';
  event_timezone?: string;
  slot_duration_minutes?: number;
  allow_if_needed?: boolean;
  turnstile_token?: string;
  proposed_slots?: Array<{
    date?: string;
    weekday?: number;
    time: string;
  }>;
};

export type CreateGroupResponse = {
  group: GroupSummary;
};

export type CreateGroupEventRequest = {
  title?: string;
  event_type?: 'one_time' | 'recurring';
  event_timezone?: string;
  slot_duration_minutes?: number;
  allow_if_needed?: boolean;
  turnstile_token?: string;
  proposed_slots?: Array<{
    date?: string;
    weekday?: number;
    time: string;
  }>;
};

export type CreateGroupEventResponse = CreateEventResponse & {
  group_slug: string;
};
