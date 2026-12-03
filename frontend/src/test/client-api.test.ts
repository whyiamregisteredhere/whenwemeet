import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  createEvent,
  createParticipant,
  lockEvent,
  replaceAvailability,
  duplicateEvent,
  getEvent,
  getEventView,
  getFinalAnswerCard,
  getTopSlots,
  shareMessage,
  waitForEventUpdate,
  getEventSlugAvailability,
  getTemplates,
  restoreOrganizerAccess,
  submitFeedback,
  updateEvent,
  updateParticipant,
} from '../api/client';

describe('api client getEvent auth transport', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('sends participant and organizer credentials in headers, not query params', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          event: {},
          event_slots: [],
          participants: [],
          heatmap: [],
          my_availability: [],
          my_if_needed_availability: [],
          slot_votes: {},
          is_organizer_view: false
        }),
        { status: 200 }
      )
    );

    await getEvent('abc', {
      participantId: 'p-1',
      editToken: 'edit-token-1',
      organizerToken: 'org-token-1'
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe('/api/events/abc');
    expect(String(url)).not.toContain('participant_id');
    expect(String(url)).not.toContain('edit_token');
    expect(String(url)).not.toContain('organizer_token');
    expect((init?.headers as Record<string, string>)['X-Participant-Id']).toBe('p-1');
    expect((init?.headers as Record<string, string>)['X-Edit-Token']).toBe('edit-token-1');
    expect((init?.headers as Record<string, string>)['X-Organizer-Token']).toBe('org-token-1');
  });

  it('adds compact view query flag when requested', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          event: {},
          event_slots: [],
          participants: [],
          heatmap: [],
          my_availability: [],
          my_if_needed_availability: [],
          slot_votes: {},
          is_organizer_view: false
        }),
        { status: 200 }
      )
    );

    await getEvent('abc', { viewMode: 'compact' });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe('/api/events/abc?view=compact');
  });
});

describe('api client createParticipant response normalization', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('accepts the nested participant response shape', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          participant: {
            id: 'p1',
            event_id: 'e1',
            name: 'Alice',
            timezone: 'UTC',
            anonymous: false,
            created_at: '2026-01-01T00:00:00Z'
          },
          edit_token: 'edit-1'
        }),
        { status: 201 }
      )
    );

    const response = await createParticipant('abc', {
      name: 'Alice',
      timezone: 'UTC'
    });

    expect(response.participant.id).toBe('p1');
    expect(response.edit_token).toBe('edit-1');
  });

  it('normalizes the flat edge participant response shape', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          id: 'p1',
          name: 'Alice',
          timezone: 'UTC',
          edit_token: 'edit-1'
        }),
        { status: 201 }
      )
    );

    const response = await createParticipant('abc', {
      name: 'Alice',
      timezone: 'UTC'
    });

    expect(response).toEqual({
      participant: {
        id: 'p1',
        event_id: '',
        name: 'Alice',
        timezone: 'UTC',
        contact_value: undefined,
        organizer_note: undefined,
        anonymous: false,
        created_at: ''
      },
      edit_token: 'edit-1'
    });
  });

  it('sends organizer auth when creating an organizer vote participant', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          id: 'p1',
          name: 'Organizer',
          timezone: 'UTC',
          edit_token: 'edit-1'
        }),
        { status: 201 }
      )
    );

    await createParticipant(
      'abc',
      {
        name: 'Organizer',
        timezone: 'UTC'
      },
      { organizerToken: 'org-token-123' }
    );

    const requestInit = fetchMock.mock.calls[0]?.[1] as RequestInit | undefined;
    expect(requestInit?.headers).toMatchObject({ 'X-Organizer-Token': 'org-token-123' });
  });
});

describe('api client getEventView contract', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('requests the full event endpoint for compact view', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          event: {},
          event_slots: [],
          participants: [],
          participant_count: 0,
          heatmap: [],
          my_availability: [],
          is_organizer_view: false
        }),
        { status: 200 }
      )
    );

    await getEventView('abc', 'compact');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe('/api/events/abc');
  });

  it('requests the full event endpoint for organizer view and keeps organizer token in header', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          event: {},
          event_slots: [],
          participants: [],
          participant_count: 0,
          heatmap: [],
          my_availability: [],
          is_organizer_view: true
        }),
        { status: 200 }
      )
    );

    await getEventView('abc', 'organizer', {
      organizerToken: 'org-token-1'
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe('/api/events/abc');
    expect((init?.headers as Record<string, string>)['X-Organizer-Token']).toBe('org-token-1');
  });
});

