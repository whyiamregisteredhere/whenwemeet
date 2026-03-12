import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  loadOrganizerEvents,
  loadOrganizerToken,
  loadParticipantCredentials,
  loadParticipantEvents,
  clearParticipantCredentials,
  purgeStoredEvent,
  removeOrganizerEvent,
  removeParticipantEvent,
  saveOrganizerEvent,
  saveOrganizerToken,
  saveParticipantCredentials,
  saveParticipantEvent
} from '../lib/sessionStore';
import { formatInTimeZone } from 'date-fns-tz';

import {
  ApiError,
  createParticipant,
  deleteCalendarConnection,
  deleteEvent,
  duplicateEvent,
  eventUpdatesUrl,
  fetchResultsImage,
  getCalendarConnectionCalendars,
  getCalendarConnections,
  getCalendarOverlayProviders,
  getCalendarWritebackStatus,
  getEvent,
  getEventView,
  getReminderStatus,
  getWebhookIntegrationStatus,
  hideParticipantEvent,
  icsUrl,
  lockEvent,
  waitForEventUpdate,
  replaceAvailability,
  sendReminderNudge,
  sendWebhookIntegrationTest,
  startCalendarOverlayOAuth,
  triggerCalendarWriteback,
  updateParticipant,
  updateCalendarConnectionConfig,
  updateCalendarWritebackIntegration,
  updateEvent,
  updateReminderConfig,
  updateWebhookIntegration
} from '../api/client';
import { AvailabilityGrid } from '../components/AvailabilityGrid';
import { DeferredMount } from '../components/DeferredMount';
import { FeedbackDialog } from '../components/FeedbackDialog';
import { FooterMetaLinks } from '../components/FooterMetaLinks';
import { LanguageSwitcher } from '../components/LanguageSwitcher';
import { ThemeSwitcher } from '../components/ThemeSwitcher';
import { trackApiError, trackEvent } from '../lib/analytics';
import { getExperimentVariant } from '../lib/experiments';
import { getDateFnsLocale, getIntlLocale, type Locale, useI18n } from '../lib/i18n';
import { buildInviteText } from '../lib/invite';
import { usePageMetadata } from '../lib/metadata';
import { TimezoneSelect } from '../components/TimezoneSelect';
import { detectTimezone, detectTimezoneWithFallback, type TimezoneDetection } from '../lib/timezone';
import { useMediaQuery } from '../lib/useMediaQuery';
import { useDialogA11y } from '../lib/useDialogA11y';
import type {
  CalendarWritebackStatus,
  CalendarConnectionCalendar,
  CalendarConnectionSummary,
  CalendarOverlayProvider,
  CalendarOverlayProviderStatus,
  EventSlot,
  EventView,
  HeatmapSlot,
  ReminderStatus,
  WebhookStatus
} from '../types/api';

type Credentials = {
  participantId: string;
  editToken: string;
};

type SlotVoteState = 'none' | 'available' | 'if_needed' | 'cannot_make';
type LiveSyncTransport = 'sse' | 'long_poll' | 'polling' | 'manual';
type OrganizerSharePrimaryVariant = 'share_event' | 'copy_link' | 'share';
type ParticipantLoopCtaVariant = 'create_poll' | 'create_like_this' | 'plan_own';
type CalendarOAuthMessage = {
  type: 'when2plan_calendar_overlay_oauth';
  provider: CalendarOverlayProvider;
  status: 'success' | 'error';
  error?: string;
};

const LONG_POLL_TIMEOUT_MS = 25000;
const LONG_POLL_MIN_TIMEOUT_MS = 1000;
const LONG_POLL_MAX_TIMEOUT_MS = 45000;
const LONG_POLL_IDLE_DELAY_MS = 500;
const LONG_POLL_RETRY_BASE_DELAY_MS = 2500;
const LONG_POLL_RETRY_MAX_DELAY_MS = 15000;
const LONG_POLL_JITTER_RATIO = 0.2;
const MIN_RECOMMENDATION_VOTES = 6;
const EXPIRY_URGENCY_DAYS = 3;

function getDaysUntilExpiry(expiresAt: string | null | undefined): number | null {
  if (!expiresAt) {
    return null;
  }
  const expiryMs = new Date(expiresAt).getTime();
  if (!Number.isFinite(expiryMs)) {
    return null;
  }
  const diffMs = expiryMs - Date.now();
  return Math.max(0, Math.ceil(diffMs / (1000 * 60 * 60 * 24)));
}

function defaultCalendarProviderStatus(provider: CalendarOverlayProvider): CalendarOverlayProviderStatus {
  return {
    enabled: false,
    status: 'not_configured',
    display_name: provider === 'google' ? 'Google Calendar' : 'Outlook Calendar',
    setup_hint: 'Server OAuth setup is required.',
    missing_required_env:
      provider === 'google'
        ? ['GO_CALENDAR_GOOGLE_CLIENT_ID', 'GO_CALENDAR_GOOGLE_CLIENT_SECRET', 'GO_CALENDAR_GOOGLE_REDIRECT_URI']
        : ['GO_CALENDAR_OUTLOOK_CLIENT_ID', 'GO_CALENDAR_OUTLOOK_CLIENT_SECRET', 'GO_CALENDAR_OUTLOOK_REDIRECT_URI']
  };
}

function normalizeCalendarProviderStatus(provider: CalendarOverlayProvider, status?: CalendarOverlayProviderStatus | null): CalendarOverlayProviderStatus {
  const fallback = defaultCalendarProviderStatus(provider);
  return {
    enabled: Boolean(status?.enabled),
    status: status?.status || (status?.enabled ? 'ready' : fallback.status),
    display_name: status?.display_name || fallback.display_name,
    setup_hint: status?.setup_hint || (status?.enabled ? 'OAuth configured.' : fallback.setup_hint),
    missing_required_env: status?.enabled ? [] : status?.missing_required_env || fallback.missing_required_env
  };
}

function defaultCalendarProviderMap(): Record<CalendarOverlayProvider, CalendarOverlayProviderStatus> {
  return {
    google: defaultCalendarProviderStatus('google'),
    outlook: defaultCalendarProviderStatus('outlook')
  };
}

function isMissingEventError(error: string | null): boolean {
  if (!error) {
    return false;
  }
  const normalized = error.toLowerCase();
  return normalized.includes('not found') || normalized.includes('deleted') || normalized.includes('expired');
}

function toSelectionKey(availableSlots: string[], ifNeededSlots: string[], cannotMakeSlots: string[]): string {
  const available = availableSlots.slice().sort().join('|');
  const ifNeeded = ifNeededSlots.slice().sort().join('|');
  const cannotMake = cannotMakeSlots.slice().sort().join('|');
  if (!available && !ifNeeded && !cannotMake) {
    return '';
  }
  return `${available}::${ifNeeded}::${cannotMake}`;
}

function withJitter(delayMs: number): number {
  if (!Number.isFinite(delayMs) || delayMs <= 0) {
    return LONG_POLL_RETRY_BASE_DELAY_MS;
  }
  const delta = Math.max(1, Math.round(delayMs * LONG_POLL_JITTER_RATIO));
  const min = Math.max(100, delayMs - delta);
  const max = delayMs + delta;
  return Math.floor(min + Math.random() * (max - min + 1));
}

function clampPollDelay(delayMs: number, fallback: number): number {
  if (!Number.isFinite(delayMs) || delayMs <= 0) {
    return fallback;
  }
  return Math.max(100, Math.min(Math.round(delayMs), LONG_POLL_RETRY_MAX_DELAY_MS));
}

function buildFinalizeIdempotencyKey(slug: string, slotStartsUTC: string[]): string {
  const normalized = [...slotStartsUTC].sort().join(',');
  return `lock:${slug}:${normalized || 'none'}`;
}

function formatSlotChoice(
  slot: EventSlot,
  counts: HeatmapSlot | undefined,
  timezone: string,
  locale: Locale,
  pick: (en: string, uk: string) => string
): string {
  const startDate = new Date(slot.slot_start_utc);
  const endDate = new Date(slot.slot_end_utc);
  const dayLabel = formatInTimeZone(startDate, timezone, 'EEE d MMM', {
    locale: getDateFnsLocale(locale)
  });
  const startLabel = formatInTimeZone(startDate, timezone, 'HH:mm');
  const endLabel = formatInTimeZone(endDate, timezone, 'HH:mm');
  const baseLabel = `${dayLabel} ${startLabel}-${endLabel}`;
  if (!counts) {
    return baseLabel;
  }
  const ifNeeded = counts.if_needed_count ?? 0;
  const available = counts.available_count ?? Math.max(0, (counts.count ?? 0) - ifNeeded);
  const cannotMake = counts.cannot_make_count ?? 0;
  return `${baseLabel} (${available} ${pick('can make', 'можуть')}, ${ifNeeded} ${pick('if needed', 'якщо потрібно')}, ${cannotMake} ${pick("can't make", 'не можуть')})`;
}

function formatSlotRange(
  slotStartUtc: string,
  slotDurationMinutes: number,
  timezone: string,
  locale: Locale
): string {
  const startDate = new Date(slotStartUtc);
  const endDate = new Date(startDate.getTime() + slotDurationMinutes * 60_000);
  const dayLabel = formatInTimeZone(startDate, timezone, 'EEE d MMM', {
    locale: getDateFnsLocale(locale)
  });
  const startLabel = formatInTimeZone(startDate, timezone, 'HH:mm');
  const endLabel = formatInTimeZone(endDate, timezone, 'HH:mm');
  return `${dayLabel} ${startLabel}-${endLabel}`;
}

function parseClockMinutes(value: string): number {
  const [hoursRaw, minutesRaw] = value.split(':');
  const hours = Number.parseInt(hoursRaw || '0', 10);
  const minutes = Number.parseInt(minutesRaw || '0', 10);
  const safeHours = Number.isNaN(hours) ? 0 : hours;
  const safeMinutes = Number.isNaN(minutes) ? 0 : minutes;
  return safeHours * 60 + safeMinutes;
}

function computeDayWindowMinutes(startTime: string, endTime: string): number {
  const start = parseClockMinutes(startTime);
  const end = parseClockMinutes(endTime);
  if (end > start) {
    return end - start;
  }
  if (end === start) {
    return 24 * 60;
  }
  return end + 24 * 60 - start;
}

function formatEventLengthText(
  event: EventView['event'],
  eventSlots: EventSlot[],
  displayTimezone: string,
  pick: (en: string, uk: string) => string
): string {
  const uniqueDayCount = new Set(eventSlots.map((slot) => slot.day_key)).size;
  const oneSlotPerDay = eventSlots.length > 0 && eventSlots.length === uniqueDayCount;
  const dayWindowMinutes = computeDayWindowMinutes(event.daily_start_time, event.daily_end_time);
  const looksEntireDay = oneSlotPerDay && dayWindowMinutes > 0 && event.slot_duration_minutes >= dayWindowMinutes;
  if (!looksEntireDay) {
    return `${event.slot_duration_minutes} ${pick('min', 'хв')}`;
  }
  const sampleSlot = [...eventSlots].sort((a, b) => a.slot_start_utc.localeCompare(b.slot_start_utc))[0];
  if (!sampleSlot) {
    return `${event.slot_duration_minutes} ${pick('min', 'хв')}`;
  }
  const startLabel = formatInTimeZone(new Date(sampleSlot.slot_start_utc), displayTimezone, 'HH:mm');
  const endLabel = formatInTimeZone(new Date(sampleSlot.slot_end_utc), displayTimezone, 'HH:mm');
  return `${pick('Entire day', 'Весь день')} ${startLabel}-${endLabel} (${displayTimezone})`;
}

function organizerConsensusTier(available: number, ifNeeded: number, participantCount: number): number {
  if (participantCount > 0 && available === participantCount) {
    return 3;
  }
  if (participantCount > 0 && available + ifNeeded === participantCount) {
    return 2;
  }
  return 1;
}

function googleCalendarAddUrl(title: string, slotStartUtc: string, slotDurationMinutes: number, timezone: string): string {
  const startDate = new Date(slotStartUtc);
  const endDate = new Date(startDate.getTime() + slotDurationMinutes * 60_000);
  const startUtc = formatInTimeZone(startDate, 'UTC', "yyyyMMdd'T'HHmmss'Z'");
  const endUtc = formatInTimeZone(endDate, 'UTC', "yyyyMMdd'T'HHmmss'Z'");
  const url = new URL('https://calendar.google.com/calendar/render');
  url.searchParams.set('action', 'TEMPLATE');
  url.searchParams.set('text', title);
  url.searchParams.set('dates', `${startUtc}/${endUtc}`);
  url.searchParams.set('ctz', timezone);
  return url.toString();
}

function outlookCalendarAddUrl(title: string, slotStartUtc: string, slotDurationMinutes: number): string {
  const startDate = new Date(slotStartUtc);
  const endDate = new Date(startDate.getTime() + slotDurationMinutes * 60_000);
  const url = new URL('https://outlook.live.com/calendar/0/deeplink/compose');
  url.searchParams.set('path', '/calendar/action/compose');
  url.searchParams.set('rru', 'addevent');
  url.searchParams.set('subject', title);
  url.searchParams.set('startdt', startDate.toISOString());
  url.searchParams.set('enddt', endDate.toISOString());
  return url.toString();
}


