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
  access_passcode_required?: boolean;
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
  expiration_days?: number;
  background_image_data_url?: string;
  event_type: 'one_time' | 'recurring';
  event_timezone: string;
  slot_duration_minutes?: number;
  allow_if_needed?: boolean;
  anonymous_mode?: boolean;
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
  notification_email?: string;
  notify_on_finalize?: boolean;
};

export type CreateParticipantResponse = {
  participant: Participant;
  edit_token: string;
};

export type UpdateParticipantPayload = {
  name: string;
  edit_token: string;
};

export type UpdateParticipantResponse = {
  participant: Participant;
};

export type ReplaceAvailabilityPayload = {
  timezone: string;
  edit_token: string;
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
  organizer_token: string;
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
  organizer_token: string;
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

export type CalendarOverlayBlock = {
  day_key: string;
  time_key: string;
  slot_start_utc: string;
  slot_end_utc: string;
};

export type CalendarOverlayRequest = {
  ics_text: string;
  event_type: 'one_time' | 'recurring';
  day_keys: string[];
  event_timezone: string;
  slot_duration_minutes: number;
  range_start: string;
  range_end: string;
};

export type CalendarOverlayResponse = {
  privacy_mode: 'busy_free_only';
  parsed_events: number;
  busy_blocks: CalendarOverlayBlock[];
  suggested_slots: CalendarOverlayBlock[];
};

export type CalendarOverlayProvider = 'google' | 'outlook';

export type CalendarOverlayProviderStatus = {
  enabled: boolean;
  status?: 'ready' | 'not_configured' | 'error';
  display_name?: string;
  setup_hint?: string;
  missing_required_env?: string[];
};

export type CalendarOverlayProvidersResponse = {
  providers: Record<CalendarOverlayProvider, CalendarOverlayProviderStatus>;
};

export type CalendarOverlayOAuthStartRequest = {
  event_type: 'one_time' | 'recurring';
  day_keys: string[];
  event_timezone: string;
  slot_duration_minutes: number;
  range_start: string;
  range_end: string;
  event_slug?: string;
  organizer_token?: string;
};

export type CalendarOverlayOAuthStartResponse = {
  authorization_url: string;
  provider: CalendarOverlayProvider;
};

export type CalendarConnectionSummary = {
  provider: CalendarOverlayProvider;
  status: 'active' | 'revoked' | 'error';
  account_email: string;
  connected_at: string;
  updated_at: string;
  token_expires_at: string | null;
  scopes: string[];
  calendar_count: number;
  selected_conflict_calendar_count: number;
  selected_writeback_calendar_id: string;
};

export type CalendarConnectionCalendar = {
  id: string;
  name: string;
  is_primary: boolean;
  selected_for_conflicts: boolean;
  selected_for_writeback: boolean;
};

export type CalendarConnectionsResponse = {
  connections: CalendarConnectionSummary[];
};

export type CalendarConnectionCalendarsResponse = {
  provider: CalendarOverlayProvider;
  connection: CalendarConnectionSummary;
  calendars: CalendarConnectionCalendar[];
};

export type UpdateCalendarConnectionConfigRequest = {
  organizer_token: string;
  conflict_calendar_ids: string[];
  writeback_calendar_id: string;
};

export type CalendarWritebackAttempt = {
  provider: string;
  provider_calendar_id: string;
  provider_event_id: string;
  status: 'pending' | 'success' | 'failed';
  error: string;
  trigger: string;
  slot_start_utc: string;
  slot_end_utc: string;
  created_at: string;
  updated_at: string;
};

export type CalendarWritebackStatus = {
  slug: string;
  feature_enabled: boolean;
  event_locked: boolean;
  writeback_enabled: boolean;
  auto_writeback_on_finalize: boolean;
  preferred_provider: 'auto' | CalendarOverlayProvider;
  updated_at: string;
  last_writeback: CalendarWritebackAttempt | null;
};

export type UpdateCalendarWritebackIntegrationRequest = {
  organizer_token: string;
  writeback_enabled?: boolean;
  auto_writeback_on_finalize?: boolean;
  preferred_provider?: 'auto' | CalendarOverlayProvider;
};

export type TriggerCalendarWritebackRequest = {
  organizer_token: string;
  provider?: 'auto' | CalendarOverlayProvider;
};

export type TriggerCalendarWritebackResponse = {
  status: 'success';
  writeback: CalendarWritebackAttempt;
};

export type WebhookConfigRequest = {
  organizer_token: string;
  url: string;
  enabled?: boolean;
};

export type WebhookStatus = {
  slug: string;
  configured: boolean;
  enabled: boolean;
  url: string;
  delivery_count: number;
  last_event: string;
  last_status: string;
  last_http_status: number;
  last_error: string;
  last_delivered_at: string | null;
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
  proposed_slots?: Array<{
    date?: string;
    weekday?: number;
    time: string;
  }>;
};

export type CreateGroupEventResponse = CreateEventResponse & {
  group_slug: string;
};

export type TrafficGateStatus = {
  rolling_30d_unique_visitors: number;
  ads_min_unique_visitors_30d: number;
  ads_enabled: boolean;
  pricing_experiment_variant: string;
  as_of: string;
};
