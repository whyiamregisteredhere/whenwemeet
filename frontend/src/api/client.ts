import type {
  CompactEventView,
  CreateGroupEventRequest,
  CreateGroupEventResponse,
  CreateGroupRequest,
  CreateGroupResponse,
  CreateEventPayload,
  CreateEventResponse,
  SlugAvailabilityResponse,
  CreateParticipantPayload,
  CreateParticipantResponse,
  DuplicateEventRequest,
  DuplicateEventResponse,
  EventLongPollResponse,
  EventView,
  FinalAnswerCardModel,
  FeedbackSubmissionRequest,
  FeedbackSubmissionResponse,
  GroupHistoryEvent,
  GroupSummary,
  OrganizerEventView,
  ReminderConfig,
  ReminderStatus,
  ShareMessageRequest,
  ShareMessageResponse,
  TopSlotsResponse,
  UpdateEventRequest,
  UpdateEventResponse,
  ReplaceAvailabilityPayload,
  ReplaceAvailabilityResponse,
  TemplateSummary,
  UpdateParticipantPayload,
  UpdateParticipantResponse
} from '../types/api';

function detectLocalDevApiBase(): string {
  if (typeof window === 'undefined') {
    return '';
  }
  if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent)) {
    return '';
  }

  const { protocol, hostname, port } = window.location;
  const isLocalhost = hostname === '127.0.0.1' || hostname === 'localhost';
  if (!isLocalhost || !protocol.startsWith('http')) {
    return '';
  }

  if (!port || port === '8080') {
    return '';
  }

  return `${protocol}//${hostname}:8080`;
}

const API_BASE = ((import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '') || detectLocalDevApiBase()).replace(/\/$/, '');

export const __testing = {
  detectLocalDevApiBase
};

export class ApiError extends Error {
  status: number;
  retryAfterMs?: number;
  details?: Record<string, unknown>;
  constructor(message: string, status: number, retryAfterMs?: number, details?: Record<string, unknown>) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.retryAfterMs = retryAfterMs;
    this.details = details;
  }
}

// The Cloudflare API reads organizer credentials from this header (or an HttpOnly cookie that
// some browsers drop); the body field is kept for the self-hosted Go backend.
function organizerHeaders(organizerToken?: string): Record<string, string> {
  return organizerToken ? { 'X-Organizer-Token': organizerToken } : {};
}

export function fallbackErrorMessage(status: number): string {
  if (status === 429) return 'Too many requests. Please wait a moment and try again.';
  if (status >= 500) return 'Something went wrong on our side. Please try again.';
  if (status === 404) return 'Not found.';
  return `Request failed (HTTP ${status}). Please try again.`;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers || {})
    }
  });

  if (!res.ok) {
    const body = await res.text();
    const retryAfterRaw = res.headers.get('Retry-After');
    let retryAfterMs: number | undefined;
    if (retryAfterRaw) {
      const retryAfterSeconds = Number.parseFloat(retryAfterRaw);
      if (Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 0) {
        retryAfterMs = Math.round(retryAfterSeconds * 1000);
      }
    }
    // Never show a raw response body: an edge/worker failure returns a full HTML error page.
    let message = fallbackErrorMessage(res.status);
    let details: Record<string, unknown> | undefined;
    try {
      const parsed = JSON.parse(body);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const apiMessage = parsed.error || parsed.detail;
        if (typeof apiMessage === 'string' && apiMessage.trim()) {
          message = apiMessage;
        }
        details = parsed as Record<string, unknown>;
      }
    } catch {
      // Non-JSON body (HTML error page, proxy error): keep the generic message.
    }
    throw new ApiError(message, res.status, retryAfterMs, details);
  }

  const text = await res.text();
  if (!text) {
    return {} as T;
  }
  return JSON.parse(text) as T;
}

export function createEvent(payload: CreateEventPayload): Promise<CreateEventResponse> {
  return request('/api/events', {
    method: 'POST',
    body: JSON.stringify(payload)
  });
}

export function submitFeedback(payload: FeedbackSubmissionRequest): Promise<FeedbackSubmissionResponse> {
  return request('/api/feedback', {
    method: 'POST',
    body: JSON.stringify(payload)
  });
}

