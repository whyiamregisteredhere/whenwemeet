import { afterEach, describe, expect, it, vi } from 'vitest';

import { duplicateEvent, fetchResultsImage, getEvent, getTemplates, resultsImageUrl } from '../api/client';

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
