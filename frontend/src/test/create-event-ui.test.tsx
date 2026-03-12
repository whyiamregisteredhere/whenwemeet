import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';

vi.mock('../lib/analytics', () => ({
  trackApiError: vi.fn(),
  trackEvent: vi.fn()
}));

import { ThemeProvider } from '../lib/theme';
import { I18nProvider } from '../lib/i18n';
import { trackEvent } from '../lib/analytics';
import { CreateEventPage } from '../pages/CreateEventPage';
import {
  exportParticipantRecoveryCode,
  loadOrganizerEvents,
  loadParticipantEvents,
  saveOrganizerEvent,
  saveOrganizerToken,
  saveParticipantEvent
} from '../lib/sessionStore';
import * as timezoneLib from '../lib/timezone';

const mockedTrackEvent = vi.mocked(trackEvent);

function renderCreatePage(initialPath = '/') {
  return render(
    <MemoryRouter initialEntries={[initialPath]}>
      <ThemeProvider>
        <I18nProvider>
          <CreateEventPage />
        </I18nProvider>
      </ThemeProvider>
    </MemoryRouter>
  );
}

function stubMatchMedia(matches: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn()
    }))
  });
}

describe('CreateEventPage UI behavior', () => {
  let trafficGateResponse: {
    rolling_30d_unique_visitors: number;
    ads_min_unique_visitors_30d: number;
    ads_enabled: boolean;
    pricing_experiment_variant: string;
    as_of: string;
  };
  let overlayProvidersResponse: {
    google: { enabled: boolean; status?: string; display_name?: string; setup_hint?: string; missing_required_env?: string[] };
    outlook: { enabled: boolean; status?: string; display_name?: string; setup_hint?: string; missing_required_env?: string[] };
  };
  let slugAvailabilityResponse: {
    available: boolean;
  };
  let missingEventSlugs: Set<string>;
  let lastCreateEventPayload: Record<string, unknown> | null;

  beforeEach(() => {
    window.localStorage.clear();
    vi.stubEnv('VITE_SHOW_PRICING_EXPERIMENT', 'false');
    vi.stubEnv('VITE_ENABLE_CALENDAR_OVERLAY_BETA', 'false');
    stubMatchMedia(false);
    vi.spyOn(timezoneLib, 'detectTimezone').mockReturnValue({
      timezone: 'America/Toronto',
      detected: true,
      source: 'browser'
    });
    vi.spyOn(timezoneLib, 'detectTimezoneWithFallback').mockResolvedValue({
      timezone: 'America/Toronto',
      detected: true,
      source: 'browser'
    });
    trafficGateResponse = {
      rolling_30d_unique_visitors: 5200,
      ads_min_unique_visitors_30d: 100000,
      ads_enabled: false,
      pricing_experiment_variant: 'control',
      as_of: '2026-01-15T12:00:00Z'
    };
    overlayProvidersResponse = {
      google: {
        enabled: true,
        status: 'ready',
        display_name: 'Google Calendar',
        setup_hint: 'OAuth configured. Connect to import busy/free blocks.'
      },
      outlook: {
        enabled: true,
        status: 'ready',
        display_name: 'Outlook Calendar',
        setup_hint: 'OAuth configured. Connect to import busy/free blocks.'
      }
    };
    slugAvailabilityResponse = {
      available: true
    };
    missingEventSlugs = new Set();
    lastCreateEventPayload = null;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const requestUrl = String(input);
      const slugMatch = requestUrl.match(/\/api\/events\/([^/?#]+)/);
      if (
        slugMatch &&
        (init?.method === undefined || String(init.method).toUpperCase() === 'GET') &&
        !requestUrl.includes('/api/events/slug-availability')
      ) {
        const eventSlug = decodeURIComponent(slugMatch[1] || '');
        if (missingEventSlugs.has(eventSlug)) {
          return new Response(JSON.stringify({ error: 'Event not found' }), {
            status: 404,
            headers: { 'Content-Type': 'application/json' }
          });
        }
        return new Response(JSON.stringify({ event: { slug: eventSlug } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        });
      }
      if (requestUrl.includes('/api/feedback') && init?.method === 'POST') {
        return new Response(JSON.stringify({ status: 'recorded' }), {
          status: 201,
          headers: { 'Content-Type': 'application/json' }
        });
      }
      if (String(input).includes('/api/events') && !String(input).includes('/api/events/slug-availability')) {
        if (init?.method === 'POST') {
          try {
            lastCreateEventPayload = JSON.parse(String(init.body || '{}')) as Record<string, unknown>;
          } catch {
            lastCreateEventPayload = null;
          }
          return new Response(
            JSON.stringify({
              slug: 'new-event',
              organizer_token: 'org-token',
              share_url: 'http://localhost:5173/s/new-event',
              event: {
                id: 'evt-new',
                slug: 'new-event',
                title: typeof lastCreateEventPayload?.title === 'string' ? lastCreateEventPayload.title : 'New event',
                event_type: typeof lastCreateEventPayload?.event_type === 'string' ? lastCreateEventPayload.event_type : 'recurring',
                event_timezone:
                  typeof lastCreateEventPayload?.event_timezone === 'string' ? lastCreateEventPayload.event_timezone : 'UTC',
                slot_duration_minutes:
                  typeof lastCreateEventPayload?.slot_duration_minutes === 'number'
                    ? lastCreateEventPayload.slot_duration_minutes
                    : 30,
                allow_if_needed: true,
                anonymous_mode: Boolean(lastCreateEventPayload?.anonymous_mode),
                access_passcode_required: typeof lastCreateEventPayload?.access_passcode === 'string' && lastCreateEventPayload.access_passcode.length > 0,
                start_date: '2026-01-05',
                end_date: '2026-01-09',
                daily_start_time: '08:00',
                daily_end_time: '20:00',
                is_locked: false,
                locked_slot_start_utc: '',
                locked_slot_end_utc: '',
                locked_slot_start_utc_list: [],
                created_at: '2026-01-05T12:00:00Z',
                expires_at: '2026-02-05T12:00:00Z',
                last_accessed_at: '2026-01-05T12:00:00Z',
                background_image_data_url: ''
              }
            }),
            { status: 201, headers: { 'Content-Type': 'application/json' } }
          );
        }
      }
      if (String(input).includes('/api/events/slug-availability')) {
        const url = new URL(String(input), 'http://localhost');
        const slug = url.searchParams.get('slug') || '';
        return new Response(
          JSON.stringify({
            slug,
            available: slugAvailabilityResponse.available
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (String(input).includes('/api/templates')) {
        return new Response(
          JSON.stringify({
            templates: [
              {
                id: 'study-group',
                name: 'Study group',
                description: 'Evening recurring sessions for classmates.',
                suggested_title: 'Study Group Session',
                event_type: 'recurring',
                event_timezone: 'UTC',
                slot_duration_minutes: 60,
                proposed_slots: [
                  { weekday: 2, time: '18:00' },
                  { weekday: 4, time: '18:00' }
                ]
              }
            ]
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (String(input).includes('/api/calendar/overlay/ics')) {
        return new Response(
          JSON.stringify({
            privacy_mode: 'busy_free_only',
            parsed_events: 1,
            busy_blocks: [
              {
                day_key: '1',
                time_key: '09:00',
                slot_start_utc: '2026-01-05T09:00:00Z',
                slot_end_utc: '2026-01-05T09:30:00Z'
              }
            ],
            suggested_slots: [
              {
                day_key: '1',
                time_key: '10:00',
                slot_start_utc: '2026-01-05T10:00:00Z',
                slot_end_utc: '2026-01-05T10:30:00Z'
              }
            ]
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (String(input).includes('/api/calendar/overlay/providers')) {
        return new Response(
          JSON.stringify({
            providers: overlayProvidersResponse
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (String(input).includes('/api/calendar/overlay/oauth/google/start')) {
        return new Response(
          JSON.stringify({
            provider: 'google',
            authorization_url: 'https://accounts.google.com/o/oauth2/v2/auth?state=test-google'
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (String(input).includes('/api/calendar/overlay/oauth/outlook/start')) {
        return new Response(
          JSON.stringify({
            provider: 'outlook',
            authorization_url: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize?state=test-outlook'
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (String(input).includes('/api/admin/traffic/rolling-30d')) {
        return new Response(JSON.stringify(trafficGateResponse), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });
    });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('renders recurring weekdays Monday-first and keeps labels when unselected', async () => {
    const user = userEvent.setup();
    renderCreatePage();

    await user.click(screen.getByRole('button', { name: 'Recurring' }));

    const section = screen.getByText('Select recurring weekdays').closest('section');
    expect(section).not.toBeNull();
    if (!section) {
      throw new Error('Recurring weekday section was not rendered');
    }

    const labels = within(section)
      .getAllByRole('button')
      .map((button) => button.textContent?.trim());
    expect(labels).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);

    await user.click(within(section).getByRole('button', { name: 'Mon' }));
    expect(within(section).getByRole('button', { name: 'Mon' })).toBeInTheDocument();
    expect(within(section).queryByRole('button', { name: /^0$/ })).not.toBeInTheDocument();
    expect(within(section).queryByRole('button', { name: /^1$/ })).not.toBeInTheDocument();
  });

  it('marks the heavy create-grid panel with deferred rendering hints', async () => {
    renderCreatePage();
    expect(await screen.findByTestId('proposed-slots-grid-panel')).toHaveClass('defer-render');
  });

  it('keeps advanced mode functional without showing template library UI', async () => {
    const user = userEvent.setup();
    renderCreatePage();

    await user.click(screen.getByRole('button', { name: 'Advanced' }));
    expect(screen.queryByText('Template library')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Browse templates' })).not.toBeInTheDocument();
    expect(screen.queryByText('Calendar overlay (beta)')).not.toBeInTheDocument();
    await user.type(screen.getByLabelText('Title'), 'Advanced no templates');
    expect(screen.getByLabelText('Hours')).toHaveValue('0');
    expect(screen.getByLabelText('Minutes')).toHaveValue('30');
  });

  it('switches to one-time mode and shows date picker controls', async () => {
    const user = userEvent.setup();
    renderCreatePage();

    await user.click(screen.getByRole('button', { name: 'One-time' }));

    expect(screen.getByRole('button', { name: 'Add day' })).toBeInTheDocument();
    expect(screen.queryByText('Select recurring weekdays')).not.toBeInTheDocument();
  });

  it('sends anonymous_mode=true when anonymous voting is enabled', async () => {
    const user = userEvent.setup();
    renderCreatePage();

    expect(screen.queryByLabelText('Allow anonymous voting (name not required)')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Advanced' }));
    expect(screen.getByLabelText('Allow anonymous voting (name not required)')).toBeInTheDocument();

    await user.type(screen.getByLabelText('Title'), 'Anonymous test event');
    await user.click(screen.getByLabelText('Allow anonymous voting (name not required)'));
    const firstStartSlot = (await screen.findAllByTitle(/Start slot/i))[0];
    await user.click(firstStartSlot);
    await user.click(screen.getByRole('button', { name: 'Create event' }));

    await waitFor(() => expect(lastCreateEventPayload).not.toBeNull());
    expect(lastCreateEventPayload?.anonymous_mode).toBe(true);
  });

  it('tracks create-end share experiment exposure once event is created', async () => {
    const user = userEvent.setup();
    renderCreatePage();

    const firstStartSlot = screen.getAllByTitle(/Start slot/i)[0];
    await user.click(firstStartSlot);
    await user.click(screen.getByRole('button', { name: 'Create event' }));
    expect(await screen.findByRole('link', { name: 'Open event' })).toBeInTheDocument();

    await waitFor(() => {
      expect(mockedTrackEvent).toHaveBeenCalledWith(
        'ui_experiment_exposed',
        expect.objectContaining({
          poll_id: 'new-event',
          experiment: 'create_share_primary_action',
          variant: 'copy_link',
          surface: 'create_end'
        })
      );
    });
  });

  it('tracks primary create-end share CTA click for active experiment variant', async () => {
    const user = userEvent.setup();
    Object.defineProperty(window.navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: vi.fn().mockResolvedValue(undefined)
      }
    });
    renderCreatePage();

    const firstStartSlot = screen.getAllByTitle(/Start slot/i)[0];
    await user.click(firstStartSlot);
    await user.click(screen.getByRole('button', { name: 'Create event' }));
    expect(await screen.findByRole('link', { name: 'Open event' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Copy link' }));
    expect(mockedTrackEvent).toHaveBeenCalledWith(
      'share_cta_variant_clicked',
      expect.objectContaining({
        poll_id: 'new-event',
        variant: 'copy_link',
        surface: 'create_end'
      })
    );
  });

  it('allows creating an event without entering a title', async () => {
    const user = userEvent.setup();
    renderCreatePage();

    const firstStartSlot = screen.getAllByTitle(/Start slot/i)[0];
    await user.click(firstStartSlot);
    await user.click(screen.getByRole('button', { name: 'Create event' }));

    await waitFor(() => expect(lastCreateEventPayload).not.toBeNull());
    expect(lastCreateEventPayload?.title).toBe('');
  });

  it('forces anonymous_mode=false in simple mode', async () => {
    const user = userEvent.setup();
    renderCreatePage();

    expect(screen.getByRole('button', { name: 'Simple' })).toHaveClass('border-accent');
    await user.type(screen.getByLabelText('Title'), 'Simple mode event');
    const firstStartSlot = screen.getAllByTitle(/Start slot/i)[0];
    await user.click(firstStartSlot);
    await user.click(screen.getByRole('button', { name: 'Create event' }));

    await waitFor(() => expect(lastCreateEventPayload).not.toBeNull());
    expect(lastCreateEventPayload?.anonymous_mode).toBe(false);
    expect(lastCreateEventPayload?.expiration_days).toBe(14);
  });

  it('switches non-uk locale and displays translated labels', async () => {
    const user = userEvent.setup();
    renderCreatePage();

    await user.selectOptions(screen.getByLabelText('Language'), 'es');

    expect(await screen.findByRole('heading', { name: 'Crear evento' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Crear evento' })).toBeInTheDocument();
  });

  it('uses a permanent organizer link without manual restore fields', async () => {
    renderCreatePage();

    expect(screen.getByRole('heading', { name: 'Permanent organizer link' })).toBeInTheDocument();
    expect(screen.queryByText('Paste permanent organizer link')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Restore access' })).not.toBeInTheDocument();
    expect(screen.getByText('Opening this link on a browser restores organizer and voter access automatically.')).toBeInTheDocument();
  });

  it('restores access automatically when opening a permanent organizer restore link', async () => {
    saveOrganizerEvent({
      slug: 'restored-event',
      title: 'Recovered Event',
      eventType: 'recurring',
      shareUrl: 'http://localhost:5173/s/restored-event'
    });
    saveOrganizerToken('restored-event', 'org-token-restored');
    const recoveryCode = exportParticipantRecoveryCode();
    expect(recoveryCode).toBeTruthy();

    window.localStorage.clear();
    renderCreatePage(`/?restore=${encodeURIComponent(recoveryCode || '')}`);

    expect(await screen.findByText(/Permanent organizer link restored\./)).toBeInTheDocument();
    expect(loadOrganizerEvents().some((eventItem) => eventItem.slug === 'restored-event')).toBe(true);
  });

  it('limits event length hour options to current visible range in advanced mode', async () => {
    const user = userEvent.setup();
    renderCreatePage();
    await user.click(screen.getByRole('button', { name: 'Advanced' }));

    const hoursSelect = screen.getByLabelText('Hours');
    const hoursOptions = within(hoursSelect).getAllByRole('option').map((option) => option.textContent?.trim());
    expect(hoursOptions).toContain('12');
    expect(hoursOptions).not.toContain('24');
  });

  it('uses a simplified event-length selector in simple mode', async () => {
    const user = userEvent.setup();
    renderCreatePage();

    expect(screen.getByRole('button', { name: 'Simple' })).toHaveClass('border-accent');
    expect(screen.getByLabelText('Event length')).toBeInTheDocument();
    expect(screen.queryByLabelText('Hours')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Minutes')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Advanced' }));
    expect(screen.getByLabelText('Hours')).toBeInTheDocument();
    expect(screen.getByLabelText('Minutes')).toBeInTheDocument();
  });

  it('applies quick-start presets in simple mode with one tap', async () => {
    const user = userEvent.setup();
    renderCreatePage();

    expect(screen.getByText('Quick starts')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Dinner/i }));

    expect(screen.getByLabelText('Title')).toHaveValue('Dinner');
    expect(screen.getByRole('button', { name: 'One-time' })).toHaveClass('border-accent');
    expect(screen.getByLabelText('Event length')).toHaveValue('120');
    expect(screen.getAllByLabelText('Earliest start time')[0]).toHaveValue('18:00');
    expect(screen.getAllByLabelText('Latest end time')[0]).toHaveValue('22:00');
  });

  it('supports entire-day length while keeping start/end controls visible', async () => {
    const user = userEvent.setup();
    renderCreatePage();

    const eventLengthSelect = screen.getByLabelText('Event length');
    await user.selectOptions(eventLengthSelect, 'all_day');
    expect(eventLengthSelect).toHaveValue('all_day');
    expect(screen.getByText('Selected length: Entire day (08:00 to 20:00).')).toBeInTheDocument();
    const earliestStartInput = screen.getAllByLabelText('Earliest start time')[0];
    const latestEndInput = screen.getAllByLabelText('Latest end time')[0];
    expect(earliestStartInput).toBeInTheDocument();
    expect(latestEndInput).toBeInTheDocument();

    for (const day of ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']) {
      await waitFor(() => {
        expect(screen.getByRole('button', { name: new RegExp(`${day} 08:00`) }).className).toContain('bg-teal-600');
      });
    }

    fireEvent.change(latestEndInput, { target: { value: '18:00' } });
    await waitFor(() => {
      expect(screen.getByText('Selected length: Entire day (08:00 to 18:00).')).toBeInTheDocument();
    });
  });

  it('does not duplicate organizer-created events in participant event list', () => {
    saveOrganizerEvent({
      slug: 'same-event',
      title: 'Team Sync',
      eventType: 'recurring',
      shareUrl: 'https://whenwemeet.io/e/same-event'
    });
    saveParticipantEvent({
      slug: 'same-event',
      title: 'Team Sync',
      eventType: 'recurring',
      shareUrl: 'https://whenwemeet.io/e/same-event'
    });

    renderCreatePage();

    expect(screen.getAllByText('Team Sync').length).toBe(1);
    expect(screen.queryByText(/Events you joined|My votes/)).not.toBeInTheDocument();
  });

  it('prunes stale saved events from browser storage on first load', async () => {
    missingEventSlugs.add('stale-created');
    missingEventSlugs.add('stale-joined');
    saveOrganizerEvent({
      slug: 'stale-created',
      title: 'Stale created event',
      eventType: 'recurring',
      shareUrl: 'https://whenwemeet.io/e/stale-created'
    });
    saveParticipantEvent({
      slug: 'stale-joined',
      title: 'Stale joined event',
      eventType: 'one_time',
      shareUrl: 'https://whenwemeet.io/e/stale-joined'
    });

    renderCreatePage();

    await waitFor(() => {
      expect(loadOrganizerEvents().some((item) => item.slug === 'stale-created')).toBe(false);
      expect(loadParticipantEvents().some((item) => item.slug === 'stale-joined')).toBe(false);
    });
  });

  it('refreshes saved event titles from storage on window focus', async () => {
    saveOrganizerEvent({
      slug: 'same-event',
      title: 'Team Sync',
      eventType: 'recurring',
      shareUrl: 'https://whenwemeet.io/e/same-event'
    });

    renderCreatePage();
    expect(screen.getByText('Team Sync')).toBeInTheDocument();

    saveOrganizerEvent({
      slug: 'same-event',
      title: 'Renamed Team Sync',
      eventType: 'recurring',
      shareUrl: 'https://whenwemeet.io/e/same-event'
    });

    act(() => {
      window.dispatchEvent(new Event('focus'));
    });

    await waitFor(() => {
      expect(screen.getByText('Renamed Team Sync')).toBeInTheDocument();
    });
  });

  it('keeps list actions visible with very long event titles', () => {
    const longTitle =
      'Very long event name description that keeps growing to verify wrapping across mobile cards without breaking action controls';
    saveOrganizerEvent({
      slug: 'long-created',
      title: longTitle,
      eventType: 'recurring',
      shareUrl: 'https://whenwemeet.io/e/long-created'
    });
    saveParticipantEvent({
      slug: 'long-joined',
      title: longTitle,
      eventType: 'one_time',
      shareUrl: 'https://whenwemeet.io/e/long-joined'
    });

    renderCreatePage();

    expect(screen.getAllByText(longTitle).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('link', { name: 'Open' }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('button', { name: 'Delete' }).length).toBeGreaterThan(0);
  });

  it('shows support contact email on create page', () => {
    renderCreatePage();

    expect(screen.getByText(/whenwemeet\.io is free forever/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Feedback' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Contact' })).toHaveAttribute('href', 'mailto:000yube@gmail.com');
    expect(screen.getByRole('link', { name: 'About' })).toBeInTheDocument();
  });

  it('opens and submits footer feedback on create page', async () => {
    const user = userEvent.setup();
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    renderCreatePage();

    await user.click(screen.getByRole('button', { name: 'Feedback' }));
    expect(screen.getByRole('dialog', { name: 'Send feedback' })).toBeInTheDocument();

    await user.click(screen.getByRole('radio', { name: 'Something was confusing' }));
    await user.click(screen.getByRole('button', { name: 'Send feedback' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Send feedback' })).not.toBeInTheDocument();
    });

    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/api/feedback'),
      expect.objectContaining({ method: 'POST' })
    );
  });

  it('keeps ad slot hidden while traffic gate is below threshold', async () => {
    vi.stubEnv('VITE_SHOW_PRICING_EXPERIMENT', 'true');
    renderCreatePage();
    expect(await screen.findByLabelText('Pricing experiment')).toBeInTheDocument();
    expect(screen.getByTestId('ad-slot-hidden')).toBeInTheDocument();
  });

  it('shows ad slot preview once traffic gate is enabled', async () => {
    vi.stubEnv('VITE_SHOW_PRICING_EXPERIMENT', 'true');
    trafficGateResponse = {
      rolling_30d_unique_visitors: 120000,
      ads_min_unique_visitors_30d: 100000,
      ads_enabled: true,
      pricing_experiment_variant: 'founder_plus',
      as_of: '2026-01-15T12:00:00Z'
    };
    renderCreatePage();
    expect(await screen.findByTestId('ad-slot')).toBeInTheDocument();
    expect(screen.getByText('Variant: founder_plus')).toBeInTheDocument();
  });

  it('hides pricing experiment card by default', () => {
    renderCreatePage();
    expect(screen.queryByLabelText('Pricing experiment')).not.toBeInTheDocument();
    expect(screen.queryByTestId('ad-slot')).not.toBeInTheDocument();
    expect(screen.queryByTestId('ad-slot-hidden')).not.toBeInTheDocument();
  });

  it('updates event timezone and closes picker after selection', async () => {
    const user = userEvent.setup();
    renderCreatePage();

    const timezoneTrigger = screen.getByRole('button', { name: 'Event timezone' });
    await user.click(timezoneTrigger);
    expect(screen.getByPlaceholderText('Search city, country, or timezone')).toBeInTheDocument();

    await user.type(screen.getByPlaceholderText('Search city, country, or timezone'), 'tokyo');
    const tokyoLabel = await screen.findByText(/Tokyo, Japan/i);
    const tokyoOptionButton = tokyoLabel.closest('button');
    if (!tokyoOptionButton) {
      throw new Error('Expected Tokyo timezone option button');
    }
    await user.click(tokyoOptionButton);

    expect(screen.getByRole('button', { name: 'Event timezone' })).toHaveTextContent(/Tokyo/i);
    expect(screen.queryByPlaceholderText('Search city, country, or timezone')).not.toBeInTheDocument();
  });

  it('auto-detects event timezone on initial load', () => {
    renderCreatePage();
    expect(screen.getByRole('button', { name: 'Event timezone' })).toHaveTextContent(/Toronto/i);
  });

  it('keeps auto-detected timezone when switching planning modes', async () => {
    const user = userEvent.setup();
    renderCreatePage();

    const timezoneTrigger = screen.getByRole('button', { name: 'Event timezone' });
    expect(timezoneTrigger).toHaveTextContent(/Toronto/i);

    await user.click(screen.getByRole('button', { name: 'Advanced' }));
    await user.click(screen.getByRole('button', { name: 'Simple' }));
    expect(screen.getByRole('button', { name: 'Event timezone' })).toHaveTextContent(/Toronto/i);
  });

  it('defaults to simple mode and reveals advanced controls only after switching mode', async () => {
    const user = userEvent.setup();
    renderCreatePage();

    expect(screen.getByRole('button', { name: 'Simple' })).toHaveClass('border-accent');
    expect(screen.queryByText('Template library')).not.toBeInTheDocument();
    expect(screen.queryByText('Calendar overlay (beta)')).not.toBeInTheDocument();
    expect(screen.queryByText('Quick availability blocks')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Advanced' }));
    expect(screen.queryByText('Template library')).not.toBeInTheDocument();
    expect(screen.queryByText('Calendar overlay (beta)')).not.toBeInTheDocument();
  });

  it('keeps language and event-timezone selectors on the same control height', () => {
    renderCreatePage();

    expect(screen.getByLabelText('Language').className).toContain('h-11');
    expect(screen.getByRole('button', { name: 'Event timezone' }).className).toContain('h-11');
  });

  it('supports advanced custom URL checks and hides removed custom background controls', async () => {
    const user = userEvent.setup();
    renderCreatePage();

    expect(screen.queryByLabelText('Custom event URL')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Advanced' }));
    const slugInput = screen.getByLabelText('Custom event URL');
    await user.type(slugInput, 'team-sync');
    await waitFor(() => {
      expect(screen.getByTestId('custom-slug-status')).toHaveTextContent('available');
    });
    expect(screen.queryByText('Custom background')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Upload custom background image')).not.toBeInTheDocument();
  });

  it('keeps custom event URL advanced-only in payload after returning to simple mode', async () => {
    const user = userEvent.setup();
    renderCreatePage();

    await user.click(screen.getByRole('button', { name: 'Advanced' }));
    await user.type(screen.getByLabelText('Custom event URL'), 'advanced-slug');
    await user.click(screen.getByRole('button', { name: 'Simple' }));
    expect(screen.queryByLabelText('Custom event URL')).not.toBeInTheDocument();

    await user.type(screen.getByLabelText('Title'), 'Simple mode without custom URL');
    const firstStartSlot = screen.getAllByTitle(/Start slot/i)[0];
    await user.click(firstStartSlot);
    await user.click(screen.getByRole('button', { name: 'Create event' }));

    await waitFor(() => expect(lastCreateEventPayload).not.toBeNull());
    expect(lastCreateEventPayload?.custom_slug).toBeUndefined();
  });

  it('lets advanced mode change grid granularity and keeps simple mode fixed at 30 minutes', async () => {
    const user = userEvent.setup();
    renderCreatePage();

    expect(screen.queryByLabelText('Grid granularity')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Advanced' }));
    const granularitySelect = screen.getByLabelText('Grid granularity');
    expect(granularitySelect).toHaveValue('30');
    await user.selectOptions(granularitySelect, '60');
    expect(granularitySelect).toHaveValue('60');
    expect(screen.getByText(/every 60 minutes/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Simple' }));
    expect(screen.queryByLabelText('Grid granularity')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Advanced' }));
    expect(screen.getByLabelText('Grid granularity')).toHaveValue('30');
  });

  it('shows taken status for unavailable custom URL', async () => {
    slugAvailabilityResponse = { available: false };
    const user = userEvent.setup();
    renderCreatePage();

    await user.click(screen.getByRole('button', { name: 'Advanced' }));
    await user.type(screen.getByLabelText('Custom event URL'), 'already-used');

    await waitFor(() => {
      expect(screen.getByTestId('custom-slug-status')).toHaveTextContent('already taken');
    });
  });

  it('shows optional event password controls in advanced mode', async () => {
    const user = userEvent.setup();
    renderCreatePage();

    await user.click(screen.getByRole('button', { name: 'Advanced' }));
    const passcodeInput = screen.getByLabelText('Event password') as HTMLInputElement;
    expect(passcodeInput).toBeInTheDocument();
    expect(passcodeInput.type).toBe('password');
    await user.type(passcodeInput, 'team-secret');
    expect(passcodeInput.value).toBe('team-secret');
    expect(screen.getByText(/Voters must enter this password before/i)).toBeInTheDocument();
  });

  it('shows event expiration only in advanced mode with default 2 weeks and permanent-delete note', async () => {
    const user = userEvent.setup();
    renderCreatePage();

    expect(screen.queryByLabelText('Event expiration')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Advanced' }));
    const expirationSelect = screen.getByLabelText('Event expiration') as HTMLSelectElement;
    expect(expirationSelect.value).toBe('14');
    expect(screen.getByText(/permanently deleted/i)).toBeInTheDocument();
  });

  it('submits configured advanced expiration window', async () => {
    const user = userEvent.setup();
    renderCreatePage();

    await user.click(screen.getByRole('button', { name: 'Advanced' }));
    await user.selectOptions(screen.getByLabelText('Event expiration'), '30');
    await user.type(screen.getByLabelText('Title'), 'Thirty day event');
    const firstStartSlot = screen.getAllByTitle(/Start slot/i)[0];
    await user.click(firstStartSlot);
    await user.click(screen.getByRole('button', { name: 'Create event' }));

    await waitFor(() => expect(lastCreateEventPayload).not.toBeNull());
    expect(lastCreateEventPayload?.expiration_days).toBe(30);
  });

  it('does not submit create payload when short advanced event password is entered', async () => {
    const user = userEvent.setup();
    renderCreatePage();

    await user.click(screen.getByRole('button', { name: 'Advanced' }));
    const passcodeInput = screen.getByLabelText('Event password') as HTMLInputElement;
    await user.type(passcodeInput, '123');
    await user.click(screen.getByRole('button', { name: 'Create event' }));

    await waitFor(() => {
      expect(lastCreateEventPayload).toBeNull();
    });
  });

  it('does not render mobile template library controls in advanced mode', async () => {
    stubMatchMedia(true);
    const user = userEvent.setup();
    renderCreatePage();

    await user.click(screen.getByRole('button', { name: 'Advanced' }));
    expect(screen.queryByRole('button', { name: 'Browse templates' })).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Template library' })).not.toBeInTheDocument();
  });

  it('does not open template sheet with keyboard in mobile advanced mode', async () => {
    stubMatchMedia(true);
    const user = userEvent.setup();
    renderCreatePage();

    await user.click(screen.getByRole('button', { name: 'Advanced' }));
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Template library' })).not.toBeInTheDocument();
  });

  it('keeps create form visible in mobile advanced mode without template dialog overlays', async () => {
    stubMatchMedia(true);
    const user = userEvent.setup();
    renderCreatePage();

    await user.click(screen.getByRole('button', { name: 'Advanced' }));
    const titleInput = screen.getByLabelText('Title');
    expect(titleInput.closest('form')).not.toHaveAttribute('aria-hidden');
    await user.type(titleInput, 'Mobile advanced');
    expect(titleInput).toHaveValue('Mobile advanced');
  });

  it('shows one-time validation error when all dates are removed', async () => {
    const user = userEvent.setup();
    renderCreatePage();

    await user.click(screen.getByRole('button', { name: 'One-time' }));
    await user.type(screen.getByLabelText('Title'), 'One-time without days');

    const oneTimeSection = screen.getByRole('button', { name: 'Add day' }).closest('section');
    expect(oneTimeSection).not.toBeNull();
    if (!oneTimeSection) {
      throw new Error('Expected one-time controls section');
    }

    const removableDayChip = within(oneTimeSection)
      .getAllByRole('button')
      .find((button) => (button.textContent || '').includes('×'));
    if (!removableDayChip) {
      throw new Error('Expected at least one removable day chip');
    }
    await user.click(removableDayChip);

    await user.click(screen.getByRole('button', { name: 'Create event' }));
    expect(screen.getByText('Add at least one date for one-time events.')).toBeInTheDocument();
  });

  it('shows recurring validation error when no weekdays are selected', async () => {
    const user = userEvent.setup();
    renderCreatePage();

    await user.type(screen.getByLabelText('Title'), 'Recurring without weekdays');
    for (const weekday of ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']) {
      await user.click(screen.getByRole('button', { name: weekday }));
    }

    await user.click(screen.getByRole('button', { name: 'Create event' }));
    expect(screen.getByText('Select at least one weekday for recurring events.')).toBeInTheDocument();
  });

  it('uses 24-hour range selectors without AM/PM labels', async () => {
    const user = userEvent.setup();
    renderCreatePage();
    await user.click(screen.getByRole('button', { name: 'Advanced' }));

    const startSelect = screen.getByLabelText('Earliest start time');
    const endSelect = screen.getByLabelText('Latest end time');
    const startLabels = within(startSelect).getAllByRole('option').map((option) => option.textContent || '');
    const endLabels = within(endSelect).getAllByRole('option').map((option) => option.textContent || '');

    expect(startLabels.some((label) => /AM|PM/i.test(label))).toBe(false);
    expect(endLabels.some((label) => /AM|PM/i.test(label))).toBe(false);
    expect(startLabels).toContain('08:00');
    expect(endLabels).toContain('20:00');
  });

  it('keeps earliest start at least one granularity step earlier than latest end', async () => {
    const user = userEvent.setup();
    renderCreatePage();
    await user.click(screen.getByRole('button', { name: 'Advanced' }));

    await user.selectOptions(screen.getByLabelText('Earliest start time'), '19:30');
    const endSelect = screen.getByLabelText('Latest end time');
    const endLabels = within(endSelect).getAllByRole('option').map((option) => option.textContent || '');
    expect(endLabels).not.toContain('19:30');
    expect(endLabels).toContain('20:00');

    await user.selectOptions(screen.getByLabelText('Earliest start time'), '08:00');
    await user.selectOptions(endSelect, '08:30');
    const startSelect = screen.getByLabelText('Earliest start time');
    const startLabels = within(startSelect).getAllByRole('option').map((option) => option.textContent || '');
    expect(startSelect).toHaveValue('08:00');
    expect(startLabels).toContain('08:00');
    expect(startLabels).not.toContain('08:30');
  });

  it('imports calendar overlay and applies suggested free slots', async () => {
    vi.stubEnv('VITE_ENABLE_CALENDAR_OVERLAY_BETA', 'true');
    const user = userEvent.setup();
    renderCreatePage();
    await user.click(screen.getByRole('button', { name: 'Advanced' }));

    const icsInput = screen.getByLabelText('Import ICS file');
    const file = new File(
      [
        ['BEGIN:VCALENDAR', 'VERSION:2.0', 'BEGIN:VEVENT', 'DTSTART:20260105T090000Z', 'DTEND:20260105T093000Z', 'END:VEVENT', 'END:VCALENDAR'].join(
          '\r\n'
        )
      ],
      'busy.ics',
      { type: 'text/calendar' }
    );
    await user.upload(icsInput, file);

    expect(await screen.findByText(/Source: busy\.ics/)).toBeInTheDocument();
    const busySlot = screen.getByRole('button', { name: /Mon 09:00/ });
    expect(busySlot.className).toContain('bg-rose-50');

    await user.click(screen.getByRole('button', { name: 'Apply suggested free slots' }));
    const suggestedSlot = screen.getByRole('button', { name: /Mon 10:00/ });
    expect(suggestedSlot.className).toContain('bg-teal-600');
  });

  it('connects Google calendar in advanced mode and applies oauth overlay result', async () => {
    vi.stubEnv('VITE_ENABLE_CALENDAR_OVERLAY_BETA', 'true');
    const user = userEvent.setup();
    const popupWindow = {
      closed: false,
      close: vi.fn(),
      location: { href: '' }
    } as unknown as Window;
    vi.spyOn(window, 'open').mockReturnValue(popupWindow);

    renderCreatePage();
    await user.click(screen.getByRole('button', { name: 'Advanced' }));

    await user.click(screen.getByRole('button', { name: 'Connect Google Calendar' }));
    const fetchSpy = vi.mocked(globalThis.fetch);
    await waitFor(() => {
      expect(fetchSpy.mock.calls.some((call) => String(call[0]).includes('/api/calendar/overlay/oauth/google/start'))).toBe(true);
    });

    act(() => {
      window.dispatchEvent(
        new MessageEvent('message', {
          data: {
            type: 'when2plan_calendar_overlay_oauth',
            provider: 'google',
            status: 'success',
            overlay: {
              privacy_mode: 'busy_free_only',
              parsed_events: 2,
              busy_blocks: [
                {
                  day_key: '1',
                  time_key: '09:00',
                  slot_start_utc: '2026-01-05T09:00:00Z',
                  slot_end_utc: '2026-01-05T09:30:00Z'
                }
              ],
              suggested_slots: [
                {
                  day_key: '1',
                  time_key: '10:00',
                  slot_start_utc: '2026-01-05T10:00:00Z',
                  slot_end_utc: '2026-01-05T10:30:00Z'
                }
              ]
            }
          }
        })
      );
    });

    expect(await screen.findByText(/Source: Google calendar/)).toBeInTheDocument();
    const busySlot = screen.getByRole('button', { name: /Mon 09:00/ });
    expect(busySlot.className).toContain('bg-rose-50');
  });

  it('shows setup guidance when Google/Outlook OAuth is unavailable', async () => {
    vi.stubEnv('VITE_ENABLE_CALENDAR_OVERLAY_BETA', 'true');
    overlayProvidersResponse = {
      google: {
        enabled: false,
        status: 'not_configured',
        display_name: 'Google Calendar',
        setup_hint: 'Set required server environment variables before enabling OAuth.',
        missing_required_env: ['GO_CALENDAR_GOOGLE_CLIENT_ID', 'GO_CALENDAR_GOOGLE_CLIENT_SECRET', 'GO_CALENDAR_GOOGLE_REDIRECT_URI']
      },
      outlook: {
        enabled: false,
        status: 'not_configured',
        display_name: 'Outlook Calendar',
        setup_hint: 'Set required server environment variables before enabling OAuth.',
        missing_required_env: ['GO_CALENDAR_OUTLOOK_CLIENT_ID', 'GO_CALENDAR_OUTLOOK_CLIENT_SECRET', 'GO_CALENDAR_OUTLOOK_REDIRECT_URI']
      }
    };

    const user = userEvent.setup();
    renderCreatePage();
    await user.click(screen.getByRole('button', { name: 'Advanced' }));

    expect(await screen.findByText('Google and Outlook OAuth are not configured on this server yet. You can still import an ICS file below.')).toBeInTheDocument();
    const googleButton = screen.getByRole('button', { name: 'Google setup required' });
    const outlookButton = screen.getByRole('button', { name: 'Outlook setup required' });
    expect(googleButton).toBeDisabled();
    expect(outlookButton).toBeDisabled();
    expect(screen.getAllByText('Set required server environment variables before enabling OAuth.').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText(/GO_CALENDAR_GOOGLE_CLIENT_ID/)).toBeInTheDocument();
    expect(screen.getByText(/GO_CALENDAR_OUTLOOK_CLIENT_ID/)).toBeInTheDocument();
  });

  it('uses mobile wizard steps before enabling final create action', async () => {
    stubMatchMedia(true);
    const user = userEvent.setup();
    renderCreatePage();

    expect(screen.getByText('Create flow')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Continue to availability' })).toBeInTheDocument();
    expect(screen.queryByText('Paint proposed slots')).not.toBeInTheDocument();

    await user.type(screen.getByLabelText('Title'), 'Mobile wizard');
    await user.click(screen.getByRole('button', { name: 'Continue to availability' }));

    expect(screen.getByText('Paint proposed slots')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Continue to share' }));

    expect(screen.getByText('Paint at least one proposed time slot.')).toBeInTheDocument();
    expect(screen.queryByText('Share prep before create')).not.toBeInTheDocument();
  });

  it('keeps quick availability blocks advanced-only on mobile', async () => {
    stubMatchMedia(true);
    const user = userEvent.setup();
    renderCreatePage();

    await user.click(screen.getByRole('button', { name: 'Advanced' }));
    await user.type(screen.getByLabelText('Title'), 'Quick blocks');
    await user.click(screen.getByRole('button', { name: 'Continue to availability' }));

    expect(screen.getByText('Quick availability blocks')).toBeInTheDocument();
    expect(screen.queryByText('Calendar overlay (beta)')).not.toBeInTheDocument();
    expect(screen.getByText('Selected starts: 0')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Add block' }));
    expect(screen.getByText(/Selected starts: [1-9]/)).toBeInTheDocument();
  });

  it('keeps mobile wizard hot-path buttons active in simple mode', async () => {
    stubMatchMedia(true);
    const user = userEvent.setup();
    renderCreatePage();

    const continueToAvailability = screen.getByRole('button', { name: 'Continue to availability' });
    expect(continueToAvailability).toBeEnabled();

    await user.type(screen.getByLabelText('Title'), 'Hot path mobile');
    await user.click(continueToAvailability);

    const continueToShare = screen.getByRole('button', { name: 'Continue to share' });
    expect(continueToShare).toBeEnabled();
    await user.click(continueToShare);

    expect(screen.getByText('Paint at least one proposed time slot.')).toBeInTheDocument();
    expect(screen.queryByText('Share prep before create')).not.toBeInTheDocument();
  });

  it('does not show no-valid-starts error when starts are already selected', async () => {
    stubMatchMedia(true);
    const user = userEvent.setup();
    renderCreatePage();
    await user.click(screen.getByRole('button', { name: 'Advanced' }));
    await user.type(screen.getByLabelText('Title'), 'No-op quick block');
    await user.click(screen.getByRole('button', { name: 'Continue to availability' }));

    fireEvent.change(screen.getByLabelText('Start'), { target: { value: '09:00' } });
    fireEvent.change(screen.getByLabelText('End'), { target: { value: '10:00' } });
    await user.click(screen.getByRole('button', { name: 'Add block' }));
    expect(screen.getByText(/Selected starts: [1-9]/)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Start'), { target: { value: '09:10' } });
    fireEvent.change(screen.getByLabelText('End'), { target: { value: '09:40' } });
    await user.click(screen.getByRole('button', { name: 'Add block' }));

    expect(screen.queryByText('No valid starts could be added from that block. Try a wider block or adjust event length.')).not.toBeInTheDocument();
    expect(screen.getByText('No new starts were added from that block.')).toBeInTheDocument();
    expect(screen.getByText(/Selected starts: [1-9]/)).toBeInTheDocument();
  });

  it('falls back to first available day when quick-block day selection is empty', async () => {
    stubMatchMedia(true);
    const user = userEvent.setup();
    renderCreatePage();
    await user.click(screen.getByRole('button', { name: 'Advanced' }));
    await user.type(screen.getByLabelText('Title'), 'Fallback day');
    await user.click(screen.getByRole('button', { name: 'Continue to availability' }));

    fireEvent.change(screen.getByLabelText('Day'), { target: { value: '' } });
    await user.click(screen.getByRole('button', { name: 'Add block' }));

    expect(screen.queryByText('Add days first, then paint proposed time slots.')).not.toBeInTheDocument();
    expect(screen.getByText(/Selected starts: [1-9]/)).toBeInTheDocument();
  });

});