export function getEventSlugAvailability(slug: string): Promise<SlugAvailabilityResponse> {
  const params = new URLSearchParams({ slug });
  return request(`/api/events/slug-availability?${params.toString()}`);
}

type GetEventOptions = {
  participantId?: string;
  editToken?: string;
  organizerToken?: string;
  viewMode?: 'auto' | 'compact' | 'expanded';
};

export function getEvent(slug: string, options?: GetEventOptions): Promise<EventView> {
  const headers: Record<string, string> = {};
  if (options?.participantId) {
    headers['X-Participant-Id'] = options.participantId;
  }
  if (options?.editToken) {
    headers['X-Edit-Token'] = options.editToken;
  }
  if (options?.organizerToken) {
    headers['X-Organizer-Token'] = options.organizerToken;
  }
  const params = new URLSearchParams();
  if (options?.viewMode) {
    params.set('view', options.viewMode);
  }
  const query = params.toString();
  return request(`/api/events/${slug}${query ? `?${query}` : ''}`, {
    headers
  });
}

type GetEventViewOptions = {
  participantId?: string;
  editToken?: string;
  organizerToken?: string;
};

export function getEventView(
  slug: string,
  view: 'compact',
  options?: GetEventViewOptions
): Promise<CompactEventView>;
export function getEventView(
  slug: string,
  view: 'organizer',
  options?: GetEventViewOptions
): Promise<OrganizerEventView>;
export function getEventView(
  slug: string,
  view: 'compact' | 'organizer',
  options?: GetEventViewOptions
): Promise<CompactEventView | OrganizerEventView> {
  const headers: Record<string, string> = {};
  if (options?.participantId) {
    headers['X-Participant-Id'] = options.participantId;
  }
  if (options?.editToken) {
    headers['X-Edit-Token'] = options.editToken;
  }
  if (view === 'organizer' && options?.organizerToken) {
    headers['X-Organizer-Token'] = options.organizerToken;
  }
  return request(`/api/events/${slug}`, {
    headers
  });
}

export function getTopSlots(slug: string, options?: { minVotes?: number; limit?: number }): Promise<TopSlotsResponse> {
  const params = new URLSearchParams();
  if (typeof options?.minVotes === 'number' && Number.isFinite(options.minVotes) && options.minVotes > 0) {
    params.set('min_votes', String(Math.floor(options.minVotes)));
  }
  if (typeof options?.limit === 'number' && Number.isFinite(options.limit) && options.limit > 0) {
    params.set('limit', String(Math.floor(options.limit)));
  }
  const query = params.toString();
  return request(`/api/events/${slug}/top-slots${query ? `?${query}` : ''}`);
}

export function shareMessage(slug: string, payload: ShareMessageRequest): Promise<ShareMessageResponse> {
  return request(`/api/events/${slug}/share-message`, {
    method: 'POST',
    body: JSON.stringify(payload)
  });
}

export function getFinalAnswerCard(slug: string): Promise<FinalAnswerCardModel> {
  return request(`/api/events/${slug}/final-answer-card`);
}

type WaitForEventUpdateOptions = {
  timeoutMs?: number;
  sinceRevision?: number;
  signal?: AbortSignal;
};

export function waitForEventUpdate(slug: string, options: WaitForEventUpdateOptions = {}): Promise<EventLongPollResponse> {
  const params = new URLSearchParams();
  if (typeof options.timeoutMs === 'number' && Number.isFinite(options.timeoutMs)) {
    params.set('timeout_ms', String(Math.round(options.timeoutMs)));
  }
  if (typeof options.sinceRevision === 'number' && Number.isFinite(options.sinceRevision) && options.sinceRevision >= 0) {
    params.set('since_revision', String(Math.floor(options.sinceRevision)));
  }
  const query = params.toString();
  const encodedSlug = encodeURIComponent(slug);
  return request(`/api/events/${encodedSlug}/long-poll${query ? `?${query}` : ''}`, {
    signal: options.signal
  });
}

export function getTemplates(): Promise<{ templates: TemplateSummary[] }> {
  return request('/api/templates');
}

export function createGroup(payload: CreateGroupRequest): Promise<CreateGroupResponse> {
  return request('/api/groups', {
    method: 'POST',
    body: JSON.stringify(payload)
  });
}

