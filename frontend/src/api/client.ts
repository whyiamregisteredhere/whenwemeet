import type {
  CreateEventPayload,
  CreateEventResponse,
  CreateParticipantPayload,
  CreateParticipantResponse,
  EventView,
  ReplaceAvailabilityPayload,
  ReplaceAvailabilityResponse,
  UpdateParticipantPayload,
  UpdateParticipantResponse
} from '../types/api';

const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers || {})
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

type GetEventOptions = {
  participantId?: string;
  editToken?: string;
  organizerToken?: string;
};

export function getEvent(slug: string, options?: GetEventOptions): Promise<EventView> {
  const query = new URLSearchParams();
  if (options?.participantId && options?.editToken) {
    query.set('participant_id', options.participantId);
    query.set('edit_token', options.editToken);
  }
  if (options?.organizerToken) {
    query.set('organizer_token', options.organizerToken);
  }
  const suffix = query.toString() ? `?${query.toString()}` : '';
  return request(`/api/events/${slug}${suffix}`);
}

export function createParticipant(
  slug: string,
  payload: CreateParticipantPayload
): Promise<CreateParticipantResponse> {
  return request(`/api/events/${slug}/participants`, {
    method: 'POST',
    body: JSON.stringify(payload)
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
  payload: ReplaceAvailabilityPayload
): Promise<ReplaceAvailabilityResponse> {
  return request(`/api/events/${slug}/participants/${participantId}/availability`, {
    method: 'PUT',
    body: JSON.stringify(payload)
  });
}

export function hideParticipantEvent(
  slug: string,
  participantId: string,
  editToken: string
): Promise<{ status: string }> {
  return request(`/api/events/${slug}/participants/${participantId}/hide`, {
    method: 'POST',
    body: JSON.stringify({ edit_token: editToken })
  });
}

export function lockEvent(
  slug: string,
  organizerToken: string,
  slotStartsUTC: string[]
): Promise<{ event: { locked_slot_start_utc: string | null; locked_slot_end_utc: string | null; locked_slot_start_utc_list?: string[]; is_locked: boolean } }> {
  return request(`/api/events/${slug}/lock`, {
    method: 'POST',
    body: JSON.stringify({ organizer_token: organizerToken, slot_start_utc_list: slotStartsUTC })
  });
}

export function deleteEvent(slug: string, organizerToken: string): Promise<void> {
  return request(`/api/events/${slug}`, {
    method: 'DELETE',
    body: JSON.stringify({ organizer_token: organizerToken })
  });
}

export function icsUrl(slug: string): string {
  return `${API_BASE}/api/events/${slug}/ics`;
}

export function eventUpdatesUrl(slug: string): string {
  const encodedSlug = encodeURIComponent(slug);
  return `${API_BASE}/api/events/${encodedSlug}/stream`;
}
