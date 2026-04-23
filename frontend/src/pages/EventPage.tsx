import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  clearOrganizerToken,
  hasOrganizerAccessHint,
  loadOrganizerToken,
  loadOrganizerEvents,
  loadParticipantCredentials,
  loadParticipantEvents,
  clearParticipantCredentials,
  purgeStoredEvent,
  removeOrganizerEvent,
  removeParticipantEvent,
  saveOrganizerAccessHint,
  saveOrganizerEvent,
  saveOrganizerToken,
  saveParticipantCredentials,
  saveParticipantEvent
} from '../lib/sessionStore';
import { formatInTimeZone } from 'date-fns-tz';

import {
  ApiError,
  createParticipant,
  deleteEvent,
  duplicateEvent,
  eventUpdatesUrl,
  fetchResultsImage,
  getEvent,
  getEventView,
  getReminderStatus,
  hideParticipantEvent,
  icsUrl,
  lockEvent,
  updateLockedEvent,
  waitForEventUpdate,
  replaceAvailability,
  sendReminderNudge,
  updateParticipant,
  updateEvent,
  updateReminderConfig
} from '../api/client';
import { AvailabilityGrid } from '../components/AvailabilityGrid';
import { DeferredMount } from '../components/DeferredMount';
import { MobileActionBar } from '../components/MobileActionBar';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { Toast } from '../components/Toast';
import { trackApiError, trackEvent } from '../lib/analytics';
import { getExperimentVariant } from '../lib/experiments';
import { getDateFnsLocale, getIntlLocale, type Locale, useI18n } from '../lib/i18n';
import { buildInviteText } from '../lib/invite';
import { usePageMetadata } from '../lib/metadata';
import { TimezoneSelect } from '../components/TimezoneSelect';
import { detectTimezone, detectTimezoneWithFallback, type TimezoneDetection } from '../lib/timezone-detect';
import { useTurnstile } from '../lib/useTurnstile';
import { useMediaQuery } from '../lib/useMediaQuery';
import { useDialogA11y } from '../lib/useDialogA11y';
import type {
  EventSlot,
  EventView,
  HeatmapSlot,
  ReminderStatus
} from '../types/api';

type Credentials = {
  participantId: string;
  editToken?: string;
};

type SlotVoteState = 'none' | 'available' | 'if_needed' | 'cannot_make';
type LiveSyncTransport = 'sse' | 'long_poll' | 'polling' | 'manual';
type OrganizerSharePrimaryVariant = 'share_event' | 'copy_link' | 'share';
type ParticipantLoopCtaVariant = 'create_poll' | 'create_like_this' | 'plan_own';

const LONG_POLL_TIMEOUT_MS = 25000;
const LONG_POLL_MIN_TIMEOUT_MS = 1000;
const LONG_POLL_MAX_TIMEOUT_MS = 45000;
const LONG_POLL_IDLE_DELAY_MS = 500;
const LONG_POLL_RETRY_BASE_DELAY_MS = 2500;
const LONG_POLL_RETRY_MAX_DELAY_MS = 15000;
const LONG_POLL_JITTER_RATIO = 0.2;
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

