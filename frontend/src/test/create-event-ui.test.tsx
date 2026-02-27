import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';

import { ThemeProvider } from '../lib/theme';
import { I18nProvider } from '../lib/i18n';
import { CreateEventPage } from '../pages/CreateEventPage';
import { saveOrganizerEvent, saveParticipantEvent } from '../lib/sessionStore';
import * as timezoneLib from '../lib/timezone';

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

  beforeEach(() => {
    window.localStorage.clear();
    vi.stubEnv('VITE_SHOW_PRICING_EXPERIMENT', 'false');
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
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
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
    expect(screen.getByText('Calendar overlay (beta)')).toBeInTheDocument();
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

  it('switches non-uk locale and displays translated labels', async () => {
    const user = userEvent.setup();
    renderCreatePage();

    await user.selectOptions(screen.getByLabelText('Language'), 'es');

    expect(await screen.findByRole('heading', { name: 'Crear evento' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Crear evento' })).toBeInTheDocument();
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

  it('supports entire-day length while keeping start/end controls visible', async () => {
    const user = userEvent.setup();
    renderCreatePage();

    const eventLengthSelect = screen.getByLabelText('Event length');
    await user.selectOptions(eventLengthSelect, 'all_day');
    expect(eventLengthSelect).toHaveValue('all_day');
    expect(screen.getByText('Selected length: Entire day (08:00 to 20:00).')).toBeInTheDocument();
    expect(screen.getByLabelText('Earliest start time')).toBeInTheDocument();
    expect(screen.getByLabelText('Latest end time')).toBeInTheDocument();

    for (const day of ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']) {
      await waitFor(() => {
        expect(screen.getByRole('button', { name: new RegExp(`${day} 08:00`) }).className).toContain('bg-teal-600');
      });
    }

    fireEvent.change(screen.getByLabelText('Latest end time'), { target: { value: '18:00' } });
    await waitFor(() => {
      expect(screen.getByText('Selected length: Entire day (08:00 to 18:00).')).toBeInTheDocument();
    });
  });

  it('does not duplicate organizer-created events in Events you joined', () => {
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

    expect(screen.getByText(/Events you created \(1\)/)).toBeInTheDocument();
    expect(screen.queryByText(/Events you joined/)).not.toBeInTheDocument();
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

    expect(screen.getByText('Questions, feedback, or partnership inquiries? Contact:')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '000yube@gmail.com' })).toHaveAttribute('href', 'mailto:000yube@gmail.com');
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
    expect(screen.getByLabelText('Earliest start time')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Advanced' }));
    expect(screen.queryByText('Template library')).not.toBeInTheDocument();
    expect(screen.getByText('Calendar overlay (beta)')).toBeInTheDocument();
  });

  it('keeps language and event-timezone selectors on the same control height', () => {
    renderCreatePage();

    expect(screen.getByLabelText('Language').className).toContain('h-11');
    expect(screen.getByRole('button', { name: 'Event timezone' }).className).toContain('h-11');
  });

  it('supports advanced custom URL checks and advanced background controls', async () => {
    const user = userEvent.setup();
    renderCreatePage();

    await user.click(screen.getByRole('button', { name: 'Advanced' }));
    const slugInput = screen.getByLabelText('Custom event URL');
    await user.type(slugInput, 'team-sync');
    await waitFor(() => {
      expect(screen.getByTestId('custom-slug-status')).toHaveTextContent('available');
    });
    expect(screen.getByLabelText('Upload custom background image')).toBeInTheDocument();
    expect(screen.getByText('No custom background uploaded.')).toBeInTheDocument();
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

  it('shows visible-range validation when earliest and latest times collapse', async () => {
    const user = userEvent.setup();
    renderCreatePage();
    await user.click(screen.getByRole('button', { name: 'Advanced' }));

    await user.type(screen.getByLabelText('Title'), 'Invalid range');
    fireEvent.change(screen.getByLabelText('Earliest start time'), { target: { value: '09:00' } });
    fireEvent.change(screen.getByLabelText('Latest end time'), { target: { value: '09:00' } });

    await user.click(screen.getByRole('button', { name: 'Create event' }));
    expect(screen.getByText('Choose a visible time range of at least 15 minutes.')).toBeInTheDocument();
  });

  it('imports calendar overlay and applies suggested free slots', async () => {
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

  it('supports quick availability blocks on mobile before opening advanced grid', async () => {
    stubMatchMedia(true);
    const user = userEvent.setup();
    renderCreatePage();

    await user.type(screen.getByLabelText('Title'), 'Quick blocks');
    await user.click(screen.getByRole('button', { name: 'Continue to availability' }));

    expect(screen.getByText('Quick availability blocks')).toBeInTheDocument();
    expect(screen.queryByText('Calendar overlay (beta)')).not.toBeInTheDocument();
    expect(screen.getByText('Selected starts: 0')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Add block' }));
    expect(screen.getByText(/Selected starts: [1-9]/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Switch to advanced mode' }));
    expect(screen.getByText('Calendar overlay (beta)')).toBeInTheDocument();
  });

  it('keeps mobile wizard hot-path buttons active and selected starts increasing', async () => {
    stubMatchMedia(true);
    const user = userEvent.setup();
    renderCreatePage();

    const continueToAvailability = screen.getByRole('button', { name: 'Continue to availability' });
    expect(continueToAvailability).toBeEnabled();

    await user.type(screen.getByLabelText('Title'), 'Hot path mobile');
    await user.click(continueToAvailability);

    const selectedStartsLabel = screen.getByText(/Selected starts:\s*\d+/);
    const parseSelectedStarts = (text: string | null): number => {
      const match = text?.match(/(\d+)/);
      return match ? Number.parseInt(match[1], 10) : 0;
    };
    const before = parseSelectedStarts(selectedStartsLabel.textContent);

    const addBlockButton = screen.getByRole('button', { name: 'Add block' });
    expect(addBlockButton).toBeEnabled();
    await user.click(addBlockButton);

    const after = parseSelectedStarts(selectedStartsLabel.textContent);
    expect(after).toBeGreaterThan(before);

    const continueToShare = screen.getByRole('button', { name: 'Continue to share' });
    expect(continueToShare).toBeEnabled();
    await user.click(continueToShare);

    expect(screen.getByText('Share prep before create')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create event' })).toBeEnabled();
  });

  it('does not show no-valid-starts error when starts are already selected', async () => {
    stubMatchMedia(true);
    const user = userEvent.setup();
    renderCreatePage();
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
    await user.type(screen.getByLabelText('Title'), 'Fallback day');
    await user.click(screen.getByRole('button', { name: 'Continue to availability' }));

    fireEvent.change(screen.getByLabelText('Day'), { target: { value: '' } });
    await user.click(screen.getByRole('button', { name: 'Add block' }));

    expect(screen.queryByText('Add days first, then paint proposed time slots.')).not.toBeInTheDocument();
    expect(screen.getByText(/Selected starts: [1-9]/)).toBeInTheDocument();
  });

});
