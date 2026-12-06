import type {
  CompactEventView,
  CreateEventPayload,
  CreateEventResponse,
  SlugAvailabilityResponse,
  CreateParticipantPayload,
  CreateParticipantResponse,
  DuplicateEventRequest,
  DuplicateEventResponse,
  EventLongPollResponse,
  EventView,
  OrganizerEventView,
  UpdateEventRequest,
  UpdateEventResponse,
  ReplaceAvailabilityPayload,
  ReplaceAvailabilityResponse,
  TemplateSummary,
  UpdateParticipantPayload,
  UpdateParticipantResponse
} from '../types/api';

// The API is served from the same origin as the app (Cloudflare Pages Functions). In local
// development, Vite proxies /api to `wrangler pages dev` (see vite.config.ts).
const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');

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

// The API reads organizer credentials from this header (or an HttpOnly cookie that some
// browsers drop), never from the body.
function organizerHeaders(organizerToken?: string): Record<string, string> {
  return organizerToken ? { 'X-Organizer-Token': organizerToken } : {};
}

function participantHeaders(participantId: string, editToken?: string): Record<string, string> {
  return editToken ? { 'X-Participant-Id': participantId, 'X-Edit-Token': editToken } : {};
}

// The API reads the Turnstile token from the X-Turnstile-Token header (functions/api/_helpers.js
// verifyTurnstile), before it parses the body. Moves it out of the payload into that header.
function withTurnstileHeader<T extends { turnstile_token?: string }>(
  payload: T
): { headers: Record<string, string>; body: Omit<T, 'turnstile_token'> } {
  const { turnstile_token: token, ...body } = payload;
  return { headers: token ? { 'X-Turnstile-Token': token } : {}, body };
}

function fallbackErrorMessage(status: number): string {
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
  const { headers, body } = withTurnstileHeader(payload);
  return request('/api/events', {
    method: 'POST',
    headers,
    body: JSON.stringify(body)
  });
}

/** Creates an event from the Telegram Mini App; the group card (if any) becomes the event card. */
export function createTelegramEvent(
  payload: CreateEventPayload,
  telegram: { initData: string; setupId?: string }
): Promise<CreateEventResponse & { posted_to_group: boolean }> {
  const { custom_slug: _slug, turnstile_token: _turnstile, ...fields } = payload;
  return request('/api/telegram/create', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...fields, init_data: telegram.initData, setup_id: telegram.setupId || undefined })
  });
}

/** "Plan the next one" on a decided group card: the same event a week or more later, posted to the group. */
export function planNextTelegramEvent(initData: string, slug: string): Promise<CreateEventResponse & { posted_to_group: boolean }> {
  return request('/api/telegram/next', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ init_data: initData, slug })
  });
}

/** What the /whenwemeet card this form was opened from is for. Fails for anyone but its creator. */
export function getTelegramSetup(initData: string, setupId: string): Promise<{ title: string; in_group: boolean }> {
  return request('/api/telegram/setup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ init_data: initData, setup_id: setupId })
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

export function createParticipant(
  slug: string,
  payload: CreateParticipantPayload,
  options?: { organizerToken?: string }
): Promise<CreateParticipantResponse> {
  const { headers, body } = withTurnstileHeader(payload);
  return request<Record<string, unknown>>(`/api/events/${slug}/participants`, {
    method: 'POST',
    headers: { ...headers, ...organizerHeaders(options?.organizerToken) },
    body: JSON.stringify(body)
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
  const { edit_token: editToken, ...body } = payload;
  return request(`/api/events/${slug}/participants/${participantId}`, {
    method: 'PATCH',
    headers: participantHeaders(participantId, editToken),
    body: JSON.stringify(body)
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
  const { organizer_token: organizerToken, ...body } = payload;
  return request(`/api/events/${slug}/duplicate`, {
    method: 'POST',
    headers: organizerHeaders(organizerToken),
    body: JSON.stringify(body)
  });
}

export function updateEvent(
  slug: string,
  payload: UpdateEventRequest,
  organizerToken?: string
): Promise<UpdateEventResponse> {
  const { organizer_token: payloadToken, ...body } = payload;
  return request(`/api/events/${slug}`, {
    method: 'PATCH',
    headers: organizerHeaders(organizerToken || payloadToken),
    body: JSON.stringify(body)
  });
}

// Changes which days the poll offers; votes on days that stay are kept (functions/api/events/[slug]/days.js).
export function updateEventDays(
  slug: string,
  body: { one_time_dates: string[] } | { recurring_weekdays: number[] },
  organizerToken?: string
): Promise<{ ok: true; one_time_dates: string[]; recurring_weekdays: number[] }> {
  return request(`/api/events/${slug}/days`, {
    method: 'PUT',
    headers: organizerHeaders(organizerToken),
    body: JSON.stringify(body)
  });
}

export function deleteEvent(slug: string, organizerToken?: string): Promise<void> {
  return request(`/api/events/${slug}`, {
    method: 'DELETE',
    headers: organizerHeaders(organizerToken),
    body: JSON.stringify(organizerToken ? { organizer_token: organizerToken } : {})
  });
}

// The token from the organizer link goes in the body: the device opening the link usually has
// no organizer cookie yet. A valid token sets that cookie.
export function restoreOrganizerAccess(slug: string, token: string): Promise<{ status: 'restored'; slug: string }> {
  return request(`/api/events/${encodeURIComponent(slug)}/restore-organizer`, {
    method: 'POST',
    body: JSON.stringify({ token })
  });
}

export function icsUrl(slug: string): string {
  return `${API_BASE}/api/events/${slug}/ics`;
}

