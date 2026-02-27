import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type GtagCall = [string, string, Record<string, unknown>?];

function eventCalls(gtag: ReturnType<typeof vi.fn>): GtagCall[] {
  return gtag.mock.calls
    .filter((call) => call[0] === 'event')
    .map((call) => [call[0] as string, call[1] as string, (call[2] as Record<string, unknown>) || {}]);
}

describe('analytics migration dual-write', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv('VITE_ANALYTICS_ENABLED', 'true');
    vi.stubEnv('VITE_GA_MEASUREMENT_ID', 'G-TEST123');
    vi.stubEnv('VITE_ANALYTICS_RESPECT_DNT', 'false');
    delete window.gtag;
    delete window.dataLayer;
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('emits canonical and legacy events for mapped poll telemetry', async () => {
    vi.stubEnv('VITE_ANALYTICS_DUAL_WRITE', 'true');
    const gtag = vi.fn();
    window.gtag = gtag;

    const { initAnalytics, trackEvent } = await import('../lib/analytics');
    initAnalytics();
    trackEvent('poll_created', { poll_id: 'poll-123', mode: 'one_time' });
    trackEvent('poll_shared', { poll_id: 'poll-123', share_method: 'copy_link' });

    const events = eventCalls(gtag);
    expect(events).toContainEqual(['event', 'poll_created', { poll_id: 'poll-123', mode: 'one_time' }]);
    expect(events).toContainEqual(['event', 'event_created', { poll_id: 'poll-123', mode: 'one_time' }]);
    expect(events).toContainEqual(['event', 'poll_shared', { poll_id: 'poll-123', share_method: 'copy_link' }]);
    expect(events).toContainEqual(['event', 'share_action', { poll_id: 'poll-123', share_method: 'copy_link' }]);
  });

  it('skips legacy aliases when dual-write is disabled', async () => {
    vi.stubEnv('VITE_ANALYTICS_DUAL_WRITE', 'false');
    const gtag = vi.fn();
    window.gtag = gtag;

    const { initAnalytics, trackEvent } = await import('../lib/analytics');
    initAnalytics();
    trackEvent('poll_completed', { poll_id: 'poll-1' });

    const events = eventCalls(gtag);
    expect(events).toContainEqual(['event', 'poll_completed', { poll_id: 'poll-1' }]);
    expect(events).not.toContainEqual(['event', 'event_locked', { poll_id: 'poll-1' }]);
  });

  it('keeps non-mapped events as single writes', async () => {
    vi.stubEnv('VITE_ANALYTICS_DUAL_WRITE', 'true');
    const gtag = vi.fn();
    window.gtag = gtag;

    const { initAnalytics, trackEvent } = await import('../lib/analytics');
    initAnalytics();
    trackEvent('timezone_changed', { scope: 'participant_timezone' });

    const events = eventCalls(gtag).filter(([, name]) => name === 'timezone_changed');
    expect(events).toHaveLength(1);
    expect(events[0]).toEqual(['event', 'timezone_changed', { scope: 'participant_timezone' }]);
  });
});
