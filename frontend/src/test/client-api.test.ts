import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  createEvent,
  createGroup,
  createGroupEvent,
  deleteCalendarConnection,
  lockEvent,
  replaceAvailability,
  duplicateEvent,
  fetchResultsImage,
  getCalendarConnectionCalendars,
  getCalendarConnections,
  getEvent,
  getEventView,
  getFinalAnswerCard,
  getTopSlots,
  shareMessage,
  waitForEventUpdate,
  getEventSlugAvailability,
  getGroup,
  getGroupHistory,
  getCalendarOverlayProviders,
  getCalendarWritebackStatus,
  getTrafficGateStatus,
  getWebhookIntegrationStatus,
  getReminderStatus,
  getTemplates,
  parseCalendarOverlayICS,
  resultsImageUrl,
  sendWebhookIntegrationTest,
  sendReminderNudge,
  startCalendarOverlayOAuth,
  updateEvent,
  updateCalendarConnectionConfig,
  updateCalendarWritebackIntegration,
  updateWebhookIntegration,
  updateReminderConfig,
  triggerCalendarWriteback
} from '../api/client';
import { __testing } from '../api/client';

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

describe('api client getEventView contract', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('requests compact event view endpoint with compact query mode', async () => {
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
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe('/api/events/abc/view?v=compact');
  });

  it('requests organizer event view endpoint with organizer token in header', async () => {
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
    expect(String(url)).toBe('/api/events/abc/view?v=organizer');
    expect((init?.headers as Record<string, string>)['X-Organizer-Token']).toBe('org-token-1');
  });
});

describe('api client local dev fallback', () => {
  const originalLocation = window.location;
  const originalUserAgent = navigator.userAgent;

  afterEach(() => {
    vi.restoreAllMocks();
    vi.resetModules();
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: originalLocation
    });
    Object.defineProperty(window.navigator, 'userAgent', {
      configurable: true,
      value: originalUserAgent
    });
  });

  it('falls back to localhost:8080 when no explicit API base is configured in local dev', async () => {
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: {
        protocol: 'http:',
        hostname: '127.0.0.1',
        port: '4173'
      }
    });
    Object.defineProperty(window.navigator, 'userAgent', {
      configurable: true,
      value: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Safari/537.36'
    });
    expect(__testing.detectLocalDevApiBase()).toBe('http://127.0.0.1:8080');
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

describe('api client results image export contract', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('builds results image URL using API base prefix', () => {
    expect(resultsImageUrl('abc')).toBe('/api/events/abc/results.png');
  });

  it('fetches png payload from results image endpoint', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(new Uint8Array([137, 80, 78, 71]), {
        status: 200,
        headers: { 'Content-Type': 'image/png' }
      })
    );

    const blob = await fetchResultsImage('abc');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url] = fetchMock.mock.calls[0];
    expect(String(url)).toBe('/api/events/abc/results.png');
    expect(blob.size).toBeGreaterThan(0);
  });

  it('throws API error message when image export fails', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ error: 'not found' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' }
      })
    );

    await expect(fetchResultsImage('missing')).rejects.toThrow('not found');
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

describe('api client duplicate event contract', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('posts duplicate payload to duplicate endpoint', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          slug: 'copy-1',
          organizer_token: 'org-copy',
          share_url: '/s/copy-1',
          source_slug: 'abc',
          event: {}
        }),
        { status: 201, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const response = await duplicateEvent('abc', { organizer_token: 'org-token' });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe('/api/events/abc/duplicate');
    expect(response.slug).toBe('copy-1');
  });
});

describe('api client update event contract', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('patches title payload to event endpoint', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          event: {
            id: 'e1',
            slug: 'abc',
            title: 'Renamed event'
          }
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const response = await updateEvent('abc', {
      organizer_token: 'org-token',
      title: 'Renamed event'
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe('/api/events/abc');
    expect((fetchMock.mock.calls[0]?.[1] as RequestInit | undefined)?.method).toBe('PATCH');
    expect(response.event.title).toBe('Renamed event');
  });
});

describe('api client groups contract', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('creates group, loads summary, creates group poll, and filters history', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({ group: { slug: 'product-ops' } }), { status: 201, headers: { 'Content-Type': 'application/json' } }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ group: { slug: 'product-ops' }, recent_events: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ group_slug: 'product-ops', slug: 'event-1', organizer_token: 'org-1', share_url: '/s/event-1', event: {} }), { status: 201, headers: { 'Content-Type': 'application/json' } }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ group: { slug: 'product-ops' }, events: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } }));

    await createGroup({ name: 'Product Ops' });
    await getGroup('product-ops');
    await createGroupEvent('product-ops', { title: 'Weekly sync' });
    await getGroupHistory('product-ops', 'recurring');

    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe('/api/groups');
    expect(String(fetchMock.mock.calls[1]?.[0])).toBe('/api/groups/product-ops');
    expect(String(fetchMock.mock.calls[2]?.[0])).toBe('/api/groups/product-ops/events');
    expect(String(fetchMock.mock.calls[3]?.[0])).toBe('/api/groups/product-ops/history?event_type=recurring');
  });
});