export function getGroup(groupSlug: string): Promise<{ group: GroupSummary; recent_events: GroupHistoryEvent[] }> {
  return request(`/api/groups/${groupSlug}`);
}

export function createGroupEvent(groupSlug: string, payload: CreateGroupEventRequest = {}): Promise<CreateGroupEventResponse> {
  return request(`/api/groups/${groupSlug}/events`, {
    method: 'POST',
    body: JSON.stringify(payload)
  });
}

export function getGroupHistory(groupSlug: string, eventType?: 'one_time' | 'recurring'): Promise<{ group: GroupSummary; events: GroupHistoryEvent[] }> {
  const suffix = eventType ? `?event_type=${eventType}` : '';
  return request(`/api/groups/${groupSlug}/history${suffix}`);
}

export function createParticipant(
  slug: string,
  payload: CreateParticipantPayload,
  options?: { organizerToken?: string }
): Promise<CreateParticipantResponse> {
  return request<Record<string, unknown>>(`/api/events/${slug}/participants`, {
    method: 'POST',
    headers: options?.organizerToken ? { 'X-Organizer-Token': options.organizerToken } : undefined,
    body: JSON.stringify(payload)
  }).then((response) => {
    const nestedParticipant = response.participant;
    const editToken = typeof response.edit_token === 'string' ? response.edit_token : '';
    if (nestedParticipant && typeof nestedParticipant === 'object' && editToken) {
      return response as unknown as CreateParticipantResponse;
    }

    const participantId = typeof response.id === 'string' ? response.id : '';
    if (participantId && editToken) {
      return {
        participant: {
          id: participantId,
          event_id: typeof response.event_id === 'string' ? response.event_id : '',
          name: typeof response.name === 'string' ? response.name : payload.name,
          timezone: typeof response.timezone === 'string' ? response.timezone : payload.timezone,
          contact_value: typeof response.contact_value === 'string' ? response.contact_value : payload.contact_value,
          organizer_note: typeof response.organizer_note === 'string' ? response.organizer_note : payload.organizer_note,
          anonymous: typeof response.anonymous === 'boolean' ? response.anonymous : Boolean(payload.anonymous),
          created_at: typeof response.created_at === 'string' ? response.created_at : ''
        },
        edit_token: editToken
      };
    }

    throw new Error('Invalid participant response');
  });
}

export function updateParticipant(
  slug: string,
  participantId: string,
  payload: UpdateParticipantPayload
): Promise<UpdateParticipantResponse> {
  return request(`/api/events/${slug}/participants/${participantId}`, {
    method: 'PATCH',
    body: JSON.stringify(payload)
  });
}

export function replaceAvailability(
  slug: string,
  participantId: string,
  payload: ReplaceAvailabilityPayload,
  init?: RequestInit
): Promise<ReplaceAvailabilityResponse> {
  // Send credentials as headers too: the Cloudflare API does not read the body token, and
  // the HttpOnly cookie can be missing (in-app browsers, blocked cookies, plain-http hosts).
  const headers: Record<string, string> = { ...((init?.headers as Record<string, string>) || {}) };
  if (payload.edit_token) {
    headers['X-Participant-Id'] = participantId;
    headers['X-Edit-Token'] = payload.edit_token;
  }
  return request(`/api/events/${slug}/participants/${participantId}/availability`, {
    ...init,
    method: 'PUT',
    headers,
    body: JSON.stringify(payload)
  });
}

export function hideParticipantEvent(
  slug: string,
  participantId: string,
  editToken?: string
): Promise<{ status: string }> {
  return request(`/api/events/${slug}/participants/${participantId}/hide`, {
    method: 'POST',
    headers: editToken ? { 'X-Participant-Id': participantId, 'X-Edit-Token': editToken } : undefined,
    body: JSON.stringify(editToken ? { edit_token: editToken } : {})
  });
}

