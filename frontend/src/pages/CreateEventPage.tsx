import { FormEvent, Suspense, lazy, useCallback, useEffect, useId, useMemo, useRef, useState, type ComponentType } from 'react';
import { Link, useNavigate } from 'react-router-dom';

import {
  createEvent,
  createTelegramEvent,
  deleteEvent,
  getTelegramSetup,
  getEventSlugAvailability,
  getTemplates,
  hideParticipantEvent
} from '../api/client';
import { DeferredMount } from '../components/DeferredMount';
import { FooterMetaLinks } from '../components/FooterMetaLinks';
import { preloadTimezoneSelect } from '../components/LazyTimezoneSelect';
import { MobileActionBar } from '../components/MobileActionBar';
import { trackApiError, trackEvent } from '../lib/analytics';
import { getExperimentVariant } from '../lib/experiments';
import { getIntlLocale, type Locale, useI18n } from '../lib/i18n';
import { buildInviteText } from '../lib/invite';
import { parseProposedSlotKey } from '../lib/proposed-slots';
import {
  loadOrganizerEvents,
  loadParticipantCredentials,
  loadParticipantEvents,
  removeOrganizerEvent,
  removeParticipantEvent,
  saveOrganizerAccessHint,
  saveOrganizerEvent,
  saveOrganizerToken,
  saveParticipantEvent,
} from '../lib/sessionStore';
import { detectTimezone, detectTimezoneWithFallback, type TimezoneDetection } from '../lib/timezone-detect';
import { useTurnstile } from '../lib/useTurnstile';
import { closeTelegram, isTelegram, shareInTelegram, telegramHaptic, telegramInitData, telegramSetupId } from '../lib/telegram';
import { useMediaQuery } from '../lib/useMediaQuery';
import { useDialogA11y } from '../lib/useDialogA11y';
import { useStoredEvents } from '../hooks/useStoredEvents';
import type { TemplateSummary } from '../types/api';