describe('api client monetization traffic gate contract', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('loads rolling traffic and ad gate status', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          rolling_30d_unique_visitors: 99000,
          ads_min_unique_visitors_30d: 100000,
          ads_enabled: false,
          pricing_experiment_variant: 'control',
          as_of: '2026-01-15T12:00:00Z'
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const response = await getTrafficGateStatus();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe('/api/admin/traffic/rolling-30d');
    expect(response.ads_enabled).toBe(false);
  });
});

describe('api client reminders contract', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('updates reminder config and fetches status using organizer token header', async () => {
    const payload = {
      slug: 'abc',
      configured: true,
      enabled: true,
      status: 'due_soon',
      non_respondent_count: 1,
      sent_count: 0,
      last_sent_at: null,
      deadline_utc: '2026-01-01T10:00:00Z',
      cadence: 'daily',
      in_app_reminder_supported: true
    };
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify(payload), { status: 200, headers: { 'Content-Type': 'application/json' } }))
      .mockResolvedValueOnce(new Response(JSON.stringify(payload), { status: 200, headers: { 'Content-Type': 'application/json' } }));

    await updateReminderConfig('abc', {
      organizer_token: 'org-token',
      deadline_utc: '2026-01-01T10:00:00Z',
      cadence: 'daily',
      enabled: true
    });
    await getReminderStatus('abc', 'org-token');

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe('/api/events/abc/reminders');
    expect(String(fetchMock.mock.calls[1]?.[0])).toBe('/api/events/abc/reminders/status');
    expect((fetchMock.mock.calls[1]?.[1]?.headers as Record<string, string>)['X-Organizer-Token']).toBe('org-token');
  });

  it('sends reminder nudge payload', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ status: 'sent', sent_count: 1, non_respondents_notified: 2 }), { status: 200 })
    );
    const response = await sendReminderNudge('abc', 'org-token');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe('/api/events/abc/reminders/send');
    expect(response.sent_count).toBe(1);
  });
});

describe('api client calendar overlay contract', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('posts ICS payload to calendar overlay endpoint', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          privacy_mode: 'busy_free_only',
          parsed_events: 1,
          busy_blocks: [],
          suggested_slots: []
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const response = await parseCalendarOverlayICS({
      ics_text: 'BEGIN:VCALENDAR\r\nEND:VCALENDAR',
      event_type: 'one_time',
      day_keys: ['2026-01-15'],
      event_timezone: 'UTC',
      slot_duration_minutes: 30,
      range_start: '08:00',
      range_end: '20:00'
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe('/api/calendar/overlay/ics');
    expect(response.privacy_mode).toBe('busy_free_only');
  });

  it('loads calendar overlay provider availability', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          providers: {
            google: { enabled: true },
            outlook: { enabled: false }
          }
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const response = await getCalendarOverlayProviders();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe('/api/calendar/overlay/providers');
    expect(response.providers.google.enabled).toBe(true);
    expect(response.providers.outlook.enabled).toBe(false);
  });

  it('starts oauth flow for a calendar provider', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          provider: 'google',
          authorization_url: 'https://accounts.google.com/o/oauth2/v2/auth?state=abc123'
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const response = await startCalendarOverlayOAuth('google', {
      event_type: 'recurring',
      day_keys: ['1', '2', '3'],
      event_timezone: 'UTC',
      slot_duration_minutes: 30,
      range_start: '08:00',
      range_end: '20:00'
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe('/api/calendar/overlay/oauth/google/start');
    expect(response.provider).toBe('google');
    expect(response.authorization_url).toContain('state=');
  });
});

describe('api client calendar connections contract', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('loads organizer calendar connections via organizer token header', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          connections: [{ provider: 'google', status: 'active', account_email: 'owner@example.com' }]
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const response = await getCalendarConnections('abc', 'org-token');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe('/api/events/abc/integrations/calendar/connections');
    expect((fetchMock.mock.calls[0]?.[1]?.headers as Record<string, string>)['X-Organizer-Token']).toBe('org-token');
    expect(response.connections[0]?.provider).toBe('google');
  });

  it('loads provider calendars and updates selection config', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            provider: 'google',
            connection: { provider: 'google', status: 'active', account_email: 'owner@example.com' },
            calendars: [{ id: 'primary', name: 'Primary', is_primary: true, selected_for_conflicts: true, selected_for_writeback: true }]
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            provider: 'google',
            connection: { provider: 'google', status: 'active', account_email: 'owner@example.com' },
            calendars: [{ id: 'team', name: 'Team', is_primary: false, selected_for_conflicts: true, selected_for_writeback: true }]
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );

    const calendars = await getCalendarConnectionCalendars('abc', 'google', 'org-token');
    await updateCalendarConnectionConfig('abc', 'google', {
      organizer_token: 'org-token',
      conflict_calendar_ids: ['team'],
      writeback_calendar_id: 'team'
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe('/api/events/abc/integrations/calendar/connections/google/calendars');
    expect((fetchMock.mock.calls[0]?.[1]?.headers as Record<string, string>)['X-Organizer-Token']).toBe('org-token');
    expect(String(fetchMock.mock.calls[1]?.[0])).toBe('/api/events/abc/integrations/calendar/connections/google/config');
    expect(calendars.calendars[0]?.id).toBe('primary');
  });

  it('deletes provider connection with organizer token payload', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(null, { status: 204 })
    );

    await deleteCalendarConnection('abc', 'outlook', 'org-token');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe('/api/events/abc/integrations/calendar/connections/outlook');
    expect(String(fetchMock.mock.calls[0]?.[1]?.body || '')).toContain('"organizer_token":"org-token"');
  });
});