async function copyToClipboard(value: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch {
    // continue to legacy fallback
  }
  try {
    const area = document.createElement('textarea');
    area.value = value;
    area.style.position = 'fixed';
    area.style.left = '-9999px';
    document.body.appendChild(area);
    area.focus();
    area.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

export function EventPage() {
  const { locale, pick } = useI18n();
  const params = useParams();
  const slug = params.slug ?? '';
  const navigate = useNavigate();
  const initialTimezoneDetection = useMemo(() => detectTimezone(), []);
  const [timezoneDetection, setTimezoneDetection] = useState<TimezoneDetection>(initialTimezoneDetection);
  const [timezoneTouched, setTimezoneTouched] = useState(false);
  const isCompactLayout = useMediaQuery('(max-width: 900px)');

  const [view, setView] = useState<EventView | null>(null);
  const [heatmap, setHeatmap] = useState<HeatmapSlot[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<Date | null>(null);

  const [joinName, setJoinName] = useState('');
  const [joinNameError, setJoinNameError] = useState(false);
  const [joinNotificationEmail, setJoinNotificationEmail] = useState('');
  const [joinNotifyOnFinalize, setJoinNotifyOnFinalize] = useState(false);
  const [joinNotificationError, setJoinNotificationError] = useState<string | null>(null);
  const [joinPasscode, setJoinPasscode] = useState('');
  const [joinPasscodeError, setJoinPasscodeError] = useState<string | null>(null);
  const [participantTimezone, setParticipantTimezone] = useState(initialTimezoneDetection.timezone);
  const [credentials, setCredentials] = useState<Credentials | null>(slug ? loadParticipantCredentials(slug) : null);
  const [restoredParticipantAccess, setRestoredParticipantAccess] = useState<boolean>(Boolean(slug ? loadParticipantCredentials(slug) : null));
  const [organizerEvents, setOrganizerEvents] = useState(() => loadOrganizerEvents());
  const [participantEventsRaw, setParticipantEvents] = useState(() => loadParticipantEvents());

  // Filter participant events to exclude any that are also in organizer events
  const organizerSlugs = useMemo(() => new Set(organizerEvents.map(e => e.slug)), [organizerEvents]);
  const participantEvents = useMemo(
    () => participantEventsRaw.filter((e) => e.slug !== slug && !organizerSlugs.has(e.slug)),
    [participantEventsRaw, organizerSlugs, slug]
  );

  const [selectedSlots, setSelectedSlots] = useState<Set<string>>(new Set());
  const [ifNeededSlots, setIfNeededSlots] = useState<Set<string>>(new Set());
  const [cannotMakeSlots, setCannotMakeSlots] = useState<Set<string>>(new Set());
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const [nameSaveError, setNameSaveError] = useState<string | null>(null);
  const [savingName, setSavingName] = useState(false);

  const [lockSlots, setLockSlots] = useState<string[]>([]);
  const [locking, setLocking] = useState(false);
  const [liveTransport, setLiveTransport] = useState<LiveSyncTransport>('long_poll');
  const [shareStatus, setShareStatus] = useState<'idle' | 'copied' | 'error'>('idle');
  const [resultsExportStatus, setResultsExportStatus] = useState<'idle' | 'done' | 'error'>('idle');
  const [exportingResultsImage, setExportingResultsImage] = useState(false);
  const [duplicatingFrom, setDuplicatingFrom] = useState<'idle' | 'organizer' | 'participant'>('idle');
  const [reminderStatus, setReminderStatus] = useState<ReminderStatus | null>(null);
  const [reminderDeadlineInput, setReminderDeadlineInput] = useState('');
  const [savingReminderConfig, setSavingReminderConfig] = useState(false);
  const [sendingReminderNudge, setSendingReminderNudge] = useState(false);
  const [calendarProviders, setCalendarProviders] = useState<Record<CalendarOverlayProvider, CalendarOverlayProviderStatus>>(defaultCalendarProviderMap);
  const [calendarConnections, setCalendarConnections] = useState<CalendarConnectionSummary[]>([]);
  const [calendarCalendars, setCalendarCalendars] = useState<Record<CalendarOverlayProvider, CalendarConnectionCalendar[]>>({
    google: [],
    outlook: []
  });
  const [calendarWritebackStatus, setCalendarWritebackStatus] = useState<CalendarWritebackStatus | null>(null);
  const [calendarWritebackEnabled, setCalendarWritebackEnabled] = useState(false);
  const [calendarAutoWritebackOnFinalize, setCalendarAutoWritebackOnFinalize] = useState(false);
  const [calendarPreferredWritebackProvider, setCalendarPreferredWritebackProvider] = useState<'auto' | CalendarOverlayProvider>('auto');
  const [loadingCalendarConnections, setLoadingCalendarConnections] = useState(false);
  const [savingCalendarConfigProvider, setSavingCalendarConfigProvider] = useState<CalendarOverlayProvider | null>(null);
  const [disconnectingCalendarProvider, setDisconnectingCalendarProvider] = useState<CalendarOverlayProvider | null>(null);
  const [connectingCalendarProvider, setConnectingCalendarProvider] = useState<CalendarOverlayProvider | null>(null);
  const [savingCalendarWritebackSettings, setSavingCalendarWritebackSettings] = useState(false);
  const [triggeringCalendarWriteback, setTriggeringCalendarWriteback] = useState(false);
  const [webhookStatus, setWebhookStatus] = useState<WebhookStatus | null>(null);
  const [webhookUrlInput, setWebhookUrlInput] = useState('');
  const [savingWebhookConfig, setSavingWebhookConfig] = useState(false);
  const [sendingWebhookTest, setSendingWebhookTest] = useState(false);
  const [eventTitleDraft, setEventTitleDraft] = useState('');
  const [participantSurfaceMode, setParticipantSurfaceMode] = useState<'simple' | 'advanced'>('simple');
  const [lockedGridExpanded, setLockedGridExpanded] = useState(false);
  const [showFeedbackDialog, setShowFeedbackDialog] = useState(false);

  const metadataTitle = `${(view?.event.title || 'whenwemeet.io poll').trim() || 'whenwemeet.io poll'} | whenwemeet.io`;
  const metadataImage = slug ? `/og/events/${slug}.png` : undefined;
  usePageMetadata({
    title: metadataTitle,
    description: 'Find a time that works across timezones in minutes. No sign-up required for voters.',
    robots: 'noindex,nofollow,noarchive',
    path: `/e/${slug}`,
    image: metadataImage
  });
  const [savingEventTitle, setSavingEventTitle] = useState(false);
  const [eventTitleError, setEventTitleError] = useState<string | null>(null);
  const [eventTitleSaved, setEventTitleSaved] = useState(false);
  const [manualRefreshing, setManualRefreshing] = useState(false);
  const [showAdvancedOrganizerTools, setShowAdvancedOrganizerTools] = useState(false);
  const [showShareSheet, setShowShareSheet] = useState(false);
  const [showFinalizeMode, setShowFinalizeMode] = useState(false);
  const [showParticipantTimezoneOptions, setShowParticipantTimezoneOptions] = useState(false);
  const [showQR, setShowQR] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const shareDialogRef = useRef<HTMLDivElement | null>(null);
  const shareDialogCloseRef = useRef<HTMLButtonElement | null>(null);
  const qrDialogRef = useRef<HTMLDivElement | null>(null);
  const qrDialogCloseRef = useRef<HTMLButtonElement | null>(null);

  const lastSynced = useRef<{ slotsKey: string; timezone: string }>({
    slotsKey: '',
    timezone: initialTimezoneDetection.timezone
  });
  const indexedOrganizerEventRef = useRef(false);
  const joinSectionRef = useRef<HTMLElement | null>(null);
  const joinNameRef = useRef<HTMLInputElement | null>(null);
  const joinEmailRef = useRef<HTMLInputElement | null>(null);
  const joinPasscodeRef = useRef<HTMLInputElement | null>(null);
  const refreshRef = useRef(refresh);
  const credentialsRef = useRef<Credentials | null>(credentials);
  const interactionRef = useRef({ dirty: false, saving: false, locking: false });
  const openedEventSlugRef = useRef<string | null>(null);
  const liveModeTrackedRef = useRef<LiveSyncTransport | null>(null);
  const liveTransportRef = useRef<LiveSyncTransport>('long_poll');
  const longPollRevisionRef = useRef(0);
  const organizerShareExposureRef = useRef<string | null>(null);
  const participantLoopExposureRef = useRef<string | null>(null);
  const voteStartedTrackedRef = useRef(false);
  const firstVoteSavedTrackedRef = useRef(false);
  const voteCompletedTrackedRef = useRef(false);
  const topSlotsViewedTrackedRef = useRef(false);
  const organizerToken = slug ? loadOrganizerToken(slug) : null;
  const currentParticipant = useMemo(
    () => (credentials && view ? view.participants.find((p) => p.id === credentials.participantId) ?? null : null),
    [credentials, view]
  );
  const isOrganizerView = Boolean(view?.is_organizer_view);
  const isParticipantView = Boolean(view) && !isOrganizerView;
  const eventAnonymousMode = Boolean(view?.event.anonymous_mode);
  const eventPasscodeRequired = Boolean(view?.event.access_passcode_required) && !isOrganizerView;
  const shouldHideJoinNameField = eventAnonymousMode && !isOrganizerView;
  const duplicatePollEnabled = import.meta.env.VITE_ENABLE_DUPLICATE_POLL === 'true';
  const shareResultsEnabled = import.meta.env.VITE_ENABLE_SHARE_RESULTS === 'true';
  const webhookIntegrationsEnabled = import.meta.env.VITE_ENABLE_WEBHOOK_INTEGRATIONS === 'true';
  const organizerToolsEnabled = import.meta.env.VITE_ENABLE_ORGANIZER_TOOLS === 'true';
  const organizerSharePrimaryVariant = useMemo<OrganizerSharePrimaryVariant>(
    () => getExperimentVariant('organizer_share_primary_action', ['share_event', 'copy_link', 'share']),
    []
  );
  const participantLoopCtaVariant = useMemo<ParticipantLoopCtaVariant>(
    () => getExperimentVariant('participant_loop_cta', ['create_poll', 'create_like_this', 'plan_own']),
    []
  );
  const participantLoopPrimaryLabel =
    participantLoopCtaVariant === 'create_poll'
      ? pick('Create your own poll', 'Створити своє опитування')
      : participantLoopCtaVariant === 'create_like_this'
        ? pick('Create your own like this', 'Створити власне схоже')
        : pick('Plan your own', 'Створіть власне опитування');
  const organizerSharePrimaryLabel =
    organizerSharePrimaryVariant === 'share_event'
      ? view?.event.is_locked
        ? pick('Share the final answer', 'Поділіться фінальною відповіддю')
        : pick('Share event', 'Поділитися подією')
      : organizerSharePrimaryVariant === 'copy_link'
        ? pick('Copy link', 'Копіювати посилання')
        : pick('Share', 'Поділитися');
  const joinNameRequiredMessage = pick('Please enter your name to vote.', 'Будь ласка, введіть імʼя, щоб голосувати.');
  const joinNameFieldMessageId = joinNameError ? 'join-name-error' : 'join-name-help';

  const syncOrganizerEventSummary = useCallback((event: EventView['event']) => {
    const shareUrl = `${window.location.origin}/s/${event.slug}`;
    const existing = loadOrganizerEvents().find((item) => item.slug === event.slug);
    if (
      !existing ||
      existing.title !== event.title ||
      existing.eventType !== event.event_type ||
      existing.shareUrl !== shareUrl
    ) {
      saveOrganizerEvent({
        slug: event.slug,
        title: event.title,
        eventType: event.event_type,
        shareUrl,
        createdAt: event.created_at
      });
      setOrganizerEvents(loadOrganizerEvents());
    } else if (!indexedOrganizerEventRef.current) {
      setOrganizerEvents(loadOrganizerEvents());
    }
    indexedOrganizerEventRef.current = true;
  }, []);

  const syncParticipantEventSummary = useCallback(
    (event: EventView['event'], joinedAt?: string) => {
      const shareUrl = `${window.location.origin}/s/${event.slug}`;
      const existing = loadParticipantEvents().find((item) => item.slug === event.slug);
      if (
        !existing ||
        existing.title !== event.title ||
        existing.eventType !== event.event_type ||
        existing.shareUrl !== shareUrl
      ) {
        saveParticipantEvent({
          slug: event.slug,
          title: event.title,
          eventType: event.event_type,
          shareUrl,
          joinedAt
        });
        setParticipantEvents(loadParticipantEvents());
      }
    },
    []
  );

  useEffect(() => {
    if (initialTimezoneDetection.detected) {
      return;
    }
    let active = true;
    detectTimezoneWithFallback().then((detected) => {
      if (!active) {
        return;
      }
      setTimezoneDetection(detected);
      if (!timezoneTouched) {
        setParticipantTimezone(detected.timezone);
      }
    });
    return () => {
      active = false;
    };
  }, [initialTimezoneDetection.detected, timezoneTouched]);

  useEffect(() => {
    indexedOrganizerEventRef.current = false;
    voteStartedTrackedRef.current = false;
    firstVoteSavedTrackedRef.current = false;
    voteCompletedTrackedRef.current = false;
    topSlotsViewedTrackedRef.current = false;
  }, [slug]);

  useEffect(() => {
    const storedCredentials = slug ? loadParticipantCredentials(slug) : null;
    setCredentials(storedCredentials);
    setRestoredParticipantAccess(Boolean(storedCredentials));
  }, [slug]);

  useEffect(() => {
    const syncEventLists = () => {
      setOrganizerEvents(loadOrganizerEvents());
      setParticipantEvents(loadParticipantEvents());
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        syncEventLists();
      }
    };
    window.addEventListener('focus', syncEventLists);
    window.addEventListener('storage', syncEventLists);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('focus', syncEventLists);
      window.removeEventListener('storage', syncEventLists);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, []);

  useEffect(() => {
    let active = true;
    const cleanupStoredEvents = async () => {
      const savedSlugs = Array.from(new Set([...loadOrganizerEvents().map((item) => item.slug), ...loadParticipantEvents().map((item) => item.slug)]));
      if (savedSlugs.length === 0) {
        return;
      }
      let removedAny = false;
      for (const savedSlug of savedSlugs) {
        try {
          const savedCreds = loadParticipantCredentials(savedSlug);
          const savedOrganizerToken = loadOrganizerToken(savedSlug) || undefined;
          await getEvent(savedSlug, {
            organizerToken: savedOrganizerToken,
            participantId: savedCreds?.participantId,
            editToken: savedCreds?.editToken
          });
        } catch (err) {
          const message = err instanceof Error ? err.message : '';
          if (!isMissingEventError(message)) {
            continue;
          }
          purgeStoredEvent(savedSlug);
          removedAny = true;
        }
      }
      if (active && removedAny) {
        setOrganizerEvents(loadOrganizerEvents());
        setParticipantEvents(loadParticipantEvents());
      }
    };
    cleanupStoredEvents().catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!editingName) {
      setNameDraft(currentParticipant?.name || '');
    }
  }, [currentParticipant?.name, editingName]);

  useEffect(() => {
    if (shouldHideJoinNameField && joinNameError) {
      setJoinNameError(false);
    }
  }, [shouldHideJoinNameField, joinNameError]);

  useEffect(() => {
    if (!eventPasscodeRequired && joinPasscodeError) {
      setJoinPasscodeError(null);
    }
  }, [eventPasscodeRequired, joinPasscodeError]);

  useEffect(() => {
    if (!view) {
      setEventTitleDraft('');
      return;
    }
    setEventTitleDraft(view.event.title);
  }, [view?.event.title]);

  useEffect(() => {
    if (!isOrganizerView) {
      setShowShareSheet(false);
    }
  }, [isOrganizerView]);

  useEffect(() => {
    if (!isOrganizerView || view?.event.is_locked) {
      setShowFinalizeMode(false);
    }
  }, [isOrganizerView, view?.event.is_locked]);

  async function refresh(
    currentCreds: Credentials | null,
    options?: { setBusy?: boolean; syncMine?: boolean; suppressErrors?: boolean }
  ) {
    if (!slug) {
      return;
    }
    const setBusy = options?.setBusy ?? true;
    const syncMine = options?.syncMine ?? true;
    const suppressErrors = options?.suppressErrors ?? false;

    if (setBusy) {
      setLoading(true);
      setError(null);
    }
    try {
      const data = organizerToken
        ? await getEventView(slug, 'organizer', {
            participantId: currentCreds?.participantId,
            editToken: currentCreds?.editToken,
            organizerToken: organizerToken || undefined
          })
        : await getEventView(slug, 'compact', {
            participantId: currentCreds?.participantId,
            editToken: currentCreds?.editToken
          });
      const heatmapData = data.heatmap ?? [];
      const myAvailability = data.my_availability ?? [];
      const myIfNeededAvailability = data.my_if_needed_availability ?? [];
      const myCannotMakeAvailability = data.my_cannot_make_availability ?? [];
      setView(data);
      setHeatmap(heatmapData);
      setLastUpdatedAt(new Date());

      if (organizerToken && data.is_organizer_view) {
        syncOrganizerEventSummary(data.event);
      }

      if (currentCreds && !data.is_organizer_view && !organizerToken) {
        syncParticipantEventSummary(
          data.event,
          data.participants.find((p) => p.id === currentCreds.participantId)?.created_at
        );
      }

      if (currentCreds && syncMine) {
        const mine = new Set(myAvailability);
        const ifNeededMine = new Set(myIfNeededAvailability);
        const cannotMine = new Set(myCannotMakeAvailability);
        setSelectedSlots(mine);
        setIfNeededSlots(ifNeededMine);
        setCannotMakeSlots(cannotMine);
        let syncedTimezone = participantTimezone;

        const me = data.participants.find((p) => p.id === currentCreds.participantId);
        if (me) {
          setTimezoneTouched(true);
          setParticipantTimezone(me.timezone);
          syncedTimezone = me.timezone;
        }
        if (data.is_organizer_view) {
          setTimezoneTouched(true);
          setParticipantTimezone(data.event.event_timezone);
          syncedTimezone = data.event.event_timezone;
        }
        lastSynced.current = {
          slotsKey: toSelectionKey([...mine], [...ifNeededMine], [...cannotMine]),
          timezone: syncedTimezone
        };
      }
      setLockSlots((current) => {
        const lockedList = data.event.locked_slot_start_utc_list || [];
        if (data.event.is_locked) {
          if (lockedList.length > 0) {
            return lockedList;
          }
          return data.event.locked_slot_start_utc ? [data.event.locked_slot_start_utc] : [];
        }
        return current.filter((slotStart) => data.event_slots.some((slot) => slot.slot_start_utc === slotStart));
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : pick('Failed to load event', 'Не вдалося завантажити подію');
      if (isMissingEventError(message) && slug) {
        purgeStoredEvent(slug);
        setOrganizerEvents(loadOrganizerEvents());
        setParticipantEvents(loadParticipantEvents());
      }
      if (!suppressErrors) {
        trackApiError('/api/events/:slug', err);
        setError(message);
      }
    } finally {
      if (setBusy) {
        setLoading(false);
      }
    }
  }

  async function refreshManually() {
    if (manualRefreshing) {
      return;
    }
    setManualRefreshing(true);
    try {
      await refresh(credentialsRef.current, {
        setBusy: false,
        syncMine: Boolean(credentialsRef.current),
        suppressErrors: false
      });
      setError(null);
    } finally {
      setManualRefreshing(false);
    }
  }

  useEffect(() => {
    refreshRef.current = refresh;
  });

  useEffect(() => {
    credentialsRef.current = credentials;
  }, [credentials]);

  useEffect(() => {
    interactionRef.current = { dirty, saving, locking };
  }, [dirty, saving, locking]);

  useEffect(() => {
    if (!view || !slug) {
      return;
    }
    if (openedEventSlugRef.current === slug) {
      return;
    }
    openedEventSlugRef.current = slug;
    trackEvent('poll_opened', {
      poll_id: slug,
      role: view.is_organizer_view ? 'organizer' : 'participant',
      mode: view.event.event_type
    });
  }, [slug, view]);

  useEffect(() => {
    if (!view || !slug || !isOrganizerView) {
      return;
    }
    if (organizerShareExposureRef.current === slug) {
      return;
    }
    organizerShareExposureRef.current = slug;
    trackEvent('ui_experiment_exposed', {
      poll_id: slug,
      experiment: 'organizer_share_primary_action',
      variant: organizerSharePrimaryVariant,
      surface: 'organizer_header'
    });
  }, [isOrganizerView, organizerSharePrimaryVariant, slug, view]);

  useEffect(() => {
    if (!view || !slug || isOrganizerView || !credentials) {
      return;
    }
    const exposureKey = `${slug}:${credentials.participantId}`;
    if (participantLoopExposureRef.current === exposureKey) {
      return;
    }
    participantLoopExposureRef.current = exposureKey;
    trackEvent('ui_experiment_exposed', {
      poll_id: slug,
      experiment: 'participant_loop_cta',
      variant: participantLoopCtaVariant,
      surface: 'post_vote'
    });
  }, [credentials, isOrganizerView, participantLoopCtaVariant, slug, view]);

  useEffect(() => {
    if (!reminderDeadlineInput) {
      const nextDay = new Date(Date.now() + 24 * 60 * 60 * 1000);
      setReminderDeadlineInput(nextDay.toISOString().slice(0, 16));
    }
  }, [reminderDeadlineInput]);

  useEffect(() => {
    if (!slug || !organizerToken || !view?.is_organizer_view) {
      setReminderStatus(null);
      return;
    }
    let active = true;
    getReminderStatus(slug, organizerToken)
      .then((status) => {
        if (!active) {
          return;
        }
        setReminderStatus(status);
        if (status.deadline_utc) {
          const deadline = new Date(status.deadline_utc);
          if (!Number.isNaN(deadline.getTime())) {
            setReminderDeadlineInput(deadline.toISOString().slice(0, 16));
          }
        }
      })
      .catch(() => {
        if (active) {
          setReminderStatus(null);
        }
      });
    return () => {
      active = false;
    };
  }, [slug, organizerToken, view?.is_organizer_view]);

  useEffect(() => {
    if (!webhookIntegrationsEnabled || !slug || !organizerToken || !view?.is_organizer_view) {
      setWebhookStatus(null);
      setWebhookUrlInput('');
      return;
    }
    let active = true;
    getWebhookIntegrationStatus(slug, organizerToken)
      .then((status) => {
        if (!active) {
          return;
        }
        setWebhookStatus(status);
        setWebhookUrlInput(status.url || '');
      })
      .catch(() => {
        if (active) {
          setWebhookStatus(null);
        }
      });
    return () => {
      active = false;
    };
  }, [webhookIntegrationsEnabled, slug, organizerToken, view?.is_organizer_view]);

  useEffect(() => {
    if (!slug || !organizerToken || !view?.is_organizer_view) {
      setCalendarProviders(defaultCalendarProviderMap());
      setCalendarConnections([]);
      setCalendarCalendars({ google: [], outlook: [] });
      setCalendarWritebackStatus(null);
      setCalendarWritebackEnabled(false);
      setCalendarAutoWritebackOnFinalize(false);
      setCalendarPreferredWritebackProvider('auto');
      return;
    }
    let active = true;
    setLoadingCalendarConnections(true);
    Promise.all([
      getCalendarOverlayProviders(),
      getCalendarConnections(slug, organizerToken)
    ])
      .then(async ([providerResponse, connectionsResponse]) => {
        if (!active) {
          return;
        }
        setCalendarProviders({
          google: normalizeCalendarProviderStatus('google', providerResponse.providers.google),
          outlook: normalizeCalendarProviderStatus('outlook', providerResponse.providers.outlook)
        });
        const connections = connectionsResponse.connections || [];
        setCalendarConnections(connections);
        const calendarsByProvider: Record<CalendarOverlayProvider, CalendarConnectionCalendar[]> = {
          google: [],
          outlook: []
        };
        await Promise.all(
          connections.map(async (connection) => {
            const calendars = await getCalendarConnectionCalendars(slug, connection.provider, organizerToken);
            calendarsByProvider[connection.provider] = calendars.calendars || [];
          })
        );
        if (!active) {
          return;
        }
        setCalendarCalendars(calendarsByProvider);
      })
      .catch((err) => {
        trackApiError('/api/events/:slug/integrations/calendar/connections', err);
        if (active) {
          setCalendarConnections([]);
          setCalendarCalendars({ google: [], outlook: [] });
          setCalendarProviders(defaultCalendarProviderMap());
        }
      })
      .finally(() => {
        if (active) {
          setLoadingCalendarConnections(false);
        }
      });
    return () => {
      active = false;
    };
  }, [slug, organizerToken, view?.is_organizer_view]);

  useEffect(() => {
    if (!slug || !organizerToken || !view?.is_organizer_view) {
      return;
    }
    let active = true;
    getCalendarWritebackStatus(slug, organizerToken)
      .then((status) => {
        if (!active) {
          return;
        }
        setCalendarWritebackStatus(status);
        setCalendarWritebackEnabled(Boolean(status.writeback_enabled));
        setCalendarAutoWritebackOnFinalize(Boolean(status.auto_writeback_on_finalize));
        setCalendarPreferredWritebackProvider(status.preferred_provider || 'auto');
      })
      .catch((err) => {
        trackApiError('/api/events/:slug/calendar/writeback/status', err);
        if (active) {
          setCalendarWritebackStatus(null);
        }
      });
    return () => {
      active = false;
    };
  }, [slug, organizerToken, view?.is_organizer_view]);

  useEffect(() => {
    liveTransportRef.current = liveTransport;
  }, [liveTransport]);

  useEffect(() => {
    if (!slug || liveModeTrackedRef.current === liveTransport) {
      return;
    }
    liveModeTrackedRef.current = liveTransport;
    trackEvent('live_sync_mode', {
      event_slug: slug,
      mode: liveTransport
    });
  }, [liveTransport, slug]);

  useEffect(() => {
    if (!slug) {
      setLiveTransport('long_poll');
      return;
    }
    if (typeof window.EventSource === 'undefined') {
      setLiveTransport('long_poll');
      return;
    }

    const source = new EventSource(eventUpdatesUrl(slug));
    let disposed = false;

    source.onopen = () => {
      if (!disposed) {
        setLiveTransport('sse');
      }
    };

    source.addEventListener('ready', () => {
      if (!disposed) {
        setLiveTransport('sse');
      }
    });

    source.addEventListener('event_updated', (event) => {
      const rawRevision = Number.parseInt((event as MessageEvent).data ?? '0', 10);
      if (Number.isFinite(rawRevision) && rawRevision > longPollRevisionRef.current) {
        longPollRevisionRef.current = rawRevision;
      }
      if (document.visibilityState !== 'visible') {
        return;
      }
      const { dirty: isDirty, saving: isSaving, locking: isLocking } = interactionRef.current;
      if (isDirty || isSaving || isLocking) {
        return;
      }
      const activeCreds = credentialsRef.current;
      refreshRef
        .current(activeCreds, {
          setBusy: false,
          syncMine: Boolean(activeCreds),
          suppressErrors: true
        })
        .catch(() => undefined);
    });

    source.onerror = () => {
      if (!disposed) {
        setLiveTransport('long_poll');
        source.close();
      }
    };

    return () => {
      disposed = true;
      source.close();
    };
  }, [slug]);

  useEffect(() => {
    if (!slug) {
      setError(pick('Event slug missing', 'Відсутній ідентифікатор події'));
      setLoading(false);
      return;
    }
    longPollRevisionRef.current = 0;
    refresh(credentials, { setBusy: true, syncMine: true }).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug]);

  useEffect(() => {
    if (!slug) {
      return;
    }
    if (liveTransportRef.current === 'sse') {
      return;
    }

    let disposed = false;
    let delayTimer: number | null = null;
    let retryDelayMs = LONG_POLL_RETRY_BASE_DELAY_MS;
    let timeoutMs = LONG_POLL_TIMEOUT_MS;
    const abortController = new AbortController();

    const setTransport = (mode: LiveSyncTransport) => {
      setLiveTransport((current) => (current === mode ? current : mode));
    };
    const waitForDelay = (ms: number) =>
      new Promise<void>((resolve) => {
        delayTimer = window.setTimeout(() => {
          delayTimer = null;
          resolve();
        }, ms);
      });
    const refreshQuietly = async () => {
      if (document.visibilityState !== 'visible') {
        return;
      }
      const { dirty: isDirty, saving: isSaving, locking: isLocking } = interactionRef.current;
      if (isDirty || isSaving || isLocking) {
        return;
      }
      const activeCreds = credentialsRef.current;
      await refreshRef.current(activeCreds, {
        setBusy: false,
        syncMine: Boolean(activeCreds),
        suppressErrors: true
      });
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        refreshQuietly().catch(() => undefined);
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    const runLongPollLoop = async () => {
      while (!disposed) {
        try {
          if (liveTransportRef.current === 'sse' || liveTransportRef.current === 'manual') {
            return;
          }
          if (document.visibilityState !== 'visible') {
            await waitForDelay(LONG_POLL_IDLE_DELAY_MS);
            continue;
          }
          const { dirty: isDirty, saving: isSaving, locking: isLocking } = interactionRef.current;
          if (isDirty || isSaving || isLocking) {
            await waitForDelay(LONG_POLL_IDLE_DELAY_MS);
            continue;
          }

          setTransport('long_poll');
          const response = await waitForEventUpdate(slug, {
            timeoutMs,
            sinceRevision: longPollRevisionRef.current,
            signal: abortController.signal
          });
          if (disposed) {
            return;
          }
          retryDelayMs = LONG_POLL_RETRY_BASE_DELAY_MS;
          if (response.client_hint_timeout_ms && response.client_hint_timeout_ms > 0) {
            timeoutMs = Math.min(LONG_POLL_MAX_TIMEOUT_MS, Math.max(LONG_POLL_MIN_TIMEOUT_MS, response.client_hint_timeout_ms));
          }
          if (response.client_hint_retry_ms && response.client_hint_retry_ms > 0) {
            retryDelayMs = clampPollDelay(response.client_hint_retry_ms, LONG_POLL_RETRY_BASE_DELAY_MS);
          }
          if (Number.isFinite(response.revision) && response.revision > longPollRevisionRef.current) {
            longPollRevisionRef.current = response.revision;
          }
          if (response.updated) {
            await refreshQuietly();
          } else {
            const idleDelay = response.degraded_mode_recommended ? retryDelayMs : LONG_POLL_IDLE_DELAY_MS;
            await waitForDelay(withJitter(idleDelay));
          }
        } catch (err) {
          if (disposed) {
            return;
          }
          if (err instanceof DOMException && err.name === 'AbortError') {
            return;
          }
          if (
            err instanceof ApiError &&
            err.status === 503 &&
            (err.details?.manual_refresh_required === true || err.message.toLowerCase().includes('temporarily disabled'))
          ) {
            setTransport('manual');
            return;
          }
          setTransport('polling');
          let retryDelay = retryDelayMs;
          if (err instanceof ApiError && err.status === 429 && err.retryAfterMs && err.retryAfterMs > 0) {
            retryDelay = clampPollDelay(err.retryAfterMs, retryDelayMs);
          }
          await waitForDelay(withJitter(retryDelay));
          retryDelayMs = Math.min(LONG_POLL_RETRY_MAX_DELAY_MS, Math.round(retryDelayMs * 1.8));
          continue;
        }
      }
    };
    runLongPollLoop().catch(() => undefined);

    return () => {
      disposed = true;
      abortController.abort();
      if (delayTimer !== null) {
        window.clearTimeout(delayTimer);
      }
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug]);

  useEffect(() => {
    if (!slug || !credentials || !dirty || !view || view.event.is_locked) {
      return;
    }
    const slotsKey = toSelectionKey([...selectedSlots], [...ifNeededSlots], [...cannotMakeSlots]);
    const slotsChanged = slotsKey !== lastSynced.current.slotsKey;
    const timezoneChanged = participantTimezone !== lastSynced.current.timezone;

    if (!slotsChanged && !timezoneChanged) {
      setDirty(false);
      return;
    }

    const handle = window.setTimeout(async () => {
      try {
        setSaving(true);
        const wasPreviouslyEmpty = lastSynced.current.slotsKey === '';
        const payload = {
          timezone: participantTimezone,
          edit_token: credentials.editToken,
          slot_start_utc: [...selectedSlots].sort(),
          if_needed_slot_start_utc: [...ifNeededSlots].sort(),
          cannot_make_slot_start_utc: [...cannotMakeSlots].sort()
        };
        const response = await replaceAvailability(slug, credentials.participantId, payload);
        lastSynced.current = { slotsKey, timezone: participantTimezone };
        setDirty(false);
        setHeatmap(response.heatmap);
        const totalVotes = selectedSlots.size + ifNeededSlots.size + cannotMakeSlots.size;
        const isFirstVote = wasPreviouslyEmpty && totalVotes > 0;
        trackEvent('availability_submitted', {
          poll_id: slug,
          participant_type: view?.is_organizer_view ? 'organizer' : 'guest',
          slots_selected: totalVotes,
          is_first_vote: isFirstVote
        });
        if (isFirstVote && !firstVoteSavedTrackedRef.current) {
          firstVoteSavedTrackedRef.current = true;
          trackEvent('first_vote_saved', {
            poll_id: slug,
            slots_selected: totalVotes,
          });
        }
        if (totalVotes > 0 && !voteCompletedTrackedRef.current) {
          voteCompletedTrackedRef.current = true;
          trackEvent('vote_completed', {
            poll_id: slug,
            slots_selected: totalVotes,
          });
        }
        if (isFirstVote) {
          const timeFromShareSec = Math.max(0, Math.round((Date.now() - new Date(view.event.created_at).getTime()) / 1000));
          trackEvent('first_response', {
            poll_id: slug,
            time_from_share_sec: timeFromShareSec,
          });
        }
      } catch (err) {
        trackApiError('/api/events/:slug/participants/:participant_id/availability', err);
        const message = err instanceof Error ? err.message : '';
        if (message.toLowerCase().includes('not found')) {
          clearParticipantCredentials(slug);
          setCredentials(null);
          setRestoredParticipantAccess(false);
          setSelectedSlots(new Set());
          setIfNeededSlots(new Set());
          setCannotMakeSlots(new Set());
          setDirty(false);
          setError(joinNameRequiredMessage);
          refresh(null, { setBusy: false, syncMine: false, suppressErrors: true });
          return;
        }
        setError(message || pick('Failed to save availability', 'Не вдалося зберегти доступність'));
      } finally {
        setSaving(false);
      }
    }, 450);

    return () => window.clearTimeout(handle);
  }, [slug, credentials, dirty, selectedSlots, ifNeededSlots, cannotMakeSlots, participantTimezone, view]);

  async function ensureParticipant(): Promise<Credentials | null> {
    if (credentials) {
      return credentials;
    }
    if (!slug) {
      return null;
    }
    const trimmedName = joinName.trim();
    const organizerFallback = pick('Organizer', 'Організатор');
    const shouldJoinAnonymous = Boolean(view?.event.anonymous_mode) && !view?.is_organizer_view;
    const resolvedName = shouldJoinAnonymous ? '' : trimmedName || (view?.is_organizer_view ? organizerFallback : '');
    if (!shouldJoinAnonymous && !resolvedName) {
      setError(null);
      setJoinNameError(true);
      setJoinNotificationError(null);
      setJoinPasscodeError(null);
      joinSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      window.setTimeout(() => joinNameRef.current?.focus(), 50);
      return null;
    }
    const normalizedPasscode = joinPasscode.trim();
    if (eventPasscodeRequired && normalizedPasscode === '') {
      setError(null);
      setJoinNameError(false);
      setJoinNotificationError(null);
      setJoinPasscodeError(pick('Enter event password before voting.', 'Введіть пароль події перед голосуванням.'));
      joinSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      window.setTimeout(() => joinPasscodeRef.current?.focus(), 50);
      return null;
    }
    const normalizedNotificationEmail = joinNotificationEmail.trim().toLowerCase();
    if (joinNotifyOnFinalize && normalizedNotificationEmail === '') {
      setError(null);
      setJoinNameError(false);
      setJoinPasscodeError(null);
      setJoinNotificationError(
        pick(
          'Enter an email to receive the final schedule notification.',
          'Вкажіть email, щоб отримати сповіщення про фінальний розклад.'
        )
      );
      joinSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      window.setTimeout(() => joinEmailRef.current?.focus(), 50);
      return null;
    }
    if (!shouldJoinAnonymous && !trimmedName && view?.is_organizer_view) {
      setJoinName(organizerFallback);
    }
    setJoinNameError(false);
    setJoinPasscodeError(null);
    setJoinNotificationError(null);
    setError(null);
    try {
      const joined = await createParticipant(slug, {
        name: resolvedName,
        timezone: participantTimezone,
        anonymous: shouldJoinAnonymous,
        access_passcode: eventPasscodeRequired ? normalizedPasscode : undefined,
        notification_email: joinNotifyOnFinalize ? normalizedNotificationEmail || undefined : undefined,
        notify_on_finalize: joinNotifyOnFinalize && normalizedNotificationEmail !== ''
      });
      const newCreds = {
        participantId: joined.participant.id,
        editToken: joined.edit_token
      };
      saveParticipantCredentials(slug, newCreds);
      setCredentials(newCreds);
      setRestoredParticipantAccess(false);
      if (view) {
        const shareUrl = `${window.location.origin}/s/${view.event.slug}`;
        saveParticipantEvent({
          slug: view.event.slug,
          title: view.event.title,
          eventType: view.event.event_type,
          shareUrl,
          force: true
        });
        setParticipantEvents(loadParticipantEvents());
      }
      await refresh(newCreds, { setBusy: false, syncMine: true });
      trackEvent('participant_joined', {
        event_slug: slug,
        anonymous: shouldJoinAnonymous,
        event_type: view?.event.event_type || 'unknown'
      });
      return newCreds;
    } catch (err) {
      trackApiError('/api/events/:slug/participants', err);
      const message = err instanceof Error ? err.message : pick('Failed to join event', 'Не вдалося приєднатися до події');
      if (eventPasscodeRequired && message.toLowerCase().includes('access_passcode')) {
        setJoinPasscodeError(pick('Incorrect event password.', 'Неправильний пароль події.'));
      } else {
        setJoinPasscodeError(null);
      }
      setError(message);
      return null;
    }
  }

  function onRemoveParticipantEvent(slug: string, titleText: string) {
    const confirmed = window.confirm(
      `${pick('Remove from your list?', 'Видалити з вашого списку?')}
${titleText}
${pick('This does not remove your vote.', 'Це не видаляє ваш голос.')}`
    );
    if (!confirmed) {
      return;
    }
    removeParticipantEvent(slug);
    trackEvent('participant_event_removed_local', { event_slug: slug });
    setParticipantEvents(loadParticipantEvents());
    const creds = credentials ?? loadParticipantCredentials(slug);
    if (!creds) {
      return;
    }
    hideParticipantEvent(slug, creds.participantId, creds.editToken).catch((err) => {
      trackApiError('/api/events/:slug/participants/:participant_id/hide', err);
    });
  }

  async function onSetSlot(slotStartUTC: string, nextState: SlotVoteState) {
    const scrollBeforeVote = window.scrollY;
    if (!credentials) {
      const joined = await ensureParticipant();
      if (!joined) {
        return;
      }
      if (Math.abs(window.scrollY - scrollBeforeVote) > 1) {
        window.scrollTo({ top: scrollBeforeVote });
      }
    }
    if (!isOrganizerView && !voteStartedTrackedRef.current) {
      voteStartedTrackedRef.current = true;
      trackEvent('vote_started', {
        poll_id: slug,
        mode: view?.event.event_type || 'unknown',
      });
    }
    if (nextState === 'available') {
      setSelectedSlots((prev) => {
        const next = new Set(prev);
        next.add(slotStartUTC);
        return next;
      });
      setIfNeededSlots((prev) => {
        if (!prev.has(slotStartUTC)) {
          return prev;
        }
        const next = new Set(prev);
        next.delete(slotStartUTC);
        return next;
      });
      setCannotMakeSlots((prev) => {
        if (!prev.has(slotStartUTC)) {
          return prev;
        }
        const next = new Set(prev);
        next.delete(slotStartUTC);
        return next;
      });
    } else if (nextState === 'if_needed') {
      setIfNeededSlots((prev) => {
        const next = new Set(prev);
        next.add(slotStartUTC);
        return next;
      });
      setSelectedSlots((prev) => {
        if (!prev.has(slotStartUTC)) {
          return prev;
        }
        const next = new Set(prev);
        next.delete(slotStartUTC);
        return next;
      });
      setCannotMakeSlots((prev) => {
        if (!prev.has(slotStartUTC)) {
          return prev;
        }
        const next = new Set(prev);
        next.delete(slotStartUTC);
        return next;
      });
    } else if (nextState === 'cannot_make') {
      setCannotMakeSlots((prev) => {
        const next = new Set(prev);
        next.add(slotStartUTC);
        return next;
      });
      setSelectedSlots((prev) => {
        if (!prev.has(slotStartUTC)) {
          return prev;
        }
        const next = new Set(prev);
        next.delete(slotStartUTC);
        return next;
      });
      setIfNeededSlots((prev) => {
        if (!prev.has(slotStartUTC)) {
          return prev;
        }
        const next = new Set(prev);
        next.delete(slotStartUTC);
        return next;
      });
    } else {
      setSelectedSlots((prev) => {
        if (!prev.has(slotStartUTC)) {
          return prev;
        }
        const next = new Set(prev);
        next.delete(slotStartUTC);
        return next;
      });
      setIfNeededSlots((prev) => {
        if (!prev.has(slotStartUTC)) {
          return prev;
        }
        const next = new Set(prev);
        next.delete(slotStartUTC);
        return next;
      });
      setCannotMakeSlots((prev) => {
        if (!prev.has(slotStartUTC)) {
          return prev;
        }
        const next = new Set(prev);
        next.delete(slotStartUTC);
        return next;
      });
    }
    setDirty(true);
  }

  async function onLock(finalSlots: string[] = lockSlots) {
    if (!slug || !organizerToken) {
      return;
    }
    setError(null);
    setLocking(true);
    try {
      const idempotencyKey = buildFinalizeIdempotencyKey(slug, finalSlots);
      await lockEvent(slug, organizerToken, finalSlots, { idempotencyKey });
      await refresh(credentials, { setBusy: true, syncMine: true });
      await refreshCalendarWritebackStatusState();
      trackEvent('poll_completed', {
        poll_id: slug,
        mode: view?.event.event_type || 'unknown',
        responses_total: participantCount,
      });
    } catch (err) {
      trackApiError('/api/events/:slug/lock', err);
      setError(err instanceof Error ? err.message : pick('Failed to lock slot', 'Не вдалося зафіксувати слот'));
    } finally {
      setLocking(false);
    }
  }

  async function onChooseBestTimeSlot(slotStartUTC: string) {
    if (!votingOpen || locking) {
      return;
    }
    trackEvent('choose_top_slot_clicked', {
      poll_id: slug,
      slot_start_utc: slotStartUTC,
    });
    setLockSlots([slotStartUTC]);
    await onLock([slotStartUTC]);
  }

  async function onExportResultsImage() {
    if (!slug) {
      return;
    }
    setResultsExportStatus('idle');
    setExportingResultsImage(true);
    try {
      const blob = await fetchResultsImage(slug);
      const filenameSafeSlug = (view?.event.slug || slug).replace(/[^a-zA-Z0-9_-]+/g, '-');
      const objectURL = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = objectURL;
      link.download = `${filenameSafeSlug}-results.png`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectURL), 1000);

      trackEvent('image_exported', {
        poll_id: slug,
        result: 'success',
        state: view?.event.is_locked ? 'locked' : 'open',
        responses_total: participantCount
      });
      setResultsExportStatus('done');
      window.setTimeout(() => setResultsExportStatus('idle'), 2200);
    } catch (err) {
      trackApiError('/api/events/:slug/results.png', err);
      trackEvent('image_exported', {
        poll_id: slug,
        result: 'error',
        state: view?.event.is_locked ? 'locked' : 'open'
      });
      setResultsExportStatus('error');
    } finally {
      setExportingResultsImage(false);
    }
  }

  function trackShareByEmail() {
    trackEvent('poll_shared', {
      poll_id: slug,
      share_method: 'email',
      surface: 'organizer_header',
      result: 'success',
      variant: organizerSharePrimaryVariant
    });
    if (view?.event.is_locked) {
      trackEvent('final_answer_shared', {
        poll_id: slug,
        share_method: 'email',
      });
    }
  }

  function onShareByEmail() {
    trackShareByEmail();
    window.location.assign(organizerEmailHref);
  }

  async function onCopyLink() {
    const ok = await copyToClipboard(eventShareUrl);
    setShareStatus(ok ? 'copied' : 'error');
    trackEvent('poll_shared', {
      poll_id: slug,
      share_method: 'copy_link',
      surface: 'organizer_header',
      result: ok ? 'success' : 'error',
      variant: organizerSharePrimaryVariant
    });
    if (ok && view?.event.is_locked) {
      trackEvent('final_answer_shared', {
        poll_id: slug,
        share_method: 'copy_link',
      });
    }
    window.setTimeout(() => setShareStatus('idle'), 1800);
  }

  async function onNativeShare() {
    if (navigator.share) {
      try {
        await navigator.share({
          title: view?.event.title || pick('whenwemeet.io event', 'подія whenwemeet.io'),
          text: inviteText,
          url: eventShareUrl
        });
        trackEvent('poll_shared', {
          poll_id: slug,
          share_method: 'native_share',
          surface: 'organizer_header',
          result: 'success',
          variant: organizerSharePrimaryVariant
        });
        if (view?.event.is_locked) {
          trackEvent('final_answer_shared', {
            poll_id: slug,
            share_method: 'native_share',
          });
        }
        return;
      } catch {
        // user cancelled or share failed
      }
    }
    await onCopyLink();
  }

  async function onOpenQR() {
    setShowQR(true);
    trackEvent('poll_shared', {
      poll_id: slug,
      share_method: 'qr_open',
      surface: 'organizer_header',
      result: 'success',
      variant: organizerSharePrimaryVariant
    });
    if (qrDataUrl) {
      return;
    }
    try {
      const QRCode = (await import('qrcode')).default;
      const dataUrl = await QRCode.toDataURL(eventShareUrl, {
        margin: 1,
        width: 280
      });
      setQrDataUrl(dataUrl);
    } catch {
      setQrDataUrl(null);
    }
  }

  async function onOrganizerPrimaryShareAction() {
    trackEvent('share_cta_variant_clicked', {
      poll_id: slug,
      surface: 'organizer_header',
      variant: organizerSharePrimaryVariant
    });
    if (organizerSharePrimaryVariant === 'share_event') {
      setShowShareSheet(true);
      return;
    }
    if (organizerSharePrimaryVariant === 'copy_link') {
      await onCopyLink();
      return;
    }
    await onNativeShare();
  }

  async function onSaveEventTitle() {
    if (!slug || !view || !organizerToken || savingEventTitle) {
      return;
    }
    const nextTitle = eventTitleDraft.trim();
    if (!nextTitle) {
      setEventTitleError(pick('Event name is required.', 'Потрібно вказати назву події.'));
      return;
    }
    if (nextTitle === view.event.title) {
      setEventTitleSaved(false);
      setEventTitleError(null);
      return;
    }
    setSavingEventTitle(true);
    setEventTitleError(null);
    setEventTitleSaved(false);
    try {
      const updated = await updateEvent(slug, {
        organizer_token: organizerToken,
        title: nextTitle
      });
      setView((prev) => (prev ? { ...prev, event: updated.event } : prev));
      setEventTitleDraft(updated.event.title);
      syncOrganizerEventSummary(updated.event);
      setEventTitleSaved(true);
    } catch (err) {
      trackApiError('/api/events/:slug', err);
      setEventTitleError(err instanceof Error ? err.message : pick('Failed to rename event.', 'Не вдалося перейменувати подію.'));
    } finally {
      setSavingEventTitle(false);
    }
  }

  async function onRemoveOrganizerEvent(slugToRemove: string, titleText: string) {
    const confirmed = window.confirm(
      `${pick('Delete event for everyone?', 'Видалити подію для всіх?')}\n${titleText}\n${pick(
        'If you delete an event, the link stops working for everyone.',
        'Якщо ви видалите подію, посилання перестане працювати для всіх.'
      )}`
    );
    if (!confirmed) {
      return;
    }
    setError(null);
    if (!organizerToken) {
      setError(pick('Failed to delete event', 'Не вдалося видалити подію'));
      return;
    }
    setLoading(true);
    try {
      await deleteEvent(slugToRemove, organizerToken);
      removeOrganizerEvent(slugToRemove);
      removeParticipantEvent(slugToRemove);
      trackEvent('event_deleted', { event_slug: slugToRemove });
      setOrganizerEvents(loadOrganizerEvents());
      setParticipantEvents(loadParticipantEvents());
      if (slugToRemove === slug) {
        navigate('/', { replace: true });
      }
    } catch (err) {
      trackApiError('/api/events/:slug', err);
      setError(err instanceof Error ? err.message : pick('Failed to delete event', 'Не вдалося видалити подію'));
    } finally {
      setLoading(false);
    }
  }

  async function onDuplicate(source: 'organizer' | 'participant') {
    if (!slug || duplicatingFrom !== 'idle') {
      return;
    }
    setDuplicatingFrom(source);
    setError(null);
    try {
      const duplicated = await duplicateEvent(slug, {
        organizer_token: organizerToken || undefined
      });
      saveOrganizerToken(duplicated.slug, duplicated.organizer_token);
      const shareUrl = `${window.location.origin}/s/${duplicated.slug}`;
      saveOrganizerEvent({
        slug: duplicated.slug,
        title: duplicated.event.title,
        eventType: duplicated.event.event_type,
        shareUrl,
        createdAt: duplicated.event.created_at
      });
      setOrganizerEvents(loadOrganizerEvents());
      trackEvent('poll_duplicated', {
        poll_id: slug,
        new_poll_id: duplicated.slug,
        source
      });
      navigate(`/e/${duplicated.slug}`);
    } catch (err) {
      trackApiError('/api/events/:slug/duplicate', err);
      setError(err instanceof Error ? err.message : pick('Failed to duplicate poll', 'Не вдалося дублювати опитування'));
    } finally {
      setDuplicatingFrom('idle');
    }
  }

  async function onSaveReminderConfig() {
    if (!slug || !organizerToken) {
      return;
    }
    const parsedDeadline = new Date(reminderDeadlineInput);
    if (Number.isNaN(parsedDeadline.getTime())) {
      setError(pick('Reminder deadline is required.', 'Потрібно вказати дедлайн нагадування.'));
      return;
    }
    setSavingReminderConfig(true);
    setError(null);
    try {
      const status = await updateReminderConfig(slug, {
        organizer_token: organizerToken,
        deadline_utc: parsedDeadline.toISOString(),
        cadence: 'daily',
        enabled: true
      });
      setReminderStatus(status);
    } catch (err) {
      trackApiError('/api/events/:slug/reminders', err);
      setError(err instanceof Error ? err.message : pick('Failed to save reminders.', 'Не вдалося зберегти нагадування.'));
    } finally {
      setSavingReminderConfig(false);
    }
  }

  async function onSendReminder() {
    if (!slug || !organizerToken) {
      return;
    }
    setSendingReminderNudge(true);
    setError(null);
    try {
      const sendResult = await sendReminderNudge(slug, organizerToken);
      trackEvent('reminder_sent', {
        poll_id: slug,
        non_respondents_notified: sendResult.non_respondents_notified
      });
      const status = await getReminderStatus(slug, organizerToken);
      setReminderStatus(status);
    } catch (err) {
      trackApiError('/api/events/:slug/reminders/send', err);
      setError(err instanceof Error ? err.message : pick('Failed to send reminder.', 'Не вдалося надіслати нагадування.'));
    } finally {
      setSendingReminderNudge(false);
    }
  }

  async function onSaveWebhookConfig() {
    if (!webhookIntegrationsEnabled || !slug || !organizerToken) {
      return;
    }
    setSavingWebhookConfig(true);
    setError(null);
    try {
      const trimmedUrl = webhookUrlInput.trim();
      const status = await updateWebhookIntegration(slug, {
        organizer_token: organizerToken,
        url: trimmedUrl,
        enabled: trimmedUrl.length > 0
      });
      setWebhookStatus(status);
      setWebhookUrlInput(status.url || '');
      trackEvent('webhook_configured', {
        poll_id: slug,
        enabled: status.enabled
      });
    } catch (err) {
      trackApiError('/api/events/:slug/integrations/webhook', err);
      setError(err instanceof Error ? err.message : 'Failed to update webhook integration.');
    } finally {
      setSavingWebhookConfig(false);
    }
  }

  async function onSendWebhookTest() {
    if (!webhookIntegrationsEnabled || !slug || !organizerToken) {
      return;
    }
    setSendingWebhookTest(true);
    setError(null);
    try {
      const status = await sendWebhookIntegrationTest(slug, organizerToken);
      setWebhookStatus(status);
      trackEvent('webhook_test_sent', {
        poll_id: slug,
        last_status: status.last_status || 'unknown'
      });
    } catch (err) {
      trackApiError('/api/events/:slug/integrations/webhook/test', err);
      setError(err instanceof Error ? err.message : 'Failed to send webhook test.');
    } finally {
      setSendingWebhookTest(false);
    }
  }

  function organizerDayKeysForCalendarConnect(): string[] {
    if (!view) {
      return [];
    }
    const keys = new Set<string>();
    for (const slot of view.event_slots) {
      if (slot.day_key) {
        keys.add(slot.day_key);
      }
    }
    return Array.from(keys);
  }

  function waitForCalendarOAuthPopup(provider: CalendarOverlayProvider, popupWindow: Window): Promise<void> {
    return new Promise((resolve, reject) => {
      const timeoutID = window.setTimeout(() => {
        cleanup();
        reject(new Error('Calendar connection timed out.'));
      }, 120000);
      const closedCheckID = window.setInterval(() => {
        if (!popupWindow.closed) {
          return;
        }
        cleanup();
        reject(new Error('Failed to connect calendar.'));
      }, 400);
      const onMessage = (event: MessageEvent) => {
        const data = event.data as CalendarOAuthMessage | null;
        if (!data || data.type !== 'when2plan_calendar_overlay_oauth' || data.provider !== provider) {
          return;
        }
        cleanup();
        if (data.status === 'success') {
          resolve();
          return;
        }
        reject(new Error(data.error || 'Failed to connect calendar.'));
      };
      const cleanup = () => {
        window.clearTimeout(timeoutID);
        window.clearInterval(closedCheckID);
        window.removeEventListener('message', onMessage);
      };
      window.addEventListener('message', onMessage);
    });
  }

  async function refreshCalendarConnections() {
    if (!slug || !organizerToken) {
      return;
    }
    setLoadingCalendarConnections(true);
    try {
      const response = await getCalendarConnections(slug, organizerToken);
      const nextConnections = response.connections || [];
      setCalendarConnections(nextConnections);

      const calendarsByProvider: Record<CalendarOverlayProvider, CalendarConnectionCalendar[]> = {
        google: [],
        outlook: []
      };
      await Promise.all(
        nextConnections.map(async (connection) => {
          const calendars = await getCalendarConnectionCalendars(slug, connection.provider, organizerToken);
          calendarsByProvider[connection.provider] = calendars.calendars || [];
        })
      );
      setCalendarCalendars(calendarsByProvider);
    } catch (err) {
      trackApiError('/api/events/:slug/integrations/calendar/connections', err);
      setError(err instanceof Error ? err.message : 'Failed to refresh calendar integrations.');
    } finally {
      setLoadingCalendarConnections(false);
    }
  }

  async function refreshCalendarWritebackStatusState() {
    if (!slug || !organizerToken) {
      return;
    }
    try {
      const status = await getCalendarWritebackStatus(slug, organizerToken);
      setCalendarWritebackStatus(status);
      setCalendarWritebackEnabled(Boolean(status.writeback_enabled));
      setCalendarAutoWritebackOnFinalize(Boolean(status.auto_writeback_on_finalize));
      setCalendarPreferredWritebackProvider(status.preferred_provider || 'auto');
    } catch (err) {
      trackApiError('/api/events/:slug/calendar/writeback/status', err);
      setError(err instanceof Error ? err.message : 'Failed to load calendar writeback status.');
    }
  }

  async function onConnectCalendar(provider: CalendarOverlayProvider) {
    if (!slug || !organizerToken || !view) {
      return;
    }
    const providerStatus = calendarProviders[provider];
    if (!providerStatus?.enabled) {
      setError(providerStatus?.setup_hint || 'Calendar provider is not configured on this server.');
      return;
    }
    const dayKeys = organizerDayKeysForCalendarConnect();
    if (dayKeys.length === 0) {
      setError('Calendar connection needs at least one event day.');
      return;
    }

    const popupWindow = window.open('', `when2plan-calendar-${provider}`, 'popup,width=520,height=700');
    if (!popupWindow) {
      setError('Allow pop-ups to connect your calendar.');
      return;
    }

    setConnectingCalendarProvider(provider);
    setError(null);
    try {
      const start = await startCalendarOverlayOAuth(provider, {
        event_type: view.event.event_type,
        day_keys: dayKeys,
        event_timezone: view.event.event_timezone,
        slot_duration_minutes: view.event.slot_duration_minutes,
        range_start: view.event.daily_start_time || '08:00',
        range_end: view.event.daily_end_time || '20:00',
        event_slug: slug,
        organizer_token: organizerToken
      });
      popupWindow.location.href = start.authorization_url;
      await waitForCalendarOAuthPopup(provider, popupWindow);
      await refreshCalendarConnections();
      await refreshCalendarWritebackStatusState();
      trackEvent('calendar_connected', {
        poll_id: slug,
        provider
      });
    } catch (err) {
      trackApiError(`/api/calendar/overlay/oauth/${provider}/start`, err);
      setError(err instanceof Error ? err.message : 'Failed to connect calendar.');
    } finally {
      setConnectingCalendarProvider(null);
      if (!popupWindow.closed) {
        popupWindow.close();
      }
    }
  }

  function onToggleCalendarConflict(provider: CalendarOverlayProvider, calendarID: string, selected: boolean) {
    setCalendarCalendars((prev) => ({
      ...prev,
      [provider]: (prev[provider] || []).map((calendar) =>
        calendar.id === calendarID
          ? { ...calendar, selected_for_conflicts: selected }
          : calendar
      )
    }));
  }

  function onSelectCalendarWriteback(provider: CalendarOverlayProvider, calendarID: string) {
    setCalendarCalendars((prev) => ({
      ...prev,
      [provider]: (prev[provider] || []).map((calendar) => ({
        ...calendar,
        selected_for_writeback: calendar.id === calendarID
      }))
    }));
  }

  async function onSaveCalendarConfig(provider: CalendarOverlayProvider) {
    if (!slug || !organizerToken) {
      return;
    }
    const calendars = calendarCalendars[provider] || [];
    const conflictIDs = calendars.filter((calendar) => calendar.selected_for_conflicts).map((calendar) => calendar.id);
    const writebackID = calendars.find((calendar) => calendar.selected_for_writeback)?.id || '';

    setSavingCalendarConfigProvider(provider);
    setError(null);
    try {
      const updated = await updateCalendarConnectionConfig(slug, provider, {
        organizer_token: organizerToken,
        conflict_calendar_ids: conflictIDs,
        writeback_calendar_id: writebackID
      });
      setCalendarCalendars((prev) => ({
        ...prev,
        [provider]: updated.calendars || []
      }));
      setCalendarConnections((prev) =>
        prev.map((connection) => (connection.provider === provider ? updated.connection : connection))
      );
      trackEvent('calendar_connection_configured', {
        poll_id: slug,
        provider,
        conflict_calendars: conflictIDs.length,
        has_writeback_calendar: Boolean(writebackID)
      });
    } catch (err) {
      trackApiError('/api/events/:slug/integrations/calendar/connections/:provider/config', err);
      setError(err instanceof Error ? err.message : 'Failed to save calendar settings.');
    } finally {
      setSavingCalendarConfigProvider(null);
    }
  }

  async function onDisconnectCalendar(provider: CalendarOverlayProvider) {
    if (!slug || !organizerToken) {
      return;
    }
    setDisconnectingCalendarProvider(provider);
    setError(null);
    try {
      await deleteCalendarConnection(slug, provider, organizerToken);
      setCalendarConnections((prev) => prev.filter((connection) => connection.provider !== provider));
      setCalendarCalendars((prev) => ({
        ...prev,
        [provider]: []
      }));
      await refreshCalendarWritebackStatusState();
      trackEvent('calendar_disconnected', {
        poll_id: slug,
        provider
      });
    } catch (err) {
      trackApiError('/api/events/:slug/integrations/calendar/connections/:provider', err);
      setError(err instanceof Error ? err.message : 'Failed to disconnect calendar.');
    } finally {
      setDisconnectingCalendarProvider(null);
    }
  }

  async function onSaveCalendarWritebackSettings() {
    if (!slug || !organizerToken) {
      return;
    }
    setSavingCalendarWritebackSettings(true);
    setError(null);
    try {
      const next = await updateCalendarWritebackIntegration(slug, {
        organizer_token: organizerToken,
        writeback_enabled: calendarWritebackEnabled,
        auto_writeback_on_finalize: calendarAutoWritebackOnFinalize,
        preferred_provider: calendarPreferredWritebackProvider
      });
      setCalendarWritebackStatus(next);
      setCalendarWritebackEnabled(Boolean(next.writeback_enabled));
      setCalendarAutoWritebackOnFinalize(Boolean(next.auto_writeback_on_finalize));
      setCalendarPreferredWritebackProvider(next.preferred_provider || 'auto');
      trackEvent('calendar_writeback_settings_saved', {
        poll_id: slug,
        writeback_enabled: next.writeback_enabled,
        auto_writeback_on_finalize: next.auto_writeback_on_finalize,
        preferred_provider: next.preferred_provider
      });
    } catch (err) {
      trackApiError('/api/events/:slug/integrations/calendar', err);
      setError(err instanceof Error ? err.message : 'Failed to save calendar writeback settings.');
    } finally {
      setSavingCalendarWritebackSettings(false);
    }
  }

  async function onTriggerCalendarWriteback() {
    if (!slug || !organizerToken) {
      return;
    }
    setTriggeringCalendarWriteback(true);
    setError(null);
    try {
      await triggerCalendarWriteback(slug, {
        organizer_token: organizerToken,
        provider: calendarPreferredWritebackProvider
      });
      await refreshCalendarWritebackStatusState();
      trackEvent('calendar_writeback_triggered', {
        poll_id: slug,
        provider: calendarPreferredWritebackProvider
      });
    } catch (err) {
      trackApiError('/api/events/:slug/calendar/writeback', err);
      setError(err instanceof Error ? err.message : 'Failed to write finalized event to calendar.');
    } finally {
      setTriggeringCalendarWriteback(false);
    }
  }

  const closeShareSheet = useCallback(() => {
    setShowShareSheet(false);
  }, []);

  const closeQR = useCallback(() => {
    setShowQR(false);
  }, []);

  useDialogA11y(showShareSheet, shareDialogRef, closeShareSheet, {
    initialFocusRef: shareDialogCloseRef
  });

  useDialogA11y(showQR, qrDialogRef, closeQR, {
    initialFocusRef: qrDialogCloseRef
  });

  useEffect(() => {
    if (!isParticipantView || credentials) {
      return;
    }
    if (shouldHideJoinNameField) {
      if (eventPasscodeRequired && joinPasscodeRef.current && document.activeElement === document.body) {
        joinPasscodeRef.current.focus();
      }
      return;
    }
    if (joinNameRef.current && document.activeElement === document.body) {
      joinNameRef.current.focus();
    }
  }, [credentials, eventPasscodeRequired, isParticipantView, shouldHideJoinNameField]);

  useEffect(() => {
    if (!isOrganizerView || !view || view.event.is_locked) {
      return;
    }
    const participantCount = view.participant_count ?? view.participants.length;
    if (participantCount < MIN_RECOMMENDATION_VOTES) {
      return;
    }
    const countMap = new Map(heatmap.map((slot) => [slot.slot_start_utc, slot]));
    const topSlots = view.event_slots
      .map((slot) => {
        const counts = countMap.get(slot.slot_start_utc);
        const ifNeeded = counts?.if_needed_count ?? 0;
        const available = counts?.available_count ?? Math.max(0, (counts?.count ?? 0) - ifNeeded);
        const cannotMake = counts?.cannot_make_count ?? 0;
        const willing = available + ifNeeded;
        return {
          slotStartUTC: slot.slot_start_utc,
          available,
          ifNeeded,
          cannotMake,
          willing
        };
      })
      .filter((slot) => slot.willing > 0 || slot.cannotMake > 0)
      .sort((a, b) => {
        if (b.available !== a.available) {
          return b.available - a.available;
        }
        if (b.ifNeeded !== a.ifNeeded) {
          return b.ifNeeded - a.ifNeeded;
        }
        if (a.cannotMake !== b.cannotMake) {
          return a.cannotMake - b.cannotMake;
        }
        return a.slotStartUTC.localeCompare(b.slotStartUTC);
      })
      .slice(0, 3);
    if (topSlots.length === 0 || topSlotsViewedTrackedRef.current) {
      return;
    }
    topSlotsViewedTrackedRef.current = true;
    trackEvent('top_slots_viewed', {
      poll_id: slug,
      slot_count: topSlots.length,
      participant_count: participantCount
    });
  }, [heatmap, isOrganizerView, slug, view]);

  if (loading) {
    return (
      <main className="min-h-screen bg-canvas px-4 py-8 font-body text-ink">
        <div className="mx-auto max-w-4xl rounded-2xl border border-emerald-100 bg-white p-6 shadow-panel">
          {pick('Loading event...', 'Завантаження події...')}
        </div>
      </main>
    );
  }

  if (error && !view) {
    if (isMissingEventError(error)) {
      const isOrganizerAttempt = Boolean(organizerToken) && organizerEvents.some((eventItem) => eventItem.slug === slug);
      return (
        <main className="min-h-screen bg-canvas px-4 py-8 font-body text-ink">
          <div className="mx-auto max-w-4xl rounded-2xl border border-amber-200 bg-white p-6 shadow-panel">
            <p className="text-xs font-semibold uppercase tracking-wide text-amber-700">
              {pick('Link unavailable', 'Посилання недоступне')}
            </p>
            <h1 className="mt-2 font-display text-3xl text-ink">
              {isOrganizerAttempt ? pick('Event unavailable', 'Подія недоступна') : pick('Event not found', 'Подію не знайдено')}
            </h1>
            <p className="mt-2 text-sm text-slate-700">
              {isOrganizerAttempt
                ? pick(
                    'This organizer link is no longer available. The event may have been deleted or expired.',
                    'Це посилання організатора більше недоступне. Можливо, подію видалено або термін дії завершився.'
                  )
                : pick(
                    'This event link is no longer available. It may have been deleted, expired, or the URL is incorrect.',
                    'Це посилання на подію більше недоступне. Можливо, подію видалено, термін дії завершився, або URL некоректний.'
                  )}
            </p>
            <div className="mt-4">
              <Link to="/" className="inline-flex h-10 items-center rounded-lg bg-accent px-4 text-sm font-semibold text-white">
                {pick('Create new event', 'Створити нову подію')}
              </Link>
            </div>
          </div>
        </main>
      );
    }

    return (
      <main className="min-h-screen bg-canvas px-4 py-8 font-body text-ink">
        <div className="mx-auto max-w-4xl rounded-2xl border border-rose-200 bg-white p-6 text-rose-700 shadow-panel">
          {error}
          <div className="mt-4">
            <Link to="/" className="text-accent underline">
              {pick('Back to create page', 'Назад до створення')}
            </Link>
          </div>
        </div>
      </main>
    );
  }

  if (!view) {
    return null;
  }

  const participantCount = view.participant_count ?? view.participants.length;
  const participationTier = participantCount >= 1 ? pick('High participation', 'Висока участь') : pick('Low participation', 'Низька участь');
  const votingOpen = !view.event.is_locked;
  const countMap = new Map(heatmap.map((slot) => [slot.slot_start_utc, slot]));
  const hasOrganizerAccess = Boolean(organizerToken);
  const participantQuickMode = isParticipantView && !hasOrganizerAccess && participantSurfaceMode === 'simple';
  const slotVotes = view.slot_votes || {};
  const lockedSlotStartUTCList =
    view.event.locked_slot_start_utc_list && view.event.locked_slot_start_utc_list.length > 0
      ? view.event.locked_slot_start_utc_list
      : view.event.locked_slot_start_utc
        ? [view.event.locked_slot_start_utc]
        : [];
  const primaryLockedSlotStartUTC = lockedSlotStartUTCList[0] || null;
  const finalSlotLabels = lockedSlotStartUTCList.map((slotStartUTC) =>
    `${formatSlotRange(slotStartUTC, view.event.slot_duration_minutes, participantTimezone, locale)} (${participantTimezone})`
  );
  const eventShareUrl = new URL(`/s/${slug}`, window.location.origin).toString();
  const inviteText = buildInviteText(view.event.title, eventShareUrl, {
    inviteTitle: pick('whenwemeet.io invite', 'запрошення whenwemeet.io'),
    eventLabel: pick('Event', 'Подія'),
    linkLabel: pick('Link', 'Посилання'),
    noAccount: pick('No account needed.', 'Без облікового запису.'),
    summaryLabel: view.event.is_locked ? pick('Final answer', 'Остаточна відповідь') : undefined,
    summaryItems: view.event.is_locked && finalSlotLabels.length > 0 ? finalSlotLabels : undefined,
    summaryEmpty:
      view.event.is_locked && finalSlotLabels.length === 0
        ? pick('Event finalized without a single locked time.', 'Подію завершено без зафіксованого фінального часу.')
        : undefined
  });
  const emailSubject = `${pick('Availability poll', 'Опитування доступності')}: ${view.event.title}`;
  const emailBody = inviteText;
  const organizerEmailHref = `mailto:?subject=${encodeURIComponent(emailSubject)}&body=${encodeURIComponent(emailBody)}`;
  const googleAddCalendarURL = primaryLockedSlotStartUTC
    ? googleCalendarAddUrl(view.event.title, primaryLockedSlotStartUTC, view.event.slot_duration_minutes, view.event.event_timezone)
    : null;
  const outlookAddCalendarURL = primaryLockedSlotStartUTC
    ? outlookCalendarAddUrl(view.event.title, primaryLockedSlotStartUTC, view.event.slot_duration_minutes)
    : null;
  const lastUpdatedLabel = lastUpdatedAt ? lastUpdatedAt.toLocaleTimeString(getIntlLocale(locale), { hour: '2-digit', minute: '2-digit' }) : pick('Not yet', 'Ще ні');
  const calendarConnectionByProvider = {
    google: calendarConnections.find((connection) => connection.provider === 'google') || null,
    outlook: calendarConnections.find((connection) => connection.provider === 'outlook') || null
  };
  const activeCalendarConnectionsCount = calendarConnections.filter((connection) => connection.status === 'active').length;
  const calendarWritebackFeatureEnabled = Boolean(calendarWritebackStatus?.feature_enabled);
  const calendarWritebackLastAttempt = calendarWritebackStatus?.last_writeback || null;
  const calendarWritebackCanTriggerManual = Boolean(
    view.event.is_locked &&
      calendarWritebackFeatureEnabled &&
      calendarWritebackEnabled &&
      primaryLockedSlotStartUTC &&
      activeCalendarConnectionsCount > 0
  );
  const calendarWritebackStatusLabel = !calendarWritebackFeatureEnabled
    ? 'Feature disabled'
    : calendarWritebackLastAttempt?.status === 'success'
      ? 'Last write success'
      : calendarWritebackLastAttempt?.status === 'failed'
        ? 'Last write failed'
        : calendarWritebackLastAttempt?.status === 'pending'
          ? 'Write pending'
          : calendarWritebackEnabled
            ? 'Ready'
            : 'Off';
  const calendarWritebackStatusClass = !calendarWritebackFeatureEnabled
    ? 'border-slate-300 bg-slate-50 text-slate-700'
    : calendarWritebackLastAttempt?.status === 'success'
      ? 'border-emerald-300 bg-emerald-50 text-emerald-700'
      : calendarWritebackLastAttempt?.status === 'failed'
        ? 'border-rose-300 bg-rose-50 text-rose-700'
        : calendarWritebackLastAttempt?.status === 'pending'
          ? 'border-amber-300 bg-amber-50 text-amber-800'
          : calendarWritebackEnabled
            ? 'border-emerald-300 bg-emerald-50 text-emerald-700'
            : 'border-slate-300 bg-slate-50 text-slate-700';
  const slotChoices = view.event_slots.slice().sort((a, b) => {
    if (a.day_sort === b.day_sort) {
      return a.time_sort - b.time_sort;
    }
    return a.day_sort - b.day_sort;
  });
  const isOrganizerDesktopLayout = isOrganizerView && !isCompactLayout;
  const isParticipantDesktopLayout = isParticipantView && !isOrganizerView && !isCompactLayout;
  const isParticipantMobileLayout = isParticipantView && !isOrganizerView && isCompactLayout;
  const mobileSimplePrioritizeGrid =
    isParticipantMobileLayout &&
    participantQuickMode &&
    !view.event.is_locked &&
    (shouldHideJoinNameField || Boolean(credentials));
  const showParticipantModeToggle = isParticipantView && !hasOrganizerAccess && votingOpen;
  const showHeaderLanguageControl = !isParticipantDesktopLayout;
  const showJoinSectionTimezone = !isOrganizerView && !isParticipantDesktopLayout && !participantQuickMode;
  const showEventLengthInHeader = !isParticipantDesktopLayout && !isOrganizerDesktopLayout;
  const eventLengthText = formatEventLengthText(
    view.event,
    view.event_slots,
    isParticipantView ? participantTimezone : view.event.event_timezone,
    pick
  );
  const recommendationsReady = participantCount >= MIN_RECOMMENDATION_VOTES;
  const responsesNeededForRecommendations = Math.max(0, MIN_RECOMMENDATION_VOTES - participantCount);
  const daysUntilExpiry = getDaysUntilExpiry(view.event.expires_at);
  const expiresSoon = votingOpen && daysUntilExpiry !== null && daysUntilExpiry <= EXPIRY_URGENCY_DAYS;
  const organizerNextStepTitle = !isOrganizerView
    ? ''
    : !votingOpen
      ? pick('Share the final answer', 'Поділіться фінальною відповіддю')
      : expiresSoon
        ? pick('Poll expires soon', 'Опитування скоро спливе')
      : participantCount === 0
        ? pick('Get the first vote', 'Отримайте перший голос')
        : recommendationsReady
          ? pick('Ready to close soon', 'Майже час закривати')
          : pick('Keep collecting responses', 'Продовжуйте збирати відповіді');
  const organizerNextStepBody = !isOrganizerView
    ? ''
    : !votingOpen
      ? pick(
          'Voting is closed. Share the final answer so everyone can add it to calendar.',
          'Голосування закрите. Поділіться фінальною відповіддю, щоб усі могли додати її до календаря.'
        )
      : expiresSoon
        ? daysUntilExpiry === 0
          ? pick(
              'This poll expires today. Share it again or close voting before it disappears.',
              'Це опитування спливає сьогодні. Поділіться ним ще раз або закрийте голосування, перш ніж воно зникне.'
            )
          : daysUntilExpiry === 1
            ? pick(
                'This poll expires in 1 day. Share it again or close voting soon.',
                'Це опитування спливає через 1 день. Поділіться ним ще раз або скоро закрийте голосування.'
              )
            : `${daysUntilExpiry} ${pick(
                'days left before deletion. Share it again or close voting soon.',
                'дн. до видалення. Поділіться ним ще раз або скоро закрийте голосування.'
              )}`
      : participantCount === 0
        ? pick(
            'Share the poll now to collect the first response.',
            'Поділіться опитуванням зараз, щоб отримати першу відповідь.'
          )
        : recommendationsReady
          ? pick(
              'Best time spots are ready. Review them, then close voting when you are comfortable.',
              'Найкращі часові слоти вже готові. Перегляньте їх і закрийте голосування, коли будете готові.'
            )
          : `${pick('Need more responses to unlock best time spots.', 'Потрібно більше відповідей, щоб відкрити найкращі часові слоти.')} ${responsesNeededForRecommendations}`;
  const organizerNextStepActionLabel = !isOrganizerView
    ? ''
    : !votingOpen
      ? pick('Open share tools', 'Відкрити інструменти поширення')
      : expiresSoon
        ? participantCount > 0
          ? pick('Close voting', 'Закрити голосування')
          : pick('Open share tools', 'Відкрити інструменти поширення')
      : recommendationsReady
        ? pick('Close voting', 'Закрити голосування')
        : pick('Open share tools', 'Відкрити інструменти поширення');
  const organizerConsensusSlots = !isOrganizerView || !recommendationsReady
    ? []
    : slotChoices
        .map((slot) => {
          const counts = countMap.get(slot.slot_start_utc);
          const ifNeeded = counts?.if_needed_count ?? 0;
          const available = counts?.available_count ?? Math.max(0, (counts?.count ?? 0) - ifNeeded);
          const cannotMake = counts?.cannot_make_count ?? 0;
          const willing = available + ifNeeded;
          const tier = organizerConsensusTier(available, ifNeeded, participantCount);
          const fitPercent = Math.round(((available + ifNeeded * 0.5) / participantCount) * 100);
          const riskPercent = Math.round((cannotMake / participantCount) * 100);
          return {
            slotStartUTC: slot.slot_start_utc,
            slotLabel: formatSlotRange(slot.slot_start_utc, view.event.slot_duration_minutes, participantTimezone, locale),
            available,
            ifNeeded,
            cannotMake,
            willing,
            tier,
            fitPercent,
            riskPercent
          };
        })
        .filter((slot) => slot.willing > 0 || slot.cannotMake > 0)
        .sort((a, b) => {
          if (b.available !== a.available) {
            return b.available - a.available;
          }
          if (b.ifNeeded !== a.ifNeeded) {
            return b.ifNeeded - a.ifNeeded;
          }
          if (a.cannotMake !== b.cannotMake) {
            return a.cannotMake - b.cannotMake;
          }
          return a.slotStartUTC.localeCompare(b.slotStartUTC);
        })
        .slice(0, 3);
  const currentParticipantName = currentParticipant?.name?.trim() || pick('Anonymous', 'Анонім');

  const onParticipantTimezoneChange = (nextTimezone: string, source: 'manual_prejoin' | 'manual_join_section' = 'manual_prejoin') => {
    setTimezoneTouched(true);
    setParticipantTimezone(nextTimezone);
    trackEvent('timezone_changed', {
      event_slug: slug,
      scope: 'participant_timezone',
      source
    });
  };

  const joinNotificationCard = !participantQuickMode && !credentials && !isOrganizerView ? (
    <div className="rounded-xl border border-emerald-100 bg-canvas/60 p-3">
      <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
        <input
          type="checkbox"
          checked={joinNotifyOnFinalize}
          onChange={(event) => {
            setJoinNotifyOnFinalize(event.target.checked);
            if (!event.target.checked) {
              setJoinNotificationError(null);
            }
          }}
        />
        {pick('Email me when final time is selected', 'Надіслати email, коли оберуть фінальний час')}
      </label>
      <input
        ref={joinEmailRef}
        type="email"
        inputMode="email"
        autoComplete="email"
        disabled={!joinNotifyOnFinalize}
        value={joinNotificationEmail}
        onChange={(event) => {
          setJoinNotificationEmail(event.target.value);
          if (joinNotificationError && event.target.value.trim()) {
            setJoinNotificationError(null);
          }
        }}
        placeholder={pick('Optional email (you@example.com)', 'Необовʼязковий email (you@example.com)')}
        className={`mt-2 h-9 w-full rounded-lg border px-3 text-sm outline-none focus:border-accent ${
          joinNotifyOnFinalize ? 'border-emerald-200' : 'border-slate-200 bg-slate-100 text-slate-500'
        }`}
      />
      <p className="mt-1 text-[11px] text-slate-600">
        {pick(
          'You will receive finalized time details with Google/Outlook/ICS links.',
          'Ви отримаєте деталі фінального часу з посиланнями Google/Outlook/ICS.'
        )}
      </p>
    </div>
  ) : null;

  const joinPasscodeCard = eventPasscodeRequired && !credentials && !isOrganizerView ? (
    <div className="rounded-xl border border-emerald-100 bg-canvas/60 p-3">
      <label className="grid gap-1 text-xs">
        <span className="px-1 font-semibold uppercase tracking-wide text-slate-600">{pick('Event password', 'Пароль події')}</span>
        <input
          ref={joinPasscodeRef}
          type="password"
          autoComplete="current-password"
          value={joinPasscode}
          onChange={(event) => {
            setJoinPasscode(event.target.value);
            if (joinPasscodeError && event.target.value.trim()) {
              setJoinPasscodeError(null);
            }
          }}
          placeholder={pick('Enter event password', 'Введіть пароль події')}
          className={`h-9 rounded-lg border px-3 text-sm outline-none focus:border-accent ${
            joinPasscodeError ? 'border-rose-400 focus:border-rose-500' : 'border-emerald-200'
          }`}
        />
      </label>
      <p className="mt-1 text-[11px] text-slate-600">
        {pick('Required before first vote.', 'Потрібно перед першим голосом.')}
      </p>
      {joinPasscodeError && <p className="mt-2 text-xs text-rose-700">{joinPasscodeError}</p>}
    </div>
  ) : null;

  async function onSaveName() {
    if (!slug || !credentials) {
      return;
    }
    const trimmed = nameDraft.trim();
    if (!trimmed) {
      setNameSaveError(pick('Name cannot be empty.', "Ім'я не може бути порожнім."));
      return;
    }
    if (trimmed === (currentParticipant?.name?.trim() || '')) {
      setEditingName(false);
      setNameSaveError(null);
      return;
    }
    try {
      setSavingName(true);
      setNameSaveError(null);
      const updated = await updateParticipant(slug, credentials.participantId, {
        name: trimmed,
        edit_token: credentials.editToken
      });
      setView((prev) => {
        if (!prev) {
          return prev;
        }
        return {
          ...prev,
          participants: prev.participants.map((participant) =>
            participant.id === updated.participant.id
              ? { ...participant, name: updated.participant.name, anonymous: false }
              : participant
          ),
          slot_votes: Object.fromEntries(
            Object.entries(prev.slot_votes || {}).map(([slotStartUTC, voters]) => [
              slotStartUTC,
              voters.map((voter) =>
                voter.participant_id === updated.participant.id
                  ? { ...voter, name: updated.participant.name, anonymous: false }
                  : voter
              )
            ])
          )
        };
      });
      setEditingName(false);
      trackEvent('participant_name_updated', { event_slug: slug });
    } catch (err) {
      trackApiError('/api/events/:slug/participants/:participant_id', err);
      setNameSaveError(err instanceof Error ? err.message : pick('Failed to update name.', "Не вдалося оновити ім'я."));
    } finally {
      setSavingName(false);
    }
  }

  const organizerEventsPanel =
    isOrganizerView && organizerEvents.length > 0 ? (
      <details className="rounded-2xl border border-emerald-100 bg-white p-3 shadow-panel">
        <summary className="cursor-pointer text-sm font-semibold text-ink">
          {pick('Your events', 'Ваші події')} ({organizerEvents.length})
        </summary>
        <p className="mt-2 text-xs text-slate-500">{pick('Saved on this browser', 'Збережено у цьому браузері')}</p>
        <div className="mt-3 grid gap-2">
          {organizerEvents.map((eventItem) => (
            <div key={eventItem.slug} className="flex flex-col gap-2 rounded-xl border border-emerald-100 bg-canvas/40 px-3 py-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="break-words text-sm font-semibold text-ink">{eventItem.title}</p>
                <p className="text-xs text-slate-500">
                  {eventItem.eventType === 'recurring' ? pick('Recurring', 'Повторювана') : pick('One-time', 'Одноразова')} ·{' '}
                  {new Date(eventItem.updatedAt).toLocaleString(getIntlLocale(locale))}
                </p>
              </div>
              <div className="flex w-full flex-wrap items-center gap-2 sm:ml-3 sm:w-auto sm:justify-end">
                {eventItem.slug === slug ? (
                  <span className="inline-flex h-9 items-center rounded-lg border border-emerald-200 bg-emerald-50 px-3 text-xs font-semibold text-emerald-700">
                    {pick('Current', 'Поточна')}
                  </span>
                ) : (
                  <Link to={`/e/${eventItem.slug}`} className="inline-flex h-9 items-center rounded-lg border border-accent px-3 text-xs font-semibold text-accent">
                    {pick('Open', 'Відкрити')}
                  </Link>
                )}
                <button
                  type="button"
                  onClick={() => onRemoveOrganizerEvent(eventItem.slug, eventItem.title)}
                  className="inline-flex h-9 items-center rounded-lg border border-rose-300 px-3 text-xs font-semibold text-rose-700"
                >
                  {pick('Delete', 'Видалити')}
                </button>
              </div>
            </div>
          ))}
        </div>
      </details>
    ) : null;

  const organizerOverviewPanel = isOrganizerView ? (
    <section className="rounded-2xl border border-emerald-100 bg-canvas/40 p-3">
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">{pick('Event overview', 'Огляд події')}</p>
      <div className="mt-2 grid gap-2 text-xs text-slate-700 sm:grid-cols-2">
        <p>
          {pick('Status', 'Статус')}: <span className="font-semibold">{votingOpen ? pick('Voting open', 'Голосування відкрите') : pick('Time selected', 'Час обрано')}</span>
        </p>
        <p>
          {pick('Responses', 'Відповідей')}: <span className="font-semibold">{participantCount}</span>
        </p>
        <p className="truncate">
          {pick('Event timezone', 'Часовий пояс події')}: <span className="font-semibold">{view?.event.event_timezone || '—'}</span>
        </p>
        <p>
          {pick('Event length', 'Тривалість події')}: <span className="font-semibold">{eventLengthText}</span>
        </p>
      </div>
      <div className="mt-3 grid gap-2">
        {!view.event.is_locked && (
          <div
            data-testid="organizer-next-step-card"
            className={`rounded-xl border p-3 ${recommendationsReady ? 'border-emerald-200 bg-emerald-50' : 'border-amber-200 bg-amber-50'}`}
          >
            <p className={`text-xs font-semibold uppercase tracking-wide ${recommendationsReady ? 'text-emerald-800' : 'text-amber-900'}`}>
              {pick('Next step', 'Наступний крок')}
            </p>
            <p className={`mt-1 text-sm font-semibold ${recommendationsReady ? 'text-emerald-900' : 'text-amber-900'}`}>{organizerNextStepTitle}</p>
            <p className={`mt-1 text-sm ${recommendationsReady ? 'text-emerald-900' : 'text-amber-900'}`}>{organizerNextStepBody}</p>
            <div className="mt-3">
              <button
                type="button"
                onClick={() => {
                  if (votingOpen && recommendationsReady) {
                    setShowFinalizeMode(true);
                    return;
                  }
                  void onOrganizerPrimaryShareAction();
                }}
                className={`touch-target rounded-lg border px-3 text-xs font-semibold ${
                  recommendationsReady
                    ? 'border-emerald-300 bg-white text-emerald-800'
                    : 'border-amber-300 bg-white text-amber-900'
                }`}
              >
                {organizerNextStepActionLabel}
              </button>
            </div>
          </div>
        )}
        <label htmlFor="organizer-event-title" className="text-xs font-semibold uppercase tracking-wide text-slate-600">
          {pick('Event name', 'Назва події')}
        </label>
        <div className={`grid gap-2 ${isOrganizerDesktopLayout ? 'grid-cols-1' : 'sm:grid-cols-[1fr_auto]'}`}>
          <input
            id="organizer-event-title"
            type="text"
            value={eventTitleDraft}
            onChange={(event) => {
              setEventTitleDraft(event.target.value);
              if (eventTitleError) {
                setEventTitleError(null);
              }
              if (eventTitleSaved) {
                setEventTitleSaved(false);
              }
            }}
            className="h-10 rounded-lg border border-emerald-200 px-3 text-sm"
            placeholder={pick('Event name', 'Назва події')}
          />
          <button
            type="button"
            onClick={() => void onSaveEventTitle()}
            disabled={savingEventTitle}
            className="touch-target rounded-lg border border-emerald-300 px-3 text-xs font-semibold text-emerald-800 disabled:opacity-50"
          >
            {savingEventTitle ? pick('Saving...', 'Збереження...') : pick('Save name', 'Зберегти назву')}
          </button>
        </div>
        {eventTitleError && <p className="text-xs text-rose-700">{eventTitleError}</p>}
        {!eventTitleError && eventTitleSaved && (
          <p className="text-xs text-emerald-700">{pick('Event name updated.', 'Назву події оновлено.')}</p>
        )}
      </div>
    </section>
  ) : null;

  const finalAnswerSummaryCard = view.event.is_locked ? (
    <div data-testid="final-answer-card" className="rounded-2xl border border-amber-300 bg-amber-50 px-4 py-4 text-sm text-amber-900">
      <p className="text-xs font-semibold uppercase tracking-wide text-amber-900/80">
        {pick('Final answer', 'Остаточна відповідь')}
      </p>
      {lockedSlotStartUTCList.length > 0 ? (
        <div className="mt-2 space-y-2">
          <p className="text-lg font-semibold text-amber-950">{finalSlotLabels[0]}</p>
          {finalSlotLabels.length > 1 && (
            <div className="space-y-1">
              {finalSlotLabels.slice(1).map((label) => (
                <p key={label} className="text-sm text-amber-900/90">
                  {label}
                </p>
              ))}
            </div>
          )}
          <p className="text-xs text-amber-900/80">
            {pick('Shown in your selected timezone.', 'Показано у вибраному часовому поясі.')} {participantTimezone}
          </p>
          <p className="text-xs text-amber-900/80">
            {pick('Share this final answer and add it to calendar.', 'Поділіться цією фінальною відповіддю й додайте її в календар.')}
          </p>
        </div>
      ) : (
        <div className="mt-2 space-y-1">
          <p className="font-semibold">{pick('Event finalized', 'Подію завершено')}</p>
          <p>{pick('No final slot was selected.', 'Фінальний слот не був обраний.')}</p>
        </div>
      )}
      {lockedSlotStartUTCList.length > 0 && !isOrganizerView && (
        <>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <a
              href={icsUrl(slug)}
              onClick={() => {
                trackEvent('ics_downloaded', {
                  event_slug: slug
                });
                trackEvent('calendar_add_clicked', {
                  poll_id: slug,
                  provider: 'ics',
                  surface: 'participant_locked_card',
                });
              }}
              className="touch-target inline-flex items-center rounded-lg border border-amber-300 bg-white px-3 text-xs font-semibold text-amber-900"
            >
              {pick('Download ICS', 'Завантажити ICS')}
            </a>
            {googleAddCalendarURL && (
              <a
                href={googleAddCalendarURL}
                target="_blank"
                rel="noreferrer"
                onClick={() =>
                  trackEvent('calendar_add_clicked', {
                    poll_id: slug,
                    provider: 'google',
                    surface: 'participant_locked_card',
                  })
                }
                className="touch-target inline-flex items-center rounded-lg border border-amber-300 bg-white px-3 text-xs font-semibold text-amber-900"
              >
                {pick('Add to Google', 'Додати в Google')}
              </a>
            )}
            {outlookAddCalendarURL && (
              <a
                href={outlookAddCalendarURL}
                target="_blank"
                rel="noreferrer"
                onClick={() =>
                  trackEvent('calendar_add_clicked', {
                    poll_id: slug,
                    provider: 'outlook',
                    surface: 'participant_locked_card',
                  })
                }
                className="touch-target inline-flex items-center rounded-lg border border-amber-300 bg-white px-3 text-xs font-semibold text-amber-900"
              >
                {pick('Add to Outlook', 'Додати в Outlook')}
              </a>
            )}
          </div>
          <p className="mt-2 text-xs text-amber-900/80">
            {pick(
              'Download ICS or add this finalized time directly to Google Calendar / Outlook.',
              'Завантажте ICS або додайте цей фінальний час прямо в Google Calendar / Outlook.'
            )}
          </p>
        </>
      )}
    </div>
  ) : null;

  const gridPanelHeading = view.event.is_locked
    ? pick('Original voting grid', 'Початкова сітка голосування')
    : pick('Availability grid', 'Сітка доступності');
  const gridPanelBody = view.event.is_locked
    ? pick(
        'Review the original slot-by-slot responses only if you need the full voting history.',
        'Переглядайте початкові голоси по слотах лише якщо вам потрібна повна історія голосування.'
      )
    : '';

  const renderAvailabilityGrid = (showContextMeta: boolean) => (
    <AvailabilityGrid
      event={view.event}
      eventSlots={view.event_slots}
      participantTimezone={participantTimezone}
      eventLengthLabel={eventLengthText}
      showContextMeta={showContextMeta}
      selectedSlots={selectedSlots}
      ifNeededSlots={ifNeededSlots}
      cannotMakeSlots={cannotMakeSlots}
      heatmap={heatmap}
      participantCount={participantCount}
      isEventLocked={view.event.is_locked}
      isReadOnly={!votingOpen}
      stickyVoteBrush={!isOrganizerView && isCompactLayout}
      onSetSlot={(slotStartUTC, nextState) => {
        void onSetSlot(slotStartUTC, nextState);
      }}
      lockedSlotStartUTCList={lockedSlotStartUTCList}
    />
  );

  const gridSurface = view.event.is_locked ? (
    <details
      data-testid="locked-grid-panel"
      className="rounded-2xl border border-emerald-100 bg-white p-3 shadow-panel"
      open={lockedGridExpanded}
      onToggle={(event) => setLockedGridExpanded((event.currentTarget as HTMLDetailsElement).open)}
    >
      <summary className="cursor-pointer text-sm font-semibold text-ink">{gridPanelHeading}</summary>
      <p className="mt-2 text-xs text-slate-600">{gridPanelBody}</p>
      {lockedGridExpanded ? <div className="mt-3">{renderAvailabilityGrid(false)}</div> : null}
    </details>
  ) : (
    renderAvailabilityGrid(!isOrganizerDesktopLayout)
  );

  const isLockedParticipantMobile = Boolean(view?.event.is_locked) && !isOrganizerView && !isParticipantDesktopLayout;

  const lockedParticipantMobileContextCard = isLockedParticipantMobile ? (
    <section className="rounded-2xl border border-emerald-100 bg-white p-3 shadow-panel">
      <div className="space-y-3">
        <div className="rounded-xl border border-emerald-100 bg-canvas/40 p-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">
            {pick('Your timezone', 'Ваш часовий пояс')}
          </p>
          <p className="mt-1 text-xs text-slate-700">
            {pick('Vote in your local time by default.', 'За замовчуванням голосуйте у своєму місцевому часі.')}
          </p>
          <p className="mt-1 text-sm font-medium text-slate-800">{participantTimezone}</p>
          <button
            id="participant-timezone-toggle"
            type="button"
            onClick={() => setShowParticipantTimezoneOptions((current) => !current)}
            className="mt-3 inline-flex h-9 items-center rounded-lg border border-emerald-200 bg-white px-3 text-xs font-semibold text-ink"
          >
            {showParticipantTimezoneOptions ? pick('Hide timezone options', 'Приховати параметри часового поясу') : pick('Change timezone', 'Змінити часовий пояс')}
          </button>
          {showParticipantTimezoneOptions && (
            <label htmlFor="participant-timezone-locked-mobile" className="mt-3 grid gap-1 text-xs">
              <span className="px-1 font-semibold uppercase tracking-wide text-slate-600">{pick('Your timezone', 'Ваш часовий пояс')}</span>
              <TimezoneSelect
                id="participant-timezone-locked-mobile"
                value={participantTimezone}
                onChange={(nextTimezone) => onParticipantTimezoneChange(nextTimezone, 'manual_join_section')}
              />
            </label>
          )}
        </div>
        {credentials && (
          <div className="rounded-xl border border-emerald-100 bg-canvas/40 p-3">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-xs font-medium text-slate-600">{pick('Your name', "Ваше ім'я")}:</span>
              {!editingName ? (
                <>
                  <span className="text-sm text-slate-800">{currentParticipantName}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setNameDraft(currentParticipant?.name || '');
                      setNameSaveError(null);
                      setEditingName(true);
                    }}
                    className="text-xs font-semibold text-accent underline"
                  >
                    {pick('Edit', 'Змінити')}
                  </button>
                </>
              ) : (
                <>
                  <input
                    value={nameDraft}
                    onChange={(e) => {
                      setNameDraft(e.target.value);
                      if (nameSaveError) {
                        setNameSaveError(null);
                      }
                    }}
                    className="h-9 w-full rounded-lg border border-emerald-200 px-3 text-sm outline-none focus:border-accent"
                    placeholder={pick('Your name', "Ваше ім'я")}
                  />
                  <button
                    type="button"
                    onClick={() => void onSaveName()}
                    disabled={savingName}
                    className="text-xs font-semibold text-accent underline disabled:opacity-50"
                  >
                    {savingName ? pick('Saving...', 'Збереження...') : pick('Save', 'Зберегти')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingName(false);
                      setNameSaveError(null);
                      setNameDraft(currentParticipant?.name || '');
                    }}
                    className="text-xs text-slate-600 underline"
                  >
                    {pick('Cancel', 'Скасувати')}
                  </button>
                </>
              )}
            </div>
            {nameSaveError && <p className="mt-2 text-xs text-rose-700">{nameSaveError}</p>}
          </div>
        )}
      </div>
    </section>
  ) : null;

  const isLockedParticipantDesktop = Boolean(view?.event.is_locked) && !isOrganizerView && isParticipantDesktopLayout;

  const lockedParticipantDesktopContextCard = isLockedParticipantDesktop ? (
    <section className="rounded-2xl border border-emerald-100 bg-white p-3 shadow-panel">
      <div className="space-y-3">
        <div className="rounded-xl border border-emerald-100 bg-canvas/50 p-3">
          <label className="grid gap-1 text-xs">
            <span className="px-1 font-semibold uppercase tracking-wide text-slate-600">{pick('Language', 'Мова')}</span>
            <LanguageSwitcher />
          </label>
          <div className="mt-3 grid gap-1 text-xs text-slate-700">
            <p className="font-medium text-slate-800">{pick('Final answer shown in your selected timezone.', 'Фінальну відповідь показано у вибраному часовому поясі.')}</p>
            <p>{pick('Your timezone', 'Ваш часовий пояс')}: {participantTimezone}</p>
            <p>{pick('Event length', 'Тривалість події')}: {eventLengthText}</p>
          </div>
          <button
            id="participant-timezone-toggle"
            type="button"
            onClick={() => setShowParticipantTimezoneOptions((current) => !current)}
            className="mt-3 inline-flex h-9 items-center rounded-lg border border-emerald-200 bg-white px-3 text-xs font-semibold text-ink"
          >
            {showParticipantTimezoneOptions ? pick('Hide timezone options', 'Приховати параметри часового поясу') : pick('Change timezone', 'Змінити часовий пояс')}
          </button>
          {showParticipantTimezoneOptions && (
            <label htmlFor="participant-timezone-locked-desktop" className="mt-3 grid gap-1 text-xs">
              <span className="px-1 font-semibold uppercase tracking-wide text-slate-600">{pick('Your timezone', 'Ваш часовий пояс')}</span>
              <TimezoneSelect
                id="participant-timezone-locked-desktop"
                value={participantTimezone}
                onChange={(nextTimezone) => onParticipantTimezoneChange(nextTimezone, 'manual_join_section')}
              />
            </label>
          )}
        </div>
        <div className="rounded-xl border border-emerald-100 bg-canvas/40 p-3">
          {shouldHideJoinNameField ? (
            <>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                {pick('Anonymous voting', 'Анонімне голосування')}
              </p>
              <p className="mt-1 text-xs text-slate-700">
                {pick(
                  'This finalized event did not require names.',
                  'Для цієї завершеної події ім’я не вимагалося.'
                )}
              </p>
            </>
          ) : (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-xs font-medium text-slate-600">{pick('Your name', "Ваше ім'я")}:</span>
              {!editingName ? (
                <>
                  <span className="text-sm text-slate-800">{currentParticipantName}</span>
                  {credentials && (
                    <button
                      type="button"
                      onClick={() => {
                        setNameDraft(currentParticipant?.name || '');
                        setNameSaveError(null);
                        setEditingName(true);
                      }}
                      className="text-xs font-semibold text-accent underline"
                    >
                      {pick('Edit', 'Змінити')}
                    </button>
                  )}
                </>
              ) : (
                <>
                  <input
                    value={nameDraft}
                    onChange={(e) => {
                      setNameDraft(e.target.value);
                      if (nameSaveError) {
                        setNameSaveError(null);
                      }
                    }}
                    className="h-9 w-full rounded-lg border border-emerald-200 px-3 text-sm outline-none focus:border-accent"
                    placeholder={pick('Your name', "Ваше ім'я")}
                  />
                  <button
                    type="button"
                    onClick={() => void onSaveName()}
                    disabled={savingName}
                    className="text-xs font-semibold text-accent underline disabled:opacity-50"
                  >
                    {savingName ? pick('Saving...', 'Збереження...') : pick('Save', 'Зберегти')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingName(false);
                      setNameSaveError(null);
                      setNameDraft(currentParticipant?.name || '');
                    }}
                    className="text-xs text-slate-600 underline"
                  >
                    {pick('Cancel', 'Скасувати')}
                  </button>
                </>
              )}
            </div>
          )}
          {nameSaveError && <p className="mt-2 text-xs text-rose-700">{nameSaveError}</p>}
        </div>
      </div>
    </section>
  ) : null;

  const lockedOrganizerCompactSummary = isOrganizerView && Boolean(view?.event.is_locked) ? (
    <div
      data-testid="locked-organizer-summary-row"
      className="flex flex-wrap items-center gap-2 rounded-xl border border-emerald-100 bg-white p-2 text-[11px] text-slate-700 shadow-panel"
    >
      <span className="rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 font-semibold text-amber-900">
        {pick('Time selected', 'Час обрано')}
      </span>
      <span className="rounded-full border border-emerald-100 bg-canvas/60 px-2 py-0.5">
        {pick('Responses', 'Відповідей')}: <span className="font-semibold">{participantCount}</span>
      </span>
      <span className="rounded-full border border-emerald-100 bg-canvas/60 px-2 py-0.5">
        {pick('Event timezone', 'Часовий пояс події')}: <span className="font-semibold">{view.event.event_timezone}</span>
      </span>
      <span className="rounded-full border border-emerald-100 bg-canvas/60 px-2 py-0.5">
        {pick('Event length', 'Тривалість події')}: <span className="font-semibold">{eventLengthText}</span>
      </span>
    </div>
  ) : null;

  const organizerStatusPanel = isOrganizerView ? (
    <section
      className={`border border-emerald-100 bg-white shadow-panel ${
        view.event.is_locked ? 'rounded-2xl p-3' : 'rounded-3xl p-4'
      }`}
    >
      {!view.event.is_locked && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-sm font-semibold text-amber-900">{pick('Poll status', 'Статус опитування')}</p>
              <p className="mt-1 text-xs text-amber-800">
                {pick(
                  'Voting is open. Close voting when responses are ready.',
                  'Голосування відкрите. Закрийте голосування, коли відповіді зібрані.'
                )}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowFinalizeMode((current) => !current)}
              className="touch-target rounded-xl border border-amber-300 bg-white px-3 text-xs font-semibold text-amber-900"
            >
              {showFinalizeMode ? pick('Cancel close', 'Скасувати закриття') : pick('Close voting', 'Закрити голосування')}
            </button>
          </div>
          {showFinalizeMode && (
            <>
              <p className="mt-3 text-xs text-amber-800">
                {pick(
                  'Optionally pick final time slot(s) before closing. Leave all unchecked to close without selecting a specific final time.',
                  'За бажанням оберіть фінальний слот(и) перед закриттям. Залиште все без позначок, щоб закрити без вибору конкретного фінального часу.'
                )}
              </p>
              <div className="mt-2 grid gap-2 sm:grid-cols-[1fr_auto]">
                <div className="max-h-52 overflow-auto rounded-xl border border-emerald-200 bg-white p-2">
                  {slotChoices.map((slot) => (
                    <label key={slot.slot_start_utc} className="flex items-start gap-2 py-1 text-xs text-slate-700">
                      <input
                        type="checkbox"
                        checked={lockSlots.includes(slot.slot_start_utc)}
                        onChange={(e) =>
                          setLockSlots((prev) =>
                            e.target.checked ? [...prev, slot.slot_start_utc] : prev.filter((start) => start !== slot.slot_start_utc)
                          )
                        }
                      />
                      <span>{formatSlotChoice(slot, countMap.get(slot.slot_start_utc), participantTimezone, locale, pick)}</span>
                    </label>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => void onLock()}
                  disabled={locking}
                  className="touch-target rounded-xl bg-amber-500 px-4 text-sm font-semibold text-white disabled:opacity-50"
                >
                  {locking ? pick('Locking...', 'Фіксуємо...') : pick('Finalize event', 'Завершити подію')}
                </button>
              </div>
              {lockSlots.length > 0 ? (
                <p className="mt-2 text-xs text-slate-600">
                  {pick('Selected final slots', 'Обрані фінальні слоти')}: {lockSlots.length}
                </p>
              ) : (
                <p className="mt-2 text-xs font-medium text-amber-800">
                  {pick(
                    'No slot selected. Finalizing now will close voting without a locked time.',
                    'Слот не обрано. Якщо завершити зараз, голосування закриється без зафіксованого часу.'
                  )}
                </p>
              )}
            </>
          )}
        </div>
      )}
      {finalAnswerSummaryCard}
      <section
        data-testid="organizer-share-panel"
        className={`${view.event.is_locked ? 'mt-2' : 'mt-3'} rounded-2xl border border-emerald-100 bg-canvas/40 p-3`}
      >
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-600">
          {view.event.is_locked ? pick('Final answer distribution', 'Поширення фінальної відповіді') : pick('Share event', 'Поділитися подією')}
        </p>
        <p className="mb-2 text-xs text-slate-500">
          {view.event.is_locked
            ? pick('Voting is closed. Share the final answer so everyone can add it to calendar.', 'Голосування завершено. Поділіться фінальною відповіддю, щоб усі могли додати її в календар.')
            : participantCount > 0
              ? pick(`${participantCount} responses so far`, `${participantCount} відповідей наразі`)
              : pick('0 responses so far', '0 відповідей наразі')}
        </p>
        <button
          type="button"
          onClick={() => void onOrganizerPrimaryShareAction()}
          className="touch-target w-full rounded-lg bg-accent px-3 text-sm font-semibold text-white"
        >
          {organizerSharePrimaryLabel}
        </button>
        <p className="mt-2 text-xs text-slate-600">
          {view.event.is_locked
            ? pick('Send the chosen time, calendar links, or final answer image from one place.', 'Надішліть обраний час, календарні посилання або зображення фінальної відповіді з одного місця.')
            : pick('Copy link, share, email invite, or QR from one place.', 'Копіюйте посилання, діліться, надсилайте email або QR з одного місця.')}
        </p>
        {!showShareSheet && (
          <div className={`mt-2 grid gap-2 ${isOrganizerDesktopLayout ? 'grid-cols-2' : 'sm:grid-cols-4'}`}>
            {organizerSharePrimaryVariant !== 'copy_link' && (
              <button
                type="button"
                onClick={() => void onCopyLink()}
                className="touch-target rounded-lg border border-emerald-200 bg-white px-2 text-xs font-semibold text-ink"
              >
                {shareStatus === 'copied' ? pick('Copied', 'Скопійовано') : pick('Copy link', 'Копіювати посилання')}
              </button>
            )}
            {organizerSharePrimaryVariant !== 'share' && (
              <button
                type="button"
                onClick={() => void onNativeShare()}
                className="touch-target rounded-lg border border-emerald-200 bg-white px-2 text-xs font-semibold text-ink"
              >
                {pick('Share', 'Поділитися')}
              </button>
            )}
            <a
              href={organizerEmailHref}
              onClick={trackShareByEmail}
              className="touch-target flex items-center justify-center rounded-lg border border-emerald-200 bg-white px-2 text-xs font-semibold text-ink"
            >
              {pick('Email', 'Email')}
            </a>
            <button
              type="button"
              onClick={() => void onOpenQR()}
              className="touch-target rounded-lg border border-emerald-200 bg-white px-2 text-xs font-semibold text-ink"
            >
              {pick('QR code', 'QR-код')}
            </button>
            {view.event.is_locked && lockedSlotStartUTCList.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => void onExportResultsImage()}
                  disabled={exportingResultsImage}
                  className="touch-target rounded-lg border border-emerald-200 bg-white px-2 text-xs font-semibold text-ink disabled:opacity-50"
                >
                  {exportingResultsImage ? pick('Exporting...', 'Експорт...') : pick('Share final answer PNG', 'Поділитися фінальною відповіддю у PNG')}
                </button>
                <a
                  href={icsUrl(slug)}
                  onClick={() => {
                    trackEvent('ics_downloaded', {
                      event_slug: slug
                    });
                    trackEvent('calendar_add_clicked', {
                      poll_id: slug,
                      provider: 'ics',
                      surface: 'organizer_share_block',
                    });
                  }}
                  className="touch-target flex items-center justify-center rounded-lg border border-emerald-200 bg-white px-2 text-xs font-semibold text-ink"
                >
                  {pick('Download ICS', 'Завантажити ICS')}
                </a>
                {googleAddCalendarURL && (
                  <a
                    href={googleAddCalendarURL}
                    target="_blank"
                    rel="noreferrer"
                    onClick={() =>
                      trackEvent('calendar_add_clicked', {
                        poll_id: slug,
                        provider: 'google',
                        surface: 'organizer_share_block',
                      })
                    }
                    className="touch-target flex items-center justify-center rounded-lg border border-emerald-200 bg-white px-2 text-xs font-semibold text-ink"
                  >
                    {pick('Add to Google', 'Додати в Google')}
                  </a>
                )}
                {outlookAddCalendarURL && (
                  <a
                    href={outlookAddCalendarURL}
                    target="_blank"
                    rel="noreferrer"
                    onClick={() =>
                      trackEvent('calendar_add_clicked', {
                        poll_id: slug,
                        provider: 'outlook',
                        surface: 'organizer_share_block',
                      })
                    }
                    className="touch-target flex items-center justify-center rounded-lg border border-emerald-200 bg-white px-2 text-xs font-semibold text-ink"
                  >
                    {pick('Add to Outlook', 'Додати в Outlook')}
                  </a>
                )}
              </>
            )}
          </div>
        )}
        {!view.event.is_locked && duplicatePollEnabled && (
          <div className="mt-2">
            <button
              type="button"
              onClick={() => void onDuplicate('organizer')}
              disabled={duplicatingFrom !== 'idle'}
              className="touch-target inline-flex items-center rounded-lg border border-emerald-300 px-3 text-xs font-semibold text-emerald-800 disabled:opacity-50"
            >
              {duplicatingFrom === 'organizer' ? pick('Duplicating...', 'Дублюємо...') : pick('Duplicate this poll', 'Дублювати це опитування')}
            </button>
          </div>
        )}
        {shareStatus === 'error' && (
          <p className="mt-2 text-xs text-rose-700">{pick('Copy failed in this browser.', 'Копіювання не вдалося у цьому браузері.')}</p>
        )}
        {view.event.is_locked && resultsExportStatus === 'done' && (
          <p className="mt-2 text-xs text-emerald-700">
            {pick('Final answer PNG downloaded.', 'PNG фінальної відповіді завантажено.')}
          </p>
        )}
        {view.event.is_locked && resultsExportStatus === 'error' && (
          <p className="mt-2 text-xs text-rose-700">{pick('Failed to export PNG.', 'Не вдалося експортувати PNG.')}</p>
        )}
      </section>
    </section>
  ) : null;

  const organizerToolsPanel = isOrganizerView && organizerToolsEnabled ? (
    <details
      className="rounded-2xl border border-emerald-100 bg-white p-3 shadow-panel"
      open={showAdvancedOrganizerTools}
      onToggle={(event) => setShowAdvancedOrganizerTools(event.currentTarget.open)}
    >
      <summary className="cursor-pointer text-sm font-semibold text-ink">
        {pick('Organizer panel', 'Панель організатора')}
      </summary>
      <p className="mt-2 text-xs text-slate-500">
        {pick(
          'Optional reminders and integrations.',
          'Додаткові нагадування та інтеграції.'
        )}
      </p>
      <div className="mt-3">
          <section
            data-testid="organizer-advanced-panel"
            className="rounded-2xl border border-emerald-100 bg-canvas/40 p-3"
          >
            <p className="text-sm font-semibold text-ink">
              {pick('Tools & integrations', 'Інструменти та інтеграції')}
            </p>
            <p className="mt-2 text-xs text-slate-500">
              {pick(
                'Reminders and integrations are grouped here to keep voting surfaces cleaner on mobile.',
                'Нагадування та інтеграції згруповані тут, щоб спростити поверхню голосування на мобільних.'
              )}
            </p>
            <div className="mt-3 space-y-3">
              <section className="rounded-2xl border border-emerald-100 bg-canvas/40 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">{pick('Reminders', 'Нагадування')}</p>
                <span
                  className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                    reminderStatus?.status === 'overdue'
                      ? 'border-rose-300 bg-rose-50 text-rose-700'
                      : reminderStatus?.status === 'due_soon'
                        ? 'border-amber-300 bg-amber-50 text-amber-800'
                        : reminderStatus?.configured
                          ? 'border-emerald-300 bg-emerald-50 text-emerald-700'
                          : 'border-slate-300 bg-slate-50 text-slate-600'
                  }`}
                >
                  {reminderStatus?.status === 'overdue'
                    ? pick('Overdue', 'Прострочено')
                    : reminderStatus?.status === 'due_soon'
                      ? pick('Due soon', 'Скоро дедлайн')
                      : reminderStatus?.configured
                        ? pick('Scheduled', 'Заплановано')
                        : pick('Not set', 'Не налаштовано')}
                </span>
              </div>
              <p className="mt-1 text-sm text-slate-700">
                {pick(
                  'In-app nudges only: remind participants who have not voted yet.',
                  'Лише нагадування в застосунку: нагадайте учасникам, які ще не проголосували.'
                )}
              </p>
              <div className={`mt-2 grid gap-2 ${isOrganizerDesktopLayout ? '' : 'sm:grid-cols-[1fr_auto_auto]'}`}>
                <label className="grid gap-1 text-xs text-slate-600">
                  <span>{pick('Deadline', 'Дедлайн')}</span>
                  <input
                    type="datetime-local"
                    value={reminderDeadlineInput}
                    onChange={(event) => setReminderDeadlineInput(event.target.value)}
                    className="h-10 rounded-lg border border-emerald-200 px-3 text-sm"
                  />
                </label>
                <button
                  type="button"
                  onClick={() => void onSaveReminderConfig()}
                  disabled={savingReminderConfig}
                  className="touch-target rounded-lg border border-emerald-300 px-3 text-xs font-semibold text-emerald-800 disabled:opacity-50"
                >
                  {savingReminderConfig ? pick('Saving...', 'Збереження...') : pick('Save deadline', 'Зберегти дедлайн')}
                </button>
                <button
                  type="button"
                  onClick={() => void onSendReminder()}
                  disabled={!reminderStatus?.configured || sendingReminderNudge || (reminderStatus?.non_respondent_count || 0) === 0}
                  className="touch-target rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white disabled:opacity-50"
                >
                  {sendingReminderNudge ? pick('Sending...', 'Надсилання...') : pick('Send nudge', 'Надіслати нагадування')}
                </button>
              </div>
              <p className="mt-2 text-xs text-slate-600">
                {pick('Non-respondents', 'Не відповіли')}: {reminderStatus?.non_respondent_count ?? 0}
              </p>
              {reminderStatus?.last_sent_at && (
                <p className="mt-1 text-xs text-emerald-700">
                  {pick('Reminder sent', 'Нагадування надіслано')}: {new Date(reminderStatus.last_sent_at).toLocaleString(getIntlLocale(locale))}
                </p>
              )}
              </section>

              {calendarWritebackFeatureEnabled && (
                <section className="rounded-2xl border border-emerald-100 bg-canvas/40 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                    {pick('Calendar sync (beta)', 'Синхронізація календаря (бета)')}
                  </p>
                  {loadingCalendarConnections ? (
                    <span className="text-[11px] text-slate-600">{pick('Refreshing...', 'Оновлення...')}</span>
                  ) : (
                    <span className="text-[11px] text-slate-500">
                      {pick('Connected providers', 'Підключені провайдери')}: {calendarConnections.length}
                    </span>
                  )}
                </div>
                <p className="mt-1 text-sm text-slate-700">
                  {pick(
                    'Connect Google or Outlook, choose conflict calendars, and set one write-back calendar for finalized slots.',
                    'Підключіть Google або Outlook, оберіть календарі для конфліктів і встановіть один календар для запису фінального слота.'
                  )}
                </p>
                <div className="mt-2 grid gap-2">
                  {(['google', 'outlook'] as CalendarOverlayProvider[]).map((provider) => {
                    const providerStatus = calendarProviders[provider];
                    const connection = calendarConnectionByProvider[provider];
                    const calendars = calendarCalendars[provider] || [];
                    const providerLabel = providerStatus?.display_name || (provider === 'google' ? 'Google Calendar' : 'Outlook Calendar');
                    const providerReady = Boolean(providerStatus?.enabled);
                    const connectionStatus = (connection?.status || '').toLowerCase();
                    const connectionNeedsReconnect = Boolean(connection && connectionStatus !== 'active');
                    const providerStatusLabel = !providerReady
                      ? pick('Setup required', 'Потрібне налаштування')
                      : connectionNeedsReconnect
                        ? 'Reconnect required'
                        : connection
                          ? pick('Connected', 'Підключено')
                          : pick('Ready', 'Готово');
                    const providerStatusClass = !providerReady
                      ? 'border-amber-300 bg-amber-50 text-amber-800'
                      : connectionNeedsReconnect
                        ? 'border-rose-300 bg-rose-50 text-rose-700'
                        : connection
                          ? 'border-emerald-300 bg-emerald-50 text-emerald-700'
                          : 'border-slate-300 bg-slate-50 text-slate-700';
                    return (
                      <div key={provider} className="rounded-xl border border-emerald-100 bg-white p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-sm font-semibold text-ink">{providerLabel}</p>
                          <span className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold ${providerStatusClass}`}>
                            {providerStatusLabel}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-slate-600">
                          {connectionNeedsReconnect
                            ? 'Connection is stale or revoked. Reconnect before saving calendars or write-back.'
                            : providerStatus?.setup_hint ||
                              pick('OAuth configured. Connect to import busy/free blocks.', 'OAuth налаштовано. Підключіться для імпорту busy/free блоків.')}
                        </p>
                        {!providerReady && providerStatus?.missing_required_env && providerStatus.missing_required_env.length > 0 && (
                          <p className="mt-1 text-[11px] text-slate-500">{providerStatus.missing_required_env.join(', ')}</p>
                        )}
                        <div className="mt-2 flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => void onConnectCalendar(provider)}
                            disabled={connectingCalendarProvider !== null || !providerReady}
                            className="touch-target rounded-lg border border-emerald-300 px-3 text-xs font-semibold text-emerald-800 disabled:opacity-50"
                          >
                            {connectingCalendarProvider === provider
                              ? pick('Connecting...', 'Підключення...')
                              : connection
                                ? pick('Reconnect', 'Перепідключити')
                                : pick('Connect', 'Підключити')}
                          </button>
                          {connection && (
                            <button
                              type="button"
                              onClick={() => void onDisconnectCalendar(provider)}
                              disabled={disconnectingCalendarProvider === provider}
                              className="touch-target rounded-lg border border-rose-300 px-3 text-xs font-semibold text-rose-700 disabled:opacity-50"
                            >
                              {disconnectingCalendarProvider === provider ? pick('Disconnecting...', 'Відключення...') : pick('Disconnect', 'Відключити')}
                            </button>
                          )}
                        </div>

                        {connection && (
                          <div className="mt-3 space-y-2 rounded-lg border border-emerald-100 bg-canvas/40 p-2.5">
                            <p className="text-xs text-slate-700">
                              {pick('Connected account', 'Підключений акаунт')}: <span className="font-semibold">{connection.account_email || 'n/a'}</span>
                            </p>
                            <p className="text-[11px] text-slate-500">Status: {connection.status}</p>
                            <p className="text-[11px] text-slate-500">
                              {pick('Calendars discovered', 'Знайдено календарів')}: {connection.calendar_count} ·{' '}
                              {pick('Conflict calendars selected', 'Вибрано для конфліктів')}: {connection.selected_conflict_calendar_count}
                            </p>
                            {connectionNeedsReconnect && (
                              <p className="text-xs text-rose-700">
                                Reconnect this provider to refresh access before editing conflict/write-back calendars.
                              </p>
                            )}
                            {calendars.length > 0 ? (
                              <>
                                <fieldset className="rounded-lg border border-emerald-100 bg-white p-2">
                                  <legend className="px-1 text-[11px] font-semibold uppercase tracking-wide text-slate-600">
                                    {pick('Conflict calendars', 'Календарі для конфліктів')}
                                  </legend>
                                  <div className="mt-1 grid gap-1.5">
                                    {calendars.map((calendar) => (
                                      <label key={`${provider}-${calendar.id}`} className="flex items-center gap-2 text-xs text-slate-700">
                                        <input
                                          type="checkbox"
                                          checked={calendar.selected_for_conflicts}
                                          disabled={connectionNeedsReconnect}
                                          onChange={(event) => onToggleCalendarConflict(provider, calendar.id, event.target.checked)}
                                        />
                                        <span>
                                          {calendar.name}
                                          {calendar.is_primary ? ` (${pick('Primary', 'Основний')})` : ''}
                                        </span>
                                      </label>
                                    ))}
                                  </div>
                                </fieldset>

                                <label className="grid gap-1 text-xs text-slate-600">
                                  <span>{pick('Write-back calendar', 'Календар для запису')}</span>
                                  <select
                                    value={calendars.find((calendar) => calendar.selected_for_writeback)?.id || ''}
                                    disabled={connectionNeedsReconnect}
                                    onChange={(event) => onSelectCalendarWriteback(provider, event.target.value)}
                                    className="h-9 rounded-lg border border-emerald-200 bg-white px-2 text-sm"
                                  >
                                    <option value="">{pick('No write-back calendar', 'Без календаря запису')}</option>
                                    {calendars.map((calendar) => (
                                      <option key={`${provider}-writeback-${calendar.id}`} value={calendar.id}>
                                        {calendar.name}
                                      </option>
                                    ))}
                                  </select>
                                </label>

                                <button
                                  type="button"
                                  onClick={() => void onSaveCalendarConfig(provider)}
                                  disabled={savingCalendarConfigProvider === provider || connectionNeedsReconnect}
                                  className="touch-target rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white disabled:opacity-50"
                                >
                                  {savingCalendarConfigProvider === provider ? pick('Saving...', 'Збереження...') : pick('Save calendar settings', 'Зберегти налаштування')}
                                </button>
                              </>
                            ) : (
                              <p className="text-xs text-slate-500">
                                {pick('No calendars loaded yet. Reconnect to refresh provider calendars.', 'Календарі ще не завантажені. Перепідключіть провайдера, щоб оновити список.')}
                              </p>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
                <div className="mt-3 rounded-xl border border-emerald-100 bg-white p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">Calendar write-back</p>
                    <span className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold ${calendarWritebackStatusClass}`}>
                      {calendarWritebackStatusLabel}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-600">
                    Write the finalized slot to one connected calendar. Manual write is available after finalization.
                  </p>
                  {activeCalendarConnectionsCount === 0 && (
                    <p className="mt-2 text-xs text-rose-700">
                      No active calendar connections are available. Connect or reconnect Google/Outlook first.
                    </p>
                  )}
                  <div className="mt-2 grid gap-2 sm:grid-cols-2">
                    <label className="flex items-center gap-2 text-xs text-slate-700">
                      <input
                        type="checkbox"
                        checked={calendarWritebackEnabled}
                        onChange={(event) => setCalendarWritebackEnabled(event.target.checked)}
                      />
                      Enable write-back
                    </label>
                    <label className="flex items-center gap-2 text-xs text-slate-700">
                      <input
                        type="checkbox"
                        checked={calendarAutoWritebackOnFinalize}
                        onChange={(event) => setCalendarAutoWritebackOnFinalize(event.target.checked)}
                        disabled={!calendarWritebackEnabled}
                      />
                      Auto write after finalize
                    </label>
                    <label className="grid gap-1 text-xs text-slate-600">
                      <span>Preferred provider</span>
                      <select
                        value={calendarPreferredWritebackProvider}
                        onChange={(event) =>
                          setCalendarPreferredWritebackProvider(event.target.value as 'auto' | CalendarOverlayProvider)
                        }
                        className="h-9 rounded-lg border border-emerald-200 bg-white px-2 text-sm"
                      >
                        <option value="auto">Auto (preferred/available)</option>
                        <option value="google">Google Calendar</option>
                        <option value="outlook">Outlook Calendar</option>
                      </select>
                    </label>
                    <div className="flex items-end">
                      <button
                        type="button"
                        onClick={() => void onSaveCalendarWritebackSettings()}
                        disabled={savingCalendarWritebackSettings}
                        className="touch-target w-full rounded-lg border border-emerald-300 px-3 text-xs font-semibold text-emerald-800 disabled:opacity-50"
                      >
                        {savingCalendarWritebackSettings ? 'Saving...' : 'Save write-back settings'}
                      </button>
                    </div>
                  </div>
                  <div className="mt-2">
                    {view.event.is_locked ? (
                      <button
                        type="button"
                        onClick={() => void onTriggerCalendarWriteback()}
                        disabled={!calendarWritebackCanTriggerManual || triggeringCalendarWriteback}
                        className="touch-target rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white disabled:opacity-50"
                      >
                        {triggeringCalendarWriteback ? 'Writing...' : 'Write final decision'}
                      </button>
                    ) : (
                      <p className="text-xs text-slate-500">Finalize the event to unlock manual write-back.</p>
                    )}
                  </div>
                  {calendarWritebackLastAttempt ? (
                    <div className="mt-2 rounded-lg border border-emerald-100 bg-canvas/40 p-2">
                      <p className="text-xs font-medium text-slate-700">
                        Last write-back: {calendarWritebackLastAttempt.status} via {calendarWritebackLastAttempt.provider || 'auto'}
                      </p>
                      <p className="mt-1 text-[11px] text-slate-600">
                        Trigger: {calendarWritebackLastAttempt.trigger || 'manual'} · Updated:{' '}
                        {new Date(calendarWritebackLastAttempt.updated_at).toLocaleString(getIntlLocale(locale))}
                      </p>
                      {calendarWritebackLastAttempt.provider_event_id && (
                        <p className="mt-1 break-all text-[11px] text-slate-600">
                          Provider event ID: {calendarWritebackLastAttempt.provider_event_id}
                        </p>
                      )}
                      {calendarWritebackLastAttempt.error && (
                        <p className="mt-1 text-[11px] text-rose-700">{calendarWritebackLastAttempt.error}</p>
                      )}
                    </div>
                  ) : (
                    <p className="mt-2 text-xs text-slate-500">No write-back attempts yet.</p>
                  )}
                </div>
                </section>
              )}

              {webhookIntegrationsEnabled && (
                <section className="rounded-2xl border border-emerald-100 bg-canvas/40 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">Integrations</p>
                  <span
                    className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                      webhookStatus?.last_status === 'failed'
                        ? 'border-rose-300 bg-rose-50 text-rose-700'
                        : webhookStatus?.last_status === 'delivered'
                          ? 'border-emerald-300 bg-emerald-50 text-emerald-700'
                          : 'border-slate-300 bg-slate-50 text-slate-600'
                    }`}
                  >
                    {webhookStatus?.last_status === 'failed' ? 'Delivery failed' : webhookStatus?.last_status === 'delivered' ? 'Delivered' : 'Not tested'}
                  </span>
                </div>
                <p className="mt-1 text-sm text-slate-700">Send poll lifecycle events to your endpoint as JSON webhooks.</p>
                <div className={`mt-2 grid gap-2 ${isOrganizerDesktopLayout ? '' : 'sm:grid-cols-[1fr_auto_auto]'}`}>
                  <label className="grid gap-1 text-xs text-slate-600">
                    <span>Webhook URL</span>
                    <input
                      type="url"
                      placeholder="https://example.com/webhook"
                      value={webhookUrlInput}
                      onChange={(event) => setWebhookUrlInput(event.target.value)}
                      className="h-10 rounded-lg border border-emerald-200 px-3 text-sm"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => void onSaveWebhookConfig()}
                    disabled={savingWebhookConfig}
                    className="touch-target rounded-lg border border-emerald-300 px-3 text-xs font-semibold text-emerald-800 disabled:opacity-50"
                  >
                    {savingWebhookConfig ? 'Saving...' : 'Save webhook'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void onSendWebhookTest()}
                    disabled={sendingWebhookTest || !webhookStatus?.configured}
                    className="touch-target rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white disabled:opacity-50"
                  >
                    {sendingWebhookTest ? 'Sending...' : 'Send test'}
                  </button>
                </div>
                <p className="mt-2 text-xs text-slate-600">
                  Deliveries: {webhookStatus?.delivery_count ?? 0} · Last event: {webhookStatus?.last_event || 'n/a'} · HTTP status:{' '}
                  {webhookStatus?.last_http_status || 'n/a'}
                </p>
                {webhookStatus?.last_delivered_at && (
                  <p className="mt-1 text-xs text-emerald-700">Last delivered: {new Date(webhookStatus.last_delivered_at).toLocaleString(getIntlLocale(locale))}</p>
                )}
                {webhookStatus?.last_error && <p className="mt-1 text-xs text-rose-700">Last error: {webhookStatus.last_error}</p>}
                </section>
              )}
            </div>
          </section>
      </div>
    </details>
  ) : null;

  const slotVotersPanel = isOrganizerView ? (
    <details data-testid="slot-voters-panel" className="rounded-2xl border border-emerald-100 bg-white p-4 shadow-panel">
      <summary className="cursor-pointer text-xs font-semibold uppercase tracking-wide text-slate-600">
        {pick('Slot voters', 'Голоси по слотах')}
      </summary>
      <p className="mt-2 text-[11px] text-slate-500">
        {pick('Names update live as people vote.', 'Імена оновлюються наживо, коли люди голосують.')}
      </p>
      <DeferredMount
        testId="slot-voters-lazy-section"
        className="defer-render mt-3"
        rootMargin="340px 0px"
        minHeight={280}
        placeholder={
          <div className="flex min-h-[220px] items-center justify-center rounded-xl border border-emerald-100 bg-canvas/40 text-xs text-slate-600">
            {pick('Loading slot voter details...', 'Завантаження деталей голосів...')}
          </div>
        }
      >
        <div className="grid gap-3 sm:grid-cols-2">
          {slotChoices.map((slot) => {
            const voters = slotVotes[slot.slot_start_utc] || [];
            return (
              <div key={slot.slot_start_utc} className="rounded-xl border border-emerald-100 bg-canvas/50 p-3">
                <p className="text-[11px] font-semibold text-slate-700">
                  {formatSlotRange(slot.slot_start_utc, view.event.slot_duration_minutes, participantTimezone, locale)} ({participantTimezone})
                </p>
                <p className="mt-1 text-[11px] text-slate-500">
                  {pick('Voters', 'Голосів')}: {voters.length}
                </p>
                {voters.length > 0 ? (
                  <div className="mt-2 flex flex-wrap gap-1">
                    {voters.map((voter) => (
                      <span
                        key={`${slot.slot_start_utc}-${voter.participant_id}`}
                        className="rounded-full border border-emerald-200 bg-white px-2 py-0.5 text-[11px] text-emerald-800"
                      >
                        {voter.anonymous || !voter.name?.trim() ? pick('Anonymous', 'Анонім') : voter.name}
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="mt-2 text-[11px] text-slate-400">{pick('No votes yet', 'Ще немає голосів')}</p>
                )}
              </div>
            );
          })}
        </div>
      </DeferredMount>
    </details>
  ) : null;

  const lockedOrganizerHistoryPanel = isOrganizerView && view.event.is_locked ? (
    <details data-testid="locked-organizer-history-panel" className="rounded-2xl border border-emerald-100 bg-white p-4 shadow-panel">
      <summary className="cursor-pointer text-xs font-semibold uppercase tracking-wide text-slate-600">
        {pick('History & management', 'Історія та керування')}
      </summary>
      <p className="mt-2 text-[11px] text-slate-500">
        {pick(
          'Review the original poll details only if you need to inspect the voting history or rename this event.',
          'Переглядайте початкові деталі опитування лише якщо потрібно перевірити історію голосування або перейменувати цю подію.'
        )}
      </p>
      <div className="mt-3 space-y-3">
        {organizerOverviewPanel}
        {slotVotersPanel}
        {organizerToolsPanel}
      </div>
    </details>
  ) : null;

  return (
    <main className="min-h-screen bg-canvas px-4 pb-24 pt-5 font-body text-ink sm:pb-8 sm:pt-6" style={{ overflowAnchor: 'none' }}>
      <div className="mx-auto max-w-[1920px] space-y-4">
        <header
          className={`rounded-2xl border border-emerald-100 bg-white shadow-panel ${isParticipantView ? 'p-3' : 'p-3 sm:p-4'}`}
        >
          <div className="flex flex-wrap items-start justify-between gap-2 sm:items-center">
            <div className="flex min-w-0 items-center gap-2">
              <span
                className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-semibold ${
                  votingOpen
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                    : 'border-amber-300 bg-amber-50 text-amber-900'
                }`}
              >
                {votingOpen ? pick('Voting open', 'Голосування відкрите') : pick('Time selected', 'Час обрано')}
              </span>
              <p className="truncate text-xs font-medium text-slate-600">
                {votingOpen
                  ? liveTransport === 'sse'
                    ? pick('Live updates instantly.', 'Оновлення наживо миттєво.')
                    : liveTransport === 'long_poll'
                      ? pick('Live updates as changes happen.', 'Оновлення наживо при змінах.')
                      : liveTransport === 'manual'
                        ? pick('Live updates paused to protect availability. Refresh for latest.', 'Оновлення призупинено для стабільності. Оновіть сторінку вручну.')
                        : pick('Live updates in retry mode.', 'Оновлення в режимі повторних спроб.')
                  : pick('Final slot locked.', 'Фінальний слот зафіксовано.')}
              </p>
            </div>
            {votingOpen && liveTransport === 'manual' && (
              <button
                type="button"
                onClick={() => {
                  refreshManually().catch(() => undefined);
                }}
                disabled={manualRefreshing}
                className="inline-flex h-8 items-center rounded-lg border border-amber-300 bg-amber-50 px-3 text-xs font-semibold text-amber-900 disabled:opacity-70"
              >
                {manualRefreshing ? pick('Refreshing...', 'Оновлюємо...') : pick('Refresh now', 'Оновити')}
              </button>
            )}
          </div>
          <div className="mt-1">
            <div className={isParticipantDesktopLayout || isOrganizerDesktopLayout ? 'flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between' : ''}>
              <div className="min-w-0 flex-1">
                <h1
                  className={`font-display leading-[1.08] tracking-[-0.02em] break-words text-ink ${isParticipantView ? 'text-[27px] sm:text-[32px]' : 'text-[32px] sm:text-[40px]'}`}
                >
                  {view.event.title}
                </h1>
                <div className="mt-1 flex flex-wrap gap-2 text-[11px] font-medium text-slate-700">
                  {isOrganizerView && !isOrganizerDesktopLayout && (
                    <span className="rounded-full border border-emerald-100 bg-canvas/60 px-2.5 py-1">
                      {pick('Event timezone', 'Часовий пояс події')}: {view.event.event_timezone}
                    </span>
                  )}
                  {showEventLengthInHeader && (
                    <span className="rounded-full border border-emerald-100 bg-canvas/60 px-2.5 py-1">
                      {pick('Event length', 'Тривалість події')}: {eventLengthText}
                    </span>
                  )}
                </div>
              </div>
              {(isParticipantDesktopLayout || isOrganizerDesktopLayout) && (
                <div className="flex flex-wrap items-center gap-2 sm:ml-3 sm:flex-none sm:self-start sm:justify-end">
                  {isOrganizerView && (
                    <div className="w-full sm:w-[220px]">
                      <LanguageSwitcher />
                    </div>
                  )}
                  <ThemeSwitcher />
                </div>
              )}
            </div>
          </div>
          {!isParticipantDesktopLayout && !isOrganizerDesktopLayout && (
            <div className="mt-2 grid gap-2 lg:grid-cols-[220px_minmax(0,1fr)] lg:items-start">
              {showHeaderLanguageControl && (
                <label className="grid gap-1 text-xs">
                  <span className="px-1 font-semibold uppercase tracking-wide text-slate-600">{pick('Language', 'Мова')}</span>
                  <div className="w-full max-w-full sm:w-[200px] lg:w-full">
                    <LanguageSwitcher />
                  </div>
                </label>
              )}
              <ThemeSwitcher />
            </div>
          )}
          {error && <p className="relative mt-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
        </header>

        {organizerStatusPanel}
        {organizerEventsPanel}

        {showParticipantModeToggle && !isParticipantMobileLayout && (
          <section className="rounded-2xl border border-emerald-100 bg-white p-3 shadow-panel">
            <div className="grid gap-2 text-sm">
              <span className="font-medium">{pick('Planning mode', 'Режим планування')}</span>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setParticipantSurfaceMode('simple');
                    setJoinNotifyOnFinalize(false);
                    setJoinNotificationEmail('');
                    setJoinNotificationError(null);
                  }}
                  className={`touch-target rounded-xl border px-3 text-sm font-semibold ${
                    participantSurfaceMode === 'simple'
                      ? 'border-accent bg-soft text-ink'
                      : 'border-emerald-200 bg-white text-slate-600'
                  }`}
                >
                  {pick('Simple', 'Простий')}
                </button>
                <button
                  type="button"
                  onClick={() => setParticipantSurfaceMode('advanced')}
                  className={`touch-target rounded-xl border px-3 text-sm font-semibold ${
                    participantSurfaceMode === 'advanced'
                      ? 'border-accent bg-soft text-ink'
                      : 'border-emerald-200 bg-white text-slate-600'
                  }`}
                >
                  {pick('Advanced', 'Розширений')}
                </button>
              </div>
            </div>
          </section>
        )}

        {isParticipantView && !hasOrganizerAccess && !participantQuickMode && !isLockedParticipantMobile && participantEvents.length > 0 && (
          <details className="rounded-2xl border border-emerald-100 bg-white p-3 shadow-panel" open>
            <summary className="cursor-pointer text-sm font-semibold text-ink">{pick('My votes', 'Мої голоси')} ({participantEvents.length})</summary>
            <p className="mt-2 text-xs text-slate-500">{pick('Saved on this browser', 'Збережено у цьому браузері')}</p>
            <div className="mt-3 grid gap-2">
              {participantEvents.map((eventItem) => (
                <div key={eventItem.slug} className="flex flex-col gap-2 rounded-xl border border-emerald-100 bg-canvas/50 px-3 py-2 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <p className="break-words text-sm font-semibold text-ink">{eventItem.title}</p>
                    <p className="text-xs text-slate-500">
                      {eventItem.eventType === 'recurring' ? pick('Recurring', 'Повторювана') : pick('One-time', 'Одноразова')} ·{' '}
                      {new Date(eventItem.updatedAt).toLocaleString(getIntlLocale(locale))}
                    </p>
                  </div>
                  <div className="flex w-full flex-wrap items-center gap-2 sm:ml-3 sm:w-auto sm:justify-end">
                    {eventItem.slug === slug ? (
                      <span className="inline-flex h-9 items-center rounded-lg border border-emerald-200 bg-emerald-50 px-3 text-xs font-semibold text-emerald-700">
                        {pick('Current', 'Поточна')}
                      </span>
                    ) : (
                      <Link
                        to={`/e/${eventItem.slug}`}
                        className="inline-flex h-9 items-center rounded-lg border border-accent px-3 text-xs font-semibold text-accent"
                      >
                        {pick('Open', 'Відкрити')}
                      </Link>
                    )}
                    <button
                      type="button"
                      onClick={() => onRemoveParticipantEvent(eventItem.slug, eventItem.title)}
                      className="inline-flex h-9 items-center rounded-lg border border-rose-300 px-3 text-xs font-semibold text-rose-700"
                    >
                      {pick('Delete', 'Видалити')}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </details>
        )}

        {!isOrganizerDesktopLayout && !view.event.is_locked && organizerOverviewPanel}
        {!isOrganizerDesktopLayout && !view.event.is_locked && organizerToolsPanel}

        {isLockedParticipantMobile && (
          <section className="space-y-3">
            {finalAnswerSummaryCard}
            {gridSurface}
            {lockedParticipantMobileContextCard}
          </section>
        )}

        {!isLockedParticipantMobile && isParticipantDesktopLayout ? (
          <section className="grid gap-4 lg:grid-cols-[320px_minmax(0,1fr)] lg:items-start">
            <aside ref={joinSectionRef}>
              {isLockedParticipantDesktop ? (
                lockedParticipantDesktopContextCard
              ) : (
                <div className="rounded-2xl border border-emerald-100 bg-white p-3 shadow-panel">
                  <div className="space-y-3">
                    <div className="rounded-xl border border-emerald-100 bg-canvas/50 p-3">
                      <label className="grid gap-1 text-xs">
                        <span className="px-1 font-semibold uppercase tracking-wide text-slate-600">{pick('Language', 'Мова')}</span>
                        <LanguageSwitcher />
                      </label>
                      <div className="mt-3 grid gap-1 text-xs text-slate-700">
                        <p className="font-medium text-slate-800">{pick('Vote in your local time by default.', 'За замовчуванням голосуйте у своєму місцевому часі.')}</p>
                        <p>{pick('Your timezone', 'Ваш часовий пояс')}: {participantTimezone}</p>
                        <p>{pick('Event length', 'Тривалість події')}: {eventLengthText}</p>
                      </div>
                      <button
                        id="participant-timezone-toggle"
                        type="button"
                        onClick={() => setShowParticipantTimezoneOptions((current) => !current)}
                        className="mt-3 inline-flex h-9 items-center rounded-lg border border-emerald-200 bg-white px-3 text-xs font-semibold text-ink"
                      >
                        {showParticipantTimezoneOptions ? pick('Hide timezone options', 'Приховати параметри часового поясу') : pick('Change timezone', 'Змінити часовий пояс')}
                      </button>
                      {showParticipantTimezoneOptions && (
                        <label htmlFor="participant-timezone-join" className="mt-3 grid gap-1 text-xs">
                          <span className="px-1 font-semibold uppercase tracking-wide text-slate-600">{pick('Your timezone', 'Ваш часовий пояс')}</span>
                          <TimezoneSelect
                            id="participant-timezone-join"
                            value={participantTimezone}
                            onChange={(nextTimezone) => onParticipantTimezoneChange(nextTimezone, 'manual_join_section')}
                          />
                        </label>
                      )}
                    </div>
                    <div className="rounded-xl border border-emerald-100 bg-canvas/40 p-3">
                      {shouldHideJoinNameField ? (
                        <>
                          <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                            {pick('Anonymous voting', 'Анонімне голосування')}
                          </p>
                          <p className="mt-1 text-xs text-slate-700">
                            {pick(
                              'This event does not require names. We remember one voter identity per browser profile.',
                              'Для цієї події ім’я не потрібне. Ми запам’ятовуємо один голос на профіль браузера.'
                            )}
                          </p>
                          {!credentials && !joinNotificationError && (
                            <p id="join-name-help" className="mt-2 text-xs text-slate-600">
                              {pick('Tap any slot to start voting.', 'Оберіть будь-який слот, щоб почати голосування.')}
                            </p>
                          )}
                        </>
                      ) : (
                        <>
                          <div className="flex flex-wrap items-center gap-2 text-sm">
                            <span className="text-xs font-medium text-slate-600">{pick('Your name', "Ваше ім'я")}:</span>
                            {!credentials ? (
                              <input
                                required
                                value={joinName}
                                onChange={(e) => {
                                  setJoinName(e.target.value);
                                  if (joinNameError && e.target.value.trim()) {
                                    setJoinNameError(false);
                                  }
                                  if (error === joinNameRequiredMessage && e.target.value.trim()) {
                                    setError(null);
                                  }
                                }}
                                ref={joinNameRef}
                                aria-required="true"
                                aria-invalid={joinNameError}
                                aria-describedby={joinNameFieldMessageId}
                                className={`h-9 w-full rounded-lg border px-3 text-sm outline-none focus:border-accent ${
                                  joinNameError ? 'border-rose-400 focus:border-rose-500' : 'border-emerald-200'
                                }`}
                                placeholder={pick('Your name', "Ваше ім'я")}
                              />
                            ) : !editingName ? (
                              <>
                                <span className="text-sm text-slate-800">{currentParticipantName}</span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setNameDraft(currentParticipant?.name || '');
                                    setNameSaveError(null);
                                    setEditingName(true);
                                  }}
                                  className="text-xs font-semibold text-accent underline"
                                >
                                  {pick('Edit', 'Змінити')}
                                </button>
                              </>
                            ) : (
                              <>
                                <input
                                  value={nameDraft}
                                  onChange={(e) => {
                                    setNameDraft(e.target.value);
                                    if (nameSaveError) {
                                      setNameSaveError(null);
                                    }
                                  }}
                                  className="h-9 w-full rounded-lg border border-emerald-200 px-3 text-sm outline-none focus:border-accent"
                                  placeholder={pick('Your name', "Ваше ім'я")}
                                />
                                <button
                                  type="button"
                                  onClick={() => void onSaveName()}
                                  disabled={savingName}
                                  className="text-xs font-semibold text-accent underline disabled:opacity-50"
                                >
                                  {savingName ? pick('Saving...', 'Збереження...') : pick('Save', 'Зберегти')}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingName(false);
                                    setNameSaveError(null);
                                    setNameDraft(currentParticipant?.name || '');
                                  }}
                                  className="text-xs text-slate-600 underline"
                                >
                                  {pick('Cancel', 'Скасувати')}
                                </button>
                              </>
                            )}
                          </div>
                          {(joinNameError || joinNotificationError || joinPasscodeError || nameSaveError) && (
                            <p id={joinNameError ? 'join-name-error' : undefined} className="mt-2 text-xs text-rose-700">
                              {joinNameError
                                ? pick('Name is required before selecting a time.', 'Імʼя потрібно вказати перед вибором часу.')
                                : joinNotificationError || joinPasscodeError || nameSaveError}
                            </p>
                          )}
                          {!credentials && !isOrganizerView && !joinNameError && !joinNotificationError && !joinPasscodeError && !nameSaveError && (
                            <p id="join-name-help" className="mt-2 text-xs text-slate-600">
                              {pick('Enter your name first, then tap times on the grid.', 'Спочатку введіть імʼя, потім оберіть часи в сітці.')}
                            </p>
                          )}
                        </>
                      )}
                      {shouldHideJoinNameField && joinNotificationError && (
                        <p className="mt-2 text-xs text-rose-700">{joinNotificationError}</p>
                      )}
                    </div>
                    {joinPasscodeCard}
                    {joinNotificationCard}
                    {credentials && restoredParticipantAccess && !isOrganizerView && (
                      <section data-testid="participant-memory-card" className="rounded-xl border border-emerald-100 bg-white p-3 shadow-panel">
                        <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">{pick("You're back", 'Ви знову тут')}</p>
                        <p className="mt-1 text-sm text-slate-700">
                          {pick('We restored your previous vote on this device.', 'Ми відновили ваш попередній голос на цьому пристрої.')}
                        </p>
                      </section>
                    )}
                    {credentials && !isOrganizerView && (
                      <section className="rounded-xl border border-emerald-100 bg-white p-3 shadow-panel">
                        <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                          {pick('Plan your own', 'Створіть власне опитування')}
                        </p>
                        <p className="mt-1 text-sm text-slate-700">
                          {pick(
                            'Need to coordinate another group? Launch your own poll in one tap.',
                            'Потрібно узгодити іншу групу? Запустіть власне опитування в один дотик.'
                          )}
                        </p>
                        <div className="mt-2">
                          {duplicatePollEnabled && !participantQuickMode && (
                            <button
                              type="button"
                              onClick={() => void onDuplicate('participant')}
                              disabled={duplicatingFrom !== 'idle'}
                              className="mr-2 inline-flex h-9 items-center rounded-lg border border-emerald-300 px-3 text-xs font-semibold text-emerald-800 disabled:opacity-50"
                            >
                              {duplicatingFrom === 'participant' ? pick('Duplicating...', 'Дублюємо...') : pick('Create your own like this', 'Створити власне схоже')}
                            </button>
                          )}
                          <Link
                            to="/"
                            onClick={() => {
                              trackEvent('participant_to_organizer_cta_clicked', {
                                poll_id: slug,
                                source: 'post_vote',
                                variant: participantLoopCtaVariant
                              });
                              trackEvent('new_poll_from_participant', {
                                poll_id: slug,
                                source: 'post_vote',
                              });
                            }}
                            className="inline-flex h-9 items-center rounded-lg bg-accent px-3 text-xs font-semibold text-white"
                          >
                            {participantLoopPrimaryLabel}
                          </Link>
                        </div>
                      </section>
                    )}
                  </div>
                </div>
              )}
            </aside>

            <div className="space-y-3">
              {credentials && !isLockedParticipantDesktop && (
                <p className="text-center text-xs font-medium text-emerald-700">
                  {saving || dirty ? pick('Saving changes...', 'Збереження змін...') : pick('Your vote saved', 'Ваш голос збережено')}
                </p>
              )}
              {isLockedParticipantDesktop ? finalAnswerSummaryCard : null}
              {view.event.is_locked ? (
                <details
                  data-testid="locked-grid-panel"
                  className="rounded-2xl border border-emerald-100 bg-white p-3 shadow-panel"
                  open={lockedGridExpanded}
                  onToggle={(event) => setLockedGridExpanded((event.currentTarget as HTMLDetailsElement).open)}
                >
                  <summary className="cursor-pointer text-sm font-semibold text-ink">{gridPanelHeading}</summary>
                  <p className="mt-2 text-xs text-slate-600">{gridPanelBody}</p>
                  {lockedGridExpanded ? <div className="mt-3">{renderAvailabilityGrid(false)}</div> : null}
                </details>
              ) : (
                renderAvailabilityGrid(false)
              )}
            </div>
          </section>
        ) : isOrganizerDesktopLayout && view.event.is_locked ? (
          <section className="space-y-3">
            {lockedOrganizerCompactSummary}
            {gridSurface}
          </section>
        ) : !isLockedParticipantMobile ? (
          <section
            className={`grid gap-4 ${
              isOrganizerDesktopLayout
                ? 'xl:grid-cols-[minmax(380px,460px)_minmax(0,1fr)] xl:items-start'
                : 'lg:grid-cols-[320px_minmax(0,1fr)] lg:items-start'
            }`}
          >
            <section
              ref={joinSectionRef}
              data-testid={!isOrganizerView ? 'participant-identity-panel' : undefined}
              className={`rounded-2xl border border-emerald-100 bg-white p-3 shadow-panel ${
                isOrganizerDesktopLayout ? 'xl:col-start-1 xl:row-start-1' : ''
              } ${
                mobileSimplePrioritizeGrid ? 'order-2' : 'order-1'
              }`}
            >
              <div className="space-y-3">
                {isOrganizerDesktopLayout && !view.event.is_locked && organizerOverviewPanel}
                {isOrganizerDesktopLayout && !view.event.is_locked && (
                  <section data-testid="organizer-consensus-card" className="rounded-2xl border border-emerald-100 bg-white p-3 shadow-panel">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                        {pick('Best time spots', 'Найкращі часові слоти')}
                      </p>
                      {organizerConsensusSlots.length > 0 && (
                        <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                          {pick('Top 3 time spots', 'Топ-3 часові слоти')}
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-sm text-slate-700">
                      {pick(
                        "Top 3 options ranked by can / if needed / can't make signals.",
                        'Топ-3 варіанти, відсортовані за сигналами: можу / якщо потрібно / не можу.'
                      )}
                    </p>
                    {organizerConsensusSlots.length === 0 ? (
                      <div className="mt-3 space-y-1">
                        <p className="text-xs text-slate-500">
                          {participantCount === 0
                            ? pick('No votes yet to rank slots.', 'Ще немає голосів для ранжування слотів.')
                            : pick(
                                `Recommendations unlock after ${MIN_RECOMMENDATION_VOTES} votes. Current responses: ${participantCount}.`,
                                `Рекомендації з’являться після ${MIN_RECOMMENDATION_VOTES} голосів. Поточних відповідей: ${participantCount}.`
                              )}
                        </p>
                        {participantCount > 0 && (
                          <p className="text-xs text-slate-500">
                            {pick('Share the link a bit more before locking a final time.', 'Поширте посилання ще трохи, перш ніж фіксувати фінальний час.')}
                          </p>
                        )}
                      </div>
                    ) : (
                      <div className="mt-3 grid gap-2">
                        {organizerConsensusSlots.map((slot, index) => (
                          <article
                            key={slot.slotStartUTC}
                            data-testid={`organizer-consensus-slot-${index}`}
                            className="rounded-xl border border-emerald-100 bg-canvas/50 p-3"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <p className="text-[10px] font-semibold uppercase tracking-wide text-emerald-700">
                                  {index === 0
                                    ? pick('Best overall', 'Найкращий загалом')
                                    : index === 1
                                      ? pick('Best for most people', 'Найкраще для більшості')
                                      : pick('Least risky', 'Найменший ризик')}
                                </p>
                                <p className="text-[12px] font-semibold text-slate-800">{slot.slotLabel}</p>
                                <p className="mt-1 text-[11px] text-slate-500">
                                  {slot.tier === 3
                                    ? pick('All can', 'Усі можуть')
                                    : slot.tier === 2
                                      ? pick('All can/if needed', 'Усі можуть/за потреби')
                                      : pick('Partial overlap', 'Частковий перетин')}
                                </p>
                              </div>
                              <span className="rounded-full border border-emerald-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                                {pick('Fit', 'Підходить')}: {slot.fitPercent}%
                              </span>
                            </div>
                            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-200">
                              <div
                                className="h-full bg-emerald-500"
                                style={{ width: `${Math.max(0, Math.min(100, Math.round((slot.available / Math.max(participantCount, 1)) * 100))) }%` }}
                              />
                            </div>
                            <p className="mt-2 text-[11px] text-slate-600">
                              {pick('Can', 'Можу')}: {slot.available} · {pick('If needed', 'Якщо потрібно')}: {slot.ifNeeded} · {pick('Cannot', 'Не можу')}:{' '}
                              {slot.cannotMake}
                            </p>
                            <p className="mt-1 text-[11px] text-slate-500">
                              {pick('Risk', 'Ризик')}: {slot.riskPercent}%
                            </p>
                            {votingOpen && (
                              <button
                                type="button"
                                onClick={() => void onChooseBestTimeSlot(slot.slotStartUTC)}
                                disabled={locking}
                                className="mt-2 inline-flex h-8 items-center rounded-lg border border-emerald-300 bg-white px-2.5 text-[11px] font-semibold text-emerald-800 disabled:opacity-50"
                              >
                                {locking ? pick('Choosing...', 'Обираємо...') : pick('Choose this time', 'Обрати цей час')}
                              </button>
                            )}
                          </article>
                        ))}
                      </div>
                    )}
                  </section>
                )}
                {isOrganizerDesktopLayout && !view.event.is_locked && organizerToolsPanel}
                {!isOrganizerView && (
	                <>
                  {isParticipantMobileLayout && showParticipantModeToggle && (
                    <section className="rounded-xl border border-emerald-100 bg-white p-3 shadow-panel">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                            {pick('Advanced options', 'Розширені параметри')}
                          </p>
                          <p className="mt-1 text-xs text-slate-700">
                            {participantQuickMode
                              ? pick(
                                  'Vote in your local time by default. Open advanced only if you need timezone or email options.',
                                  'За замовчуванням голосуйте у своєму місцевому часі. Відкрийте розширені параметри лише якщо потрібні часовий пояс або email.'
                                )
                              : pick(
                                  'Advanced options are visible. Switch back to the simple path at any time.',
                                  'Розширені параметри відкрито. Ви можете будь-коли повернутися до простого режиму.'
                                )}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            if (participantQuickMode) {
                              setParticipantSurfaceMode('advanced');
                              return;
                            }
                            setParticipantSurfaceMode('simple');
                            setJoinNotifyOnFinalize(false);
                            setJoinNotificationEmail('');
                            setJoinNotificationError(null);
                            setShowParticipantTimezoneOptions(false);
                          }}
                          className={`touch-target rounded-xl border px-4 text-sm font-semibold ${
                            participantQuickMode
                              ? 'border-emerald-200 bg-white text-slate-700'
                              : 'border-accent bg-soft text-ink'
                          }`}
                        >
                          {participantQuickMode ? pick('Advanced', 'Розширений') : pick('Simple', 'Простий')}
                        </button>
                      </div>
                    </section>
                  )}
	                <div className="rounded-xl border border-emerald-100 bg-canvas/40 p-3">
	                  {shouldHideJoinNameField ? (
	                    <>
	                      <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">
	                        {pick('Anonymous voting', 'Анонімне голосування')}
	                      </p>
	                      <p className="mt-1 text-xs text-slate-700">
	                        {pick(
	                          'This event does not require names. We remember one voter identity per browser profile.',
	                          'Для цієї події ім’я не потрібне. Ми запам’ятовуємо один голос на профіль браузера.'
	                        )}
	                      </p>
	                      {!credentials && !joinNotificationError && (
	                        <p id="join-name-help" className="mt-2 text-xs text-slate-600">
	                          {pick('Tap any slot to start voting.', 'Оберіть будь-який слот, щоб почати голосування.')}
	                        </p>
	                      )}
	                    </>
	                  ) : (
	                    <div className="flex flex-wrap items-center gap-2 text-sm">
	                      <span className="text-xs font-medium text-slate-600">{pick('Your name', "Ваше ім'я")}:</span>
	                      {!credentials ? (
	                        <input
	                          required
	                          value={joinName}
	                          onChange={(e) => {
	                            setJoinName(e.target.value);
	                            if (joinNameError && e.target.value.trim()) {
	                              setJoinNameError(false);
	                            }
	                            if (error === joinNameRequiredMessage && e.target.value.trim()) {
	                              setError(null);
	                            }
	                          }}
	                          ref={joinNameRef}
	                          aria-required="true"
	                          aria-invalid={joinNameError}
	                          aria-describedby={joinNameFieldMessageId}
	                          className={`h-9 w-[170px] rounded-lg border px-3 text-sm outline-none focus:border-accent ${
	                            joinNameError ? 'border-rose-400 focus:border-rose-500' : 'border-emerald-200'
	                          }`}
	                          placeholder={pick('Your name', "Ваше ім'я")}
	                        />
	                      ) : !editingName ? (
	                        <>
	                          <span className="text-sm text-slate-800">{currentParticipantName}</span>
	                          <button
	                            type="button"
	                            onClick={() => {
	                              setNameDraft(currentParticipant?.name || '');
	                              setNameSaveError(null);
	                              setEditingName(true);
	                            }}
	                            className="text-xs font-semibold text-accent underline"
	                          >
	                            {pick('Edit', 'Змінити')}
	                          </button>
	                        </>
	                      ) : (
	                        <>
	                          <input
	                            value={nameDraft}
	                            onChange={(e) => {
	                              setNameDraft(e.target.value);
	                              if (nameSaveError) {
	                                setNameSaveError(null);
	                              }
	                            }}
	                            className="h-9 w-[170px] rounded-lg border border-emerald-200 px-3 text-sm outline-none focus:border-accent"
	                            placeholder={pick('Your name', "Ваше ім'я")}
	                          />
	                          <button
	                            type="button"
	                            onClick={() => void onSaveName()}
	                            disabled={savingName}
	                            className="text-xs font-semibold text-accent underline disabled:opacity-50"
	                          >
	                            {savingName ? pick('Saving...', 'Збереження...') : pick('Save', 'Зберегти')}
	                          </button>
	                          <button
	                            type="button"
	                            onClick={() => {
	                              setEditingName(false);
	                              setNameSaveError(null);
	                              setNameDraft(currentParticipant?.name || '');
	                            }}
	                            className="text-xs text-slate-600 underline"
	                          >
	                            {pick('Cancel', 'Скасувати')}
	                          </button>
	                        </>
	                      )}
	                    </div>
	                  )}
	                  {showJoinSectionTimezone && (
	                    <div className="mt-3 w-full max-w-[320px] rounded-xl border border-emerald-100 bg-canvas/30 p-3">
                        <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">{pick('Your timezone', 'Ваш часовий пояс')}</p>
                        <p className="mt-1 text-xs text-slate-700">
                          {pick('Vote in your local time by default.', 'За замовчуванням голосуйте у своєму місцевому часі.')}
                        </p>
                        <p className="mt-1 text-sm font-medium text-slate-800">{participantTimezone}</p>
                        <button
                          id="participant-timezone-toggle"
                          type="button"
                          onClick={() => setShowParticipantTimezoneOptions((current) => !current)}
                          className="mt-3 inline-flex h-9 items-center rounded-lg border border-emerald-200 bg-white px-3 text-xs font-semibold text-ink"
                        >
                          {showParticipantTimezoneOptions ? pick('Hide timezone options', 'Приховати параметри часового поясу') : pick('Change timezone', 'Змінити часовий пояс')}
                        </button>
                        {showParticipantTimezoneOptions && (
                          <label htmlFor="participant-timezone-join" className="mt-3 grid gap-1 text-xs">
                            <span className="px-1 font-semibold uppercase tracking-wide text-slate-600">{pick('Your timezone', 'Ваш часовий пояс')}</span>
                            <TimezoneSelect
                              id="participant-timezone-join"
                              value={participantTimezone}
                              onChange={(nextTimezone) => onParticipantTimezoneChange(nextTimezone, 'manual_join_section')}
                            />
                          </label>
                        )}
                      </div>
                    )}
	                  {participantQuickMode && showJoinSectionTimezone === false && (
	                    <div className="mt-3 rounded-xl border border-emerald-100 bg-canvas/30 p-3">
	                      <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">{pick('Your timezone', 'Ваш часовий пояс')}</p>
	                      <p className="mt-1 text-xs text-slate-700">
	                        {pick('Vote in your local time by default.', 'За замовчуванням голосуйте у своєму місцевому часі.')}
	                      </p>
	                      <p className="mt-1 text-sm font-medium text-slate-800">{participantTimezone}</p>
	                    </div>
	                  )}
	                  {(joinNameError || joinNotificationError || joinPasscodeError || nameSaveError) && (
	                    <p id={joinNameError ? 'join-name-error' : undefined} className="mt-2 text-xs text-rose-700">
	                      {joinNameError
	                        ? pick('Name is required before selecting a time.', 'Імʼя потрібно вказати перед вибором часу.')
	                        : joinNotificationError || joinPasscodeError || nameSaveError}
	                    </p>
	                  )}
	                  {!shouldHideJoinNameField && !credentials && !isOrganizerView && !joinNameError && !joinNotificationError && !joinPasscodeError && !nameSaveError && (
	                    <p id="join-name-help" className="mt-2 text-xs text-slate-600">
	                      {pick('Enter your name first, then tap times on the grid.', 'Спочатку введіть імʼя, потім оберіть часи в сітці.')}
	                    </p>
	                  )}
                </div>
                {joinPasscodeCard}
                {joinNotificationCard}
                </>
                )}
                {isOrganizerDesktopLayout && shareResultsEnabled && !view.event.is_locked && (
                  <section className="rounded-2xl border border-emerald-100 bg-white p-3 shadow-panel">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">{pick('Share results', 'Поділитися результатами')}</p>
                        <p className="mt-1 text-sm text-slate-700">
                          {view.event.is_locked
                            ? pick('Export the final answer card as PNG.', 'Експортуйте картку фінальної відповіді у PNG.')
                            : pick('Export the current response summary as PNG.', 'Експортуйте поточний підсумок відповідей у PNG.')}
                        </p>
                        <p className="mt-1 text-xs text-slate-500">
                          {participationTier} · {participantCount} {pick('responses', 'відповідей')}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void onExportResultsImage()}
                        disabled={exportingResultsImage}
                        className="inline-flex h-10 items-center rounded-lg border border-emerald-300 bg-emerald-50 px-3 text-xs font-semibold text-emerald-800 disabled:opacity-50"
                      >
                        {exportingResultsImage
                          ? pick('Exporting...', 'Експорт...')
                          : view.event.is_locked
                            ? pick('Share final answer PNG', 'Поділитися фінальною відповіддю у PNG')
                            : pick('Share results PNG', 'Поділитися PNG')}
                      </button>
                    </div>
                    {resultsExportStatus === 'done' && (
                      <p className="mt-2 text-xs text-emerald-700">
                        {view.event.is_locked
                          ? pick('Final answer PNG downloaded.', 'PNG фінальної відповіді завантажено.')
                          : pick('PNG downloaded.', 'PNG завантажено.')}
                      </p>
                    )}
                    {resultsExportStatus === 'error' && (
                      <p className="mt-2 text-xs text-rose-700">{pick('Failed to export PNG.', 'Не вдалося експортувати PNG.')}</p>
                    )}
                  </section>
                )}
              </div>
            </section>

            <div
              data-testid={!isOrganizerView ? 'participant-grid-column' : undefined}
              className={`space-y-3 ${
                isOrganizerDesktopLayout ? 'xl:col-start-2 xl:row-span-2 xl:row-start-1' : ''
              } ${
                mobileSimplePrioritizeGrid ? 'order-1' : 'order-2'
              }`}
            >
              {credentials && (
                <p className="text-center text-xs font-medium text-emerald-700">
                  {saving || dirty ? pick('Saving changes...', 'Збереження змін...') : pick('Your vote saved', 'Ваш голос збережено')}
                </p>
              )}

              {isOrganizerView && (
                view.event.is_locked ? (
                  lockedOrganizerCompactSummary
                ) : (
                  <div className="flex flex-wrap items-center gap-2 rounded-xl border border-emerald-100 bg-white p-2 text-[11px] text-slate-700 shadow-panel">
                    <span className="max-w-full truncate rounded-full border border-emerald-100 bg-canvas/60 px-2 py-0.5">
                      {pick('Event timezone', 'Часовий пояс події')}: <span className="font-semibold">{view.event.event_timezone}</span>
                    </span>
                  </div>
                )
              )}

              {gridSurface}
            </div>

          </section>
        ) : null}

        {credentials && !isOrganizerView && !isParticipantDesktopLayout && !participantQuickMode && !isLockedParticipantMobile && (
          <section className="rounded-2xl border border-emerald-100 bg-white p-3 shadow-panel">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">
              {pick('Plan your own', 'Створіть власне опитування')}
            </p>
            <p className="mt-1 text-sm text-slate-700">
              {pick(
                'Need to coordinate another group? Launch your own poll in one tap.',
                'Потрібно узгодити іншу групу? Запустіть власне опитування в один дотик.'
              )}
            </p>
            <div className="mt-2">
              {duplicatePollEnabled && !participantQuickMode && (
                <button
                  type="button"
                  onClick={() => void onDuplicate('participant')}
                  disabled={duplicatingFrom !== 'idle'}
                  className="mr-2 inline-flex h-9 items-center rounded-lg border border-emerald-300 px-3 text-xs font-semibold text-emerald-800 disabled:opacity-50"
                >
                  {duplicatingFrom === 'participant' ? pick('Duplicating...', 'Дублюємо...') : pick('Create your own like this', 'Створити власне схоже')}
                </button>
              )}
              <Link
                to="/"
                onClick={() => {
                  trackEvent('participant_to_organizer_cta_clicked', {
                    poll_id: slug,
                    source: 'post_vote',
                    variant: participantLoopCtaVariant
                  });
                  trackEvent('new_poll_from_participant', {
                    poll_id: slug,
                    source: 'post_vote',
                  });
                }}
                className="inline-flex h-9 items-center rounded-lg bg-accent px-3 text-xs font-semibold text-white"
              >
                {participantLoopPrimaryLabel}
              </Link>
            </div>
          </section>
        )}

        {isOrganizerView && !isOrganizerDesktopLayout && !view.event.is_locked && (
          <section data-testid="organizer-consensus-card" className="rounded-2xl border border-emerald-100 bg-white p-3 shadow-panel">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                {pick('Best time spots', 'Найкращі часові слоти')}
              </p>
              {organizerConsensusSlots.length > 0 && (
                <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                  {pick('Top 3 time spots', 'Топ-3 часові слоти')}
                </span>
              )}
            </div>
            <p className="mt-1 text-sm text-slate-700">
              {pick(
                "Top 3 options ranked by can / if needed / can't make signals.",
                'Топ-3 варіанти, відсортовані за сигналами: можу / якщо потрібно / не можу.'
              )}
            </p>
            {organizerConsensusSlots.length === 0 ? (
              <div className="mt-3 space-y-1">
                <p className="text-xs text-slate-500">
                  {participantCount === 0
                    ? pick('No votes yet to rank slots.', 'Ще немає голосів для ранжування слотів.')
                    : pick(
                        `Recommendations unlock after ${MIN_RECOMMENDATION_VOTES} votes. Current responses: ${participantCount}.`,
                        `Рекомендації з’являться після ${MIN_RECOMMENDATION_VOTES} голосів. Поточних відповідей: ${participantCount}.`
                      )}
                </p>
                {participantCount > 0 && (
                  <p className="text-xs text-slate-500">
                    {pick('Share the link a bit more before locking a final time.', 'Поширте посилання ще трохи, перш ніж фіксувати фінальний час.')}
                  </p>
                )}
              </div>
            ) : (
              <div className="mt-3 grid gap-2 sm:grid-cols-3">
                {organizerConsensusSlots.map((slot, index) => (
                  <article
                    key={slot.slotStartUTC}
                    data-testid={`organizer-consensus-slot-${index}`}
                    className="rounded-xl border border-emerald-100 bg-canvas/50 p-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-[10px] font-semibold uppercase tracking-wide text-emerald-700">
                          {index === 0
                            ? pick('Best overall', 'Найкращий загалом')
                            : index === 1
                              ? pick('Best for most people', 'Найкраще для більшості')
                              : pick('Least risky', 'Найменший ризик')}
                        </p>
                        <p className="text-[12px] font-semibold text-slate-800">{slot.slotLabel}</p>
                        <p className="mt-1 text-[11px] text-slate-500">
                          {slot.tier === 3
                            ? pick('All can', 'Усі можуть')
                            : slot.tier === 2
                              ? pick('All can/if needed', 'Усі можуть/за потреби')
                              : pick('Partial overlap', 'Частковий перетин')}
                        </p>
                      </div>
                      <span className="rounded-full border border-emerald-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                        {pick('Fit', 'Підходить')}: {slot.fitPercent}%
                      </span>
                    </div>
                    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-200">
                      <div
                        className="h-full bg-emerald-500"
                        style={{ width: `${Math.max(0, Math.min(100, Math.round((slot.available / Math.max(participantCount, 1)) * 100))) }%` }}
                      />
                    </div>
                    <p className="mt-2 text-[11px] text-slate-600">
                      {pick('Can', 'Можу')}: {slot.available} · {pick('If needed', 'Якщо потрібно')}: {slot.ifNeeded} · {pick('Cannot', 'Не можу')}: {slot.cannotMake}
                    </p>
                    <p className="mt-1 text-[11px] text-slate-500">
                      {pick('Risk', 'Ризик')}: {slot.riskPercent}%
                    </p>
                    {votingOpen && (
                      <button
                        type="button"
                        onClick={() => void onChooseBestTimeSlot(slot.slotStartUTC)}
                        disabled={locking}
                        className="mt-2 inline-flex h-8 items-center rounded-lg border border-emerald-300 bg-white px-2.5 text-[11px] font-semibold text-emerald-800 disabled:opacity-50"
                      >
                        {locking ? pick('Choosing...', 'Обираємо...') : pick('Choose this time', 'Обрати цей час')}
                      </button>
                    )}
                  </article>
                ))}
              </div>
            )}
          </section>
        )}

        {shareResultsEnabled && ((((isOrganizerView && !isOrganizerDesktopLayout) && !view.event.is_locked) || (!isOrganizerView && (credentials || view.event.is_locked)))) && (
          <section className="rounded-2xl border border-emerald-100 bg-white p-3 shadow-panel">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">{pick('Share results', 'Поділитися результатами')}</p>
                <p className="mt-1 text-sm text-slate-700">
                  {view.event.is_locked
                    ? pick('Export the final answer card as PNG.', 'Експортуйте картку фінальної відповіді у PNG.')
                    : pick('Export the current response summary as PNG.', 'Експортуйте поточний підсумок відповідей у PNG.')}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  {participationTier} · {participantCount} {pick('responses', 'відповідей')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void onExportResultsImage()}
                disabled={exportingResultsImage}
                className="inline-flex h-10 items-center rounded-lg border border-emerald-300 bg-emerald-50 px-3 text-xs font-semibold text-emerald-800 disabled:opacity-50"
              >
                {exportingResultsImage
                  ? pick('Exporting...', 'Експорт...')
                  : view.event.is_locked
                    ? pick('Share final answer PNG', 'Поділитися фінальною відповіддю у PNG')
                    : pick('Share results PNG', 'Поділитися PNG')}
              </button>
            </div>
            {resultsExportStatus === 'done' && (
              <p className="mt-2 text-xs text-emerald-700">
                {view.event.is_locked
                  ? pick('Final answer PNG downloaded.', 'PNG фінальної відповіді завантажено.')
                  : pick('PNG downloaded.', 'PNG завантажено.')}
              </p>
            )}
            {resultsExportStatus === 'error' && (
              <p className="mt-2 text-xs text-rose-700">{pick('Failed to export PNG.', 'Не вдалося експортувати PNG.')}</p>
            )}
          </section>
        )}

        {isOrganizerView && !view.event.is_locked && slotVotersPanel}
        {lockedOrganizerHistoryPanel}

        <FooterMetaLinks className="pb-4" onOpenFeedback={() => setShowFeedbackDialog(true)} />

        <FeedbackDialog
          open={showFeedbackDialog}
          onClose={() => setShowFeedbackDialog(false)}
          sourceSurface="event_page"
          eventSlug={view?.event.slug}
          isOrganizerView={Boolean(isOrganizerView)}
          eventState={view?.event.is_locked ? 'locked' : 'open'}
        />

        {showShareSheet && (
          <>
            <button
              type="button"
              aria-label={pick('Close', 'Закрити')}
              onClick={closeShareSheet}
              data-dialog-allow-interaction="true"
              className="fixed inset-0 z-40 bg-black/30"
            />
            <div
              ref={shareDialogRef}
              role="dialog"
              aria-modal="true"
              aria-label={pick('Share event', 'Поділитися подією')}
              tabIndex={-1}
              className="safe-bottom-sheet fixed inset-x-0 bottom-0 z-50 rounded-t-2xl border border-emerald-100 bg-white p-4 shadow-panel sm:inset-x-auto sm:bottom-auto sm:left-1/2 sm:top-1/2 sm:w-[420px] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl"
            >
              <div className="mb-2 flex items-center justify-between">
                <p className="text-sm font-semibold text-ink">{pick('Share event', 'Поділитися подією')}</p>
                <button ref={shareDialogCloseRef} type="button" onClick={closeShareSheet} className="touch-target rounded-md px-2 py-1 text-xs text-slate-600">
                  {pick('Close', 'Закрити')}
                </button>
              </div>
              <div className="grid gap-2">
                <button
                  type="button"
                  onClick={() => {
                    void onCopyLink();
                    closeShareSheet();
                  }}
                  className="touch-target rounded-lg border border-emerald-200 bg-white text-xs font-semibold text-ink"
                >
                  {shareStatus === 'copied' ? pick('Copied', 'Скопійовано') : pick('Copy link', 'Копіювати посилання')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void onNativeShare().finally(closeShareSheet);
                  }}
                  className="touch-target rounded-lg border border-emerald-200 bg-white text-xs font-semibold text-ink"
                >
                  {pick('Share', 'Поділитися')}
                </button>
                <a
                  href={organizerEmailHref}
                  onClick={() => {
                    trackShareByEmail();
                    closeShareSheet();
                  }}
                  className="touch-target flex items-center justify-center rounded-lg border border-emerald-200 bg-white text-xs font-semibold text-ink"
                >
                  {pick('Email', 'Email')}
                </a>
                <button
                  type="button"
                  onClick={() => {
                    void onOpenQR();
                    closeShareSheet();
                  }}
                  className="touch-target rounded-lg border border-emerald-200 bg-white text-xs font-semibold text-ink"
                >
                  {pick('QR code', 'QR-код')}
                </button>
              </div>
            </div>
          </>
        )}

        {showQR && (
          <>
            <button
              type="button"
              aria-label={pick('Close QR code', 'Закрити QR-код')}
              onClick={closeQR}
              data-dialog-allow-interaction="true"
              className="fixed inset-0 z-40 bg-black/30"
            />
            <div
              ref={qrDialogRef}
              role="dialog"
              aria-modal="true"
              aria-label={pick('Event QR code', 'QR-код події')}
              tabIndex={-1}
              className="fixed inset-x-6 top-1/2 z-50 -translate-y-1/2 rounded-2xl border border-emerald-100 bg-white p-4 shadow-panel sm:inset-x-auto sm:left-1/2 sm:w-[360px] sm:-translate-x-1/2"
            >
              <div className="mb-2 flex items-center justify-between">
                <p className="text-sm font-semibold text-ink">{pick('Scan to join', 'Скануйте, щоб приєднатися')}</p>
                <button ref={qrDialogCloseRef} type="button" onClick={closeQR} className="rounded-md px-2 py-1 text-xs text-slate-600">
                  {pick('Close', 'Закрити')}
                </button>
              </div>
              {qrDataUrl ? (
                <img src={qrDataUrl} alt={pick('Event QR code', 'QR-код події')} className="mx-auto h-64 w-64 rounded-lg border border-emerald-100" />
              ) : (
                <p className="py-16 text-center text-sm text-slate-600">{pick('Generating QR code...', 'Генеруємо QR-код...')}</p>
              )}
              <p className="mt-2 break-all text-[11px] text-slate-500">{eventShareUrl}</p>
            </div>
          </>
        )}

      </div>
    </main>
  );
}
