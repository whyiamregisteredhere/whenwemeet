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
  loadOrganizerEvents,
  loadParticipantEvents,
  saveOrganizerEvent,
  saveParticipantEvent
} from '../lib/sessionStore';
import * as timezoneLib from '../lib/timezone-detect';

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

function stubMatchMediaByQuery(resolver: (query: string) => boolean) {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: resolver(query),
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

function revealSecondaryCreateAids() {
  Object.defineProperty(window, 'scrollY', {
    configurable: true,
    value: 400
  });
  act(() => {
    window.dispatchEvent(new Event('scroll'));
  });
}

async function openMoreOptions(user: ReturnType<typeof userEvent.setup>) {
  const toggle = screen.getByRole('button', { name: 'Advanced settings' });
  if (toggle.getAttribute('aria-expanded') !== 'true') {
    await user.click(toggle);
  }
  return toggle;
}

async function switchPlanningMode(user: ReturnType<typeof userEvent.setup>, _mode: 'Simple' | 'Advanced') {
  return openMoreOptions(user);
}

describe('CreateEventPage UI behavior', () => {
  let slugAvailabilityResponse: {
    available: boolean;
  };
  let missingEventSlugs: Set<string>;
  let lastCreateEventPayload: Record<string, unknown> | null;

  beforeEach(() => {
    window.localStorage.clear();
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
              ...(lastCreateEventPayload?.discord_setup ? { posted_to_discord: true } : {}),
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
      return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });
    });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('shows recurring weekday controls in the main flow before the grid', async () => {
    const user = userEvent.setup();
    renderCreatePage();

    await user.click(screen.getByRole('button', { name: 'Recurring' }));

    expect(screen.getByText('Pick the weekdays voters should see.')).toBeInTheDocument();
    const section = screen.getByTestId('recurring-weekday-main-group');
    const labels = within(section)
      .getAllByRole('button')
      .map((button) => button.textContent?.trim());
    expect(labels).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
    for (const weekday of ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']) {
      expect(screen.getByRole('button', { name: weekday })).toHaveClass('bg-accent');
    }
  });

  it('marks the heavy create-grid panel with deferred rendering hints on mobile', async () => {
    stubMatchMediaByQuery((query) => query.includes('max-width: 768px'));
    const user = userEvent.setup();
    renderCreatePage();
    await user.click(screen.getByRole('button', { name: 'Pick specific times instead' }));
    expect(await screen.findByTestId('proposed-slots-grid-panel')).toHaveClass('defer-render');
  });

  it('renders the availability grid immediately on desktop', async () => {
    renderCreatePage();
    expect(screen.queryByTestId('proposed-slots-grid-panel')).not.toBeInTheDocument();
    expect(await screen.findByText('Earliest start time')).toBeInTheDocument();
  });

  it('keeps advanced mode functional without showing template library UI', async () => {
    const user = userEvent.setup();
    renderCreatePage();

    await switchPlanningMode(user, 'Advanced');
    expect(screen.queryByText('Template library')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Browse templates' })).not.toBeInTheDocument();
    expect(screen.queryByText('Calendar overlay (beta)')).not.toBeInTheDocument();
    await user.type(screen.getByLabelText(/Title/), 'Advanced no templates');
    expect(screen.getByLabelText('Hours')).toHaveValue('0');
    expect(screen.getByLabelText('Minutes')).toHaveValue('30');
  });

  it('switches to one-time mode and shows date picker controls', async () => {
    const user = userEvent.setup();
    renderCreatePage();

    await user.click(screen.getByRole('button', { name: 'One-time' }));

    expect(screen.getByText('Select dates')).toBeInTheDocument();
    expect(screen.queryByText('Pick the weekdays voters should see.')).not.toBeInTheDocument();
  });

  it('keeps event type guidance separate from the top control rows', async () => {
    const user = userEvent.setup();
    renderCreatePage();

    expect(screen.getByTestId('create-primary-fields-row')).toBeInTheDocument();
    expect(screen.getByTestId('create-scheduling-basics-row')).toBeInTheDocument();
    expect(screen.getByTestId('event-type-guidance')).toHaveTextContent(
      'One-time is for specific dates. Recurring is for the same weekly pattern.'
    );
    expect(screen.queryByText(/Use one-time for one or several specific dates/i)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Recurring' }));
    expect(screen.queryByTestId('create-scheduling-basics-row')).not.toBeInTheDocument();
  });

  it('sends anonymous_mode=true when anonymous voting is enabled', async () => {
    const user = userEvent.setup();
    renderCreatePage();

    expect(screen.queryByLabelText('Allow anonymous voting (name not required)')).not.toBeInTheDocument();
    await switchPlanningMode(user, 'Advanced');
    expect(screen.getByLabelText('Allow anonymous voting (name not required)')).toBeVisible();

    await user.type(screen.getByLabelText(/Title/), 'Anonymous test event');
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
    const openEvent = await screen.findByRole('link', { name: 'Open event' });
    // The next step must not hide inside the collapsed "More share options".
    expect(openEvent.closest('details')).toBeNull();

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

  it('on a phone with a share sheet, ends on Share to a chat and keeps Copy link in the options', async () => {
    stubMatchMediaByQuery((query) => query.includes('max-width: 768px'));
    const share = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(window.navigator, 'share', { configurable: true, value: share });
    try {
      const user = userEvent.setup();
      renderCreatePage();
      await user.click(screen.getByRole('button', { name: 'Pick specific times instead' }));
      await user.click((await screen.findAllByTitle(/Start slot/i))[0]);
      await user.click(screen.getByRole('button', { name: 'Create event' }));

      const shareButton = await screen.findByRole('button', { name: 'Share to a chat' });
      expect(shareButton.closest('details')).toBeNull();
      expect(screen.getByRole('button', { name: 'Copy link' }).closest('details')).not.toBeNull();
      expect(screen.getByText('Organizer restore link').closest('details')).not.toHaveAttribute('open');

      await user.click(shareButton);
      expect(share).toHaveBeenCalledWith(expect.objectContaining({ url: expect.stringContaining('new-event') }));
    } finally {
      delete (window.navigator as { share?: unknown }).share;
    }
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
      'poll_shared',
      expect.objectContaining({
        poll_id: 'new-event',
        share_method: 'copy_link',
        surface: 'create_end',
        result: 'success'
      })
    );
  });

  it('opened from a Discord Set up link: fills the title, sends the setup once, and says the vote is in the channel', async () => {
    window.history.replaceState(null, '', '/?discord_setup=AbCdEfGhIjKlMnOpQrStUv&title=Game%20night');
    try {
      const user = userEvent.setup();
      renderCreatePage();
      expect(screen.getByLabelText(/Title/)).toHaveValue('Game night');

      await user.click((await screen.findAllByTitle(/Start slot/i))[0]);
      await user.click(screen.getByRole('button', { name: 'Create event' }));
      await waitFor(() => expect(lastCreateEventPayload?.discord_setup).toBe('AbCdEfGhIjKlMnOpQrStUv'));
      expect(await screen.findByText('The vote is now in your Discord channel.')).toBeInTheDocument();
      expect(window.sessionStorage.getItem('wwm.discordSetup')).toBeNull();
    } finally {
      window.history.replaceState(null, '', '/');
      window.sessionStorage.clear();
    }
  });

  it('a normal create sends no Discord setup', async () => {
    const user = userEvent.setup();
    renderCreatePage();
    await user.click((await screen.findAllByTitle(/Start slot/i))[0]);
    await user.click(screen.getByRole('button', { name: 'Create event' }));
    await waitFor(() => expect(lastCreateEventPayload).not.toBeNull());
    expect(lastCreateEventPayload?.discord_setup).toBeUndefined();
    expect(screen.queryByText('The vote is now in your Discord channel.')).not.toBeInTheDocument();
  });

  it('allows creating an event without entering a title', async () => {
    const user = userEvent.setup();
    renderCreatePage();

    const firstStartSlot = screen.getAllByTitle(/Start slot/i)[0];
    await user.click(firstStartSlot);
    await user.click(screen.getByRole('button', { name: 'Create event' }));

    await waitFor(() => expect(lastCreateEventPayload).not.toBeNull());
    expect(lastCreateEventPayload?.title).toBe('Untitled event');
  });

  it('keeps anonymous_mode=false by default when advanced options are untouched', async () => {
    const user = userEvent.setup();
    renderCreatePage();

    await openMoreOptions(user);
    await user.type(screen.getByLabelText(/Title/), 'Simple mode event');
    const firstStartSlot = screen.getAllByTitle(/Start slot/i)[0];
    await user.click(firstStartSlot);
    await user.click(screen.getByRole('button', { name: 'Create event' }));

    await waitFor(() => expect(lastCreateEventPayload).not.toBeNull());
    expect(lastCreateEventPayload?.anonymous_mode).toBe(false);
    expect(lastCreateEventPayload).not.toHaveProperty('expiration_days');
  });

  it('keeps the primary create flow english-first without a language selector', () => {
    renderCreatePage();
    expect(screen.queryByLabelText('Language')).not.toBeInTheDocument();
    expect(screen.getAllByRole('heading', { name: 'Create event' })[0]).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create event' })).toBeInTheDocument();
    expect(screen.getByText('Event type')).toBeInTheDocument();
    expect(screen.getAllByText('Time options').length).toBeGreaterThan(0);
  });

  it('shows organizer restore link only after event creation without manual restore fields', async () => {
    const user = userEvent.setup();
    renderCreatePage();

    expect(screen.queryByText('Organizer restore link')).not.toBeInTheDocument();
    const firstStartSlot = screen.getAllByTitle(/Start slot/i)[0];
    await user.click(firstStartSlot);
    await user.click(screen.getByRole('button', { name: 'Create event' }));

    expect(await screen.findByText('Organizer restore link')).toBeInTheDocument();
    expect(screen.queryByText('Paste permanent organizer link')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Restore access' })).not.toBeInTheDocument();
  });

  it('inside Telegram, ends on one Share to a chat button instead of the web share panel', async () => {
    const openTelegramLink = vi.fn();
    sessionStorage.setItem('whenwemeet:telegram', JSON.stringify({ initData: 'signed', setupId: '' }));
    window.Telegram = { WebApp: { openTelegramLink, initDataUnsafe: {} } as never };
    const webFetch = vi.mocked(globalThis.fetch).getMockImplementation()!;
    vi.mocked(globalThis.fetch).mockImplementation((input, init) =>
      webFetch(String(input).replace('/api/telegram/create', '/api/events'), init));
    try {
      const user = userEvent.setup();
      renderCreatePage();
      await user.click(screen.getAllByTitle(/Start slot/i)[0]);
      await user.click(screen.getByRole('button', { name: 'Create event' }));

      const done = await screen.findByTestId('telegram-created');
      expect(within(done).getByRole('link', { name: 'Open event' })).toHaveAttribute('href', '/e/new-event');
      expect(screen.queryByText('More share options')).not.toBeInTheDocument();
      expect(screen.getByText('Organizer restore link').closest('details')).not.toHaveAttribute('open');

      await user.click(within(done).getByRole('button', { name: 'Share to a chat' }));
      expect(openTelegramLink).toHaveBeenCalledWith(expect.stringMatching(/^https:\/\/t\.me\/share\/url\?url=http/));
      expect(vi.mocked(globalThis.fetch).mock.calls.some(([url]) => String(url).includes('/api/telegram/create'))).toBe(true);
    } finally {
      sessionStorage.clear();
      delete window.Telegram;
    }
  });

  it('copies a permanent organizer restore link after event creation', async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(window.navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText
      }
    });

    renderCreatePage();

    const firstStartSlot = screen.getAllByTitle(/Start slot/i)[0];
    await user.click(firstStartSlot);
    await user.click(screen.getByRole('button', { name: 'Create event' }));
    expect(await screen.findByRole('link', { name: 'Open event' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Copy organizer restore link' }));

    expect(writeText).toHaveBeenCalledTimes(1);
    expect(String(writeText.mock.calls[0]?.[0] || '')).toContain('/restore/new-event#token=org-token');
  });

  it('keeps saved organizer events available locally without query-string restore flow', async () => {
    saveOrganizerEvent({
      slug: 'restored-event',
      title: 'Recovered Event',
      eventType: 'recurring',
      shareUrl: 'http://localhost:5173/s/restored-event'
    });

    renderCreatePage();

    expect(loadOrganizerEvents().some((eventItem) => eventItem.slug === 'restored-event')).toBe(true);
    expect(screen.queryByText(/restored\./i)).not.toBeInTheDocument();
  });

  it('limits event length hour options to current visible range in advanced mode', async () => {
    const user = userEvent.setup();
    renderCreatePage();
    await switchPlanningMode(user, 'Advanced');

    const hoursSelect = screen.getByLabelText('Hours');
    const hoursOptions = within(hoursSelect).getAllByRole('option').map((option) => option.textContent?.trim());
    expect(hoursOptions).toContain('12');
    expect(hoursOptions).not.toContain('24');
  });

  it('picking 1 hour gives a one-hour event, not 1 h 30 from the default', async () => {
    const user = userEvent.setup();
    renderCreatePage();
    await switchPlanningMode(user, 'Advanced');

    await user.selectOptions(screen.getByLabelText('Hours'), '1');
    expect(screen.getByLabelText('Hours')).toHaveValue('1');
    expect(screen.getByLabelText('Minutes')).toHaveValue('0');

    await user.selectOptions(screen.getByLabelText('Hours'), '0');
    expect(screen.getByLabelText('Minutes')).toHaveValue('30');
  });

  it('keeps event length controls inside advanced settings', async () => {
    const user = userEvent.setup();
    renderCreatePage();

    expect(screen.queryByLabelText('Event length')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Hours')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Minutes')).not.toBeInTheDocument();

    await openMoreOptions(user);
    expect(screen.getByLabelText('Hours')).toBeVisible();
    expect(screen.getByLabelText('Minutes')).toBeVisible();
  });

  it('does not render quick-start presets anymore', () => {
    renderCreatePage();
    revealSecondaryCreateAids();
    expect(screen.queryByText('Quick starts')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Dinner/i })).not.toBeInTheDocument();
  });

  it('hides quick-start presets in mobile simple mode', () => {
    stubMatchMedia(true);
    renderCreatePage();

    expect(screen.queryByText('Quick starts')).not.toBeInTheDocument();
    expect(screen.queryByText('One tap presets')).not.toBeInTheDocument();
  });

  it('supports entire-day length while keeping start/end controls visible', async () => {
    const user = userEvent.setup();
    renderCreatePage();

    await openMoreOptions(user);
    const allDayToggle = screen.getByRole('button', { name: /Entire day/i });
    await user.click(allDayToggle);
    const earliestStartInput = screen.getAllByLabelText('Earliest start time')[0];
    const latestEndInput = screen.getAllByLabelText('Latest end time')[0];
    expect(earliestStartInput).toBeInTheDocument();
    expect(latestEndInput).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getAllByTitle(/Start slot/i).length).toBeGreaterThan(0);
    });

    fireEvent.change(latestEndInput, { target: { value: '18:00' } });
    await waitFor(() => {
      expect(latestEndInput).toHaveValue('18:00');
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
    revealSecondaryCreateAids();
    fireEvent.click(screen.getByText(/Your events/));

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
    revealSecondaryCreateAids();
    fireEvent.click(screen.getByText(/Your events/));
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

  it('keeps saved-browser event sections visually separated from the block above on mobile', () => {
    saveOrganizerEvent({
      slug: 'same-event',
      title: 'Team Sync',
      eventType: 'recurring',
      shareUrl: 'https://whenwemeet.io/e/same-event'
    });

    renderCreatePage();
    revealSecondaryCreateAids();

    expect(screen.getByTestId('create-secondary-aids')).toHaveClass('mt-4');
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
    revealSecondaryCreateAids();
    fireEvent.click(screen.getByText(/Your events/));

    expect(screen.getAllByText(longTitle).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('link', { name: 'Open' }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('button', { name: 'Delete' }).length).toBeGreaterThan(0);
  });

  it('shows email-first support links without exposing the in-app feedback form', () => {
    renderCreatePage();

    expect(screen.getByText('Questions, feedback, or partnership inquiries? Contact:')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Feedback' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Feedback' })).toHaveAttribute('href', expect.stringContaining('mailto:000yube@gmail.com'));
    expect(screen.getByRole('link', { name: 'Contact' })).toHaveAttribute('href', 'mailto:000yube@gmail.com');
    expect(screen.getByRole('link', { name: 'Privacy' })).toHaveAttribute('href', '/privacy');
    expect(screen.getByRole('link', { name: 'Security' })).toHaveAttribute('href', expect.stringContaining('mailto:000yube@gmail.com'));
    expect(screen.getByRole('link', { name: 'About' })).toHaveAttribute('href', '/why-whenwemeet');
  });

  it('labels the one-time date selector', () => {
    renderCreatePage();

    expect(screen.getByText('Select dates')).toBeInTheDocument();
    expect(screen.queryByLabelText('Day')).not.toBeInTheDocument();
  });

  it('updates event timezone and closes picker after selection', async () => {
    const user = userEvent.setup();
    renderCreatePage();

    await openMoreOptions(user);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Toronto/i })).toHaveAttribute('aria-haspopup', 'dialog');
    });

    const timezoneTrigger = screen.getByRole('button', { name: /Toronto/i });
    await user.click(timezoneTrigger);
    expect(await screen.findByPlaceholderText('Search city, country, or timezone')).toBeInTheDocument();

    await user.type(screen.getByPlaceholderText('Search city, country, or timezone'), 'tokyo');
    const tokyoLabel = await screen.findByText(/Tokyo, Japan/i);
    const tokyoOptionButton = tokyoLabel.closest('button');
    if (!tokyoOptionButton) {
      throw new Error('Expected Tokyo timezone option button');
    }
    await user.click(tokyoOptionButton);

    expect(screen.getByRole('button', { name: /Tokyo/i })).toHaveTextContent(/Tokyo/i);
    expect(screen.queryByPlaceholderText('Search city, country, or timezone')).not.toBeInTheDocument();
  });

  it('pins the browser timezone at the top of the timezone picker', async () => {
    const user = userEvent.setup();
    renderCreatePage();

    await openMoreOptions(user);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Toronto/i })).toHaveAttribute('aria-haspopup', 'dialog');
    });

    await user.click(screen.getByRole('button', { name: /Toronto/i }));

    expect(await screen.findByPlaceholderText('Search city, country, or timezone')).toBeInTheDocument();
    const options = await screen.findAllByRole('option');
    expect(options[0]).toHaveTextContent(/Toronto, Canada/i);
    expect(options[0]).toHaveTextContent(/Auto-selected timezone/i);
  });

  it('auto-detects event timezone on initial load', () => {
    renderCreatePage();
    expect(screen.queryByRole('button', { name: /Toronto/i })).not.toBeInTheDocument();
  });

  it('keeps auto-detected timezone after opening advanced settings', async () => {
    const user = userEvent.setup();
    renderCreatePage();

    await openMoreOptions(user);
    expect(screen.getByRole('button', { name: /Toronto/i })).toHaveTextContent(/Toronto/i);
  });

  it('keeps advanced controls collapsed until advanced settings are opened', async () => {
    const user = userEvent.setup();
    renderCreatePage();

    expect(screen.queryByLabelText('Custom event URL')).not.toBeInTheDocument();
    expect(screen.queryByText('Template library')).not.toBeInTheDocument();
    expect(screen.queryByText('Calendar overlay (beta)')).not.toBeInTheDocument();
    expect(screen.queryByText('Quick availability blocks')).not.toBeInTheDocument();

    await openMoreOptions(user);
    expect(screen.getByLabelText('Custom event URL')).toBeInTheDocument();
    expect(screen.queryByText('Template library')).not.toBeInTheDocument();
    expect(screen.queryByText('Calendar overlay (beta)')).not.toBeInTheDocument();
  });

  it('keeps the timezone selector on the standard control height', () => {
    renderCreatePage();

    const user = userEvent.setup();
    return openMoreOptions(user).then(() => {
      expect(screen.getByRole('button', { name: /Toronto/i }).className).toContain('h-11');
    });
  });

  it('supports advanced custom URL checks and hides removed custom background controls', async () => {
    const user = userEvent.setup();
    renderCreatePage();

    expect(screen.queryByLabelText('Custom event URL')).not.toBeInTheDocument();
    await switchPlanningMode(user, 'Advanced');
    const slugInput = screen.getByLabelText('Custom event URL');
    await user.type(slugInput, 'team-sync');
    await waitFor(() => {
      expect(screen.getByTestId('custom-slug-status')).toHaveTextContent('available');
    });
    expect(screen.queryByText('Custom background')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Upload custom background image')).not.toBeInTheDocument();
  });

  it('omits custom event URL from payload when the advanced input is cleared before submit', async () => {
    const user = userEvent.setup();
    renderCreatePage();

    await switchPlanningMode(user, 'Advanced');
    const customUrl = screen.getByLabelText('Custom event URL');
    await user.type(customUrl, 'advanced-slug');
    await user.clear(customUrl);

    await user.type(screen.getByLabelText(/Title/), 'Simple mode without custom URL');
    const firstStartSlot = screen.getAllByTitle(/Start slot/i)[0];
    await user.click(firstStartSlot);
    await user.click(screen.getByRole('button', { name: 'Create event' }));

    await waitFor(() => expect(lastCreateEventPayload).not.toBeNull());
    expect(lastCreateEventPayload?.custom_slug).toBeUndefined();
  });

  it('lets advanced settings change grid granularity', async () => {
    const user = userEvent.setup();
    renderCreatePage();

    expect(screen.queryByLabelText('Grid granularity')).not.toBeInTheDocument();

    await switchPlanningMode(user, 'Advanced');
    const granularitySelect = screen.getByLabelText('Grid granularity');
    expect(granularitySelect).toHaveValue('30');
    await user.selectOptions(granularitySelect, '60');
    expect(granularitySelect).toHaveValue('60');
    expect(screen.getByText(/every 60 minutes/i)).toBeInTheDocument();
  });

  it('shows taken status for unavailable custom URL', async () => {
    slugAvailabilityResponse = { available: false };
    const user = userEvent.setup();
    renderCreatePage();

    await switchPlanningMode(user, 'Advanced');
    await user.type(screen.getByLabelText('Custom event URL'), 'already-used');

    await waitFor(() => {
      expect(screen.getByTestId('custom-slug-status')).toHaveTextContent('already taken');
    });
  });

  it('shows optional voting passcode controls in advanced mode', async () => {
    const user = userEvent.setup();
    renderCreatePage();

    await switchPlanningMode(user, 'Advanced');
    const passcodeInput = screen.getByLabelText(/Voting passcode/) as HTMLInputElement;
    expect(passcodeInput).toBeInTheDocument();
    expect(passcodeInput.type).toBe('password');
    await user.type(passcodeInput, 'team-secret');
    expect(passcodeInput.value).toBe('team-secret');
    expect(screen.getByText(/Voters must enter this passcode before/i)).toBeInTheDocument();
  });

  it('keeps the advanced custom url group flat instead of nesting another rounded card', async () => {
    const user = userEvent.setup();
    renderCreatePage();

    await switchPlanningMode(user, 'Advanced');
    const customUrlGroup = screen.getByTestId('advanced-url-group');
    expect(customUrlGroup.className).not.toContain('rounded-2xl');
    expect(customUrlGroup.className).not.toContain('border-slate-200');
    expect(screen.getByLabelText('Custom event URL').parentElement?.className || '').not.toContain('rounded-xl');
  });

  it('keeps advanced identity and length controls in the same flat settings sheet', async () => {
    const user = userEvent.setup();
    renderCreatePage();

    await switchPlanningMode(user, 'Advanced');
    const identityGroup = screen.getByTestId('advanced-identity-group');
    const lengthGroup = screen.getByTestId('advanced-length-group');

    expect(identityGroup.className).not.toContain('rounded-2xl');
    expect(identityGroup.className).not.toContain('bg-white p-4');
    expect(identityGroup.className).toContain('border-t');

    expect(lengthGroup.className).not.toContain('rounded-2xl');
    expect(lengthGroup.className).not.toContain('bg-white p-4');
    expect(lengthGroup.className).toContain('border-t');
  });

  it('states the automatic deletion policy instead of offering an expiration choice', async () => {
    const user = userEvent.setup();
    renderCreatePage();

    await switchPlanningMode(user, 'Advanced');
    expect(screen.queryByLabelText('Event expiration')).not.toBeInTheDocument();
    expect(screen.getByTestId('create-retention-policy')).toHaveTextContent('deleted 14 days after the last date');
    expect(screen.getByTestId('create-retention-policy')).toHaveTextContent('60 days without visits');
  });

  it('does not submit create payload when short advanced voting passcode is entered', async () => {
    const user = userEvent.setup();
    renderCreatePage();

    await switchPlanningMode(user, 'Advanced');
    const passcodeInput = screen.getByLabelText(/Voting passcode/) as HTMLInputElement;
    await user.type(passcodeInput, '1234567');
    await user.click(screen.getByRole('button', { name: 'Create event' }));

    await waitFor(() => {
      expect(lastCreateEventPayload).toBeNull();
    });
  }, 10000);

  it('does not render mobile template library controls in advanced mode', async () => {
    stubMatchMedia(true);
    const user = userEvent.setup();
    renderCreatePage();

    await switchPlanningMode(user, 'Advanced');
    expect(screen.queryByRole('button', { name: 'Browse templates' })).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Template library' })).not.toBeInTheDocument();
  });

  it('does not open template sheet with keyboard in mobile advanced mode', async () => {
    stubMatchMedia(true);
    const user = userEvent.setup();
    renderCreatePage();

    await switchPlanningMode(user, 'Advanced');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Template library' })).not.toBeInTheDocument();
  });

  it('keeps create form visible in mobile advanced mode without template dialog overlays', async () => {
    stubMatchMedia(true);
    const user = userEvent.setup();
    renderCreatePage();

    await switchPlanningMode(user, 'Advanced');
    const titleInput = screen.getByLabelText(/Title/);
    expect(titleInput.closest('form')).not.toHaveAttribute('aria-hidden');
    await user.type(titleInput, 'Mobile advanced');
    expect(titleInput).toHaveValue('Mobile advanced');
  });

  it('does not ask for specific times while any time in range is the default', async () => {
    renderCreatePage();
    await screen.findByRole('button', { name: 'One-time' });
    expect(screen.queryByText('Pick the times that could work.')).not.toBeInTheDocument();
  });

  it('shows calendar guidance for one-time dates', async () => {
    const user = userEvent.setup();
    renderCreatePage();

    await user.click(screen.getByRole('button', { name: 'One-time' }));
    const oneTimeSection = screen.getByText('Select dates').closest('section');
    expect(oneTimeSection).not.toBeNull();
    if (!oneTimeSection) {
      throw new Error('Expected one-time controls section');
    }

    expect(within(oneTimeSection).getByText('Pick as many dates as you like.')).toBeInTheDocument();
  });

  it('shows recurring validation error when no weekdays are selected', async () => {
    const user = userEvent.setup();
    renderCreatePage();

    await user.click(screen.getByRole('button', { name: 'Recurring' }));
    for (const weekday of ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']) {
      await user.click(screen.getByRole('button', { name: weekday }));
    }
    await user.type(screen.getByLabelText(/Title/), 'Recurring without weekdays');

    await user.click(screen.getByRole('button', { name: 'Create event' }));
    expect(screen.getAllByText('Select at least one weekday for recurring events.').length).toBeGreaterThan(0);
  });

  it('uses 24-hour range selectors without AM/PM labels', async () => {
    const user = userEvent.setup();
    renderCreatePage();
    await switchPlanningMode(user, 'Advanced');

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
    await switchPlanningMode(user, 'Advanced');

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

  it('keeps the mobile create flow on one screen with the grid visible', async () => {
    stubMatchMedia(true);
    const user = userEvent.setup();
    renderCreatePage();

    expect(screen.queryByText('Create flow')).not.toBeInTheDocument();
    expect(screen.getAllByText('Time options').length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Continue to availability' })).not.toBeInTheDocument();

    await user.type(screen.getByLabelText(/Title/), 'Mobile wizard');
    await user.click(screen.getByRole('button', { name: 'Create event' }));

    await waitFor(() => expect(lastCreateEventPayload).not.toBeNull());
    expect(screen.queryByText('Paint at least one proposed time slot.')).not.toBeInTheDocument();
    expect(screen.queryByText('Share prep before create')).not.toBeInTheDocument();
  });

  it('does not render a landscape tip on portrait mobile', () => {
    stubMatchMediaByQuery((query) => {
      if (query.includes('(max-width: 768px)') && query.includes('(orientation: portrait)')) {
        return true;
      }
      if (query.includes('(max-width: 768px)')) {
        return true;
      }
      return false;
    });

    renderCreatePage();

    expect(screen.queryByTestId('rotate-phone-landscape-hint')).not.toBeInTheDocument();
  });

  it('keeps the one-time date picker stacked cleanly on mobile', async () => {
    stubMatchMedia(true);
    const user = userEvent.setup();
    renderCreatePage();

    await user.click(screen.getByRole('button', { name: 'One-time' }));

    const dateSection = screen.getByTestId('create-scheduling-basics-row');
    expect(dateSection).toHaveClass('grid');
    expect(within(dateSection).getByText('Select dates')).toBeInTheDocument();
  });

  it('stacks recurring weekday buttons into a mobile grid in the main flow', async () => {
    stubMatchMedia(true);
    const user = userEvent.setup();
    renderCreatePage();

    await user.click(screen.getByRole('button', { name: 'Recurring' }));

    const actionGrid = screen.getByTestId('recurring-weekday-actions');
    expect(actionGrid).toHaveClass('grid');
    expect(actionGrid).toHaveClass('grid-cols-4');
    expect(actionGrid).not.toHaveClass('flex');
    expect(screen.getByText('Pick the weekdays voters should see.')).toBeInTheDocument();
  });

  it('shows advanced settings while keeping mobile any-time create available', async () => {
    stubMatchMedia(true);
    const user = userEvent.setup();
    renderCreatePage();

    expect(screen.getByTestId('mobile-any-time-summary-card')).toBeInTheDocument();
    expect(screen.queryByTestId('proposed-slots-grid-panel')).not.toBeInTheDocument();
    await openMoreOptions(user);
    expect(screen.getByLabelText('Custom event URL')).toBeInTheDocument();
  });

  it('keeps the mobile create button active without extra navigation', async () => {
    stubMatchMedia(true);
    const user = userEvent.setup();
    renderCreatePage();

    await user.type(screen.getByLabelText(/Title/), 'Hot path mobile');

    const createButton = screen.getByRole('button', { name: 'Create event' });
    expect(createButton).toBeEnabled();
    await user.click(createButton);

    await waitFor(() => expect(lastCreateEventPayload).not.toBeNull());
    expect(lastCreateEventPayload?.title).toBe('Hot path mobile');
    expect(screen.queryByText('Paint at least one proposed time slot.')).not.toBeInTheDocument();
    expect(screen.queryByText('Share prep before create')).not.toBeInTheDocument();
  });

  it('sends legacy date range fields for one-time any-time creates', async () => {
    const user = userEvent.setup();
    renderCreatePage();

    await user.click(screen.getByRole('button', { name: 'Create event' }));

    await waitFor(() => expect(lastCreateEventPayload).not.toBeNull());
    expect(lastCreateEventPayload?.any_time).toBe(true);
    expect(lastCreateEventPayload?.start_date).toBeDefined();
    expect(lastCreateEventPayload?.end_date).toBeDefined();
    expect(lastCreateEventPayload?.daily_start_time).toBe('08:00');
    expect(lastCreateEventPayload?.daily_end_time).toBe('20:00');
  });

  it('sends legacy date range fields for recurring any-time creates', async () => {
    const user = userEvent.setup();
    renderCreatePage();

    await user.click(screen.getByRole('button', { name: 'Recurring' }));
    await user.click(screen.getByRole('button', { name: 'Create event' }));

    await waitFor(() => expect(lastCreateEventPayload).not.toBeNull());
    expect(lastCreateEventPayload?.any_time).toBe(true);
    expect(lastCreateEventPayload?.start_date).toBe('2026-01-05');
    expect(lastCreateEventPayload?.end_date).toBe('2026-01-09');
    expect(lastCreateEventPayload?.recurring_weekdays).toEqual([1, 2, 3, 4, 5]);
  });

  it('lets mobile organizers expand into specific-time editing when needed', async () => {
    stubMatchMedia(true);
    const user = userEvent.setup();
    renderCreatePage();
    await switchPlanningMode(user, 'Advanced');
    await user.click(screen.getByRole('button', { name: 'Pick specific times instead' }));
    expect(screen.getByTestId('proposed-slots-grid-panel')).toBeInTheDocument();
    expect(screen.getByLabelText('Grid granularity')).toBeInTheDocument();
  });

  it('keeps recurring mobile flow on the any-time summary until specific times are requested', async () => {
    stubMatchMedia(true);
    const user = userEvent.setup();
    renderCreatePage();
    await user.click(screen.getByRole('button', { name: 'Recurring' }));
    expect(screen.getByTestId('mobile-any-time-summary-card')).toBeInTheDocument();
    expect(screen.queryByTestId('proposed-slots-grid-panel')).not.toBeInTheDocument();
    expect(screen.getByText('Pick the weekdays voters should see.')).toBeInTheDocument();
  });

  it('opens the specific-time grid on mobile after explicit request', async () => {
    stubMatchMedia(true);
    const user = userEvent.setup();
    renderCreatePage();

    await user.click(screen.getByRole('button', { name: 'Pick specific times instead' }));

    expect(screen.getByTestId('proposed-slots-grid-panel')).toBeInTheDocument();
    expect(screen.queryByTestId('mobile-any-time-summary-card')).not.toBeInTheDocument();
  });

  it('prevents selecting past dates for one-time events', async () => {
    renderCreatePage('/');

    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const dayButton = screen.queryByRole('button', { name: String(yesterday.getDate()) });
    if (dayButton) {
      await userEvent.click(dayButton);
      expect(screen.getByText('Choose a future date.')).toBeInTheDocument();
    }
  });

  describe('calendar dates use the device local date, not UTC', () => {
    const originalTz = process.env.TZ;
    afterEach(() => {
      vi.useRealTimers();
      process.env.TZ = originalTz;
    });

    for (const { tz, utcNow, expectedMonth, expectedToday } of [
      // 08:30 on Dec 1 in Tokyo is still Nov 30 in UTC.
      { tz: 'Asia/Tokyo', utcNow: '2026-11-30T23:30:00Z', expectedMonth: 'December 2026', expectedToday: '1' },
      // 19:00 on Nov 30 in Toronto is already Dec 1 in UTC.
      { tz: 'America/Toronto', utcNow: '2026-12-01T00:00:00Z', expectedMonth: 'November 2026', expectedToday: '30' },
      { tz: 'Europe/Berlin', utcNow: '2026-12-10T12:00:00Z', expectedMonth: 'December 2026', expectedToday: '10' },
    ]) {
      it(`selects local today and labels days correctly in ${tz}`, async () => {
        process.env.TZ = tz;
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date(utcNow));
        renderCreatePage();

        fireEvent.click(screen.getByRole('button', { name: 'One-time' }));
        expect(screen.getByText(expectedMonth)).toBeInTheDocument();

        const grid = screen.getByRole('grid', { name: 'Date picker' });
        const dayButtons = within(grid).getAllByRole('gridcell').filter((cell) => cell.tagName === 'BUTTON');
        expect(dayButtons[0]).toHaveTextContent(/^1$/);
        const pressed = dayButtons.filter((button) => button.getAttribute('aria-pressed') === 'true');
        expect(pressed.map((button) => button.textContent)).toEqual([expectedToday]);
      });
    }

    it('starts with tomorrow once no default slot is left today', () => {
      process.env.TZ = 'America/Toronto';
      vi.useFakeTimers({ toFake: ['Date'] });
      // 23:35 on Nov 30 in Toronto: the 08:00-20:00 window is over, so Dec 1 is preselected.
      vi.setSystemTime(new Date('2026-12-01T04:35:00Z'));
      renderCreatePage();

      fireEvent.click(screen.getByRole('button', { name: 'One-time' }));
      expect(screen.getByText('December 2026')).toBeInTheDocument();
      const grid = screen.getByRole('grid', { name: 'Date picker' });
      const pressed = within(grid).getAllByRole('gridcell').filter((cell) => cell.getAttribute('aria-pressed') === 'true');
      expect(pressed.map((button) => button.textContent)).toEqual(['1']);
    });
  });
  it('keeps the Create button visible on 640-768px screens (tablet portrait, phone landscape)', () => {
    stubMatchMedia(true);
    renderCreatePage();
    const createButtons = screen.getAllByRole('button', { name: 'Create event' });
    expect(createButtons.length).toBeGreaterThan(0);
    for (const button of createButtons) {
      // No ancestor may hide it from the small breakpoint up: JS already limits this bar to <= 768px.
      let node: HTMLElement | null = button;
      while (node) {
        expect(node.className || '').not.toMatch(/(^|\s)sm:hidden(\s|$)/);
        node = node.parentElement;
      }
    }
  });
});