describe('api client base url', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('calls the API on the same origin, like production', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ templates: [] }), { status: 200 }));
    await getTemplates();
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe('/api/templates');
  });
});

describe('api client long-poll transport', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('requests event long-poll endpoint with timeout query', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          updated: false,
          reason: 'timeout',
          server_time: '2026-01-01T00:00:00Z',
          revision: 7
        }),
        { status: 200 }
      )
    );

    const response = await waitForEventUpdate('abc', { timeoutMs: 25000, sinceRevision: 5 });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe('/api/events/abc/long-poll?timeout_ms=25000&since_revision=5');
    expect(response.updated).toBe(false);
    expect(response.reason).toBe('timeout');
    expect(response.revision).toBe(7);
  });

  it('parses manual-refresh-required details on 503 responses', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          error: 'live updates are temporarily disabled to protect availability',
          manual_refresh_required: true
        }),
        {
          status: 503,
          headers: {
            'Content-Type': 'application/json',
            'Retry-After': '5'
          }
        }
      )
    );

    await expect(waitForEventUpdate('abc')).rejects.toMatchObject({
      status: 503,
      retryAfterMs: 5000,
      details: {
        manual_refresh_required: true
      }
    });
  });
});

describe('api client slug availability contract', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('checks custom slug availability via query endpoint', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ slug: 'team-sync', available: true }), { status: 200 })
    );

    const response = await getEventSlugAvailability('team-sync');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe('/api/events/slug-availability?slug=team-sync');
    expect(response.available).toBe(true);
  });
});

describe('api client event insights contracts', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('requests ranked top slots endpoint with min_votes and limit query', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          event_slug: 'abc',
          participant_count: 8,
          min_votes: 5,
          ready: true,
          responses_needed: 0,
          limit: 3,
          top_slots: []
        }),
        { status: 200 }
      )
    );

    await getTopSlots('abc', { minVotes: 5, limit: 3 });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe('/api/events/abc/top-slots?min_votes=5&limit=3');
  });

  it('posts share message payload to event share-message endpoint', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          event_slug: 'abc',
          event_title: 'Team sync',
          variant: 'invite',
          locale: 'en',
          share_url: '/s/abc',
          participant_count: 0,
          is_locked: false,
          text: 'Help us pick a time.'
        }),
        { status: 200 }
      )
    );

    await shareMessage('abc', { locale: 'en', variant: 'invite' });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe('/api/events/abc/share-message');
    const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body || '{}'));
    expect(body.locale).toBe('en');
    expect(body.variant).toBe('invite');
  });

  it('gets final-answer card payload from dedicated endpoint', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          event_slug: 'abc',
          event_title: 'Team sync',
          event_timezone: 'UTC',
          participant_count: 6,
          is_locked: true,
          has_final_slot: true,
          locked_without_slot: false,
          share_url: '/s/abc',
          final_slots: []
        }),
        { status: 200 }
      )
    );

    await getFinalAnswerCard('abc');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe('/api/events/abc/final-answer-card');
  });
});

describe('api client create event contract', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('sends access_passcode when provided in payload', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          slug: 'secure-event',
          organizer_token: 'org-secure',
          share_url: '/s/secure-event',
          event: {}
        }),
        { status: 201, headers: { 'Content-Type': 'application/json' } }
      )
    );

    await createEvent({
      title: 'Secure planning',
      event_type: 'recurring',
      event_timezone: 'UTC',
      slot_duration_minutes: 30,
      allow_if_needed: true,
      anonymous_mode: false,
      proposed_slots: [{ weekday: 1, time: '09:00' }],
      access_passcode: 'team-secret'
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe('/api/events');
    const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body || '{}'));
    expect(body.access_passcode).toBe('team-secret');
  });
});