describe('api client calendar writeback contract', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('updates writeback integration settings', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          slug: 'abc',
          feature_enabled: true,
          event_locked: false,
          writeback_enabled: true,
          auto_writeback_on_finalize: false,
          preferred_provider: 'auto',
          updated_at: '2026-01-15T12:00:00Z',
          last_writeback: null
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const response = await updateCalendarWritebackIntegration('abc', {
      organizer_token: 'org-token',
      writeback_enabled: true,
      auto_writeback_on_finalize: false,
      preferred_provider: 'auto'
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe('/api/events/abc/integrations/calendar');
    expect(String(fetchMock.mock.calls[0]?.[1]?.body || '')).toContain('"organizer_token":"org-token"');
    expect(response.writeback_enabled).toBe(true);
  });

  it('loads writeback status with organizer token header', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          slug: 'abc',
          feature_enabled: true,
          event_locked: true,
          writeback_enabled: true,
          auto_writeback_on_finalize: true,
          preferred_provider: 'google',
          updated_at: '2026-01-15T12:05:00Z',
          last_writeback: null
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const response = await getCalendarWritebackStatus('abc', 'org-token');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe('/api/events/abc/calendar/writeback/status');
    expect((fetchMock.mock.calls[0]?.[1]?.headers as Record<string, string>)['X-Organizer-Token']).toBe('org-token');
    expect(response.preferred_provider).toBe('google');
  });

  it('triggers manual calendar writeback', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          status: 'success',
          writeback: {
            provider: 'google',
            provider_calendar_id: 'primary',
            provider_event_id: 'evt-1',
            status: 'success',
            error: '',
            trigger: 'manual',
            slot_start_utc: '2026-01-15T12:00:00Z',
            slot_end_utc: '2026-01-15T12:30:00Z',
            created_at: '2026-01-15T12:06:00Z',
            updated_at: '2026-01-15T12:06:01Z'
          }
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const response = await triggerCalendarWriteback('abc', {
      organizer_token: 'org-token',
      provider: 'auto'
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe('/api/events/abc/calendar/writeback');
    expect(String(fetchMock.mock.calls[0]?.[1]?.body || '')).toContain('"provider":"auto"');
    expect(response.writeback.provider_event_id).toBe('evt-1');
  });
});

describe('api client webhook integration contract', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('configures webhook and requests status with organizer token header', async () => {
    const payload = {
      slug: 'abc',
      configured: true,
      enabled: true,
      url: 'https://example.com/webhook',
      delivery_count: 0,
      last_event: '',
      last_status: '',
      last_http_status: 0,
      last_error: '',
      last_delivered_at: null
    };
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify(payload), { status: 200, headers: { 'Content-Type': 'application/json' } }))
      .mockResolvedValueOnce(new Response(JSON.stringify(payload), { status: 200, headers: { 'Content-Type': 'application/json' } }));

    await updateWebhookIntegration('abc', {
      organizer_token: 'org-token',
      url: 'https://example.com/webhook',
      enabled: true
    });
    await getWebhookIntegrationStatus('abc', 'org-token');

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe('/api/events/abc/integrations/webhook');
    expect(String(fetchMock.mock.calls[1]?.[0])).toBe('/api/events/abc/integrations/webhook/status');
    expect((fetchMock.mock.calls[1]?.[1]?.headers as Record<string, string>)['X-Organizer-Token']).toBe('org-token');
  });

  it('triggers webhook test endpoint', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          slug: 'abc',
          configured: true,
          enabled: true,
          url: 'https://example.com/webhook',
          delivery_count: 1,
          last_event: 'webhook.test',
          last_status: 'delivered',
          last_http_status: 204,
          last_error: '',
          last_delivered_at: '2026-01-01T00:00:00Z'
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const response = await sendWebhookIntegrationTest('abc', 'org-token');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe('/api/events/abc/integrations/webhook/test');
    expect(response.last_event).toBe('webhook.test');
  });
});
