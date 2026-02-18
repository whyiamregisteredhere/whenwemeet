import { afterEach, describe, expect, it, vi } from 'vitest';

import { getEvent } from '../api/client';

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