describe('api client replace availability contract', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('sends cannot_make slots in replace availability payload', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ updated_slots: 1, heatmap: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } })
    );

    await replaceAvailability('abc', 'p-1', {
      timezone: 'UTC',
      edit_token: 'edit-token-1',
      slot_start_utc: [],
      cannot_make_slot_start_utc: ['2026-01-12T09:00:00Z']
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe('/api/events/abc/participants/p-1/availability');
    const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body || '{}'));
    expect(body.cannot_make_slot_start_utc).toEqual(['2026-01-12T09:00:00Z']);
  });

  it('sends if_needed slots in replace availability payload', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ updated_slots: 1, heatmap: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } })
    );

    await replaceAvailability('abc', 'p-1', {
      timezone: 'UTC',
      edit_token: 'edit-token-1',
      slot_start_utc: [],
      if_needed_slot_start_utc: ['2026-01-12T09:15:00Z']
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body || '{}'));
    expect(body.if_needed_slot_start_utc).toEqual(['2026-01-12T09:15:00Z']);
  });
});

describe('api client lock event idempotency contract', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('sends X-Idempotency-Key header when provided', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          event: {
            locked_slot_start_utc: null,
            locked_slot_end_utc: null,
            locked_slot_start_utc_list: [],
            is_locked: true
          }
        }),
        { status: 200 }
      )
    );

    await lockEvent('abc', 'org-token', ['2026-01-10T09:00:00Z'], { idempotencyKey: 'lock:abc:none' });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0];
    expect((init?.headers as Record<string, string>)['X-Idempotency-Key']).toBe('lock:abc:none');
  });
});

describe('api client templates contract', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('loads template catalog from api', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          templates: [{ id: 'study-group', name: 'Study group', event_type: 'recurring', proposed_slots: [] }]
        }),
        { status: 200 }
      )
    );

    const response = await getTemplates();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe('/api/templates');
    expect(response.templates[0]?.id).toBe('study-group');
  });
});

// Request and response shapes of functions/api (checked against the real handlers in
// functions/tests/api-contract.test.mjs).
function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function sentInit(fetchMock: { mock: { calls: unknown[][] } }): RequestInit {
  return (fetchMock.mock.calls[0]?.[1] || {}) as RequestInit;
}

function sentHeaders(fetchMock: { mock: { calls: unknown[][] } }): Record<string, string> {
  return (sentInit(fetchMock).headers || {}) as Record<string, string>;
}

function sentBody(fetchMock: { mock: { calls: unknown[][] } }): Record<string, unknown> {
  return JSON.parse(String(sentInit(fetchMock).body || '{}')) as Record<string, unknown>;
}

const CREATED_EVENT = {
  id: 'e2',
  slug: 'copy-1',
  title: 'Planning (copy)',
  event_type: 'one_time',
  event_timezone: 'UTC',
  created_at: '2026-12-02T10:00:00.000Z'
};

describe('api client duplicate event contract', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('sends the organizer token as X-Organizer-Token and returns the created event', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      jsonResponse({
        id: 'e2',
        slug: 'copy-1',
        organizer_token: 'org-copy',
        url: 'https://whenwemeet.io/e/copy-1',
        source_slug: 'abc',
        event: CREATED_EVENT
      }, 201)
    );

    const response = await duplicateEvent('abc', { organizer_token: 'org-token' });

    expect(String(fetchMock.mock.calls[0]?.[0])).toBe('/api/events/abc/duplicate');
    expect(sentInit(fetchMock).method).toBe('POST');
    expect(sentHeaders(fetchMock)['X-Organizer-Token']).toBe('org-token');
    expect(sentBody(fetchMock)).not.toHaveProperty('organizer_token');
    expect(response.slug).toBe('copy-1');
    expect(response.event.title).toBe('Planning (copy)');
  });
});

describe('api client update event contract', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('patches the title with X-Organizer-Token and reads { event }', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      jsonResponse({ event: { id: 'e1', slug: 'abc', title: 'Renamed event', is_locked: false } })
    );

    const response = await updateEvent('abc', { title: 'Renamed event' }, 'org-token');

    expect(String(fetchMock.mock.calls[0]?.[0])).toBe('/api/events/abc');
    expect(sentInit(fetchMock).method).toBe('PATCH');
    expect(sentHeaders(fetchMock)['X-Organizer-Token']).toBe('org-token');
    expect(sentBody(fetchMock)).toEqual({ title: 'Renamed event' });
    expect(response.event.title).toBe('Renamed event');
  });
});