// Local calendar date (YYYY-MM-DD) on the user's device. Never derive date keys from
// toISOString(): that is UTC and shifts the day for everyone not at UTC+0.
function toLocalISODate(value: Date): string {
  const y = value.getFullYear();
  const m = String(value.getMonth() + 1).padStart(2, '0');
  const d = String(value.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function todayISO(): string {
  return toLocalISODate(new Date());
}

const WEEKDAYS = [1, 2, 3, 4, 5, 6, 0];

const DURATION_MINUTE_OPTIONS = [0, 15, 30, 45];
const DEFAULT_SLOT_DURATION_MINUTES = 30;
const DEFAULT_SLOT_GRANULARITY_MINUTES = 30;
const SLOT_GRANULARITY_OPTIONS = [15, 30, 60] as const;
const MIN_SLOT_DURATION_MINUTES = 15;
const MAX_SLOT_DURATION_MINUTES = 1440;
const MAX_RANGE_END_MINUTES = 24 * 60;
const DEFAULT_VISIBLE_START = '08:00';
const DEFAULT_VISIBLE_END = '20:00';

/** The day a new one-time poll starts with: today while the default window still has a
 * slot left, otherwise tomorrow, so a late-evening create never offers hours already past. */
function defaultOneTimeDayISO(now = new Date()): string {
  const [endH, endM] = DEFAULT_VISIBLE_END.split(':').map(Number);
  const minutesNow = now.getHours() * 60 + now.getMinutes();
  if (minutesNow + DEFAULT_SLOT_DURATION_MINUTES <= endH * 60 + endM) {
    return toLocalISODate(now);
  }
  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  return toLocalISODate(tomorrow);
}
const SLOT_KEY_SEP = '__';
const CUSTOM_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const DEFAULT_RECURRING_WEEKDAYS = [1, 2, 3, 4, 5] as const;
type CreatePlanningMode = 'simple' | 'advanced';
type SlugAvailabilityState = 'idle' | 'checking' | 'available' | 'taken' | 'invalid' | 'error';
type SharePrimaryActionVariant = 'copy_link' | 'share' | 'email';
type TimezoneSelectComponent = ComponentType<{
  value: string;
  onChange: (value: string) => void;
  id?: string;
  autoOpen?: boolean;
  onAutoOpenConsumed?: () => void;
}>;

let proposedSlotsPickerLoader: Promise<typeof import('../components/ProposedSlotsPicker')> | null = null;

function scheduleIdlePrefetch(task: () => void): () => void {
  const browserWindow = typeof window === 'undefined' ? null : window;
  if (!browserWindow) {
    return () => undefined;
  }
  if ('requestIdleCallback' in browserWindow) {
    const id = browserWindow.requestIdleCallback(task, { timeout: 1500 });
    return () => browserWindow.cancelIdleCallback(id);
  }
  const id = globalThis.setTimeout(task, 900);
  return () => globalThis.clearTimeout(id);
}

function loadTimezoneSelect(): Promise<TimezoneSelectComponent> {
  return preloadTimezoneSelect();
}

function loadProposedSlotsPicker(): Promise<typeof import('../components/ProposedSlotsPicker')> {
  if (!proposedSlotsPickerLoader) {
    proposedSlotsPickerLoader = import('../components/ProposedSlotsPicker');
  }
  return proposedSlotsPickerLoader;
}

const LazyProposedSlotsPicker = lazy(() =>
  loadProposedSlotsPicker().then((module) => ({ default: module.ProposedSlotsPicker }))
);

function isMissingEventError(error: string | null): boolean {
  if (!error) {
    return false;
  }
  const normalized = error.toLowerCase();
  return normalized.includes('not found') || normalized.includes('deleted') || normalized.includes('expired');
}

function formatOneTimeDay(day: string, locale: Locale): string {
  const date = new Date(`${day}T00:00:00`);
  return new Intl.DateTimeFormat(getIntlLocale(locale), {
    weekday: 'short',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(date);
}

function formatDurationLabel(totalMinutes: number): string {
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours > 0 && minutes > 0) {
    return `${hours}h ${minutes}m`;
  }
  if (hours > 0) {
    return `${hours}h`;
  }
  return `${minutes}m`;
}

function formatMonthLabel(value: Date, locale: Locale): string {
  return new Intl.DateTimeFormat(getIntlLocale(locale), { month: 'long', year: 'numeric' }).format(value);
}

function startOfMonth(value: Date): Date {
  return new Date(value.getFullYear(), value.getMonth(), 1);
}

function addMonths(value: Date, offset: number): Date {
  return new Date(value.getFullYear(), value.getMonth() + offset, 1);
}

function toISODate(value: Date): string {
  return toLocalISODate(value);
}

function computeRecurringReferenceDateRange(weekdays: number[]): { startDate: string; endDate: string } | null {
  if (weekdays.length === 0) {
    return null;
  }
  const referenceMonday = new Date('2026-01-05T00:00:00');
  const dayDates = weekdays
    .map((weekday) => {
      const offsetFromMonday = (weekday + 6) % 7;
      return new Date(referenceMonday.getFullYear(), referenceMonday.getMonth(), referenceMonday.getDate() + offsetFromMonday);
    })
    .sort((a, b) => a.getTime() - b.getTime());
  return {
    startDate: toISODate(dayDates[0]),
    endDate: toISODate(dayDates[dayDates.length - 1])
  };
}

function areSlotSetsEqual(a: Set<string>, b: Set<string>): boolean {
  if (a.size !== b.size) {
    return false;
  }
  for (const value of a) {
    if (!b.has(value)) {
      return false;
    }
  }
  return true;
}

function parseTimeToMinutes(value: string): number | null {
  const [hRaw, mRaw] = value.split(':');
  const hours = Number.parseInt(hRaw || '', 10);
  const minutes = Number.parseInt(mRaw || '', 10);
  if (Number.isNaN(hours) || Number.isNaN(minutes)) {
    return null;
  }
  if (hours === 24 && minutes === 0) {
    return 24 * 60;
  }
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) {
    return null;
  }
  return hours * 60 + minutes;
}

function formatMinutesToHHMM(value: number): string {
  const clamped = Math.max(0, Math.min(MAX_RANGE_END_MINUTES, value));
  const hours = Math.floor(clamped / 60);
  const minutes = clamped % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

function normalizeCustomSlugInput(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+/, '')
    .replace(/-+$/, '')
    .slice(0, 64);
}

function isValidCustomSlug(value: string): boolean {
  return value.length >= 3 && value.length <= 64 && CUSTOM_SLUG_PATTERN.test(value);
}

function DeferredTimezoneSelect({
  value,
  onChange,
  id
}: {
  value: string;
  onChange: (value: string) => void;
  id?: string;
}) {
  const [EnhancedTimezoneSelect, setEnhancedTimezoneSelect] = useState<TimezoneSelectComponent | null>(null);
  const [openOnReady, setOpenOnReady] = useState(false);
  const loadStartedRef = useRef(false);
  const loadedComponentRef = useRef<TimezoneSelectComponent | null>(null);

  const preloadEnhancedPicker = () => {
    if (!loadStartedRef.current) {
      loadStartedRef.current = true;
      void loadTimezoneSelect().then((component) => {
        loadedComponentRef.current = component;
      });
    }
  };

  const activateEnhancedPicker = () => {
    setOpenOnReady(true);
    if (loadedComponentRef.current) {
      setEnhancedTimezoneSelect(() => loadedComponentRef.current);
      return;
    }
    preloadEnhancedPicker();
    void loadTimezoneSelect().then((component) => {
      loadedComponentRef.current = component;
      setEnhancedTimezoneSelect(() => component);
    });
  };

  useEffect(() => {
    if (!EnhancedTimezoneSelect || !openOnReady || typeof window === 'undefined' || !id) {
      return;
    }
    let frameId = 0;
    let cancelled = false;
    const tryOpen = () => {
      if (cancelled) {
        return;
      }
      const trigger = document.getElementById(id);
      if (!(trigger instanceof HTMLButtonElement) || !trigger.getAttribute('aria-controls')) {
        frameId = window.requestAnimationFrame(tryOpen);
        return;
      }
      trigger.click();
      setOpenOnReady(false);
    };
    frameId = window.requestAnimationFrame(tryOpen);
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(frameId);
    };
  }, [EnhancedTimezoneSelect, id, openOnReady]);

  if (!EnhancedTimezoneSelect) {
    return (
      <button
        id={id}
        type="button"
        aria-haspopup="dialog"
        aria-expanded="false"
        onFocus={preloadEnhancedPicker}
        onMouseEnter={preloadEnhancedPicker}
        onTouchStart={preloadEnhancedPicker}
        onClick={activateEnhancedPicker}
        className="inline-flex h-11 w-full items-center justify-between rounded-2xl border border-slate-300 bg-white px-3 text-left text-sm text-ink shadow-sm outline-none transition focus:border-accent"
      >
        <span className="truncate">{value}</span>
        <span aria-hidden="true" className="text-slate-500">
          ▾
        </span>
      </button>
    );
  }

  return (
    <EnhancedTimezoneSelect
      value={value}
      onChange={onChange}
      id={id}
      autoOpen={openOnReady}
      onAutoOpenConsumed={() => setOpenOnReady(false)}
    />
  );
}

const DISCORD_SETUP_KEY = 'wwm.discordSetup';

function readDiscordSetup(): { id: string; title: string } | null {
  try {
    const params = new URLSearchParams(window.location.search);
    const id = params.get('discord_setup');
    if (id && /^[A-Za-z0-9_-]{16,32}$/.test(id)) {
      const setup = { id, title: (params.get('title') || '').slice(0, 100) };
      window.sessionStorage.setItem(DISCORD_SETUP_KEY, JSON.stringify(setup));
      return setup;
    }
    const stored = JSON.parse(window.sessionStorage.getItem(DISCORD_SETUP_KEY) || 'null');
    return stored && typeof stored.id === 'string' ? { id: stored.id, title: String(stored.title || '') } : null;
  } catch {
    return null;
  }
}

function clearDiscordSetup() {
  try {
    window.sessionStorage.removeItem(DISCORD_SETUP_KEY);
  } catch {
    // Storage blocked: nothing kept, nothing to clear.
  }
}

export function CreateEventPage() {
  const { locale, pick } = useI18n();
  const { runChallenge: runCreateChallenge } = useTurnstile('create_event');
  const navigate = useNavigate();
  const createdSectionRef = useRef<HTMLElement | null>(null);
  const copyLinkButtonRef = useRef<HTMLButtonElement | null>(null);
  const errorRef = useRef<HTMLParagraphElement | null>(null);
  const createdQrDialogRef = useRef<HTMLDivElement | null>(null);
  const createdQrCloseRef = useRef<HTMLButtonElement | null>(null);
  const createStartedTrackedRef = useRef(false);
  const initialTimezoneDetection = useMemo(() => detectTimezone(), []);
  const [timezoneDetection, setTimezoneDetection] = useState<TimezoneDetection>(initialTimezoneDetection);
  const [timezoneTouched, setTimezoneTouched] = useState(false);
  // Opened from a Discord /whenwemeet "Set up" link (functions/api/discord.js). Kept for the
  // tab's life, so a reload before Create still posts to the channel.
  const [discordSetup, setDiscordSetup] = useState(readDiscordSetup);
  const [postedToDiscord, setPostedToDiscord] = useState(false);
  const [title, setTitle] = useState(() => discordSetup?.title || '');
  // Opened from a /whenwemeet card in a group: fill in the title typed there. Only the person
  // who typed the command may use the card; anyone else gets the server's explanation.
  useEffect(() => {
    const setupId = telegramSetupId();
    if (!isTelegram() || !setupId) return;
    let cancelled = false;
    getTelegramSetup(telegramInitData(), setupId)
      .then((setup) => {
        if (!cancelled && setup.title) setTitle((current) => current || setup.title);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      cancelled = true;
    };
  }, []);
  const [eventType, setEventType] = useState<'one_time' | 'recurring'>('one_time');
  const [anonymousMode, setAnonymousMode] = useState(false);
  const [requireContact, setRequireContact] = useState(false);
  const [contactLabel, setContactLabel] = useState('');
  const [requireComment, setRequireComment] = useState(false);
  const [commentLabel, setCommentLabel] = useState('');
  const [slotDurationMinutes, setSlotDurationMinutes] = useState(DEFAULT_SLOT_DURATION_MINUTES);
  const [slotGranularityMinutes, setSlotGranularityMinutes] = useState<number>(DEFAULT_SLOT_GRANULARITY_MINUTES);
  const [allDayDuration, setAllDayDuration] = useState(false);
  const [slotRangeStart, setSlotRangeStart] = useState(DEFAULT_VISIBLE_START);
  const [slotRangeEnd, setSlotRangeEnd] = useState(DEFAULT_VISIBLE_END);
  const [eventTimezone, setEventTimezone] = useState(initialTimezoneDetection.timezone);
  const isMobileWizard = useMediaQuery('(max-width: 768px)');
  const [oneTimeDays, setOneTimeDays] = useState<string[]>(() => [defaultOneTimeDayISO()]);
  const [calendarMonth, setCalendarMonth] = useState<Date>(() => startOfMonth(new Date(`${defaultOneTimeDayISO()}T00:00:00`)));
  const [oneTimeDayNotice, setOneTimeDayNotice] = useState<string | null>(null);
  const oneTimeDayNoticeTimerRef = useRef<number | null>(null);
  const [highlightOneTimeDay, setHighlightOneTimeDay] = useState<string | null>(null);
  const highlightDayTimerRef = useRef<number | null>(null);
  const [recurringWeekdays, setRecurringWeekdays] = useState<number[]>([...DEFAULT_RECURRING_WEEKDAYS]);
  const [selectedSlots, setSelectedSlots] = useState<Set<string>>(new Set());
  const [mobileSpecificTimesExpanded, setMobileSpecificTimesExpanded] = useState(false);
  const [slotPickerRevision, setSlotPickerRevision] = useState(0);
  const [customSlugInput, setCustomSlugInput] = useState('');
  const [accessPasscodeInput, setAccessPasscodeInput] = useState('');
  const [customSlugAvailabilityState, setCustomSlugAvailabilityState] = useState<SlugAvailabilityState>('idle');
  const [customSlugAvailabilityMessage, setCustomSlugAvailabilityMessage] = useState<string | null>(null);
  const [showTemplateSheet, setShowTemplateSheet] = useState(false);
  const templateSheetRef = useRef<HTMLElement | null>(null);
  const templateSheetCloseRef = useRef<HTMLButtonElement | null>(null);
  const [showSecondaryCreateAids, setShowSecondaryCreateAids] = useState(false);
  const showTemplateLibrary = false;

  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [created, setCreated] = useState<{
    slug: string;
    share_url: string;
    organizer_token: string;
  } | null>(null);
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'error'>('idle');
  const [showCreatedQR, setShowCreatedQR] = useState(false);
  const [createdQrDataUrl, setCreatedQrDataUrl] = useState<string | null>(null);
  const [advancedSettingsOpen, setAdvancedSettingsOpen] = useState(false);
  const [recoveryStatus, setRecoveryStatus] = useState<{ tone: 'success' | 'error'; message: string } | null>(null);
  const [templates, setTemplates] = useState<TemplateSummary[]>([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string | null>(null);
  const [createdFromTemplateName, setCreatedFromTemplateName] = useState<string | null>(null);
  const { organizerEvents, participantEvents, refreshStoredEvents } = useStoredEvents('');
  const weekdayOrder = useMemo(() => new Map(WEEKDAYS.map((day, index) => [day, index])), []);
  const dateControlsRef = useRef<HTMLDivElement | null>(null);
  const advancedSettingsRef = useRef<HTMLDivElement | null>(null);
  const isWorkspaceDesktop = !isMobileWizard;
  const shouldDeferAvailabilityGrid = !isWorkspaceDesktop;
  const inTelegram = isTelegram();
  const showCreatedDesktopBoard = Boolean(created) && !isMobileWizard;
  const nativeSharePrimary = isMobileWizard && typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  const isSimplePlanningMode = true;
  const showQuickAvailabilityBlocks = false;
  const showAdvancedAvailabilityEditor = true;
  const effectivePlanningMode: CreatePlanningMode =
    customSlugInput.trim() ||
    accessPasscodeInput.trim() ||
    anonymousMode ||
    slotGranularityMinutes !== DEFAULT_SLOT_GRANULARITY_MINUTES ||
    allDayDuration
      ? 'advanced'
      : 'simple';
  const createSharePrimaryVariant = useMemo<SharePrimaryActionVariant>(
    () => getExperimentVariant('create_share_primary_action', ['copy_link', 'share', 'email']),
    []
  );
  const advancedSettingsPanelId = useId();
  const availabilityEditorLayoutClass = isMobileWizard ? 'grid gap-2' : 'grid gap-3';
  const showTemplateSheetDialog = showTemplateLibrary && showTemplateSheet && templates.length > 0;
  const selectedChoiceClass =
    'border-accent bg-accent text-white shadow-[0_10px_24px_rgba(15,118,110,0.18)]';
  const unselectedChoiceClass = 'border-slate-300 bg-white text-slate-700 hover:border-slate-400';
  const primaryActionClass =
    'inline-flex items-center justify-center rounded-xl bg-accent px-4 font-semibold text-white transition hover:bg-[#0c675f] disabled:opacity-60';
  const secondaryActionClass =
    'inline-flex items-center justify-center rounded-xl border border-slate-300 bg-white px-4 font-semibold text-ink transition hover:border-slate-400 hover:bg-slate-50';
  const weekdayLabel = (weekday: number): string => {
    switch (weekday) {
      case 0:
        return pick('Sun', 'Нд');
      case 1:
        return pick('Mon', 'Пн');
      case 2:
        return pick('Tue', 'Вт');
      case 3:
        return pick('Wed', 'Ср');
      case 4:
        return pick('Thu', 'Чт');
      case 5:
        return pick('Fri', 'Пт');
      default:
        return pick('Sat', 'Сб');
    }
  };

  useEffect(() => {
    if (created) {
      return;
    }
    return scheduleIdlePrefetch(() => {
      void loadTimezoneSelect();
      void loadProposedSlotsPicker();
    });
  }, [created]);

  const calendarWeeks = useMemo(() => {
    const monthStart = startOfMonth(calendarMonth);
    const year = monthStart.getFullYear();
    const month = monthStart.getMonth();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const startOffset = (monthStart.getDay() + 6) % 7;
    const totalCells = startOffset + daysInMonth;
    const rows = Math.ceil(totalCells / 7);
    const cells = Array.from({ length: rows * 7 }, (_, index) => {
      const dayNumber = index - startOffset + 1;
      if (dayNumber <= 0 || dayNumber > daysInMonth) {
        return null;
      }
      const date = new Date(year, month, dayNumber);
      return toISODate(date);
    });
    return { cells, rows };
  }, [calendarMonth]);

  const closeTemplateSheet = useCallback(() => {
    setShowTemplateSheet(false);
  }, []);
  const closeCreatedQR = useCallback(() => {
    setShowCreatedQR(false);
  }, []);

  useDialogA11y(showTemplateSheetDialog, templateSheetRef, closeTemplateSheet, {
    initialFocusRef: templateSheetCloseRef
  });
  useDialogA11y(showCreatedQR, createdQrDialogRef, closeCreatedQR, {
    initialFocusRef: createdQrCloseRef
  });

  useEffect(() => {
    if (!created) {
      return;
    }
    trackEvent('ui_experiment_exposed', {
      poll_id: created.slug,
      experiment: 'create_share_primary_action',
      variant: createSharePrimaryVariant,
      surface: 'create_end'
    });
  }, [createSharePrimaryVariant, created]);

  const clearOverlay = () => undefined;

  const createPageTrackedRef = useRef(false);
  useEffect(() => {
    if (createPageTrackedRef.current) {
      return;
    }
    createPageTrackedRef.current = true;
    trackEvent('create_page_view', {
      default_mode: eventType,
      planning_mode: isSimplePlanningMode ? 'simple' : 'advanced'
    });
  }, [eventType, isSimplePlanningMode]);

  const onEventTimezoneChange = (nextTimezone: string) => {
    clearOverlay();
    setTimezoneTouched(true);
    setEventTimezone(nextTimezone);
    trackEvent('timezone_changed', {
      scope: 'event_timezone',
      source: 'manual'
    });
    trackEvent('create_component_used', {
      component: 'timezone_select',
      action: 'change'
    });
  };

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
        setEventTimezone(detected.timezone);
      }
    });
    return () => {
      active = false;
    };
  }, [initialTimezoneDetection.detected, timezoneTouched]);



  useEffect(() => {
    if (!showTemplateLibrary) {
      setTemplates([]);
      return;
    }
    let active = true;
    getTemplates()
      .then((response) => {
        if (!active) {
          return;
        }
        setTemplates(response.templates || []);
      })
      .catch((err) => {
        trackApiError('/api/templates', err);
      });
    return () => {
      active = false;
    };
  }, [showTemplateLibrary]);

  useEffect(() => {
    const next = customSlugInput.trim();
    if (!next) {
      setCustomSlugAvailabilityState('idle');
      setCustomSlugAvailabilityMessage(null);
      return;
    }
    if (!isValidCustomSlug(next)) {
      setCustomSlugAvailabilityState('invalid');
      setCustomSlugAvailabilityMessage(
        pick(
          'Use 3-64 chars: lowercase letters, numbers, and hyphens only.',
          'Використайте 3-64 символи: малі літери, цифри та дефіси.'
        )
      );
      return;
    }
    let active = true;
    setCustomSlugAvailabilityState('checking');
    setCustomSlugAvailabilityMessage(pick('Checking availability...', 'Перевіряємо доступність...'));
    const timer = window.setTimeout(() => {
      getEventSlugAvailability(next)
        .then((response) => {
          if (!active) {
            return;
          }
          if (response.available) {
            setCustomSlugAvailabilityState('available');
            setCustomSlugAvailabilityMessage(pick('This URL is available.', 'Ця URL-назва доступна.'));
            return;
          }
          setCustomSlugAvailabilityState('taken');
          setCustomSlugAvailabilityMessage(pick('This URL is already taken.', 'Ця URL-назва вже зайнята.'));
        })
        .catch((err) => {
          trackApiError('/api/events/slug-availability', err);
          if (!active) {
            return;
          }
          setCustomSlugAvailabilityState('error');
          setCustomSlugAvailabilityMessage(err instanceof Error ? err.message : pick('Failed to check slug.', 'Не вдалося перевірити назву URL.'));
        });
    }, 280);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [customSlugInput, pick]);

  const dayColumns = useMemo(() => {
    if (eventType === 'one_time') {
      return oneTimeDays
        .slice()
        .sort((a, b) => a.localeCompare(b))
        .map((day) => ({ key: day, label: formatOneTimeDay(day, locale) }));
    }
    return recurringWeekdays
      .slice()
      .sort((a, b) => (weekdayOrder.get(a) ?? 0) - (weekdayOrder.get(b) ?? 0))
      .map((weekday) => ({ key: String(weekday), label: weekdayLabel(weekday) }));
  }, [eventType, locale, oneTimeDays, recurringWeekdays, weekdayOrder]);
  const isImplicitAnyTime = selectedSlots.size === 0;
  const shouldShowCollapsedMobileAnyTimeCard =
    isMobileWizard &&
    !mobileSpecificTimesExpanded &&
    !allDayDuration &&
    isImplicitAnyTime &&
    dayColumns.length > 0;

  const slotDurationHours = Math.floor(slotDurationMinutes / 60);
  const slotDurationRemainder = slotDurationMinutes % 60;
  const slotWindowMinutes = useMemo(() => {
    const start = parseTimeToMinutes(slotRangeStart);
    const end = parseTimeToMinutes(slotRangeEnd);
    if (start === null || end === null || end <= start) {
      return 0;
    }
    return end - start;
  }, [slotRangeEnd, slotRangeStart]);
  const maxSlotDurationMinutes = useMemo(() => {
    if (slotWindowMinutes < MIN_SLOT_DURATION_MINUTES) {
      return MIN_SLOT_DURATION_MINUTES;
    }
    const byStep = Math.floor(slotWindowMinutes / MIN_SLOT_DURATION_MINUTES) * MIN_SLOT_DURATION_MINUTES;
    return Math.max(MIN_SLOT_DURATION_MINUTES, Math.min(MAX_SLOT_DURATION_MINUTES, byStep));
  }, [slotWindowMinutes]);
  const maxDurationHours = Math.floor(maxSlotDurationMinutes / 60);
  const hourOptions = useMemo(() => Array.from({ length: maxDurationHours + 1 }, (_, hour) => hour), [maxDurationHours]);
  const effectiveSlotDurationMinutes = allDayDuration ? maxSlotDurationMinutes : slotDurationMinutes;
  const allDayDurationLabel = pick('Entire day', 'Весь день');
  const minuteOptions = useMemo(
    () =>
      DURATION_MINUTE_OPTIONS.filter((minute) => {
        const totalMinutes = slotDurationHours * 60 + minute;
        return totalMinutes >= MIN_SLOT_DURATION_MINUTES && totalMinutes <= maxSlotDurationMinutes;
      }),
    [maxSlotDurationMinutes, slotDurationHours]
  );
  const slotRowCount = useMemo(() => {
    const rows = Math.floor(slotWindowMinutes / slotGranularityMinutes);
    return Math.max(1, rows);
  }, [slotGranularityMinutes, slotWindowMinutes]);
  const gridPlaceholderHeight = useMemo(() => {
    const headerAllowance = isWorkspaceDesktop ? 132 : 118;
    const rowHeight = isWorkspaceDesktop ? 32 : 30;
    const legendAllowance = 68;
    const estimated = headerAllowance + legendAllowance + slotRowCount * rowHeight;
    return Math.min(isWorkspaceDesktop ? 1080 : 760, Math.max(360, estimated));
  }, [isWorkspaceDesktop, slotRowCount]);

  useEffect(() => {
    if (slotDurationMinutes <= maxSlotDurationMinutes) {
      return;
    }
    setSlotDurationMinutes(maxSlotDurationMinutes);
    setSelectedSlots(new Set());
    setSlotPickerRevision((prev) => prev + 1);
    clearOverlay();
  }, [maxSlotDurationMinutes, slotDurationMinutes]);

  useEffect(() => {
    if (!allDayDuration) {
      return;
    }
    const next = new Set(dayColumns.map((day) => `${day.key}${SLOT_KEY_SEP}${slotRangeStart}`));
    setSelectedSlots((previous) => (areSlotSetsEqual(previous, next) ? previous : next));
  }, [allDayDuration, dayColumns, slotRangeStart]);

  useEffect(() => {
    if (selectedSlots.size > 0) {
      setMobileSpecificTimesExpanded(true);
    }
  }, [selectedSlots.size]);

  useEffect(() => {
    if (templates.length === 0) {
      setShowTemplateSheet(false);
    }
  }, [templates.length]);

  useEffect(() => {
    if (!created) {
      return;
    }
    setShowSecondaryCreateAids(true);
    const focusAtCreate = document.activeElement;
    const handle = window.setTimeout(() => {
      // Never move the user: if they already focused something else (e.g. opened the QR
      // code), leave scroll and focus where they are.
      const active = document.activeElement;
      if (active !== focusAtCreate && active !== document.body && active !== null) {
        return;
      }
      createdSectionRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
      copyLinkButtonRef.current?.focus();
    }, 120);
    return () => window.clearTimeout(handle);
  }, [created]);

  useEffect(() => {
    if (showSecondaryCreateAids || created) {
      return;
    }
    const onScroll = () => {
      if (window.scrollY > 320) {
        setShowSecondaryCreateAids(true);
      }
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [created, showSecondaryCreateAids]);

  function setSlotDuration(nextHours: number, nextMinutes: number) {
    let hours = Math.max(0, Math.min(maxDurationHours, nextHours));
    let minutes = DURATION_MINUTE_OPTIONS.includes(nextMinutes) ? nextMinutes : 0;

    let total = hours * 60 + minutes;
    if (total < MIN_SLOT_DURATION_MINUTES) {
      total = MIN_SLOT_DURATION_MINUTES;
    }
    if (total > maxSlotDurationMinutes) {
      total = maxSlotDurationMinutes;
    }

    setSlotDurationMinutes(total);
    setSelectedSlots(new Set());
    setSlotPickerRevision((prev) => prev + 1);
    clearOverlay();
    setError(null);
  }

  function setAllDayDurationEnabled(next: boolean) {
    if (next === allDayDuration) {
      return;
    }
    clearOverlay();
    setError(null);
    setAllDayDuration(next);
  }

  function setOneTimeDayNoticeMessage(message: string | null) {
    if (oneTimeDayNoticeTimerRef.current) {
      window.clearTimeout(oneTimeDayNoticeTimerRef.current);
      oneTimeDayNoticeTimerRef.current = null;
    }
    setOneTimeDayNotice(message);
    if (message) {
      oneTimeDayNoticeTimerRef.current = window.setTimeout(() => {
        setOneTimeDayNotice(null);
      }, 2500);
    }
  }

  function setHighlightDay(day: string | null) {
    if (highlightDayTimerRef.current) {
      window.clearTimeout(highlightDayTimerRef.current);
      highlightDayTimerRef.current = null;
    }
    setHighlightOneTimeDay(day);
    if (day) {
      highlightDayTimerRef.current = window.setTimeout(() => {
        setHighlightOneTimeDay(null);
      }, 2500);
    }
  }

  function isPastOneTimeDay(day: string): boolean {
    return Boolean(day) && day < todayISO();
  }

  function toggleOneTimeDay(day: string) {
    if (isPastOneTimeDay(day)) {
      setOneTimeDayNoticeMessage(pick('Choose a future date.', 'Оберіть майбутню дату.'));
      trackEvent('create_component_used', {
        component: 'one_time_date',
        action: 'past_date'
      });
      return;
    }
    clearOverlay();
    setOneTimeDays((prev) => {
      if (prev.includes(day)) {
        trackEvent('create_component_used', {
          component: 'one_time_date',
          action: 'remove',
          value: day
        });
        return prev.filter((item) => item !== day);
      }
      if (prev.length >= 10) {
        setError(pick('One-time events support up to 10 days.', 'Одноразові події підтримують до 10 днів.'));
        trackEvent('create_component_used', {
          component: 'one_time_date',
          action: 'limit_reached'
        });
        return prev;
      }
      setError(null);
      setOneTimeDayNoticeMessage(null);
      setHighlightDay(day);
      trackEvent('create_component_used', {
        component: 'one_time_date',
        action: 'add',
        value: day
      });
      return [...prev, day].sort((a, b) => a.localeCompare(b));
    });
  }

  function applyTemplate(template: TemplateSummary) {
    clearOverlay();
    setError(null);
    setCreated(null);
    setShowTemplateSheet(false);
    setSelectedTemplateId(template.id);
    setCreatedFromTemplateName(template.name);
    setAllDayDuration(false);
    if (!title.trim()) {
      setTitle(template.suggested_title || template.name);
    }
    setEventType(template.event_type);
    if (!timezoneTouched) {
      // Keep auto-detected timezone as default unless user explicitly changes it.
      setEventTimezone(timezoneDetection.timezone);
    }
    setSlotDurationMinutes(template.slot_duration_minutes || DEFAULT_SLOT_DURATION_MINUTES);

    const nextSlots = new Set<string>();
    if (template.event_type === 'one_time') {
      const nextDays = [...new Set(template.proposed_slots.map((slot) => slot.date).filter((value): value is string => Boolean(value)))].sort((a, b) =>
        a.localeCompare(b)
      );
      setOneTimeDays(nextDays.length > 0 ? nextDays : [defaultOneTimeDayISO()]);
      if (nextDays.length > 0) {
        setCalendarMonth(startOfMonth(new Date(`${nextDays[0]}T00:00:00`)));
      }
      for (const slot of template.proposed_slots) {
        if (!slot.date || !slot.time) {
          continue;
        }
        nextSlots.add(`${slot.date}${SLOT_KEY_SEP}${slot.time}`);
      }
    } else {
      const nextWeekdays = [...new Set(template.proposed_slots.map((slot) => slot.weekday).filter((value): value is number => Number.isInteger(value)))].sort(
        (a, b) => (weekdayOrder.get(a) ?? 0) - (weekdayOrder.get(b) ?? 0)
      );
      if (nextWeekdays.length > 0) {
        setRecurringWeekdays(nextWeekdays);
      } else {
        setRecurringWeekdays([...DEFAULT_RECURRING_WEEKDAYS]);
      }
      for (const slot of template.proposed_slots) {
        if (!Number.isInteger(slot.weekday) || !slot.time) {
          continue;
        }
        nextSlots.add(`${String(slot.weekday)}${SLOT_KEY_SEP}${slot.time}`);
      }
    }
    setSelectedSlots(nextSlots);
    setSlotPickerRevision((prev) => prev + 1);
    trackEvent('template_applied', {
      template_id: template.id,
      mode: template.event_type
    });
  }

  function removeOneTimeDay(day: string) {
    clearOverlay();
    setOneTimeDays((prev) => prev.filter((item) => item !== day));
    trackEvent('create_component_used', {
      component: 'one_time_date',
      action: 'remove'
    });
    setSelectedSlots((prev) => {
      const next = new Set<string>();
      for (const key of prev) {
        const parsed = parseProposedSlotKey(key);
        if (parsed && parsed.dayKey !== day) {
          next.add(key);
        }
      }
      return next;
    });
  }

  function toggleRecurringWeekday(weekday: number) {
    clearOverlay();
    setRecurringWeekdays((prev) => {
      if (prev.includes(weekday)) {
        trackEvent('create_component_used', {
          component: 'recurring_weekday',
          action: 'remove',
          value: weekday
        });
        return prev.filter((value) => value !== weekday);
      }
      trackEvent('create_component_used', {
        component: 'recurring_weekday',
        action: 'add',
        value: weekday
      });
      return [...prev, weekday].sort((a, b) => (weekdayOrder.get(a) ?? 0) - (weekdayOrder.get(b) ?? 0));
    });
    setSelectedSlots((prev) => {
      const dayKey = String(weekday);
      const next = new Set<string>();
      for (const key of prev) {
        const parsed = parseProposedSlotKey(key);
        if (parsed && parsed.dayKey !== dayKey) {
          next.add(key);
        }
      }
      return next;
    });
  }

  function onRangeStartChanged(value: string) {
    clearOverlay();
    const nextStart = parseTimeToMinutes(value);
    const currentEnd = parseTimeToMinutes(slotRangeEnd);
    if (nextStart === null) {
      return;
    }
    let resolvedEnd = currentEnd ?? parseTimeToMinutes(DEFAULT_VISIBLE_END) ?? 20 * 60;
    if (resolvedEnd - nextStart < MIN_SLOT_DURATION_MINUTES) {
      resolvedEnd = nextStart + MIN_SLOT_DURATION_MINUTES;
    }
    if (resolvedEnd > MAX_RANGE_END_MINUTES) {
      resolvedEnd = MAX_RANGE_END_MINUTES;
    }
    setSlotRangeStart(formatMinutesToHHMM(nextStart));
    setSlotRangeEnd(formatMinutesToHHMM(resolvedEnd));
    trackEvent('create_component_used', {
      component: 'time_range',
      action: 'start_change'
    });
  }

  function onRangeEndChanged(value: string) {
    clearOverlay();
    const nextEnd = parseTimeToMinutes(value);
    const currentStart = parseTimeToMinutes(slotRangeStart);
    if (nextEnd === null) {
      return;
    }
    let resolvedStart = currentStart ?? parseTimeToMinutes(DEFAULT_VISIBLE_START) ?? 8 * 60;
    if (nextEnd - resolvedStart < MIN_SLOT_DURATION_MINUTES) {
      resolvedStart = nextEnd - MIN_SLOT_DURATION_MINUTES;
    }
    if (resolvedStart < 0) {
      resolvedStart = 0;
    }
    setSlotRangeStart(formatMinutesToHHMM(resolvedStart));
    setSlotRangeEnd(formatMinutesToHHMM(nextEnd));
    trackEvent('create_component_used', {
      component: 'time_range',
      action: 'end_change'
    });
  }

  function onCustomSlugChanged(value: string) {
    const normalized = normalizeCustomSlugInput(value.trimStart());
    setCustomSlugInput(normalized);
    if (!normalized) {
      setCustomSlugAvailabilityState('idle');
      setCustomSlugAvailabilityMessage(null);
      return;
    }
    if (!isValidCustomSlug(normalized)) {
      setCustomSlugAvailabilityState('invalid');
      setCustomSlugAvailabilityMessage(
        pick(
          'Use 3-64 chars: lowercase letters, numbers, and hyphens only.',
          'Використайте 3-64 символи: малі літери, цифри та дефіси.'
        )
      );
    }
  }

  function validateDetailsStep(): string | null {
    if (customSlugInput.trim() && !isValidCustomSlug(customSlugInput.trim())) {
      return pick(
        'Custom URL must use 3-64 lowercase letters, numbers, and hyphens.',
        'Кастомна URL-назва має містити 3-64 символи: малі літери, цифри та дефіси.'
      );
    }
    if (customSlugAvailabilityState === 'taken') {
      return pick('Custom URL is already taken.', 'Кастомна URL-назва вже зайнята.');
    }
    if (accessPasscodeInput.trim().length > 0 && accessPasscodeInput.trim().length < 8) {
      return pick('Voting passcode must be at least 8 characters.', 'Код доступу для голосування має містити щонайменше 8 символів.');
    }
    if (eventType === 'one_time' && oneTimeDays.length === 0) {
      return pick('Add at least one date for one-time events.', 'Додайте щонайменше одну дату для одноразової події.');
    }
    if (eventType === 'recurring' && recurringWeekdays.length === 0) {
      return pick('Select at least one weekday for recurring events.', 'Оберіть щонайменше один день тижня для повторюваної події.');
    }
    if (slotWindowMinutes < MIN_SLOT_DURATION_MINUTES) {
      return pick('Choose a visible time range of at least 15 minutes.', 'Оберіть видимий діапазон часу щонайменше 15 хвилин.');
    }
    if (
      effectiveSlotDurationMinutes < MIN_SLOT_DURATION_MINUTES ||
      effectiveSlotDurationMinutes > maxSlotDurationMinutes ||
      effectiveSlotDurationMinutes % MIN_SLOT_DURATION_MINUTES !== 0
    ) {
      return `${pick(
        'Event length must be in 15-minute increments and fit inside the visible range.',
        'Тривалість події має бути з кроком 15 хвилин і вміщатися у видимий діапазон.'
      )} ${slotRangeStart}-${slotRangeEnd}.`;
    }
    return null;
  }

  function validateAvailabilityStep(): string | null {
    return null;
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    if (!createStartedTrackedRef.current) {
      createStartedTrackedRef.current = true;
      trackEvent('create_started', {
        mode: eventType,
        planning_mode: effectivePlanningMode,
        timezone: eventTimezone,
      });
    }

    const detailsValidationError = validateDetailsStep();
    if (detailsValidationError) {
      setError(detailsValidationError);
      window.setTimeout(() => {
        if (typeof errorRef.current?.scrollIntoView === 'function') {
          errorRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }, 0);
      return;
    }
    const availabilityValidationError = validateAvailabilityStep();
    if (availabilityValidationError) {
      setError(availabilityValidationError);
      window.setTimeout(() => {
        if (typeof errorRef.current?.scrollIntoView === 'function') {
          errorRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }, 0);
      return;
    }

    const anyTime = selectedSlots.size === 0;
    const proposedSlots: Array<{ date?: string; weekday?: number; time: string }> = [];
    if (!anyTime) {
      for (const key of selectedSlots) {
        const parsed = parseProposedSlotKey(key);
        if (!parsed) {
          continue;
        }
        if (eventType === 'one_time') {
          if (!oneTimeDays.includes(parsed.dayKey)) {
            continue;
          }
          proposedSlots.push({ date: parsed.dayKey, time: parsed.time });
        } else {
          const weekday = Number.parseInt(parsed.dayKey, 10);
          if (Number.isNaN(weekday) || !recurringWeekdays.includes(weekday)) {
            continue;
          }
          proposedSlots.push({ weekday, time: parsed.time });
        }
      }
    }

    if (!anyTime && proposedSlots.length === 0) {
      setError(pick('No valid proposed slots found.', 'Не знайдено коректних запропонованих слотів.'));
      window.setTimeout(() => {
        if (typeof errorRef.current?.scrollIntoView === 'function') {
          errorRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }, 0);
      return;
    }

    const legacyDateRange = anyTime
      ? eventType === 'one_time'
        ? oneTimeDays.length > 0
          ? {
              startDate: oneTimeDays.slice().sort((a, b) => a.localeCompare(b))[0],
              endDate: oneTimeDays.slice().sort((a, b) => b.localeCompare(a))[0]
            }
          : null
        : computeRecurringReferenceDateRange(recurringWeekdays)
      : null;

    // Inside Telegram the link is posted by the bot: no custom URL, and Telegram vouches for the user.
    const customSlug = inTelegram ? undefined : customSlugInput.trim() || undefined;
    const accessPasscode = accessPasscodeInput.trim() || undefined;
    setLoading(true);
    try {
      let turnstileToken: string | undefined;
      try {
        turnstileToken = inTelegram ? undefined : await runCreateChallenge();
      } catch (err) {
        trackApiError('turnstile.create_event', err);
        setError(pick('Security check failed. Please try again.', 'Перевірка безпеки не вдалася. Спробуйте ще раз.'));
        return;
      }
      if (customSlug) {
        const slugCheck = await getEventSlugAvailability(customSlug);
        if (!slugCheck.available) {
          setCustomSlugAvailabilityState('taken');
          setCustomSlugAvailabilityMessage(pick('This URL is already taken.', 'Ця URL-назва вже зайнята.'));
          setError(pick('Custom URL is already taken.', 'Кастомна URL-назва вже зайнята.'));
          return;
        }
        setCustomSlugAvailabilityState('available');
        setCustomSlugAvailabilityMessage(pick('This URL is available.', 'Ця URL-назва доступна.'));
      }
      const createPayload = {
        title: title.trim() || pick('Untitled event', 'Подія без назви'),
        custom_slug: customSlug,
        access_passcode: accessPasscode,
        turnstile_token: turnstileToken,
        event_type: eventType,
        event_timezone: eventTimezone,
        slot_duration_minutes: effectiveSlotDurationMinutes,
        allow_if_needed: true,
        anonymous_mode: anonymousMode,
        require_contact: requireContact,
        contact_label: requireContact ? contactLabel.trim() || pick('Email or phone', 'Email або телефон') : undefined,
        require_comment: requireComment,
        comment_label: requireComment ? commentLabel.trim() || pick('Note to organizer', 'Нотатка організатору') : undefined,
        any_time: anyTime,
        start_date: anyTime ? legacyDateRange?.startDate : undefined,
        end_date: anyTime ? legacyDateRange?.endDate : undefined,
        one_time_dates: anyTime && eventType === 'one_time' ? oneTimeDays : undefined,
        recurring_weekdays: anyTime && eventType === 'recurring' ? recurringWeekdays : undefined,
        daily_start_time: anyTime ? slotRangeStart : undefined,
        daily_end_time: anyTime ? slotRangeEnd : undefined,
        proposed_slots: proposedSlots,
        ...(discordSetup && !inTelegram ? { discord_setup: discordSetup.id } : {})
      };
      const response = inTelegram
        ? await createTelegramEvent(createPayload, { initData: telegramInitData(), setupId: telegramSetupId() })
        : await createEvent(createPayload);
      if (discordSetup && !inTelegram) {
        clearDiscordSetup();
        setDiscordSetup(null);
        setPostedToDiscord(Boolean('posted_to_discord' in response && response.posted_to_discord));
      }
      const localShareURL = `${window.location.origin}/s/${response.slug}`;
      setCreated({
        slug: response.slug,
        share_url: localShareURL,
        organizer_token: response.organizer_token
      });
      setCopyStatus('idle');
      setShowCreatedQR(false);
      setCreatedQrDataUrl(null);
      saveOrganizerToken(response.slug, response.organizer_token);
      saveOrganizerEvent({
        slug: response.slug,
        title: response.event.title,
        eventType: response.event.event_type,
        shareUrl: localShareURL,
        createdAt: response.event.created_at
      });
      refreshStoredEvents();
      trackEvent('poll_created', {
        poll_id: response.slug,
        mode: eventType,
        timezone: eventTimezone,
        time_range_days: dayColumns.length,
        slots_count: proposedSlots.length,
        slot_duration_minutes: effectiveSlotDurationMinutes,
        slot_granularity_minutes: slotGranularityMinutes,
        all_day_duration: allDayDuration,
        template_id: selectedTemplateId || 'none',
        has_custom_slug: Boolean(customSlug),
      });
      trackEvent('create_completed', {
        poll_id: response.slug,
        mode: eventType,
        planning_mode: effectivePlanningMode,
        slots_count: proposedSlots.length,
      });
      if (inTelegram) {
        telegramHaptic('success');
        // Opened from a group card: the bot just turned that card into the event card.
        if ('posted_to_group' in response && response.posted_to_group) closeTelegram();
      }
    } catch (err) {
      if (isTelegram()) telegramHaptic('error');
      trackApiError('/api/events', err);
      setError(err instanceof Error ? err.message : pick('Failed to create event', 'Не вдалося створити подію'));
    } finally {
      setLoading(false);
    }
  }

  async function onCopyLink() {
    if (!created) {
      return;
    }
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(created.share_url);
      } else {
        const area = document.createElement('textarea');
        area.value = created.share_url;
        area.style.position = 'fixed';
        area.style.left = '-9999px';
        document.body.appendChild(area);
        area.focus();
        area.select();
        document.execCommand('copy');
        document.body.removeChild(area);
      }
      setCopyStatus('copied');
      trackEvent('poll_shared', {
        poll_id: created.slug,
        share_method: 'copy_link',
        surface: 'create_end',
        result: 'success'
      });
      window.setTimeout(() => setCopyStatus('idle'), 2000);
    } catch (err) {
      setCopyStatus('error');
      trackEvent('poll_shared', {
        poll_id: created.slug,
        share_method: 'copy_link',
        surface: 'create_end',
        result: 'error'
      });
      trackApiError('clipboard.writeText', err);
    }
  }

  async function onCopyRecoveryCode() {
    setRecoveryStatus(null);
    if (!created) {
      setRecoveryStatus({
        tone: 'error',
        message: pick('Create an event first to copy its permanent organizer link.', 'Спочатку створіть подію, щоб скопіювати її постійне посилання організатора.')
      });
      return;
    }
    try {
      const restoreUrl = new URL(window.location.origin);
      restoreUrl.pathname = `/restore/${created.slug}`;
      restoreUrl.hash = `token=${encodeURIComponent(created.organizer_token)}`;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(restoreUrl.toString());
      } else {
        const area = document.createElement('textarea');
        area.value = restoreUrl.toString();
        area.style.position = 'fixed';
        area.style.left = '-9999px';
        document.body.appendChild(area);
        area.focus();
        area.select();
        document.execCommand('copy');
        document.body.removeChild(area);
      }
      setRecoveryStatus({
        tone: 'success',
        message: pick('Permanent organizer link copied.', 'Постійне посилання організатора скопійовано.')
      });
    } catch (err) {
      trackApiError('clipboard.writeText', err);
      setRecoveryStatus({
        tone: 'error',
        message: pick('Copy failed in this browser.', 'Копіювання не спрацювало у цьому браузері.')
      });
    }
  }

  async function onNativeShare() {
    if (!created) {
      return;
    }
    const inviteText = buildInviteText(title || created.slug, created.share_url, {
      inviteTitle: pick('whenwemeet.io invite', 'запрошення whenwemeet.io'),
      eventLabel: pick('Event', 'Подія'),
      linkLabel: pick('Link', 'Посилання'),
      noAccount: pick('No account needed.', 'Без облікового запису.')
    });
    if (shareInTelegram(created.share_url, inviteText)) {
      return;
    }
    if (navigator.share) {
      try {
        await navigator.share({
          title: title || pick('whenwemeet.io event', 'подія whenwemeet.io'),
          text: inviteText,
          url: created.share_url
        });
        trackEvent('poll_shared', {
          poll_id: created.slug,
          share_method: 'native_share',
          surface: 'create_end',
          result: 'success'
        });
        return;
      } catch {
        // User cancelled or share failed.
      }
    }
    await onCopyLink();
  }

  async function onOpenCreatedQR() {
    if (!created) {
      return;
    }
    setShowCreatedQR(true);
    trackEvent('poll_shared', {
      poll_id: created.slug,
      share_method: 'qr_open',
      surface: 'create_end',
      result: 'success'
    });
    if (createdQrDataUrl) {
      return;
    }
    try {
      const QRCode = (await import('qrcode')).default;
      const dataUrl = await QRCode.toDataURL(created.share_url, {
        margin: 1,
        width: 280
      });
      setCreatedQrDataUrl(dataUrl);
    } catch {
      setCreatedQrDataUrl(null);
    }
  }

  function onShareByEmail() {
    if (!created) {
      return;
    }
    const emailHref = `mailto:?subject=${encodeURIComponent(
      `${pick('Availability event', 'Подія доступності')}: ${title || created.slug}`
    )}&body=${encodeURIComponent(
      buildInviteText(title || created.slug, created.share_url, {
        inviteTitle: pick('whenwemeet.io invite', 'запрошення whenwemeet.io'),
        eventLabel: pick('Event', 'Подія'),
        linkLabel: pick('Link', 'Посилання'),
        noAccount: pick('No account needed.', 'Без облікового запису.')
      })
    )}`;
    trackEvent('poll_shared', {
      poll_id: created.slug,
      share_method: 'email',
      surface: 'create_end',
      result: 'success',
      variant: createSharePrimaryVariant
    });
    window.location.assign(emailHref);
  }

  async function onCreatePrimaryShareAction() {
    if (!created) {
      return;
    }
    trackEvent('share_cta_variant_clicked', {
      poll_id: created.slug,
      surface: 'create_end',
      variant: createSharePrimaryVariant
    });
    if (createSharePrimaryVariant === 'copy_link') {
      await onCopyLink();
      return;
    }
    if (createSharePrimaryVariant === 'share') {
      await onNativeShare();
      return;
    }
    onShareByEmail();
  }

  const createPrimaryShareLabel =
    createSharePrimaryVariant === 'copy_link'
      ? pick('Copy link', 'Копіювати посилання')
      : createSharePrimaryVariant === 'share'
        ? pick('Share', 'Поділитися')
        : pick('Email', 'Email');

  async function onRemoveOrganizerEvent(slug: string, titleText: string) {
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
    const previousOrganizerEvents = loadOrganizerEvents();
    const previousParticipantEvents = loadParticipantEvents();
    removeOrganizerEvent(slug);
    removeParticipantEvent(slug);
    refreshStoredEvents();
    try {
      await deleteEvent(slug);
      trackEvent('event_deleted', { event_slug: slug });
    } catch (err) {
      trackApiError('/api/events/:slug', err);
      const message = err instanceof Error ? err.message : '';
      if (!isMissingEventError(message)) {
        setError(message || pick('Failed to delete event', 'Не вдалося видалити подію'));
        // Restore events on error: re-save and refresh
        for (const ev of previousOrganizerEvents) saveOrganizerEvent(ev);
        for (const ev of previousParticipantEvents) saveParticipantEvent(ev);
        refreshStoredEvents();
      }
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
    refreshStoredEvents();
    const creds = loadParticipantCredentials(slug);
    if (!creds) {
      return;
    }
    hideParticipantEvent(slug, creds.participantId).catch((err) => {
      trackApiError('/api/events/:slug/participants/:participant_id/hide', err);
    });
  }

  const advancedSettingsPanel = (
    <section
      ref={advancedSettingsRef}
      className={`rounded-2xl border border-slate-200 bg-white shadow-[0_8px_22px_rgba(20,32,25,0.05)] ${
        isMobileWizard ? 'p-3' : 'p-4'
      }`}
    >
      <button
        type="button"
        aria-expanded={advancedSettingsOpen}
        aria-controls={advancedSettingsPanelId}
        onClick={() =>
          setAdvancedSettingsOpen((open) => {
            const next = !open;
            trackEvent('create_component_used', {
              component: 'advanced_settings',
              action: next ? 'open' : 'close'
            });
            return next;
          })
        }
        className="flex w-full items-center justify-between text-left text-sm font-semibold text-ink"
      >
        <span>{pick('Advanced settings', 'Розширені параметри')}</span>
        <span aria-hidden="true" className={`text-slate-500 transition-transform ${advancedSettingsOpen ? 'rotate-180' : ''}`}>
          ▾
        </span>
      </button>
      {advancedSettingsOpen && (
        <div id={advancedSettingsPanelId} className={`grid ${isMobileWizard ? 'mt-2 gap-2' : 'mt-3 gap-3'}`}>
        {showTemplateLibrary && templates.length > 0 && (
          <section className="rounded-2xl border border-slate-200 bg-white p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-medium">{pick('Template library', 'Бібліотека шаблонів')}</p>
              <span className="text-xs text-slate-500">{templates.length} {pick('templates', 'шаблонів')}</span>
            </div>
            {isMobileWizard ? (
              <div className="mt-2 space-y-2">
                <button
                  type="button"
                  onClick={() => setShowTemplateSheet(true)}
                  className="touch-target w-full rounded-xl border border-slate-300 bg-white px-3 text-sm font-semibold text-ink"
                >
                  {pick('Browse templates', 'Переглянути шаблони')}
                </button>
                {selectedTemplateId && (
                  <p className="text-xs text-slate-600">
                    {pick('Selected template', 'Вибраний шаблон')}:{' '}
                    <span className="font-semibold text-ink">
                      {templates.find((template) => template.id === selectedTemplateId)?.name || selectedTemplateId}
                    </span>
                  </p>
                )}
              </div>
            ) : (
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                {templates.map((template) => (
                  <button
                    key={template.id}
                    type="button"
                    onClick={() => applyTemplate(template)}
                    className={`touch-target rounded-xl border p-3 text-left ${
                      selectedTemplateId === template.id ? 'border-accent bg-white' : 'border-slate-300 bg-white text-slate-700'
                    }`}
                  >
                    <p className="text-sm font-semibold text-ink">{template.name}</p>
                    <p className="mt-1 text-xs text-slate-600">{template.description}</p>
                    <p className="mt-1 text-2xs text-slate-500">
                      {template.event_type === 'recurring' ? pick('Recurring', 'Повторювана') : pick('One-time', 'Одноразова')} · {template.slot_duration_minutes}{' '}
                      {pick('min', 'хв')}
                    </p>
                  </button>
                ))}
              </div>
            )}
          </section>
        )}

        <section
          data-testid="advanced-timezone-group"
          className={`grid gap-2 border-t border-slate-200 text-sm ${isMobileWizard ? 'pt-2' : 'pt-3'}`}
        >
          <span className="font-medium text-ink">{pick('Timezone', 'Часовий пояс')}</span>
          <DeferredTimezoneSelect value={eventTimezone} onChange={onEventTimezoneChange} />
          <span className="text-xs text-slate-500">
            {pick('Default is auto-detected.', 'За замовчуванням визначається автоматично.')}
          </span>
        </section>

        <section data-testid="advanced-url-group" className="grid gap-2 text-sm">
              <label className="grid gap-1">
                <span className="font-medium">{pick('Custom event URL', 'Кастомна URL-назва')}</span>
                <div className="flex items-center gap-2 border border-slate-300 bg-white px-3">
                  <span className="text-xs font-medium text-slate-600">{window.location.origin.replace(/^https?:\/\//, '')}/e/</span>
                  <input
                    value={customSlugInput}
                    onChange={(eventInput) => onCustomSlugChanged(eventInput.target.value)}
                    placeholder="team-sync-weekly"
                    className="h-11 min-w-0 flex-1 bg-transparent text-sm text-ink outline-none"
                    autoComplete="off"
                    spellCheck={false}
                    aria-label={pick('Custom event URL', 'Кастомна URL-назва')}
                  />
                </div>
              </label>
              {customSlugAvailabilityMessage && (
                <p
                  data-testid="custom-slug-status"
                  className={`text-xs ${
                    customSlugAvailabilityState === 'available'
                      ? 'text-emerald-700'
                      : customSlugAvailabilityState === 'checking'
                        ? 'text-slate-600'
                        : customSlugAvailabilityState === 'taken' || customSlugAvailabilityState === 'invalid' || customSlugAvailabilityState === 'error'
                          ? 'text-rose-700'
                          : 'text-slate-600'
                  }`}
                >
                  {customSlugAvailabilityMessage}
                </p>
              )}
              <label className="grid gap-1">
                <span className="font-medium">{pick('Voting passcode (optional)', "Код доступу для голосування (необов'язково)")}</span>
                <input
                  type="password"
                  value={accessPasscodeInput}
                  onChange={(eventInput) => setAccessPasscodeInput(eventInput.target.value)}
                  placeholder={pick('Set passcode for voters', 'Встановіть код доступу для учасників')}
                  className="h-11 rounded-xl border border-slate-300 bg-white px-3 text-sm outline-none focus:border-accent"
                  autoComplete="new-password"
                  aria-label={pick('Voting passcode', 'Код доступу для голосування')}
                />
                <p className="text-xs text-slate-600">
                  {pick('Voters must enter this passcode before they can vote. Anyone with the link can still see names and votes.', 'Учасники мають ввести цей код доступу перед голосуванням. Імена та голоси все одно бачить кожен, хто має посилання.')}
                </p>
              </label>
              <div className="grid gap-1" data-testid="create-retention-policy">
                <span className="font-medium">{pick('Automatic deletion', 'Автоматичне видалення')}</span>
                <p className="text-xs text-slate-600">
                  {pick(
                    'This event, its votes and names are deleted 14 days after the last date. Weekly events are deleted after 60 days without visits.',
                    'Подію, голоси та імена буде видалено через 14 днів після останньої дати. Щотижневі події видаляються після 60 днів без відвідувань.'
                  )}
                </p>
              </div>
            </section>

            <section
              data-testid="advanced-identity-group"
              className={`grid gap-2 border-t border-slate-200 ${isMobileWizard ? 'pt-2' : 'pt-3'}`}
            >
              <p className="text-sm font-medium">{pick('Participant identity', 'Ідентифікація учасників')}</p>
              <label className="inline-flex items-center gap-2 text-sm text-ink">
                <input
                  type="checkbox"
                  checked={anonymousMode}
                  onChange={(eventInput) => setAnonymousMode(eventInput.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-accent focus:ring-accent"
                />
                {pick('Allow anonymous voting (name not required)', "Дозволити анонімне голосування (ім'я не потрібне)")}
              </label>
              <p className="mt-2 text-xs text-slate-600">
                {anonymousMode
                  ? pick(
                      'Participants can vote without entering a name. One vote is remembered per browser profile.',
                      'Учасники можуть голосувати без імені. Один голос запам’ятовується на профіль браузера.'
                    )
                  : pick(
                      'Participants enter their name before voting. Browser credentials still prevent local double voting.',
                      'Учасники вводять ім’я перед голосуванням. Локальні облікові дані браузера все одно зменшують ризик повторного голосу.'
                )}
              </p>
            </section>

            <section
              data-testid="advanced-contact-group"
              className={`grid gap-2 border-t border-slate-200 ${isMobileWizard ? 'pt-2' : 'pt-3'}`}
            >
              <p className="text-sm font-medium">{pick('Participant details', 'Додаткові дані учасників')}</p>
              <p className="text-xs text-slate-600">
                {pick(
                  'Optional. Ask for a contact or a private note without changing the main flow.',
                  'Необовʼязково. Запитайте контакт або приватну нотатку без ускладнення основного потоку.'
                )}
              </p>
              <label className="inline-flex items-center gap-2 text-sm text-ink">
                <input
                  type="checkbox"
                  checked={requireContact}
                  onChange={(eventInput) => {
                    const next = eventInput.target.checked;
                    setRequireContact(next);
                    if (next && contactLabel.trim() === '') {
                      setContactLabel(pick('Email or phone', 'Email або телефон'));
                    }
                  }}
                  className="h-4 w-4 rounded border-slate-300 text-accent focus:ring-accent"
                />
                {pick('Require contact detail', 'Запитувати контакт')}
              </label>
              {requireContact && (
                <label className="grid gap-1 text-xs text-slate-600">
                  <span>{pick('Contact prompt', 'Підказка для контакту')}</span>
                  <input
                    type="text"
                    value={contactLabel}
                    onChange={(eventInput) => setContactLabel(eventInput.target.value)}
                    placeholder={pick('Email, WhatsApp, phone', 'Email, WhatsApp, телефон')}
                    className="h-10 rounded-xl border border-slate-300 bg-white px-3 text-sm outline-none focus:border-accent"
                  />
                </label>
              )}
              <label className="inline-flex items-center gap-2 text-sm text-ink">
                <input
                  type="checkbox"
                  checked={requireComment}
                  onChange={(eventInput) => {
                    const next = eventInput.target.checked;
                    setRequireComment(next);
                    if (next && commentLabel.trim() === '') {
                      setCommentLabel(pick('Note to organizer', 'Нотатка організатору'));
                    }
                  }}
                  className="h-4 w-4 rounded border-slate-300 text-accent focus:ring-accent"
                />
                {pick('Require a private note', 'Запитувати нотатку')}
              </label>
              {requireComment && (
                <label className="grid gap-1 text-xs text-slate-600">
                  <span>{pick('Note prompt', 'Підказка для нотатки')}</span>
                  <input
                    type="text"
                    value={commentLabel}
                    onChange={(eventInput) => setCommentLabel(eventInput.target.value)}
                    placeholder={pick('Anything organizer should know', 'Що організатору варто знати')}
                    className="h-10 rounded-xl border border-slate-300 bg-white px-3 text-sm outline-none focus:border-accent"
                  />
                </label>
              )}
            </section>

        <div
          data-testid="advanced-length-group"
          className={`grid gap-2 border-t border-slate-200 text-sm ${isMobileWizard ? 'pt-2' : 'pt-3'}`}
        >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium">{pick('Event length', 'Тривалість події')}</span>
                <button
                  type="button"
                  onClick={() => setAllDayDurationEnabled(!allDayDuration)}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-semibold ${
                    allDayDuration ? selectedChoiceClass : unselectedChoiceClass
                  }`}
                >
                  {allDayDuration ? `${allDayDurationLabel}: ${pick('On', 'Увімкнено')}` : allDayDurationLabel}
                </button>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <label className="grid gap-1 text-xs text-slate-600">
                  <span>{pick('Hours', 'Години')}</span>
                  <select
                    value={slotDurationHours}
                    onChange={(e) => {
                      // Picking hours means whole hours: "1" is one hour, not 1 h 30 left over from the 30 min default.
                      const hours = Number.parseInt(e.target.value, 10);
                      setSlotDuration(hours, hours === 0 ? slotDurationRemainder || DEFAULT_SLOT_DURATION_MINUTES : 0);
                    }}
                    disabled={allDayDuration}
                    className="h-11 w-full max-w-full rounded-xl border border-slate-300 bg-white px-3 outline-none focus:border-accent disabled:bg-slate-100"
                    style={{ maxWidth: '100vw' }}
                  >
                    {hourOptions.map((hour) => (
                      <option key={hour} value={hour}>
                        {hour}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="grid gap-1 text-xs text-slate-600">
                  <span>{pick('Minutes', 'Хвилини')}</span>
                  <select
                    value={slotDurationRemainder}
                    onChange={(e) => setSlotDuration(slotDurationHours, Number.parseInt(e.target.value, 10))}
                    disabled={allDayDuration || minuteOptions.length <= 1}
                    className="h-11 w-full max-w-full rounded-xl border border-slate-300 bg-white px-3 outline-none focus:border-accent disabled:bg-slate-100"
                    style={{ maxWidth: '100vw' }}
                  >
                    {minuteOptions.map((minute) => (
                      <option key={minute} value={minute}>
                        {String(minute).padStart(2, '0')}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <span className="text-xs text-slate-500">
                {pick('Selected length', 'Вибрана тривалість')}:{' '}
                {allDayDuration
                  ? `${allDayDurationLabel} (${slotRangeStart} ${pick('to', 'до')} ${slotRangeEnd})`
                  : formatDurationLabel(slotDurationMinutes)}
                .
              </span>
              <span className="text-xs text-slate-500">
                {pick('Allowed by visible range', 'Дозволено видимим діапазоном')}: {slotRangeStart} {pick('to', 'до')} {slotRangeEnd} (
                {formatDurationLabel(MIN_SLOT_DURATION_MINUTES)} {pick('to', 'до')} {formatDurationLabel(maxSlotDurationMinutes)}).
              </span>
              <label className="grid gap-1 text-xs text-slate-600 sm:max-w-[240px]">
                <span>{pick('Grid granularity', 'Крок сітки')}</span>
                <select
                  value={slotGranularityMinutes}
                  onChange={(event) => {
                    const next = Number.parseInt(event.target.value, 10);
                    if (!SLOT_GRANULARITY_OPTIONS.includes(next as (typeof SLOT_GRANULARITY_OPTIONS)[number])) {
                      return;
                    }
                    setSlotGranularityMinutes(next);
                    clearOverlay();
                  }}
                  className="h-11 rounded-xl border border-slate-300 bg-white px-3 outline-none focus:border-accent"
                >
                  {SLOT_GRANULARITY_OPTIONS.map((minutes) => (
                    <option key={minutes} value={minutes}>
                      {minutes} {pick('min', 'хв')}
                    </option>
                  ))}
                </select>
              </label>
        </div>
      </div>
      )}
    </section>
  );

  return (
    <main id="main-content" className={`min-h-screen bg-canvas px-4 py-3 font-body text-ink sm:px-6 sm:py-5 ${!created && isMobileWizard ? 'pb-24' : ''}`}>
      <div className="mx-auto max-w-[1380px]">
        <header className="mb-1 px-1 sm:mb-2 sm:px-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Link to="/" className="text-2xs font-semibold uppercase tracking-[0.1em] text-slate-500 no-underline">
              whenwemeet.io
            </Link>
            <Link to="/why-whenwemeet" className="text-2xs font-semibold uppercase tracking-[0.1em] text-ink underline">
              Why whenwemeet.io
            </Link>
          </div>
          <div className="mt-1 flex flex-col gap-2 lg:mt-2 lg:flex-row lg:items-end lg:justify-between">
            <div className="min-w-0">
              <h1 className="font-display text-[28px] leading-[0.98] tracking-[-0.035em] text-ink sm:text-[34px]">
                {pick('Create event', 'Створити подію')}
              </h1>
            </div>
            <p className="text-sm text-slate-500">
              {pick('No signup • Share one link after create', 'Без реєстрації • Одне посилання після створення')}
            </p>
          </div>
        </header>

        {created && inTelegram && (
          // Inside Telegram: one obvious next step. Access is kept in Telegram CloudStorage, and
          // email or QR sharing make little sense in a chat app.
          <section
            ref={createdSectionRef}
            tabIndex={-1}
            aria-live="polite"
            data-testid="telegram-created"
            className="mb-3 rounded-3xl border border-slate-300 bg-white p-5 shadow-panel outline-none"
          >
            <h3 className="font-display text-lg">{pick('Event ready', 'Подія готова')}</h3>
            <p className="mt-1 text-sm text-slate-700">
              {pick('Send it to a chat. Everyone taps the link to vote, no signup.', 'Надішліть її в чат. Усі голосують за посиланням, без реєстрації.')}
            </p>
            <button
              type="button"
              ref={copyLinkButtonRef}
              onClick={() => void onNativeShare()}
              className="touch-target mt-4 w-full rounded-lg bg-accent px-3 text-sm font-semibold text-white"
            >
              {pick('Share to a chat', 'Поділитися в чаті')}
            </button>
            <Link
              to={`/e/${created.slug}`}
              className="touch-target mt-2 inline-flex w-full items-center justify-center rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-ink"
            >
              {pick('Open event', 'Відкрити подію')}
            </Link>
            <button type="button" onClick={onCopyLink} className="mt-3 w-full text-center text-xs font-semibold text-slate-600 underline">
              {copyStatus === 'copied' ? pick('Copied', 'Скопійовано') : pick('Copy link', 'Копіювати посилання')}
            </button>
          </section>
        )}

        {created && !inTelegram && (
          showCreatedDesktopBoard ? (
            <section className="mb-3 grid gap-4 sm:mb-4 xl:grid-cols-[minmax(360px,0.82fr)_minmax(0,1.18fr)] xl:items-start">
              <section
                ref={createdSectionRef}
                tabIndex={-1}
                aria-live="polite"
                className="rounded-3xl border border-slate-300 bg-white p-5 shadow-panel outline-none focus:ring-2 focus:ring-emerald-400"
              >
                <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">
                  {pick('Event created', 'Подію створено')}
                </p>
                {postedToDiscord && (
                  <p className="mt-1 text-xs text-emerald-700">{pick('The vote is now in your Discord channel.', 'Голосування вже у вашому каналі Discord.')}</p>
                )}
                {createdFromTemplateName && (
                  <p className="mt-1 text-xs text-emerald-700">
                    {pick('Created from template', 'Створено з шаблону')}: {createdFromTemplateName}
                  </p>
                )}
                <p className="mt-2 text-sm text-slate-700">
                  {pick(
                    'Share the link with participants, then open the event to watch responses live.',
                    'Поділіться посиланням з учасниками, потім відкрийте подію, щоб бачити відповіді наживо.'
                  )}
                </p>
                <p className="mt-1 text-xs text-slate-500">{pick('No account needed for participants.', 'Учасникам не потрібен акаунт.')}</p>
                <p className="mt-3 break-all rounded-lg bg-soft/40 px-3 py-2 text-sm">{created.share_url}</p>

                <div className="mt-4 border-t border-slate-200 pt-4">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">{pick('Share', 'Поділитися')}</p>
                  <button
                    type="button"
                    onClick={onCopyLink}
                    ref={copyLinkButtonRef}
                    className="touch-target mt-2 w-full rounded-lg bg-accent px-3 text-xs font-semibold text-white"
                  >
                    {copyStatus === 'copied' ? pick('Copied', 'Скопійовано') : pick('Copy link', 'Копіювати посилання')}
                  </button>
                  {copyStatus === 'error' && <p className="mt-2 text-xs text-rose-700">{pick('Copy failed', 'Копіювання не вдалося')}</p>}
                  {/* The next step after sharing; keep it out of the collapsed options. */}
                  <Link
                    to={`/e/${created.slug}`}
                    className="touch-target mt-2 inline-flex w-full items-center justify-center rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-ink"
                  >
                    {pick('Open event', 'Відкрити подію')}
                  </Link>
                  <details className="mt-3 rounded-lg border border-slate-200 bg-white px-3 py-2">
                    <summary className="cursor-pointer text-xs font-semibold text-slate-600">
                      {pick('More share options', 'Більше варіантів')}
                    </summary>
                    <div className="mt-2 grid gap-2">
                      <button
                        type="button"
                        onClick={onNativeShare}
                        className="touch-target rounded-lg border border-slate-300 px-3 text-xs font-semibold text-ink"
                      >
                        {pick('Share', 'Поділитися')}
                      </button>
                      <button
                        type="button"
                        onClick={onShareByEmail}
                        className="touch-target inline-flex items-center justify-center rounded-lg border border-slate-300 px-3 text-xs font-semibold text-ink"
                      >
                        {pick('Email', 'Email')}
                      </button>
                      <button
                        type="button"
                        onClick={() => void onOpenCreatedQR()}
                        className="touch-target rounded-lg border border-slate-300 px-3 text-xs font-semibold text-ink"
                      >
                        {pick('QR code', 'QR-код')}
                      </button>
                    </div>
                  </details>
                </div>
              </section>

              <details className="rounded-2xl border border-slate-200 bg-white p-3 shadow-panel" open>
                <summary className="cursor-pointer text-sm font-semibold text-ink">
                  {pick('Events you created', 'Події, які ви створили')} ({organizerEvents.length})
                </summary>
                <p className="mt-2 text-xs text-slate-500">
                  {pick('Saved on this browser', 'Збережено у цьому браузері')}.{' '}
                  {pick(
                    'If you delete an event, the link stops working for everyone.',
                    'Якщо ви видалите подію, посилання перестане працювати для всіх.'
                  )}
                </p>
                {organizerEvents.length > 0 ? (
                  <div className="mt-3 grid gap-2">
                    {organizerEvents.map((eventItem) => (
                      <div key={eventItem.slug} className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 sm:flex-row sm:items-center sm:justify-between">
                        <div className="min-w-0">
                          <p className="break-words text-sm font-semibold text-ink">{eventItem.title}</p>
                          <p className="text-xs text-slate-500">
                            {eventItem.eventType === 'recurring' ? pick('Recurring', 'Повторювана') : pick('One-time', 'Одноразова')} ·{' '}
                            {new Date(eventItem.updatedAt).toLocaleString(getIntlLocale(locale))}
                          </p>
                        </div>
                        <div className="flex w-full flex-wrap items-center gap-2 sm:ml-3 sm:w-auto sm:justify-end">
                          <Link
                            to={`/e/${eventItem.slug}`}
                            className="inline-flex h-9 items-center rounded-lg border border-accent px-3 text-xs font-semibold text-ink"
                          >
                            {pick('Open', 'Відкрити')}
                          </Link>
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
                ) : (
                  <p className="mt-3 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-500">
                    {pick('No events saved yet on this browser.', 'У цьому браузері ще немає збережених подій.')}
                  </p>
                )}
              </details>
            </section>
          ) : (
            <section
              ref={createdSectionRef}
              tabIndex={-1}
              aria-live="polite"
              className="mb-3 rounded-3xl border border-slate-300 bg-white p-5 shadow-panel outline-none focus:ring-2 focus:ring-emerald-400 sm:mb-4"
            >
              <div className={`grid gap-4 ${isMobileWizard ? '' : 'lg:grid-cols-[minmax(0,1.55fr)_minmax(360px,0.85fr)] lg:items-start'}`}>
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">
                    {pick('Event created', 'Подію створено')}
                  </p>
                  {postedToDiscord && (
                    <p className="mt-1 text-xs text-emerald-700">{pick('The vote is now in your Discord channel.', 'Голосування вже у вашому каналі Discord.')}</p>
                  )}
                  <h3 className="mt-1 font-display text-lg">{pick('Event ready', 'Подія готова')}</h3>
                  {createdFromTemplateName && (
                    <p className="mt-1 text-xs text-emerald-700">
                      {pick('Created from template', 'Створено з шаблону')}: {createdFromTemplateName}
                    </p>
                  )}
                  <p className="mt-2 text-sm text-slate-700">
                    {pick(
                      'Share the link with participants, then open the event to watch responses live.',
                      'Поділіться посиланням з учасниками, потім відкрийте подію, щоб бачити відповіді наживо.'
                    )}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">{pick('No account needed for participants.', 'Учасникам не потрібен акаунт.')}</p>
                  <p className="mt-2 text-sm text-slate-600">{pick('Share this link:', 'Поділіться цим посиланням:')}</p>
                  <p className="mt-1 break-all rounded-lg bg-soft/40 px-3 py-2 text-sm">{created.share_url}</p>
                </div>

                <aside className="rounded-2xl border border-slate-200 bg-white p-3">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">{pick('Share', 'Поділитися')}</p>
                  {/* On a phone the share sheet is the shortest way into a group chat. */}
                  {nativeSharePrimary ? (
                    <button
                      type="button"
                      onClick={() => void onNativeShare()}
                      ref={copyLinkButtonRef}
                      className="touch-target mt-2 w-full rounded-lg bg-accent px-3 text-sm font-semibold text-white"
                    >
                      {pick('Share to a chat', 'Поділитися в чаті')}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={onCopyLink}
                      ref={copyLinkButtonRef}
                      className="touch-target mt-2 w-full rounded-lg bg-accent px-3 text-xs font-semibold text-white"
                    >
                      {copyStatus === 'copied' ? pick('Copied', 'Скопійовано') : pick('Copy link', 'Копіювати посилання')}
                    </button>
                  )}
                  {copyStatus === 'error' && <p className="mt-2 text-xs text-rose-700">{pick('Copy failed', 'Копіювання не вдалося')}</p>}
                  {/* The next step after sharing; keep it out of the collapsed options. */}
                  <Link
                    to={`/e/${created.slug}`}
                    className="touch-target mt-2 inline-flex w-full items-center justify-center rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-ink"
                  >
                    {pick('Open event', 'Відкрити подію')}
                  </Link>
                  <details className="mt-3 rounded-lg border border-slate-200 bg-white px-3 py-2">
                    <summary className="cursor-pointer text-xs font-semibold text-slate-600">
                      {pick('More share options', 'Більше варіантів')}
                    </summary>
                    <div className="mt-2 grid gap-2">
                      <button
                        type="button"
                        onClick={nativeSharePrimary ? onCopyLink : onNativeShare}
                        className="touch-target rounded-lg border border-slate-300 px-3 text-xs font-semibold text-ink"
                      >
                        {nativeSharePrimary
                          ? copyStatus === 'copied' ? pick('Copied', 'Скопійовано') : pick('Copy link', 'Копіювати посилання')
                          : pick('Share', 'Поділитися')}
                      </button>
                      <button
                        type="button"
                        onClick={onShareByEmail}
                        className="touch-target inline-flex items-center justify-center rounded-lg border border-slate-300 px-3 text-xs font-semibold text-ink"
                      >
                        {pick('Email', 'Email')}
                      </button>
                      <button
                        type="button"
                        onClick={() => void onOpenCreatedQR()}
                        className="touch-target rounded-lg border border-slate-300 px-3 text-xs font-semibold text-ink"
                      >
                        {pick('QR code', 'QR-код')}
                      </button>
                    </div>
                  </details>
                </aside>
              </div>
            </section>
          )
        )}

        {!created && (
          <section className="surface-card rounded-[26px] p-3 sm:p-4">
            <h2 className="sr-only">{pick('Create event', 'Створити подію')}</h2>
            <form
              id="create-event-form"
              data-testid="create-event-form"
              className={`grid min-w-0 ${isMobileWizard ? 'gap-2' : 'gap-3'}`}
              onSubmit={onSubmit}
            >
              <div
                data-testid="create-details-main"
                className={`grid min-w-0 ${isMobileWizard ? 'gap-2' : 'gap-3'} ${!isMobileWizard ? 'border-b border-slate-200 pb-3' : ''}`}
              >
                <div className={`grid ${isMobileWizard ? 'gap-2' : 'gap-3'}`}>
                  {eventType === 'one_time' && oneTimeDays.length === 0 && selectedSlots.size === 0 && (
                    <p className="text-xs font-semibold text-ink">
                      {pick('Start here: choose one-time or recurring.', 'Почніть тут: оберіть одноразову або повторювану.')}
                    </p>
                  )}
                  <div
                    data-testid="create-primary-fields-row"
                    className={`grid ${isMobileWizard ? 'gap-2' : 'gap-3'} lg:grid-cols-[minmax(0,1.2fr)_minmax(340px,0.95fr)] lg:items-start`}
                  >
                    <label className="grid gap-1 text-sm">
                      <span className="font-medium text-ink">{pick('Title (optional)', 'Назва (необовʼязково)')}</span>
                      <input
                        value={title}
                        onChange={(e) => setTitle(e.target.value)}
                        className="button-secondary-ui h-11 rounded-xl px-3 outline-none focus:border-accent"
                        placeholder={pick('Team sync', 'Командна синхронізація')}
                      />
                    </label>
                    <div className="grid gap-2">
                      <div className="text-subtle-ui flex items-center justify-between text-2xs font-semibold uppercase tracking-[0.12em]">
                        <span>{pick('Event type', 'Тип події')}</span>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          data-testid="event-type-recurring-btn"
                          className={`touch-target min-w-0 rounded-xl border px-2 text-center font-semibold leading-tight ${
                            isWorkspaceDesktop ? 'text-[13px] xl:text-sm' : 'text-sm'
                          } ${
                            eventType === 'recurring'
                              ? 'border-accent bg-accent text-white'
                              : 'border-slate-300 bg-white text-slate-700'
                          }`}
                          onClick={() => {
                            clearOverlay();
                            setEventType('recurring');
                            setSelectedSlots(new Set());
                            trackEvent('create_component_used', {
                              component: 'event_type',
                              action: 'select',
                              value: 'recurring'
                            });
                          }}
                        >
                          {pick('Recurring', 'Повторювана')}
                        </button>
                        <button
                          type="button"
                          data-testid="event-type-one-time-btn"
                          className={`touch-target min-w-0 rounded-xl border px-2 text-center font-semibold leading-tight ${
                            isWorkspaceDesktop ? 'text-[13px] xl:text-sm' : 'text-sm'
                          } ${
                            eventType === 'one_time'
                              ? 'border-accent bg-accent text-white'
                              : 'border-slate-300 bg-white text-slate-700'
                          }`}
                          onClick={() => {
                            clearOverlay();
                            setEventType('one_time');
                            setSelectedSlots(new Set());
                            trackEvent('create_component_used', {
                              component: 'event_type',
                              action: 'select',
                              value: 'one_time'
                            });
                          }}
                        >
                          {pick('One-time', 'Одноразова')}
                        </button>
                      </div>
                    </div>
                  </div>
                  <p data-testid="event-type-guidance" className="text-xs text-slate-500">
                    {pick(
                      'One-time is for specific dates. Recurring is for the same weekly pattern.',
                      'Одноразова подія — для конкретних дат. Повторювана — для того самого щотижневого розкладу.'
                    )}
                  </p>
                  {eventType === 'one_time' && (
                    <div data-testid="create-scheduling-basics-row" className="grid gap-2 lg:items-start">
                      <p className="text-2xs font-semibold uppercase tracking-[0.12em] text-slate-500">
                        {pick('Dates', 'Дати')}
                      </p>
                      <label className="grid gap-1 text-sm">
                        <span className="font-medium text-ink">{pick('Select dates', 'Оберіть дати')}</span>
                        <div ref={dateControlsRef} className="grid min-w-0 gap-3">
                          <div className="flex items-center justify-between">
                            <button
                              type="button"
                              onClick={() => setCalendarMonth((prev) => addMonths(prev, -1))}
                              className="rounded-lg border border-slate-300 px-3 py-1 text-xs font-semibold text-ink"
                              aria-label={pick('Previous month', 'Попередній місяць')}
                            >
                              ‹
                            </button>
                            <span className="text-sm font-semibold text-ink">{formatMonthLabel(calendarMonth, locale)}</span>
                            <button
                              type="button"
                              onClick={() => setCalendarMonth((prev) => addMonths(prev, 1))}
                              className="rounded-lg border border-slate-300 px-3 py-1 text-xs font-semibold text-ink"
                              aria-label={pick('Next month', 'Наступний місяць')}
                            >
                              ›
                            </button>
                          </div>
                          <div role="grid" aria-label={pick('Date picker', 'Вибір дати')}>
                          <div role="row" className="grid grid-cols-7 gap-2 text-2xs text-slate-500">
                            {WEEKDAYS.map((weekday) => (
                              <span key={weekday} role="columnheader" className="text-center">
                                {weekdayLabel(weekday)}
                              </span>
                            ))}
                          </div>
                          <div role="row" className="grid grid-cols-7 gap-2">
                            {calendarWeeks.cells.map((day, index) => {
                              if (!day) {
                                return <div key={`empty-${index}`} role="gridcell" />;
                              }
                              const selected = oneTimeDays.includes(day);
                              const isPast = isPastOneTimeDay(day);
                              return (
                                <button
                                  key={day}
                                  type="button"
                                  role="gridcell"
                                  onClick={() => toggleOneTimeDay(day)}
                                  className={`h-9 rounded-lg text-xs font-semibold ${
                                    selected
                                      ? 'border-accent bg-accent text-white'
                                      : 'border border-slate-300 bg-white text-ink'
                                  } ${isPast ? 'cursor-not-allowed opacity-40' : ''}`}
                                  aria-pressed={selected}
                                  aria-disabled={isPast}
                                >
                                  {Number(day.slice(-2))}
                                </button>
                              );
                            })}
                          </div>
                          </div>
                        </div>
                      </label>
                      <div className="text-2xs text-slate-500">
                        <p>
                          {pick('Pick as many dates as you like.', 'Виберіть скільки завгодно дат.')}
                        </p>
                        {oneTimeDayNotice && <p className="mt-1 text-rose-600">{oneTimeDayNotice}</p>}
                        {oneTimeDays.length > 1 && (
                          <p className="mt-1">
                            {pick(`${oneTimeDays.length} days selected`, `${oneTimeDays.length} днів вибрано`)}
                          </p>
                        )}
                      </div>
                    </div>
                  )}

                  {eventType === 'recurring' && (
                    <section
                      data-testid="recurring-weekday-main-group"
                      className="surface-muted grid gap-2 rounded-2xl p-3"
                    >
                      <div className="grid gap-1">
                        <p className="text-subtle-ui text-2xs font-semibold uppercase tracking-[0.12em]">
                          {pick('Days', 'Дні')}
                        </p>
                        <p className="text-sm font-medium text-ink">
                          {pick('Pick the weekdays voters should see.', 'Оберіть дні тижня, які бачитимуть учасники.')}
                        </p>
                        <p className="text-subtle-ui text-xs">
                          {pick('Selected days appear in the grid below.', 'Вибрані дні з’являються в сітці нижче.')}
                        </p>
                      </div>
                      <div
                        data-testid="recurring-weekday-actions"
                        className={isMobileWizard ? 'grid grid-cols-4 gap-2' : 'flex flex-wrap items-center gap-2'}
                      >
                        {WEEKDAYS.map((weekday) => {
                          const selected = recurringWeekdays.includes(weekday);
                          return (
                            <button
                              key={weekday}
                              type="button"
                              onClick={() => toggleRecurringWeekday(weekday)}
                              className={`touch-target min-h-[38px] min-w-0 rounded-full border px-3 text-xs font-semibold ${
                                selected ? 'border-accent bg-accent text-white' : 'border-slate-300 bg-white text-slate-700'
                              }`}
                            >
                              {weekdayLabel(weekday)}
                            </button>
                          );
                        })}
                      </div>
                      {recurringWeekdays.length === 0 && (
                        <p className="text-xs font-semibold text-ink">
                          {pick('Next: pick weekdays.', 'Далі: оберіть дні тижня.')}
                        </p>
                      )}
                    </section>
                  )}
                </div>
              </div>

              <div
                data-testid="create-availability-main"
                className={`grid min-w-0 ${isMobileWizard ? 'gap-2' : 'gap-3'} ${!isMobileWizard ? 'pt-0.5' : ''}`}
              >
                <div>
                  <p className="mb-1 text-sm font-semibold text-ink">{pick('Time options', 'Часові опції')}</p>
                  {selectedSlots.size === 0 && !shouldShowCollapsedMobileAnyTimeCard && (
                    <p className="mb-2 text-xs font-semibold text-ink">
                      {pick(
                        'Optional: pick specific slots below, or leave blank to allow any time in the range. Adjust start/end in Advanced.',
                        'Необовʼязково: виберіть слоти нижче або залиште порожнім, щоб дозволити будь-який час у діапазоні. Початок/кінець — у розширених.'
                      )}
                    </p>
                  )}
                  {allDayDuration && (
                    <p className="mb-2 text-xs text-slate-600">
                      {pick(
                        'Entire day uses one start per selected day.',
                        'Режим "весь день" використовує один старт на кожен вибраний день.'
                      )}
                    </p>
                  )}
                  {/* With nothing picked, the "Optional…" hint or the any-time card already says what to do. */}
                  {!showQuickAvailabilityBlocks && !allDayDuration && selectedSlots.size > 0 && (
                    <p className="mb-2 text-xs text-slate-600">
                      {pick(
                        'Pick the times that could work.',
                        'Оберіть часи, які можуть підійти.'
                      )}
                    </p>
                  )}
                  {shouldShowCollapsedMobileAnyTimeCard && (
                    <section
                      data-testid="mobile-any-time-summary-card"
                      className="surface-card grid gap-2 rounded-2xl p-3"
                    >
                      <div className="grid gap-1">
                        <p className="text-muted-ui text-xs font-semibold uppercase tracking-wide">
                          {pick('Any time in range', 'Будь-який час у діапазоні')}
                        </p>
                        <p className="text-sm font-semibold text-ink">
                          {pick(
                            'Create now to let people choose any start time in this window.',
                            'Створіть зараз, щоб дозволити учасникам обирати будь-який старт у цьому вікні.'
                          )}
                        </p>
                        <p className="text-muted-ui text-xs">
                          {pick(
                            `Current window: ${slotRangeStart} to ${slotRangeEnd}. Open specific times only if you want to limit the choices.`,
                            `Поточне вікно: ${slotRangeStart} до ${slotRangeEnd}. Відкрийте конкретні часи лише якщо хочете обмежити вибір.`
                          )}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setMobileSpecificTimesExpanded(true)}
                        className="button-secondary-ui touch-target inline-flex min-h-[44px] items-center justify-center rounded-xl px-4 text-sm font-semibold"
                      >
                        {pick('Pick specific times instead', 'Натомість вибрати конкретні часи')}
                      </button>
                    </section>
                  )}
                  {showAdvancedAvailabilityEditor && (
                    <div className={availabilityEditorLayoutClass}>
                      {shouldShowCollapsedMobileAnyTimeCard ? null : shouldDeferAvailabilityGrid ? (
                        <DeferredMount
                          testId="proposed-slots-grid-panel"
                          className={`defer-render ${
                            isMobileWizard
                              ? 'surface-card overflow-auto rounded-2xl p-2 sm:p-3 max-h-[70vh]'
                              : 'surface-card overflow-auto rounded-2xl p-2 sm:p-3 max-h-[70vh] xl:col-start-1 xl:row-start-1'
                          }`}
                          rootMargin="460px 0px"
                          minHeight={gridPlaceholderHeight}
                          placeholder={
                            <div className="surface-card text-muted-ui flex min-h-[360px] items-center justify-center rounded-xl text-xs">
                              {pick('Loading availability grid...', 'Завантаження сітки доступності...')}
                            </div>
                          }
                        >
                          <Suspense
                            fallback={
                              <div className="surface-card text-muted-ui flex min-h-[360px] items-center justify-center rounded-xl text-xs">
                                {pick('Loading availability grid...', 'Завантаження сітки доступності...')}
                              </div>
                            }
                          >
                            <LazyProposedSlotsPicker
                              key={`${eventType}-${effectiveSlotDurationMinutes}-${allDayDuration}-${slotPickerRevision}`}
                              days={dayColumns}
                              selectedSlots={selectedSlots}
                              slotDurationMinutes={effectiveSlotDurationMinutes}
                              slotGranularityMinutes={slotGranularityMinutes}
                              rangeStart={slotRangeStart}
                              rangeEnd={slotRangeEnd}
                              onRangeStartChange={onRangeStartChanged}
                              onRangeEndChange={onRangeEndChanged}
                              onSelectedSlotsChange={setSelectedSlots}
                              denseDesktop={isWorkspaceDesktop}
                              rangeControlsPosition={isMobileWizard ? 'bottom' : 'top'}
                            />
                          </Suspense>
                        </DeferredMount>
                      ) : (
                        <Suspense
                          fallback={
                            <div className="surface-card text-muted-ui flex min-h-[360px] items-center justify-center rounded-xl text-xs">
                              {pick('Loading availability grid...', 'Завантаження сітки доступності...')}
                            </div>
                          }
                        >
                          <div className="overflow-visible rounded-none border-0 bg-transparent p-0 xl:col-start-1 xl:row-start-1">
                            <LazyProposedSlotsPicker
                              key={`${eventType}-${effectiveSlotDurationMinutes}-${allDayDuration}-${slotPickerRevision}`}
                              days={dayColumns}
                              selectedSlots={selectedSlots}
                              slotDurationMinutes={effectiveSlotDurationMinutes}
                              slotGranularityMinutes={slotGranularityMinutes}
                              rangeStart={slotRangeStart}
                              rangeEnd={slotRangeEnd}
                              onRangeStartChange={onRangeStartChanged}
                              onRangeEndChange={onRangeEndChanged}
                              onSelectedSlotsChange={setSelectedSlots}
                              denseDesktop={isWorkspaceDesktop}
                              rangeControlsPosition={isMobileWizard ? 'bottom' : 'top'}
                            />
                          </div>
                        </Suspense>
                      )}
                      {!isWorkspaceDesktop && !shouldShowCollapsedMobileAnyTimeCard && (
                        <p className={`text-subtle-ui mt-2 text-xs ${isMobileWizard ? '' : 'xl:col-start-1'}`}>
                          {pick(
                            'Long grid? Scroll inside this panel to review times faster.',
                            'Дуже довга сітка? Прокручуйте всередині цієї панелі, щоб швидше переглядати часи.'
                          )}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              </div>

            {advancedSettingsPanel}

            {!isMobileWizard && error && (
              <p ref={errorRef} className="surface-danger rounded-lg px-3 py-2 text-sm">
                {error}
              </p>
            )}

            {!isMobileWizard && (
              <div
                className="safe-sticky-actions surface-card sticky bottom-3 z-20 mt-1 w-auto min-w-0 rounded-2xl p-2 backdrop-blur"
              >
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div className="text-muted-ui flex flex-wrap items-center gap-x-3 gap-y-1 text-2xs">
                    <span>
                      {pick('Times selected', 'Вибрані часи')}: <span className="font-semibold text-ink">{selectedSlots.size}</span>
                    </span>
                  </div>
                  {error && <span className="text-xs font-semibold text-rose-700">{error}</span>}
                  <button
                    type="submit"
                    disabled={loading}
                    className="touch-target w-full rounded-xl bg-accent px-4 font-semibold text-white transition hover:brightness-95 disabled:opacity-60 sm:w-auto sm:min-w-[200px]"
                  >
                    {loading ? pick('Creating...', 'Створення...') : pick('Create event', 'Створити подію')}
                  </button>
                </div>
              </div>
            )}
            </form>
            {showTemplateSheetDialog && (
              <>
                <button
                  type="button"
                  aria-label={pick('Close template picker', 'Закрити вибір шаблону')}
                  onClick={closeTemplateSheet}
                  data-dialog-allow-interaction="true"
                  className="fixed inset-0 z-40 bg-black/30"
                />
                <section
                  ref={templateSheetRef}
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby="template-sheet-title"
                  tabIndex={-1}
                  className="safe-bottom-sheet surface-card fixed inset-x-0 bottom-0 z-50 max-h-[78vh] overflow-auto rounded-t-2xl p-4"
                >
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <p id="template-sheet-title" className="text-sm font-semibold text-ink">
                      {pick('Template library', 'Бібліотека шаблонів')}
                    </p>
                    <button
                      ref={templateSheetCloseRef}
                      type="button"
                      onClick={closeTemplateSheet}
                      className="touch-target rounded-lg border border-slate-300 px-3 text-xs font-semibold text-ink"
                    >
                      {pick('Close', 'Закрити')}
                    </button>
                  </div>
                  <div className="grid gap-2">
                    {templates.map((template) => (
                      <button
                        key={template.id}
                        type="button"
                        onClick={() => applyTemplate(template)}
                        className={`touch-target rounded-xl border p-3 text-left ${
                          selectedTemplateId === template.id ? 'border-accent bg-soft/40' : 'border-slate-300 bg-white'
                        }`}
                      >
                        <p className="text-sm font-semibold text-ink">{template.name}</p>
                        <p className="mt-1 text-xs text-slate-600">{template.description}</p>
                        <p className="mt-1 text-2xs text-slate-500">
                          {template.event_type === 'recurring' ? pick('Recurring', 'Повторювана') : pick('One-time', 'Одноразова')} · {template.slot_duration_minutes}{' '}
                          {pick('min', 'хв')}
                        </p>
                      </button>
                    ))}
                  </div>
                </section>
              </>
            )}
          </section>
        )}

        {(created || recoveryStatus) && (
          <details
            className="mb-4 rounded-2xl border border-slate-200 bg-white p-3 shadow-panel"
            open={Boolean(recoveryStatus) || (Boolean(created) && !inTelegram && !isMobileWizard)}
          >
            <summary className="cursor-pointer text-sm font-semibold text-ink">
              {pick('Organizer restore link', 'Посилання для відновлення організатора')}
            </summary>
            <div className="mt-3">
              <p className="text-xs text-slate-600">
                {pick(
                  'Save this link in a safe place. Opening it later restores organizer access automatically.',
                  'Збережіть це посилання у безпечному місці. Відкриття згодом автоматично відновить доступ організатора.'
                )}
              </p>
              <p className="mt-1 text-xs text-amber-700">
                {pick(
                  'Do not share this link. Anyone with it can manage your event.',
                  'Не діліться цим посиланням. Будь-хто з ним зможе керувати подією.'
                )}
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={onCopyRecoveryCode}
                  className="inline-flex h-9 items-center rounded-lg border border-accent px-3 text-xs font-semibold text-ink"
                >
                  {pick('Copy organizer restore link', 'Скопіювати посилання для відновлення організатора')}
                </button>
              </div>
              {recoveryStatus && (
                <p className={`mt-2 text-xs ${recoveryStatus.tone === 'success' ? 'text-emerald-700' : 'text-rose-700'}`}>{recoveryStatus.message}</p>
              )}
            </div>
          </details>
        )}

        <DeferredMount
          testId="create-secondary-aids"
          className="defer-render mt-4"
          rootMargin="260px 0px"
          minHeight={showSecondaryCreateAids || organizerEvents.length > 0 || participantEvents.length > 0 ? 140 : 40}
          placeholder={<div className="min-h-[40px]" />}
        >
          {(showSecondaryCreateAids || created) && !showCreatedDesktopBoard && organizerEvents.length > 0 && (
            <details
              className="mb-4 rounded-2xl border border-slate-200 bg-white p-3 shadow-panel"
              open={Boolean(created) && !inTelegram}
            >
              <summary className="cursor-pointer text-sm font-semibold text-ink">
                {pick('Your events', 'Ваші події')} ({organizerEvents.length})
              </summary>
              <p className="mt-2 text-xs text-slate-500">
                {pick('Saved on this browser', 'Збережено у цьому браузері')}.{' '}
                {pick(
                  'If you delete an event, the link stops working for everyone.',
                  'Якщо ви видалите подію, посилання перестане працювати для всіх.'
                )}
              </p>
              <div className="mt-3 grid gap-2">
                {organizerEvents.map((eventItem) => (
                  <div key={eventItem.slug} className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <p className="break-words text-sm font-semibold text-ink">{eventItem.title}</p>
                      <p className="text-xs text-slate-500">
                        {eventItem.eventType === 'recurring' ? pick('Recurring', 'Повторювана') : pick('One-time', 'Одноразова')} ·{' '}
                        {new Date(eventItem.updatedAt).toLocaleString(getIntlLocale(locale))}
                      </p>
                    </div>
                    <div className="flex w-full flex-wrap items-center gap-2 sm:ml-3 sm:w-auto sm:justify-end">
                      <Link
                        to={`/e/${eventItem.slug}`}
                        className="inline-flex h-9 items-center rounded-lg border border-accent px-3 text-xs font-semibold text-ink"
                      >
                        {pick('Open', 'Відкрити')}
                      </Link>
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
          )}

          {(showSecondaryCreateAids || created) && participantEvents.length > 0 && (
            <details className="mb-4 rounded-2xl border border-slate-200 bg-white p-3 shadow-panel">
              <summary className="cursor-pointer text-sm font-semibold text-ink">
                {pick('Events you joined', 'Події, до яких ви приєдналися')} ({participantEvents.length})
              </summary>
              <p className="mt-2 text-xs text-slate-500">
                {pick('Saved on this browser', 'Збережено у цьому браузері')}.{' '}
                {pick(
                  'Removing here only clears the list; your votes stay recorded.',
                  'Видалення тут лише прибирає зі списку; ваші голоси зберігаються.'
                )}
              </p>
              <div className="mt-3 grid gap-2">
                {participantEvents.map((eventItem) => (
                  <div key={eventItem.slug} className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <p className="break-words text-sm font-semibold text-ink">{eventItem.title}</p>
                      <p className="text-xs text-slate-500">
                        {eventItem.eventType === 'recurring' ? pick('Recurring', 'Повторювана') : pick('One-time', 'Одноразова')} ·{' '}
                        {new Date(eventItem.updatedAt).toLocaleString(getIntlLocale(locale))}
                      </p>
                    </div>
                    <div className="flex w-full flex-wrap items-center gap-2 sm:ml-3 sm:w-auto sm:justify-end">
                      <Link
                        to={`/e/${eventItem.slug}`}
                        className="inline-flex h-9 items-center rounded-lg border border-accent px-3 text-xs font-semibold text-ink"
                      >
                        {pick('Open', 'Відкрити')}
                      </Link>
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

          <FooterMetaLinks className="pb-4" />
        </DeferredMount>

        {showCreatedQR && created && (
          <>
            <button
              type="button"
              aria-label={pick('Close QR code', 'Закрити QR-код')}
              onClick={closeCreatedQR}
              data-dialog-allow-interaction="true"
              className="fixed inset-0 z-40 bg-black/30"
            />
            <div
              ref={createdQrDialogRef}
              role="dialog"
              aria-modal="true"
              aria-label={pick('Event QR code', 'QR-код події')}
              tabIndex={-1}
              className="fixed inset-x-6 top-1/2 z-50 -translate-y-1/2 rounded-2xl border border-slate-200 bg-white p-4 shadow-panel sm:inset-x-auto sm:left-1/2 sm:w-[360px] sm:-translate-x-1/2"
            >
              <div className="mb-2 flex items-center justify-between">
                <p className="text-sm font-semibold text-ink">{pick('Scan to join', 'Скануйте, щоб приєднатися')}</p>
                <button ref={createdQrCloseRef} type="button" onClick={closeCreatedQR} className="rounded-md px-2 py-1 text-xs text-slate-600">
                  {pick('Close', 'Закрити')}
                </button>
              </div>
              {createdQrDataUrl ? (
                <img src={createdQrDataUrl} alt={pick('Event QR code', 'QR-код події')} className="mx-auto h-64 w-64 rounded-lg border border-slate-200" />
              ) : (
                <p className="py-16 text-center text-sm text-slate-600">{pick('Generating QR code...', 'Генеруємо QR-код...')}</p>
              )}
              <p className="mt-2 break-all text-2xs text-slate-500">{created.share_url}</p>
            </div>
          </>
        )}

        {!created && isMobileWizard && (
          <MobileActionBar
            // isMobileWizard (max-width 768px) already decides; without this, 640–768px showed no Create button.
            showOnAllWidths
            primaryLabel={loading ? pick('Creating...', 'Створення...') : pick('Create event', 'Створити подію')}
            primaryDisabled={loading}
            primaryFormId="create-event-form"
            primaryType="submit"
            statusText={error || undefined}
            statusTone={error ? 'error' : 'neutral'}
          />
        )}

      </div>
    </main>
  );
}