function isMissingEventError(error: unknown): boolean {
  if (!error) {
    return false;
  }
  if (error instanceof ApiError) {
    return error.status === 404 || error.status === 410;
  }
  if (typeof error === 'string') {
    const normalized = error.toLowerCase();
    return normalized.includes('not found') || normalized.includes('deleted') || normalized.includes('expired');
  }
  if (error instanceof Error) {
    const normalized = error.message.toLowerCase();
    return normalized.includes('not found') || normalized.includes('deleted') || normalized.includes('expired');
  }
  return false;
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

function normalizeEventView(data: EventView): EventView {
  return {
    ...data,
    event_slots: data.event_slots ?? [],
    participants: data.participants ?? [],
    heatmap: data.heatmap ?? [],
    my_availability: data.my_availability ?? [],
    my_if_needed_availability: data.my_if_needed_availability ?? [],
    my_cannot_make_availability: data.my_cannot_make_availability ?? [],
    slot_votes: data.slot_votes ?? {}
  };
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

function getRecommendationVoteThreshold(participantCount: number): number {
  if (participantCount <= 3) {
    return 2;
  }
  if (participantCount <= 6) {
    return 3;
  }
  return 5;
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
  const { runChallenge: runJoinChallenge } = useTurnstile('join_event');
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
  const [hasOrganizerAccess, setHasOrganizerAccess] = useState<boolean>(slug ? hasOrganizerAccessHint(slug) : false);
  const organizerToken = slug ? loadOrganizerToken(slug) : null;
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
  const [showSavedToast, setShowSavedToast] = useState(false);
  const dismissSavedToast = useCallback(() => setShowSavedToast(false), []);
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const [nameSaveError, setNameSaveError] = useState<string | null>(null);
  const [contactDraft, setContactDraft] = useState('');
  const [noteDraft, setNoteDraft] = useState('');
  const [joinContactError, setJoinContactError] = useState<string | null>(null);
  const [joinNoteError, setJoinNoteError] = useState<string | null>(null);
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
  const [eventTitleDraft, setEventTitleDraft] = useState('');
  const [showParticipantOptionalTools, setShowParticipantOptionalTools] = useState(false);
  const [lockedGridExpanded, setLockedGridExpanded] = useState(false);

  const metadataEventTitle = typeof view?.event?.title === 'string' ? view.event.title.trim() : '';
  const metadataTitle = `${metadataEventTitle || 'whenwemeet.io event'} | whenwemeet.io`;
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

  const [confirmDialog, setConfirmDialog] = useState<{
    title: string; message: string; confirmLabel?: string; destructive?: boolean;
    onConfirm: () => void;
  } | null>(null);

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
  const voteStartedTrackedRef = useRef(false);
  const firstVoteSavedTrackedRef = useRef(false);
  const voteCompletedTrackedRef = useRef(false);
  const topSlotsViewedTrackedRef = useRef(false);
  const currentParticipant = useMemo(
    () => (credentials && view ? view.participants.find((p) => p.id === credentials.participantId) ?? null : null),
    [credentials, view]
  );
  const isOrganizerView = Boolean(view?.is_organizer_view);
  const isParticipantView = Boolean(view) && !isOrganizerView;
  const eventAnonymousMode = Boolean(view?.event.anonymous_mode);
  const eventPasscodeRequired = Boolean(view?.event.access_passcode_required) && !isOrganizerView;
  const shouldHideJoinNameField = eventAnonymousMode && !isOrganizerView;
  const shareResultsEnabled = import.meta.env.VITE_ENABLE_SHARE_RESULTS === 'true';
  const organizerToolsEnabled = import.meta.env.VITE_ENABLE_ORGANIZER_TOOLS === 'true';
  const duplicatePollEnabled = import.meta.env.VITE_ENABLE_DUPLICATE_POLL === 'true';
  const organizerSharePrimaryVariant = useMemo<OrganizerSharePrimaryVariant>(
    () => getExperimentVariant('organizer_share_primary_action', ['share_event', 'copy_link', 'share']),
    []
  );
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
    setHasOrganizerAccess(slug ? hasOrganizerAccessHint(slug) : false);
  }, [slug]);

  useEffect(() => {
    if (!slug || typeof window === 'undefined') {
      return;
    }
    const params = new URLSearchParams(window.location.search);
    if (params.get('organizer') !== '1') {
      return;
    }
    saveOrganizerAccessHint(slug);
    setHasOrganizerAccess(true);
    params.delete('organizer');
    const nextSearch = params.toString();
    navigate(`${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}`, { replace: true });
  }, [navigate, slug]);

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
          await getEvent(savedSlug, {
            participantId: savedCreds?.participantId
          });
        } catch (err) {
          if (!isMissingEventError(err)) {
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
      let data: EventView;
      if (hasOrganizerAccess) {
        try {
          data = normalizeEventView((await getEventView(slug, 'organizer', {
            participantId: currentCreds?.participantId,
            editToken: currentCreds?.editToken,
            organizerToken: organizerToken || undefined
          })) as EventView);
        } catch (err) {
          if (!(err instanceof ApiError) || err.status !== 401) {
            throw err;
          }
          clearOrganizerToken(slug);
          setHasOrganizerAccess(false);
          data = normalizeEventView((await getEventView(slug, 'compact', {
            participantId: currentCreds?.participantId,
            editToken: currentCreds?.editToken
          })) as EventView);
        }
      } else {
        data = normalizeEventView((await getEventView(slug, 'compact', {
          participantId: currentCreds?.participantId,
          editToken: currentCreds?.editToken
        })) as EventView);
      }
      const heatmapData = data.heatmap ?? [];
      const myAvailability = data.my_availability ?? [];
      const myIfNeededAvailability = data.my_if_needed_availability ?? [];
      const myCannotMakeAvailability = data.my_cannot_make_availability ?? [];
      setView(data);
      setHeatmap(heatmapData);
      setLastUpdatedAt(new Date());

      if (hasOrganizerAccess && data.is_organizer_view) {
        syncOrganizerEventSummary(data.event);
      }

      if (currentCreds && !data.is_organizer_view && !hasOrganizerAccess) {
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
      if (data.is_organizer_view) {
        saveOrganizerAccessHint(slug);
        setHasOrganizerAccess(true);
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
      if (isMissingEventError(err) && slug) {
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
    if (!error || view || !slug) {
      return;
    }
    purgeStoredEvent(slug);
    setOrganizerEvents(loadOrganizerEvents());
    setParticipantEvents(loadParticipantEvents());
  }, [error, view, slug]);

  useEffect(() => {
    credentialsRef.current = credentials;
  }, [credentials]);

  useEffect(() => {
    interactionRef.current = { dirty, saving, locking };
  }, [dirty, saving, locking]);

  useEffect(() => {
    if (!dirty && !saving) return;
    const handler = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty, saving]);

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
      surface: view.event.is_locked ? 'locked_summary' : 'share_panel'
    });
  }, [isOrganizerView, organizerSharePrimaryVariant, slug, view]);

  useEffect(() => {
    if (!reminderDeadlineInput) {
      const nextDay = new Date(Date.now() + 24 * 60 * 60 * 1000);
      setReminderDeadlineInput(nextDay.toISOString().slice(0, 16));
    }
  }, [reminderDeadlineInput]);

  useEffect(() => {
    if (!slug || !hasOrganizerAccess || !view?.is_organizer_view) {
      setReminderStatus(null);
      return;
    }
    let active = true;
    getReminderStatus(slug, organizerToken || undefined)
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
  }, [hasOrganizerAccess, organizerToken, slug, view?.is_organizer_view]);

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
  }, [hasOrganizerAccess, organizerToken, slug]);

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
          ...(credentials.editToken ? { edit_token: credentials.editToken } : {}),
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
        setShowSavedToast(true);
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
      setJoinPasscodeError(pick('Enter the voting passcode before voting.', 'Введіть код доступу для голосування перед голосуванням.'));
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
    const normalizedContact = contactDraft.trim();
    const normalizedNote = noteDraft.trim();
    if (view?.event.require_contact && normalizedContact === '') {
      setJoinContactError(pick('Please add a contact detail.', 'Будь ласка, додайте контакт.'));
      joinSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return null;
    }
    if (view?.event.require_comment && normalizedNote === '') {
      setJoinNoteError(pick('Please add a short note.', 'Будь ласка, додайте нотатку.'));
      joinSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return null;
    }
    setJoinNameError(false);
    setJoinPasscodeError(null);
    setJoinNotificationError(null);
    setJoinContactError(null);
    setJoinNoteError(null);
    setError(null);
    try {
      let turnstileToken: string | undefined;
      try {
        turnstileToken = await runJoinChallenge();
      } catch (err) {
        trackApiError('turnstile.join_event', err);
        setError(pick('Security check failed. Please try again.', 'Перевірка безпеки не вдалася. Спробуйте ще раз.'));
        return null;
      }
      const joined = await createParticipant(slug, {
        name: resolvedName,
        timezone: participantTimezone,
        anonymous: shouldJoinAnonymous,
        access_passcode: eventPasscodeRequired ? normalizedPasscode : undefined,
        contact_value: normalizedContact || undefined,
        organizer_note: normalizedNote || undefined,
        turnstile_token: turnstileToken,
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
        setJoinPasscodeError(pick('Incorrect voting passcode.', 'Неправильний код доступу для голосування.'));
      } else {
        setJoinPasscodeError(null);
      }
      setError(message);
      return null;
    }
  }

  function onRemoveParticipantEvent(slug: string, titleText: string) {
    setConfirmDialog({
      title: pick('Remove from your list?', 'Видалити з вашого списку?'),
      message: `${titleText}\n${pick('This does not remove your vote.', 'Це не видаляє ваш голос.')}`,
      confirmLabel: pick('Remove', 'Видалити'),
      onConfirm: () => {
        setConfirmDialog(null);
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
    if (!slug || !hasOrganizerAccess) {
      return;
    }
    setError(null);
    setLocking(true);
    try {
      const idempotencyKey = buildFinalizeIdempotencyKey(slug, finalSlots);
      const isUpdatingLockedEvent = Boolean(view?.event.is_locked);
      if (isUpdatingLockedEvent) {
        await updateLockedEvent(slug, organizerToken || undefined, finalSlots, { idempotencyKey });
      } else {
        await lockEvent(slug, organizerToken || undefined, finalSlots, { idempotencyKey });
      }
      await refresh(credentials, { setBusy: true, syncMine: true });
      if (isUpdatingLockedEvent) {
        trackEvent('final_time_updated', {
          poll_id: slug,
          mode: view?.event.event_type || 'unknown',
          responses_total: participantCount,
        });
      } else {
        trackEvent('poll_completed', {
          poll_id: slug,
          mode: view?.event.event_type || 'unknown',
          responses_total: participantCount,
        });
      }
      setShowFinalizeMode(false);
    } catch (err) {
      trackApiError('/api/events/:slug/lock', err);
      setError(
        err instanceof Error
          ? err.message
          : view?.event.is_locked
            ? pick('Failed to update final time', 'Не вдалося оновити фінальний час')
            : pick('Failed to lock slot', 'Не вдалося зафіксувати слот')
      );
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
    if (!view || !votingOpen || view.event.is_locked) {
      await onNativeShare();
      return;
    }
    if (organizerSharePrimaryVariant === 'copy_link' || organizerSharePrimaryVariant === 'share_event') {
      await onCopyLink();
      return;
    }
    await onNativeShare();
  }

  async function onSaveEventTitle() {
    if (!slug || !view || !hasOrganizerAccess || savingEventTitle || view.event.is_locked) {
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
        title: nextTitle
      }, organizerToken || undefined);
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
    setConfirmDialog({
      title: pick('Delete event for everyone?', 'Видалити подію для всіх?'),
      message: `${titleText}\n${pick('If you delete an event, the link stops working for everyone.', 'Якщо ви видалите подію, посилання перестане працювати для всіх.')}`,
      confirmLabel: pick('Delete', 'Видалити'),
      destructive: true,
      onConfirm: async () => {
        setConfirmDialog(null);
        setError(null);
        if (!hasOrganizerAccess) {
          setError(pick('Failed to delete event', 'Не вдалося видалити подію'));
          return;
        }
        setLoading(true);
        try {
          await deleteEvent(slugToRemove, organizerToken || undefined);
          removeOrganizerEvent(slugToRemove);
          removeParticipantEvent(slugToRemove);
          clearOrganizerToken(slugToRemove);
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
    });
  }

  async function onDuplicate(source: 'organizer' | 'participant') {
    if (!slug || duplicatingFrom !== 'idle') {
      return;
    }
    setDuplicatingFrom(source);
    setError(null);
    try {
      const duplicated = await duplicateEvent(slug, { organizer_token: organizerToken || undefined });
      if (duplicated.organizer_token) {
        saveOrganizerToken(duplicated.slug, duplicated.organizer_token);
      } else {
        saveOrganizerAccessHint(duplicated.slug);
      }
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
      setError(err instanceof Error ? err.message : pick('Failed to duplicate event', 'Не вдалося дублювати подію'));
    } finally {
      setDuplicatingFrom('idle');
    }
  }

  async function onSaveReminderConfig() {
    if (!slug || !hasOrganizerAccess) {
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
        organizer_token: organizerToken || undefined,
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
    if (!slug || !hasOrganizerAccess) {
      return;
    }
    setSendingReminderNudge(true);
    setError(null);
    try {
      const sendResult = await sendReminderNudge(slug, organizerToken || undefined);
      trackEvent('reminder_sent', {
        poll_id: slug,
        non_respondents_notified: sendResult.non_respondents_notified
      });
      const status = await getReminderStatus(slug, organizerToken || undefined);
      setReminderStatus(status);
    } catch (err) {
      trackApiError('/api/events/:slug/reminders/send', err);
      setError(err instanceof Error ? err.message : pick('Failed to send reminder.', 'Не вдалося надіслати нагадування.'));
    } finally {
      setSendingReminderNudge(false);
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
    const recommendationThreshold = getRecommendationVoteThreshold(participantCount);
    if (participantCount < recommendationThreshold) {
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
        <div className="mx-auto max-w-4xl space-y-4">
          <div className="rounded-2xl border border-emerald-100 bg-white p-6 shadow-panel">
            <div className="h-6 w-48 animate-pulse rounded bg-slate-200" />
            <div className="mt-3 h-4 w-72 animate-pulse rounded bg-slate-100" />
            <div className="mt-2 h-4 w-56 animate-pulse rounded bg-slate-100" />
          </div>
          <div className="rounded-2xl border border-emerald-100 bg-white p-6 shadow-panel">
            <div className="grid grid-cols-5 gap-2">
              {Array.from({ length: 20 }).map((_, i) => (
                <div key={i} className="h-12 animate-pulse rounded-md bg-slate-100" />
              ))}
            </div>
          </div>
        </div>
      </main>
    );
  }

  if (error && !view) {
    if (isMissingEventError(error)) {
      const isOrganizerAttempt = hasOrganizerAccess && organizerEvents.some((eventItem) => eventItem.slug === slug);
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
              <Link
                to="/"
                replace
                onClick={() => {
                  if (!slug) {
                    return;
                  }
                  purgeStoredEvent(slug);
                  setOrganizerEvents(loadOrganizerEvents());
                  setParticipantEvents(loadParticipantEvents());
                }}
                className="inline-flex h-10 items-center rounded-lg bg-accent px-4 text-sm font-semibold text-white"
              >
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
            <Link
              to="/"
              onClick={() => {
                if (!slug) {
                  return;
                }
                purgeStoredEvent(slug);
                setOrganizerEvents(loadOrganizerEvents());
                setParticipantEvents(loadParticipantEvents());
              }}
              className="text-accent underline"
            >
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
  const emailSubject = `${pick('Availability event', 'Подія доступності')}: ${view.event.title}`;
  const emailBody = inviteText;
  const organizerEmailHref = `mailto:?subject=${encodeURIComponent(emailSubject)}&body=${encodeURIComponent(emailBody)}`;
  const googleAddCalendarURL = primaryLockedSlotStartUTC
    ? googleCalendarAddUrl(view.event.title, primaryLockedSlotStartUTC, view.event.slot_duration_minutes, view.event.event_timezone)
    : null;
  const outlookAddCalendarURL = primaryLockedSlotStartUTC
    ? outlookCalendarAddUrl(view.event.title, primaryLockedSlotStartUTC, view.event.slot_duration_minutes)
    : null;
  const primaryCalendarHref = googleAddCalendarURL || outlookAddCalendarURL || (view.event.is_locked && lockedSlotStartUTCList.length > 0 ? icsUrl(slug) : null);
  const lastUpdatedLabel = lastUpdatedAt ? lastUpdatedAt.toLocaleTimeString(getIntlLocale(locale), { hour: '2-digit', minute: '2-digit' }) : pick('Not yet', 'Ще ні');
  const slotChoices = view.event_slots.slice().sort((a, b) => {
    if (a.day_sort === b.day_sort) {
      return a.time_sort - b.time_sort;
    }
    return a.day_sort - b.day_sort;
  });
  const isOrganizerDesktopLayout = isOrganizerView && !isCompactLayout;
  const isParticipantDesktopLayout = isParticipantView && !isOrganizerView && !isCompactLayout;
  const isParticipantMobileLayout = isParticipantView && !isOrganizerView && isCompactLayout;
  const participantQuickMode = isParticipantMobileLayout && !hasOrganizerAccess && !showParticipantOptionalTools;
  const mobileSimplePrioritizeGrid =
    isParticipantMobileLayout &&
    !view.event.is_locked &&
    !eventPasscodeRequired &&
    (shouldHideJoinNameField || Boolean(credentials));
  const prioritizeOrganizerMobileGrid = isOrganizerView && !isOrganizerDesktopLayout && !view.event.is_locked;
  const showParticipantOptionalToolsToggle = isParticipantMobileLayout && isParticipantView && !hasOrganizerAccess && votingOpen;
  const showJoinSectionTimezone = !isOrganizerView && isParticipantDesktopLayout;
  const showEventLengthInHeader = !isParticipantDesktopLayout && !isOrganizerDesktopLayout;
  const eventLengthText = formatEventLengthText(
    view.event,
    view.event_slots,
    isParticipantView ? participantTimezone : view.event.event_timezone,
    pick
  );
  const recommendationVoteThreshold = getRecommendationVoteThreshold(participantCount);
  const recommendationsReady = participantCount >= recommendationVoteThreshold;
  const responsesNeededForRecommendations = Math.max(0, recommendationVoteThreshold - participantCount);
  const daysUntilExpiry = getDaysUntilExpiry(view.event.expires_at);
  const expiresSoon = votingOpen && daysUntilExpiry !== null && daysUntilExpiry <= EXPIRY_URGENCY_DAYS;
  const organizerNextStepTitle = !isOrganizerView
    ? ''
    : !votingOpen
      ? pick('Share the final answer', 'Поділіться фінальною відповіддю')
      : expiresSoon
        ? pick('Event expires soon', 'Подія скоро спливе')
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
              'This event expires today. Share it again or close voting before it disappears.',
              'Ця подія спливає сьогодні. Поділіться нею ще раз або закрийте голосування, перш ніж вона зникне.'
            )
          : daysUntilExpiry === 1
            ? pick(
                'This event expires in 1 day. Share it again or close voting soon.',
                'Ця подія спливає через 1 день. Поділіться нею ще раз або скоро закрийте голосування.'
              )
            : `${daysUntilExpiry} ${pick(
                'days left before deletion. Share it again or close voting soon.',
                'дн. до видалення. Поділіться ним ще раз або скоро закрийте голосування.'
              )}`
      : participantCount === 0
        ? pick(
            'Share the event now to collect the first response.',
            'Поділіться подією зараз, щоб отримати першу відповідь.'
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
      ? pick('Share final answer', 'Поділитися фінальною відповіддю')
      : recommendationsReady
        ? pick('Close voting', 'Закрити голосування')
        : pick('Copy link', 'Копіювати посилання');
  const organizerPanelState = view.event.is_locked ? 'finalized' : recommendationsReady ? 'ready_to_finalize' : 'collecting';
  const showMobileActionBar =
    isCompactLayout && ((isOrganizerView && !view.event.is_locked) || (isOrganizerView && view.event.is_locked) || (isParticipantView && view.event.is_locked));
  const mobilePrimaryLabel = isOrganizerView
    ? view.event.is_locked
      ? pick('Share answer', 'Поділитися відповіддю')
      : pick('Share link', 'Поділитися посиланням')
    : pick('Share answer', 'Поділитися відповіддю');
  const mobileSecondaryLabel = isOrganizerView
    ? votingOpen && recommendationsReady
      ? pick('Review & close', 'Переглянути й закрити')
      : undefined
    : primaryCalendarHref
      ? pick('Add to calendar', 'Додати в календар')
      : undefined;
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
          const confidenceLabel =
            tier === 3
              ? pick('High confidence', 'Висока впевненість')
              : tier === 2
                ? pick('Medium confidence', 'Середня впевненість')
                : pick('Low confidence', 'Низька впевненість');
          return {
            slotStartUTC: slot.slot_start_utc,
            slotLabel: formatSlotRange(slot.slot_start_utc, view.event.slot_duration_minutes, participantTimezone, locale),
            available,
            ifNeeded,
            cannotMake,
            willing,
            tier,
            fitPercent,
            riskPercent,
            confidenceLabel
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
  const participantSelectionCount =
    (view.my_availability?.length ?? 0) +
    (view.my_if_needed_availability?.length ?? 0) +
    (view.my_cannot_make_availability?.length ?? 0);
  const showParticipantMobileGridHint = isParticipantMobileLayout && mobileSimplePrioritizeGrid && votingOpen && participantSelectionCount === 0;
  const showFirstTimeVoteHint = !isOrganizerView && votingOpen && participantSelectionCount === 0;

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
        <span className="px-1 font-semibold uppercase tracking-wide text-slate-600">{pick('Voting passcode', 'Код доступу для голосування')}</span>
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
          placeholder={pick('Enter voting passcode', 'Введіть код доступу для голосування')}
          className={`h-9 rounded-lg border px-3 text-sm outline-none focus:border-accent ${
            joinPasscodeError ? 'border-rose-400 focus:border-rose-500' : 'border-emerald-200'
          }`}
        />
      </label>
      <p className="mt-1 text-[11px] text-slate-600">
        {pick('Required before the first vote.', 'Потрібно перед першим голосом.')}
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
        ...(credentials.editToken ? { edit_token: credentials.editToken } : {})
      });
      setView((prev) => {
        if (!prev) {
          return prev;
        }
        const participants = prev.participants ?? [];
        return {
          ...prev,
          participants: participants.map((participant) =>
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
    isOrganizerView && !view.event.is_locked && organizerEvents.length > 0 ? (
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
        {recommendationsReady && organizerConsensusSlots.length > 0 && votingOpen && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-emerald-800">
              {pick('Best time', 'Найкращий час')}
            </p>
            <p className="mt-1 text-sm font-semibold text-emerald-900">{organizerConsensusSlots[0].slotLabel}</p>
            <button
              type="button"
              onClick={() => setShowFinalizeMode(true)}
              className="mt-2 inline-flex items-center rounded-lg border border-emerald-300 bg-white px-3 py-1 text-xs font-semibold text-emerald-800"
            >
              {pick('Review & close', 'Переглянути й закрити')}
            </button>
          </div>
        )}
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

  const openParticipantTimezonePanel = !isOrganizerView ? (
    <div className="w-full max-w-[320px] rounded-xl border border-emerald-100 bg-canvas/30 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">{pick('Timezone', 'Часовий пояс')}</p>
          <p className="text-sm font-medium text-slate-800">{participantTimezone}</p>
        </div>
        <button
          id="participant-timezone-toggle"
          type="button"
          onClick={() => setShowParticipantTimezoneOptions((current) => !current)}
          className="inline-flex h-9 items-center rounded-lg border border-emerald-200 bg-white px-3 text-xs font-semibold text-ink"
        >
          {showParticipantTimezoneOptions ? pick('Hide options', 'Сховати параметри') : pick('Change timezone', 'Змінити часовий пояс')}
        </button>
      </div>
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
  ) : null;

  const participantEventsPanel =
    isParticipantView && !hasOrganizerAccess && !view.event.is_locked && participantEvents.length > 0 ? (
      <details className="rounded-2xl border border-emerald-100 bg-white p-3 shadow-panel" open={!isParticipantMobileLayout}>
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
    ) : null;

  const participantMobileOptionsPanel = showParticipantOptionalToolsToggle ? (
    <details
      data-testid="participant-mobile-options-panel"
      className="rounded-2xl border border-emerald-100 bg-white p-3 shadow-panel"
      open={showParticipantOptionalTools}
      onToggle={(event) => {
        const isOpen = (event.currentTarget as HTMLDetailsElement).open;
        setShowParticipantOptionalTools(isOpen);
        if (!isOpen) {
          setJoinNotifyOnFinalize(false);
          setJoinNotificationEmail('');
          setJoinNotificationError(null);
          setShowParticipantTimezoneOptions(false);
        }
      }}
    >
      <summary className="cursor-pointer text-sm font-semibold text-ink">{pick('More options', 'Більше параметрів')}</summary>
      {showParticipantOptionalTools && (
        <>
          <p className="mt-2 text-xs text-slate-600">
            {pick('Open this only if you need timezone or email options.', 'Відкривайте це лише якщо потрібні часовий пояс або email.')}
          </p>
          <div className="mt-3 space-y-3">
            <div
              data-testid="participant-mobile-legend-panel"
              className="rounded-xl border border-emerald-100 bg-canvas/50 p-3"
            >
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                {pick('Grid key', 'Пояснення сітки')}
              </p>
              <div className="mt-2 flex flex-wrap gap-2 text-[11px]">
                <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2 py-1 text-slate-700">
                  <span className="h-2.5 w-2.5 rounded-sm bg-teal-500" />
                  {pick('You selected', 'Ви обрали')}
                </span>
                {view.event.allow_if_needed && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2 py-1 text-slate-700">
                    <span className="h-2.5 w-2.5 rounded-sm bg-amber-400" />
                    {pick('If needed', 'Якщо потрібно')}
                  </span>
                )}
                <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2 py-1 text-slate-700">
                  <span className="h-2.5 w-2.5 rounded-sm bg-rose-400" />
                  {pick("You can't make", 'Ви не можете')}
                </span>
                <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2 py-1 text-slate-700">
                  <span className="h-2.5 w-2.5 rounded-sm bg-emerald-300" />
                  {pick('Darker means more people available', 'Темніше = більше людей можуть')}
                </span>
              </div>
            </div>
            {openParticipantTimezonePanel}
            {joinNotificationCard}
          </div>
        </>
      )}
    </details>
  ) : null;

  const finalAnswerSummaryCard = view.event.is_locked ? (
    <div data-testid="final-answer-card" className="rounded-3xl border border-emerald-200 bg-white px-5 py-5 text-sm text-ink shadow-panel">
      <p className="text-xs font-semibold uppercase tracking-[0.18em] text-emerald-700">
        {pick('Final answer', 'Остаточна відповідь')}
      </p>
      {lockedSlotStartUTCList.length > 0 ? (
        <div className="mt-3 space-y-3">
          <p className="max-w-[22ch] text-[28px] font-semibold leading-[1.05] tracking-[-0.03em] text-ink">{finalSlotLabels[0]}</p>
          {finalSlotLabels.length > 1 && (
            <div className="space-y-1 rounded-2xl border border-emerald-100 bg-canvas/50 p-3">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-600">
                {pick('Also locked', 'Також зафіксовано')}
              </p>
              {finalSlotLabels.slice(1).map((label) => (
                <p key={label} className="text-sm text-slate-700">
                  {label}
                </p>
              ))}
            </div>
          )}
          <div className="rounded-2xl border border-emerald-100 bg-canvas/40 p-3 text-xs text-slate-700">
            <p>{pick('Shown in your selected timezone.', 'Показано у вибраному часовому поясі.')} {participantTimezone}</p>
            <p className="mt-1">{pick('Voting is closed. This is the single answer to send back to the group.', 'Голосування завершено. Це єдина відповідь, яку потрібно надіслати групі.')}</p>
          </div>
        </div>
      ) : (
        <div className="mt-3 rounded-2xl border border-slate-200 bg-canvas/40 p-3 text-slate-700">
          <p className="font-semibold">{pick('Event finalized', 'Подію завершено')}</p>
          <p className="mt-1">{pick('No final slot was selected.', 'Фінальний слот не був обраний.')}</p>
        </div>
      )}
      {lockedSlotStartUTCList.length > 0 && !isOrganizerView && (
        <>
          <div className="mt-4 flex flex-wrap items-center gap-2">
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
              className="touch-target inline-flex items-center rounded-xl border border-emerald-200 bg-white px-3 text-xs font-semibold text-ink"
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
                className="touch-target inline-flex items-center rounded-xl border border-emerald-200 bg-white px-3 text-xs font-semibold text-ink"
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
                className="touch-target inline-flex items-center rounded-xl border border-emerald-200 bg-white px-3 text-xs font-semibold text-ink"
              >
                {pick('Add to Outlook', 'Додати в Outlook')}
              </a>
            )}
          </div>
          <p className="mt-2 text-xs text-slate-600">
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
    ? pick('Inspect original votes', 'Переглянути початкові голоси')
    : pick('Availability grid', 'Сітка доступності');
  const gridPanelBody = view.event.is_locked
    ? pick('Optional. Open only if you need the original voting grid.', 'Необовʼязково. Відкривайте лише якщо потрібна початкова сітка голосування.')
    : '';

  const renderAvailabilityGrid = (showContextMeta: boolean) => (
    <AvailabilityGrid
      event={view.event}
      eventSlots={view.event_slots}
      participantTimezone={participantTimezone}
      eventLengthLabel={eventLengthText}
      showContextMeta={showContextMeta}
      compactChrome={isParticipantMobileLayout}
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
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">{pick('Timezone', 'Часовий пояс')}</p>
          <p className="text-sm font-medium text-slate-800">{participantTimezone}</p>
        </div>
        <button
          id="participant-timezone-toggle"
          type="button"
          onClick={() => setShowParticipantTimezoneOptions((current) => !current)}
          className="inline-flex h-9 items-center rounded-lg border border-emerald-200 bg-white px-3 text-xs font-semibold text-ink"
        >
          {showParticipantTimezoneOptions ? pick('Hide options', 'Сховати параметри') : pick('Change timezone', 'Змінити часовий пояс')}
        </button>
      </div>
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
    </section>
  ) : null;

  const isLockedParticipantDesktop = Boolean(view?.event.is_locked) && !isOrganizerView && isParticipantDesktopLayout;

  const lockedParticipantDesktopContextCard = isLockedParticipantDesktop ? (
    <section className="rounded-2xl border border-emerald-100 bg-white p-3 shadow-panel">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">{pick('Timezone', 'Часовий пояс')}</p>
          <p className="text-sm font-medium text-slate-800">{participantTimezone}</p>
        </div>
        <button
          id="participant-timezone-toggle"
          type="button"
          onClick={() => setShowParticipantTimezoneOptions((current) => !current)}
          className="inline-flex h-9 items-center rounded-lg border border-emerald-200 bg-white px-3 text-xs font-semibold text-ink"
        >
          {showParticipantTimezoneOptions ? pick('Hide options', 'Сховати параметри') : pick('Change timezone', 'Змінити часовий пояс')}
        </button>
      </div>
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
    </section>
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
              <p className="text-sm font-semibold text-amber-900">{pick('Event status', 'Статус події')}</p>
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
      {view.event.is_locked && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-sm font-semibold text-emerald-900">{pick('Final time locked', 'Фінальний час зафіксовано')}</p>
              <p className="mt-1 text-xs text-emerald-800">
                {pick('Need to adjust it? Update the locked slots below.', 'Потрібно змінити? Оновіть фінальні слоти нижче.')}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowFinalizeMode((current) => !current)}
              className="touch-target rounded-xl border border-emerald-300 bg-white px-3 text-xs font-semibold text-emerald-900"
            >
              {showFinalizeMode ? pick('Cancel edit', 'Скасувати редагування') : pick('Edit final time', 'Змінити фінальний час')}
            </button>
          </div>
          {showFinalizeMode && (
            <>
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
                  className="touch-target rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white disabled:opacity-50"
                >
                  {locking ? pick('Updating...', 'Оновлюємо...') : pick('Update final time', 'Оновити фінальний час')}
                </button>
              </div>
              {lockSlots.length > 0 ? (
                <p className="mt-2 text-xs text-slate-600">
                  {pick('Selected final slots', 'Обрані фінальні слоти')}: {lockSlots.length}
                </p>
              ) : (
                <p className="mt-2 text-xs text-emerald-800">
                  {pick(
                    'No slot selected. Updating now will clear the locked time.',
                    'Слот не обрано. Оновлення зараз прибере фінальний час.'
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
        className={`${view.event.is_locked ? 'mt-3 rounded-3xl border border-emerald-200 bg-canvas/50 p-4' : 'mt-3 rounded-2xl border border-emerald-100 bg-canvas/40 p-3'}`}
      >
        <p className={`mb-2 ${view.event.is_locked ? 'text-sm font-semibold text-ink' : 'text-xs font-semibold uppercase tracking-wide text-slate-600'}`}>
          {view.event.is_locked ? pick('Share the answer', 'Поділіться відповіддю') : pick('Share event', 'Поділитися подією')}
        </p>
        <p className="mb-2 text-xs text-slate-500">
          {view.event.is_locked
            ? pick('Send the locked time or add it to calendar.', 'Надішліть зафіксований час або додайте його в календар.')
            : participantCount > 0
              ? pick(`${participantCount} responses so far`, `${participantCount} відповідей наразі`)
              : pick('0 responses so far', '0 відповідей наразі')}
        </p>
        {organizerPanelState === 'collecting' && (
          <>
            <button
              type="button"
              onClick={() => void onCopyLink()}
              className="touch-target w-full rounded-lg bg-accent px-3 text-sm font-semibold text-white"
            >
              {shareStatus === 'copied' ? pick('Link copied', 'Посилання скопійовано') : pick('Copy link', 'Копіювати посилання')}
            </button>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setShowAdvancedOrganizerTools(true)}
                className="touch-target rounded-lg border border-emerald-200 bg-white px-3 text-xs font-semibold text-ink"
              >
                {pick('Remind participants', 'Нагадати учасникам')}
              </button>
              <button
                type="button"
                onClick={() => void onNativeShare()}
                className="touch-target rounded-lg border border-emerald-200 bg-white px-3 text-xs font-semibold text-ink"
              >
                {pick('Share', 'Поділитися')}
              </button>
            </div>
          </>
        )}
        {organizerPanelState === 'ready_to_finalize' && (
          <>
            <button
              type="button"
              onClick={() => setShowFinalizeMode((current) => !current)}
              className="touch-target w-full rounded-lg bg-amber-500 px-3 text-sm font-semibold text-white"
            >
              {showFinalizeMode ? pick('Hide finalize options', 'Сховати параметри завершення') : pick('Finalize event', 'Завершити подію')}
            </button>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => void onNativeShare()}
                className="touch-target rounded-lg border border-emerald-200 bg-white px-3 text-xs font-semibold text-ink"
              >
                {pick('Share event', 'Поділитися подією')}
              </button>
              <button
                type="button"
                onClick={() => setShowAdvancedOrganizerTools(true)}
                className="touch-target rounded-lg border border-emerald-200 bg-white px-3 text-xs font-semibold text-ink"
              >
                {pick('Reminder tools', 'Інструменти нагадування')}
              </button>
            </div>
          </>
        )}
        {organizerPanelState === 'finalized' && (
          <>
            <button
              type="button"
              onClick={() => void onCopyLink()}
              className="touch-target w-full rounded-lg bg-accent px-3 text-sm font-semibold text-white"
            >
              {shareStatus === 'copied' ? pick('Link copied', 'Посилання скопійовано') : pick('Copy answer link', 'Копіювати посилання на відповідь')}
            </button>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => void onNativeShare()}
                className="touch-target rounded-lg border border-emerald-200 bg-white px-3 text-xs font-semibold text-ink"
              >
                {pick('Share final answer', 'Поділитися фінальною відповіддю')}
              </button>
              {primaryCalendarHref ? (
                <a
                  href={primaryCalendarHref}
                  target={primaryCalendarHref.startsWith('http') ? '_blank' : undefined}
                  rel={primaryCalendarHref.startsWith('http') ? 'noreferrer' : undefined}
                  onClick={() =>
                    trackEvent('calendar_add_clicked', {
                      poll_id: slug,
                      provider: googleAddCalendarURL ? 'google' : outlookAddCalendarURL ? 'outlook' : 'ics',
                      surface: 'organizer_share_block',
                    })
                  }
                  className="touch-target inline-flex items-center justify-center rounded-lg border border-emerald-200 bg-white px-3 text-xs font-semibold text-ink"
                >
                  {pick('Add to calendar', 'Додати в календар')}
                </a>
              ) : null}
            </div>
          </>
        )}
        <p className="mt-2 text-xs text-slate-600">
          {organizerPanelState === 'collecting'
            ? pick('No signup required. Copy the link now, then return when responses come in.', 'Реєстрація не потрібна. Скопіюйте посилання зараз і поверніться, коли надійдуть відповіді.')
            : organizerPanelState === 'ready_to_finalize'
              ? pick('Enough responses are in. Review the best spots and lock the answer.', 'Відповідей уже достатньо. Перегляньте найкращі слоти й зафіксуйте відповідь.')
              : pick('Locked time is ready. Share it once and move on.', 'Зафіксований час готовий. Поділіться ним один раз і завершіть.')}
        </p>
        {organizerPanelState !== 'finalized' && (
          <details className="mt-3 rounded-xl border border-emerald-100 bg-white p-3">
            <summary className="cursor-pointer text-xs font-semibold uppercase tracking-wide text-slate-600">
              {pick('More share options', 'Більше варіантів поширення')}
            </summary>
            <div className={`mt-3 grid gap-2 ${isOrganizerDesktopLayout ? 'grid-cols-2' : 'sm:grid-cols-3'}`}>
              <button
                type="button"
                onClick={() => void onCopyLink()}
                className="touch-target rounded-lg border border-emerald-200 bg-white px-2 text-xs font-semibold text-ink"
              >
                {shareStatus === 'copied' ? pick('Copied', 'Скопійовано') : pick('Copy link', 'Копіювати посилання')}
              </button>
              <button
                type="button"
                onClick={() => void onNativeShare()}
                className="touch-target rounded-lg border border-emerald-200 bg-white px-2 text-xs font-semibold text-ink"
              >
                {pick('Share', 'Поділитися')}
              </button>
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
              {!view.event.is_locked && duplicatePollEnabled && (
                <button
                  type="button"
                  onClick={() => void onDuplicate('organizer')}
                  disabled={duplicatingFrom !== 'idle'}
                  className="touch-target rounded-lg border border-emerald-300 px-2 text-xs font-semibold text-emerald-800 disabled:opacity-50"
                >
                  {duplicatingFrom === 'organizer' ? pick('Duplicating...', 'Дублюємо...') : pick('Duplicate this event', 'Дублювати цю подію')}
                </button>
              )}
              {view.event.is_locked && lockedSlotStartUTCList.length > 0 && (
                <>
                  <a
                    href={icsUrl(slug)}
                    onClick={() => {
                      trackEvent('ics_downloaded', { event_slug: slug });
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
          </details>
        )}
        {shareStatus === 'error' && (
          <p className="mt-2 text-xs text-rose-700">{pick('Copy failed in this browser.', 'Копіювання не вдалося у цьому браузері.')}</p>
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
        {pick('Optional reminder tools.', 'Додаткові інструменти нагадувань.')}
      </p>
      <div className="mt-3">
          <section
            data-testid="organizer-advanced-panel"
            className="rounded-2xl border border-emerald-100 bg-canvas/40 p-3"
          >
            <p className="text-sm font-semibold text-ink">
              {pick('Reminder tools', 'Інструменти нагадувань')}
            </p>
            <p className="mt-2 text-xs text-slate-500">
              {pick(
                'Reminder settings are grouped here to keep voting surfaces cleaner on mobile.',
                'Налаштування нагадувань згруповані тут, щоб спростити поверхню голосування на мобільних.'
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

              {(view.event.require_contact || view.event.require_comment) && (
                <section className="rounded-2xl border border-emerald-100 bg-canvas/40 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">{pick('Participant details', 'Дані учасників')}</p>
                    <span className="rounded-full border border-emerald-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                      {participantCount}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-600">
                    {pick('Only visible to organizers.', 'Видно лише організатору.')}
                  </p>
                  <div className="mt-3 space-y-2 text-xs text-slate-700">
                    {view.participants.length === 0 ? (
                      <p className="text-xs text-slate-500">{pick('No participant details yet.', 'Дані учасників ще не надані.')}</p>
                    ) : (
                      view.participants.map((participant) => (
                        <div key={participant.id} className="rounded-xl border border-emerald-100 bg-white p-2">
                          <p className="text-xs font-semibold text-ink">
                            {participant.name?.trim() ? participant.name : pick('Anonymous', 'Анонім')}
                          </p>
                          {view.event.require_contact && (
                            <p className="mt-1 text-xs text-slate-600">
                              {view.event.contact_label || pick('Contact', 'Контакт')}: {participant.contact_value?.trim() || '—'}
                            </p>
                          )}
                          {view.event.require_comment && (
                            <p className="mt-1 text-xs text-slate-600">
                              {view.event.comment_label || pick('Note', 'Нотатка')}: {participant.organizer_note?.trim() || '—'}
                            </p>
                          )}
                        </div>
                      ))
                    )}
                  </div>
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

  return (
    <main className="min-h-screen bg-canvas px-4 pb-24 pt-5 font-body text-ink sm:pb-8 sm:pt-6" style={{ overflowAnchor: 'none' }}>
      <div className="mx-auto max-w-[1920px] space-y-4">
        <header
          className={`rounded-2xl border border-emerald-100 bg-white shadow-panel ${isParticipantView ? 'p-3' : 'p-3 sm:p-4'}`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold uppercase tracking-[0.1em] text-slate-500">
            <Link to="/" className="no-underline text-slate-500">
              whenwemeet.io
            </Link>
            <Link to="/why-whenwemeet" className="text-ink underline">
              Why WhenWeMeet
            </Link>
          </div>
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
            </div>
          </div>
          {error && <p className="relative mt-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
        </header>

        {!prioritizeOrganizerMobileGrid && organizerStatusPanel}
        {!prioritizeOrganizerMobileGrid && organizerEventsPanel}

        {!isParticipantMobileLayout && participantEventsPanel}

        {!prioritizeOrganizerMobileGrid && !isOrganizerDesktopLayout && !view.event.is_locked && organizerOverviewPanel}
        {!prioritizeOrganizerMobileGrid && !isOrganizerDesktopLayout && !view.event.is_locked && organizerToolsPanel}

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
                    <div className="rounded-xl border border-emerald-100 bg-canvas/40 p-3">
                      {shouldHideJoinNameField ? (
                        !credentials && !joinNotificationError ? (
                          <p id="join-name-help" className="text-xs text-slate-600">
                            {pick('Tap any slot to start voting.', 'Оберіть будь-який слот, щоб почати голосування.')}
                          </p>
                        ) : null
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
                                  className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-accent hover:bg-emerald-100"
                                  title={pick('Edit your name', 'Змінити ваше ім\'я')}
                                >
                                  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="currentColor" className="h-3 w-3"><path d="M13.488 2.513a1.75 1.75 0 0 0-2.475 0L3.22 10.306a1 1 0 0 0-.26.445l-.96 3.358a.25.25 0 0 0 .308.308l3.358-.96a1 1 0 0 0 .445-.26l7.793-7.793a1.75 1.75 0 0 0 0-2.475l-.416-.416Z" /></svg>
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
                          {(joinNameError || joinContactError || joinNoteError || joinNotificationError || joinPasscodeError || nameSaveError) && (
                            <p id={joinNameError ? 'join-name-error' : undefined} className="mt-2 text-xs text-rose-700">
                              {joinNameError
                                ? pick('Name is required before selecting a time.', 'Імʼя потрібно вказати перед вибором часу.')
                                : joinContactError || joinNoteError || joinNotificationError || joinPasscodeError || nameSaveError}
                            </p>
                          )}
                          {!credentials && !isOrganizerView && !joinNameError && !joinNotificationError && !joinPasscodeError && !nameSaveError && (
                            <p id="join-name-help" className="mt-2 text-xs text-slate-600">
                              {pick('Enter your name first, then tap times on the grid.', 'Спочатку введіть імʼя, потім оберіть часи в сітці.')}
                            </p>
                          )}
                        </>
                      )}
                      {!credentials && !isOrganizerView && (view.event.require_contact || view.event.require_comment) && (
                        <div className="mt-3 grid gap-2 border-t border-emerald-100 pt-3 text-xs text-slate-600">
                          {view.event.require_contact && (
                            <label className="grid gap-1">
                              <span className="font-semibold text-slate-700">
                                {view.event.contact_label || pick('Contact', 'Контакт')}
                              </span>
                              <input
                                value={contactDraft}
                                onChange={(e) => {
                                  setContactDraft(e.target.value);
                                  if (joinContactError && e.target.value.trim()) {
                                    setJoinContactError(null);
                                  }
                                }}
                                className={`h-9 w-full rounded-lg border px-3 text-sm outline-none focus:border-accent ${
                                  joinContactError ? 'border-rose-400 focus:border-rose-500' : 'border-emerald-200'
                                }`}
                                placeholder={pick('Email, WhatsApp, phone', 'Email, WhatsApp, телефон')}
                              />
                              {contactDraft.trim() && /email/i.test(view.event.contact_label || '') && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactDraft.trim()) && (
                                <p className="text-[11px] text-amber-600">{pick('This doesn\'t look like a valid email address', 'Це не схоже на правильну email-адресу')}</p>
                              )}
                            </label>
                          )}
                          {view.event.require_comment && (
                            <label className="grid gap-1">
                              <span className="font-semibold text-slate-700">
                                {view.event.comment_label || pick('Note to organizer', 'Нотатка організатору')}
                              </span>
                              <textarea
                                value={noteDraft}
                                onChange={(e) => {
                                  setNoteDraft(e.target.value);
                                  if (joinNoteError && e.target.value.trim()) {
                                    setJoinNoteError(null);
                                  }
                                }}
                                className={`min-h-[70px] w-full rounded-lg border px-3 py-2 text-sm outline-none focus:border-accent ${
                                  joinNoteError ? 'border-rose-400 focus:border-rose-500' : 'border-emerald-200'
                                }`}
                                placeholder={pick('Short note for the organizer', 'Коротка нотатка для організатора')}
                              />
                            </label>
                          )}
                        </div>
                      )}
                      {shouldHideJoinNameField && joinNotificationError && (
                        <p className="mt-2 text-xs text-rose-700">{joinNotificationError}</p>
                      )}
                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-emerald-100 pt-3">
                        <p className="text-xs text-slate-600">
                          {pick('Timezone', 'Часовий пояс')}: <span className="font-medium text-slate-800">{participantTimezone}</span>
                        </p>
                        <button
                          id="participant-timezone-toggle"
                          type="button"
                          onClick={() => setShowParticipantTimezoneOptions((current) => !current)}
                          className="inline-flex h-9 items-center rounded-lg border border-emerald-200 bg-white px-3 text-xs font-semibold text-ink"
                        >
                          {showParticipantTimezoneOptions ? pick('Hide options', 'Сховати параметри') : pick('Change timezone', 'Змінити часовий пояс')}
                        </button>
                      </div>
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
                    {credentials && restoredParticipantAccess && !isOrganizerView && (
                      <section data-testid="participant-memory-card" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3">
                        <p className="text-xs font-semibold uppercase tracking-wide text-emerald-800">{pick("You're back", 'Ви знову тут')}</p>
                        <p className="mt-1 text-sm text-emerald-900">
                          {pick('We restored your previous vote on this device.', 'Ми відновили ваш попередній голос на цьому пристрої.')}
                        </p>
                      </section>
                    )}
                    {joinPasscodeCard}
                    {joinNotificationCard}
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
                                `Recommendations unlock after ${recommendationVoteThreshold} votes. Current responses: ${participantCount}.`,
                                `Рекомендації з’являться після ${recommendationVoteThreshold} голосів. Поточних відповідей: ${participantCount}.`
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
                              <div className="flex flex-col items-end gap-1">
                                <span className="rounded-full border border-emerald-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-emerald-700" title={pick('Fit = (can make + half of if-needed) ÷ total participants', 'Підходить = (можуть + половина якщо потрібно) ÷ всього учасників')}>
                                  {pick('Fit', 'Підходить')}: {slot.fitPercent}%
                                </span>
                                <span className="rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-700">
                                  {slot.confidenceLabel}
                                </span>
                              </div>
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
                            <p className="mt-1 text-[11px] text-slate-500" title={pick('Risk = percentage of participants who cannot make this time', 'Ризик = відсоток учасників, які не можуть у цей час')}>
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
	                <div className="rounded-xl border border-emerald-100 bg-canvas/40 p-3">
	                  {shouldHideJoinNameField ? (
	                    !credentials && !joinNotificationError ? (
	                      <p id="join-name-help" className="text-xs text-slate-600">
	                        {pick('Tap any slot to start voting.', 'Оберіть будь-який слот, щоб почати голосування.')}
	                      </p>
	                    ) : null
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
	                  {!credentials && !isOrganizerView && (view.event.require_contact || view.event.require_comment) && (
	                    <div className="mt-3 grid gap-2 border-t border-emerald-100 pt-3 text-xs text-slate-600">
	                      {view.event.require_contact && (
	                        <label className="grid gap-1">
	                          <span className="font-semibold text-slate-700">
	                            {view.event.contact_label || pick('Contact', 'Контакт')}
	                          </span>
	                          <input
	                            value={contactDraft}
	                            onChange={(e) => {
	                              setContactDraft(e.target.value);
	                              if (joinContactError && e.target.value.trim()) {
	                                setJoinContactError(null);
	                              }
	                            }}
	                            className={`h-9 w-full rounded-lg border px-3 text-sm outline-none focus:border-accent ${
	                              joinContactError ? 'border-rose-400 focus:border-rose-500' : 'border-emerald-200'
	                            }`}
	                            placeholder={pick('Email, WhatsApp, phone', 'Email, WhatsApp, телефон')}
	                          />
	                          {contactDraft.trim() && /email/i.test(view.event.contact_label || '') && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactDraft.trim()) && (
	                            <p className="text-[11px] text-amber-600">{pick('This doesn\'t look like a valid email address', 'Це не схоже на правильну email-адресу')}</p>
	                          )}
	                        </label>
	                      )}
	                      {view.event.require_comment && (
	                        <label className="grid gap-1">
	                          <span className="font-semibold text-slate-700">
	                            {view.event.comment_label || pick('Note to organizer', 'Нотатка організатору')}
	                          </span>
	                          <textarea
	                            value={noteDraft}
	                            onChange={(e) => {
	                              setNoteDraft(e.target.value);
	                              if (joinNoteError && e.target.value.trim()) {
	                                setJoinNoteError(null);
	                              }
	                            }}
	                            className={`min-h-[70px] w-full rounded-lg border px-3 py-2 text-sm outline-none focus:border-accent ${
	                              joinNoteError ? 'border-rose-400 focus:border-rose-500' : 'border-emerald-200'
	                            }`}
	                            placeholder={pick('Short note for the organizer', 'Коротка нотатка для організатора')}
	                          />
	                        </label>
	                      )}
	                    </div>
	                  )}
	                  {showJoinSectionTimezone && (
	                    <div className="mt-3">{openParticipantTimezonePanel}</div>
                    )}
	                  {(joinNameError || joinContactError || joinNoteError || joinNotificationError || joinPasscodeError || nameSaveError) && (
	                    <p id={joinNameError ? 'join-name-error' : undefined} className="mt-2 text-xs text-rose-700">
	                      {joinNameError
	                        ? pick('Name is required before selecting a time.', 'Імʼя потрібно вказати перед вибором часу.')
	                        : joinContactError || joinNoteError || joinNotificationError || joinPasscodeError || nameSaveError}
	                    </p>
	                  )}
	                  {!shouldHideJoinNameField && !credentials && !isOrganizerView && !joinNameError && !joinContactError && !joinNoteError && !joinNotificationError && !joinPasscodeError && !nameSaveError && (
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

              {showParticipantMobileGridHint && (
                <p className="px-1 text-xs text-slate-600">
                  {pick('Tap any slot to start voting.', 'Оберіть будь-який слот, щоб почати голосування.')}
                </p>
              )}

              {showFirstTimeVoteHint && (
                <p className="rounded-xl border border-emerald-100 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-panel">
                  {pick(
                    'Start here: tap any slot. Votes save automatically.',
                    'Почніть тут: натисніть будь-який слот. Голоси зберігаються автоматично.'
                  )}
                </p>
              )}

              {isOrganizerView && !view.event.is_locked && (
                <div className="flex flex-wrap items-center gap-2 rounded-xl border border-emerald-100 bg-white p-2 text-[11px] text-slate-700 shadow-panel">
                  <span className="max-w-full truncate rounded-full border border-emerald-100 bg-canvas/60 px-2 py-0.5">
                    {pick('Event timezone', 'Часовий пояс події')}: <span className="font-semibold">{view.event.event_timezone}</span>
                  </span>
                </div>
              )}

              {gridSurface}
            </div>

          </section>
        ) : null}

        {isParticipantMobileLayout && participantMobileOptionsPanel}
        {isParticipantMobileLayout && participantEventsPanel}

        {prioritizeOrganizerMobileGrid && organizerOverviewPanel}
        {prioritizeOrganizerMobileGrid && organizerStatusPanel}
        {prioritizeOrganizerMobileGrid && organizerToolsPanel}
        {prioritizeOrganizerMobileGrid && organizerEventsPanel}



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
                        `Recommendations unlock after ${recommendationVoteThreshold} votes. Current responses: ${participantCount}.`,
                        `Рекомендації з’являться після ${recommendationVoteThreshold} голосів. Поточних відповідей: ${participantCount}.`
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
                  {pick('Export the current response summary as PNG.', 'Експортуйте поточний підсумок відповідей у PNG.')}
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
                  : pick('Share results PNG', 'Поділитися PNG')}
              </button>
            </div>
            {resultsExportStatus === 'done' && (
              <p className="mt-2 text-xs text-emerald-700">
                {pick('PNG downloaded.', 'PNG завантажено.')}
              </p>
            )}
            {resultsExportStatus === 'error' && (
              <p className="mt-2 text-xs text-rose-700">{pick('Failed to export PNG.', 'Не вдалося експортувати PNG.')}</p>
            )}
          </section>
        )}

        {isOrganizerView && !view.event.is_locked && slotVotersPanel}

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

        <MobileActionBar
          hidden={!showMobileActionBar}
          primaryLabel={mobilePrimaryLabel}
          primaryAction={() => {
            if (isOrganizerView) {
              void onOrganizerPrimaryShareAction();
              return;
            }
            void onNativeShare();
          }}
          secondaryLabel={mobileSecondaryLabel}
          secondaryAction={() => {
            if (isOrganizerView && votingOpen && recommendationsReady) {
              setShowFinalizeMode(true);
              return;
            }
            if (primaryCalendarHref) {
              window.open(primaryCalendarHref, '_blank', 'noopener,noreferrer');
            }
          }}
          statusText={shareStatus === 'copied' ? pick('Link copied', 'Посилання скопійовано') : undefined}
        />
      </div>
      <ConfirmDialog
        open={confirmDialog !== null}
        title={confirmDialog?.title ?? ''}
        message={confirmDialog?.message ?? ''}
        confirmLabel={confirmDialog?.confirmLabel}
        destructive={confirmDialog?.destructive}
        onConfirm={() => confirmDialog?.onConfirm()}
        onCancel={() => setConfirmDialog(null)}
      />
      {saving && (
        <div role="status" aria-live="polite" className="fixed bottom-20 left-1/2 z-50 -translate-x-1/2 rounded-xl border border-emerald-200 bg-white px-4 py-2 text-sm font-semibold text-slate-600 shadow-panel sm:bottom-6">
          {pick('Saving...', 'Збереження...')}
        </div>
      )}
      <Toast message={pick('Saved ✓', 'Збережено ✓')} visible={showSavedToast} onDismiss={dismissSavedToast} />
    </main>
  );
}