describe('api client update participant contract', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('sends the edit token as X-Participant-Id / X-Edit-Token headers and reads { participant }', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      jsonResponse({ participant: { id: 'p1', event_id: 'e1', name: 'Alicia', timezone: 'UTC', created_at: '' } })
    );

    const response = await updateParticipant('abc', 'p1', { name: 'Alicia', edit_token: 'edit-1' });

    expect(String(fetchMock.mock.calls[0]?.[0])).toBe('/api/events/abc/participants/p1');
    expect(sentInit(fetchMock).method).toBe('PATCH');
    expect(sentHeaders(fetchMock)).toMatchObject({ 'X-Participant-Id': 'p1', 'X-Edit-Token': 'edit-1' });
    expect(sentBody(fetchMock)).toEqual({ name: 'Alicia' });
    expect(response.participant.name).toBe('Alicia');
  });
});

describe('api client organizer restore contract', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('posts the organizer link token in the body (the new device has no cookie)', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse({ status: 'restored', slug: 'abc' }));

    const response = await restoreOrganizerAccess('abc', 'org-token');

    expect(String(fetchMock.mock.calls[0]?.[0])).toBe('/api/events/abc/restore-organizer');
    expect(sentInit(fetchMock).method).toBe('POST');
    expect(sentInit(fetchMock).body).toBe(JSON.stringify({ token: 'org-token' }));
    expect(response).toEqual({ status: 'restored', slug: 'abc' });
  });
});

describe('api client Turnstile transport', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('sends turnstile_token as X-Turnstile-Token on create, join and feedback', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url === '/api/events') return jsonResponse({ id: 'e1', slug: 'abc', organizer_token: 'o', url: '', event: CREATED_EVENT }, 201);
      if (url.endsWith('/participants')) return jsonResponse({ id: 'p1', name: 'Ann', timezone: 'UTC', edit_token: 't' }, 201);
      return jsonResponse({ ok: true }, 201);
    });

    await createEvent({ title: 'T', event_type: 'one_time', event_timezone: 'UTC', proposed_slots: [], turnstile_token: 'ts-create' });
    await createParticipant('abc', { name: 'Ann', timezone: 'UTC', turnstile_token: 'ts-join' });
    await submitFeedback({
      message: 'hi',
      turnstile_token: 'ts-feedback',
      source_surface: 'event_page',
      source_moment: 'manual_footer',
      is_organizer_view: false,
      locale: 'en',
      theme: 'light',
      viewport_class: 'mobile'
    });

    const calls = fetchMock.mock.calls.map(([, init]) => ({
      headers: (init?.headers || {}) as Record<string, string>,
      body: JSON.parse(String(init?.body || '{}')) as Record<string, unknown>
    }));
    expect(calls.map((call) => call.headers['X-Turnstile-Token'])).toEqual(['ts-create', 'ts-join', 'ts-feedback']);
    for (const call of calls) {
      expect(call.body).not.toHaveProperty('turnstile_token');
    }
  });
});

describe('api client error messages', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('never surfaces a raw HTML error page as the error message', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response('<!DOCTYPE html><html><head><title>An error has occurred</title></head></html>', {
        status: 500,
        headers: { 'Content-Type': 'text/html' },
      })
    );
    await expect(getEvent('abc')).rejects.toMatchObject({
      status: 500,
      message: 'Something went wrong on our side. Please try again.',
    });
  });

  it('keeps the API error text from JSON bodies', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ error: 'Missing required fields' }), { status: 400 })
    );
    await expect(getEvent('abc')).rejects.toMatchObject({ status: 400, message: 'Missing required fields' });
  });

  it('uses a friendly message for empty or non-JSON 4xx bodies', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('', { status: 429 }));
    await expect(getEvent('abc')).rejects.toMatchObject({
      status: 429,
      message: 'Too many requests. Please wait a moment and try again.',
    });
  });
});

describe('api client vote save credentials', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('sends participant credentials as headers so saves work without cookies', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ updated_slots: 1, heatmap: [] }), { status: 200 })
    );
    await replaceAvailability('abc', 'p-1', { timezone: 'UTC', edit_token: 'tok-1', slot_start_utc: ['2026-12-01T10:00:00.000Z'] });
    const headers = (fetchMock.mock.calls[0]?.[1]?.headers || {}) as Record<string, string>;
    expect(headers['X-Participant-Id']).toBe('p-1');
    expect(headers['X-Edit-Token']).toBe('tok-1');
    expect(headers['Content-Type']).toBe('application/json');
  });
});