export function lockEvent(
  slug: string,
  organizerToken: string | undefined,
  slotStartsUTC: string[],
  options?: { idempotencyKey?: string }
): Promise<{ event: { locked_slot_start_utc: string | null; locked_slot_end_utc: string | null; locked_slot_start_utc_list?: string[]; is_locked: boolean } }> {
  const headers: Record<string, string> = organizerHeaders(organizerToken);
  const idempotencyKey = options?.idempotencyKey?.trim();
  if (idempotencyKey) {
    headers['X-Idempotency-Key'] = idempotencyKey;
  }
  return request(`/api/events/${slug}/lock`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      ...(organizerToken ? { organizer_token: organizerToken } : {}),
      slot_start_utc_list: slotStartsUTC
    })
  });
}

export function updateLockedEvent(
  slug: string,
  organizerToken: string | undefined,
  slotStartsUTC: string[],
  options?: { idempotencyKey?: string }
): Promise<{ event: { locked_slot_start_utc: string | null; locked_slot_end_utc: string | null; locked_slot_start_utc_list?: string[]; is_locked: boolean } }> {
  const headers: Record<string, string> = organizerHeaders(organizerToken);
  const idempotencyKey = options?.idempotencyKey?.trim();
  if (idempotencyKey) {
    headers['X-Idempotency-Key'] = idempotencyKey;
  }
  return request(`/api/events/${slug}/lock`, {
    method: 'PUT',
    headers,
    body: JSON.stringify({
      ...(organizerToken ? { organizer_token: organizerToken } : {}),
      slot_start_utc_list: slotStartsUTC
    })
  });
}

export function duplicateEvent(slug: string, payload: DuplicateEventRequest = {}): Promise<DuplicateEventResponse> {
  return request(`/api/events/${slug}/duplicate`, {
    method: 'POST',
    body: JSON.stringify(payload)
  });
}

export function updateEvent(
  slug: string,
  payload: UpdateEventRequest,
  organizerToken?: string
): Promise<UpdateEventResponse> {
  return request(`/api/events/${slug}`, {
    method: 'PATCH',
    headers: organizerHeaders(organizerToken),
    body: JSON.stringify({
      ...payload,
      ...(organizerToken ? { organizer_token: organizerToken } : {})
    })
  });
}

export function updateReminderConfig(slug: string, payload: ReminderConfig): Promise<ReminderStatus> {
  return request(`/api/events/${slug}/reminders`, {
    method: 'PATCH',
    body: JSON.stringify(payload)
  });
}

export function sendReminderNudge(slug: string, organizerToken?: string): Promise<{ status: string; sent_count: number; non_respondents_notified: number }> {
  return request(`/api/events/${slug}/reminders/send`, {
    method: 'POST',
    body: JSON.stringify(organizerToken ? { organizer_token: organizerToken } : {})
  });
}

export function getReminderStatus(slug: string, organizerToken?: string): Promise<ReminderStatus> {
  return request(`/api/events/${slug}/reminders/status`, {
    headers: organizerToken
      ? {
          'X-Organizer-Token': organizerToken
        }
      : undefined
  });
}

export function deleteEvent(slug: string, organizerToken?: string): Promise<void> {
  return request(`/api/events/${slug}`, {
    method: 'DELETE',
    headers: organizerHeaders(organizerToken),
    body: JSON.stringify(organizerToken ? { organizer_token: organizerToken } : {})
  });
}

export function restoreOrganizerAccess(slug: string, token: string): Promise<{ status: string; slug: string }> {
  return request(`/api/events/${encodeURIComponent(slug)}/restore-organizer`, {
    method: 'POST',
    body: JSON.stringify({ token })
  });
}

export function resultsImageUrl(slug: string): string {
  return `${API_BASE}/api/events/${slug}/results.png`;
}

export async function fetchResultsImage(slug: string): Promise<Blob> {
  const res = await fetch(resultsImageUrl(slug), {
    headers: {
      Accept: 'image/png'
    }
  });
  if (!res.ok) {
    const body = await res.text();
    try {
      const parsed = JSON.parse(body);
      const message = parsed.error || parsed.detail || `HTTP ${res.status}`;
      throw new Error(message);
    } catch {
      throw new Error(body || `HTTP ${res.status}`);
    }
  }
  return res.blob();
}

export function icsUrl(slug: string): string {
  return `${API_BASE}/api/events/${slug}/ics`;
}

export function eventUpdatesUrl(slug: string): string {
  const encodedSlug = encodeURIComponent(slug);
  return `${API_BASE}/api/events/${encodedSlug}/stream`;
}
