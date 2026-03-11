import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { format } from 'date-fns';

import {
  createEvent,
  deleteEvent,
  getCalendarOverlayProviders,
  getEvent,
  getEventSlugAvailability,
  getTemplates,
  getTrafficGateStatus,
  hideParticipantEvent,
  parseCalendarOverlayICS,
  startCalendarOverlayOAuth
} from '../api/client';
import { LanguageSwitcher } from '../components/LanguageSwitcher';
import { DeferredMount } from '../components/DeferredMount';
import { ProposedSlotsPicker, parseProposedSlotKey } from '../components/ProposedSlotsPicker';
import { ThemeSwitcher } from '../components/ThemeSwitcher';
import { TimezoneSelect } from '../components/TimezoneSelect';
import { trackApiError, trackEvent } from '../lib/analytics';
import { getExperimentVariant } from '../lib/experiments';
import { getDateFnsLocale, getIntlLocale, type Locale, useI18n } from '../lib/i18n';
import { buildInviteText } from '../lib/invite';
import {
  loadOrganizerEvents,
  loadOrganizerToken,
  loadParticipantCredentials,
  loadParticipantEvents,
  exportParticipantRecoveryCode,
  importParticipantRecoveryCode,
  purgeStoredEvent,
  removeOrganizerEvent,
  removeParticipantEvent,
  saveOrganizerEvent,
  saveOrganizerToken
} from '../lib/sessionStore';
import { detectTimezone, detectTimezoneWithFallback, type TimezoneDetection } from '../lib/timezone';
import { useMediaQuery } from '../lib/useMediaQuery';
import { useDialogA11y } from '../lib/useDialogA11y';
import type {
  CalendarOverlayBlock,
  CalendarOverlayProvider,
  CalendarOverlayProviderStatus,
  CalendarOverlayResponse,
  TemplateSummary,
  TrafficGateStatus
} from '../types/api';

function todayISO(): string {
  return new Date().toISOString().slice(0, 10);
}

const WEEKDAYS = [1, 2, 3, 4, 5, 6, 0];

const DURATION_MINUTE_OPTIONS = [0, 15, 30, 45];
const DEFAULT_SLOT_DURATION_MINUTES = 30;
const DEFAULT_SLOT_GRANULARITY_MINUTES = 30;
const SLOT_GRANULARITY_OPTIONS = [15, 30, 60] as const;
const SIMPLE_DURATION_PRESETS_MINUTES = [
  15, 30, 45, 60, 75, 90, 105, 120, 150, 180, 210, 240, 300, 360, 420, 480, 600, 720, 960, 1200, 1440
];
const DEFAULT_EXPIRATION_DAYS = 14;
const EXPIRATION_DAY_OPTIONS = [1, 7, 14, 30] as const;
const MIN_SLOT_DURATION_MINUTES = 15;
const MAX_SLOT_DURATION_MINUTES = 1440;
const MAX_RANGE_END_MINUTES = 23 * 60 + 45;
const DEFAULT_VISIBLE_START = '08:00';
const DEFAULT_VISIBLE_END = '20:00';
const SLOT_KEY_SEP = '__';
const CUSTOM_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
type CreateWizardStep = 'details' | 'availability' | 'share';
type CreatePlanningMode = 'simple' | 'advanced';
type SlugAvailabilityState = 'idle' | 'checking' | 'available' | 'taken' | 'invalid' | 'error';
type SharePrimaryActionVariant = 'copy_link' | 'share' | 'email';
const HERO_SLOGAN_BY_LOCALE: Record<Locale, string> = {
  en: 'Create in minutes: set options, share link, collect votes, finalize.',
  uk: 'Створіть за хвилини: налаштуйте, поділіться, зберіть голоси, зафіксуйте час.',
  es: 'Comparte el enlace. Reúne votos. Elige el horario.',
  hi: 'लिंक साझा करें। वोट इकट्ठा करें। समय चुनें।',
  fr: 'Partagez le lien. Collectez les votes. Choisissez le créneau.',
  de: 'Link teilen. Stimmen sammeln. Slot auswählen.',
  'pt-BR': 'Compartilhe o link. Reúna votos. Escolha o horário.',
  pl: 'Udostępnij link. Zbierz głosy. Wybierz termin.',
  'zh-Hans': '分享链接，收集投票，选定时段。'
};

type QuickStartPreset = {
  id: 'team_sync' | 'study_group' | 'dinner' | 'interview_loop';
  title: string;
  eventType: 'one_time' | 'recurring';
  durationMinutes: number;
  start: string;
  end: string;
  weekdays?: number[];
};

const QUICK_START_PRESETS: QuickStartPreset[] = [
  {
    id: 'team_sync',
    title: 'Team sync',
    eventType: 'recurring',
    durationMinutes: 30,
    start: '09:00',
    end: '17:00',
    weekdays: [1, 2, 3, 4, 5]
  },
  {
    id: 'study_group',
    title: 'Study group',
    eventType: 'recurring',
    durationMinutes: 60,
    start: '18:00',
    end: '21:00',
    weekdays: [1, 3, 5]
  },
  {
    id: 'dinner',
    title: 'Dinner',
    eventType: 'one_time',
    durationMinutes: 120,
    start: '18:00',
    end: '22:00'
  },
  {
    id: 'interview_loop',
    title: 'Interview loop',
    eventType: 'one_time',
    durationMinutes: 60,
    start: '10:00',
    end: '16:00'
  }
];

type CalendarOverlayOAuthMessage = {
  type: 'when2plan_calendar_overlay_oauth';
  provider: CalendarOverlayProvider;
  status: 'success' | 'error';
  overlay?: CalendarOverlayResponse;
  error?: string;
};

function defaultOverlayProviderStatus(provider: CalendarOverlayProvider): CalendarOverlayProviderStatus {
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

function normalizeOverlayProviderStatus(
  provider: CalendarOverlayProvider,
  status?: CalendarOverlayProviderStatus | null
): CalendarOverlayProviderStatus {
  const fallback = defaultOverlayProviderStatus(provider);
  return {
    enabled: Boolean(status?.enabled),
    status: status?.status || (status?.enabled ? 'ready' : fallback.status),
    display_name: status?.display_name || fallback.display_name,
    setup_hint: status?.setup_hint || (status?.enabled ? 'OAuth configured. Connect to import busy/free blocks.' : fallback.setup_hint),
    missing_required_env: status?.enabled ? [] : status?.missing_required_env || fallback.missing_required_env
  };
}

function isMissingEventError(error: string | null): boolean {
  if (!error) {
    return false;
  }
  const normalized = error.toLowerCase();
  return normalized.includes('not found') || normalized.includes('deleted') || normalized.includes('expired');
}

function formatOneTimeDay(day: string, locale: Locale): string {
  const date = new Date(`${day}T00:00:00`);
  return format(date, 'EEE yyyy-MM-dd', { locale: getDateFnsLocale(locale) });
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

export function CreateEventPage() {
  const { locale, pick } = useI18n();
  const location = useLocation();
  const navigate = useNavigate();
  const createdSectionRef = useRef<HTMLElement | null>(null);
  const copyLinkButtonRef = useRef<HTMLButtonElement | null>(null);
  const createdQrDialogRef = useRef<HTMLDivElement | null>(null);
  const createdQrCloseRef = useRef<HTMLButtonElement | null>(null);
  const initialTimezoneDetection = useMemo(() => detectTimezone(), []);
  const [timezoneDetection, setTimezoneDetection] = useState<TimezoneDetection>(initialTimezoneDetection);
  const [timezoneTouched, setTimezoneTouched] = useState(false);
  const [title, setTitle] = useState('');
  const [eventType, setEventType] = useState<'one_time' | 'recurring'>('recurring');
  const [anonymousMode, setAnonymousMode] = useState(false);
  const [slotDurationMinutes, setSlotDurationMinutes] = useState(DEFAULT_SLOT_DURATION_MINUTES);
  const [slotGranularityMinutes, setSlotGranularityMinutes] = useState<number>(DEFAULT_SLOT_GRANULARITY_MINUTES);
  const [allDayDuration, setAllDayDuration] = useState(false);
  const [slotRangeStart, setSlotRangeStart] = useState(DEFAULT_VISIBLE_START);
  const [slotRangeEnd, setSlotRangeEnd] = useState(DEFAULT_VISIBLE_END);
  const [expirationDays, setExpirationDays] = useState<number>(DEFAULT_EXPIRATION_DAYS);
  const [eventTimezone, setEventTimezone] = useState(initialTimezoneDetection.timezone);
  const isMobileWizard = useMediaQuery('(max-width: 768px)');
  const [wizardStep, setWizardStep] = useState<CreateWizardStep>('details');

  const [dayInput, setDayInput] = useState(todayISO());
  const [oneTimeDays, setOneTimeDays] = useState<string[]>([todayISO()]);
  const [recurringWeekdays, setRecurringWeekdays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [selectedSlots, setSelectedSlots] = useState<Set<string>>(new Set());
  const [slotPickerRevision, setSlotPickerRevision] = useState(0);
  const [overlayEnabled, setOverlayEnabled] = useState(false);
  const [overlayBusySlots, setOverlayBusySlots] = useState<Set<string>>(new Set());
  const [overlaySuggestedSlots, setOverlaySuggestedSlots] = useState<Set<string>>(new Set());
  const [overlayImportBusy, setOverlayImportBusy] = useState(false);
  const [overlayImportError, setOverlayImportError] = useState<string | null>(null);
  const [overlayFileName, setOverlayFileName] = useState<string | null>(null);
  const [overlayParsedEvents, setOverlayParsedEvents] = useState(0);
  const [overlayProviders, setOverlayProviders] = useState<Record<CalendarOverlayProvider, CalendarOverlayProviderStatus>>({
    google: defaultOverlayProviderStatus('google'),
    outlook: defaultOverlayProviderStatus('outlook')
  });
  const [overlayOAuthBusyProvider, setOverlayOAuthBusyProvider] = useState<CalendarOverlayProvider | null>(null);
  const [planningMode, setPlanningMode] = useState<CreatePlanningMode>('simple');
  const [customSlugInput, setCustomSlugInput] = useState('');
  const [accessPasscodeInput, setAccessPasscodeInput] = useState('');
  const [customSlugAvailabilityState, setCustomSlugAvailabilityState] = useState<SlugAvailabilityState>('idle');
  const [customSlugAvailabilityMessage, setCustomSlugAvailabilityMessage] = useState<string | null>(null);
  const [showTemplateSheet, setShowTemplateSheet] = useState(false);
  const templateSheetRef = useRef<HTMLElement | null>(null);
  const templateSheetCloseRef = useRef<HTMLButtonElement | null>(null);
  const [showAdvancedGridEditorMobile, setShowAdvancedGridEditorMobile] = useState(false);
  const [blockDayKey, setBlockDayKey] = useState('');
  const [blockStartInput, setBlockStartInput] = useState('09:00');
  const [blockEndInput, setBlockEndInput] = useState('17:00');
  const [availabilityBlockNotice, setAvailabilityBlockNotice] = useState<string | null>(null);
  const showPricingExperiment = import.meta.env.VITE_SHOW_PRICING_EXPERIMENT === 'true';
  const calendarOverlayBetaEnabled = import.meta.env.VITE_ENABLE_CALENDAR_OVERLAY_BETA === 'true';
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
  const [recoveryStatus, setRecoveryStatus] = useState<{ tone: 'success' | 'error'; message: string } | null>(null);
  const [templates, setTemplates] = useState<TemplateSummary[]>([]);
  const [trafficGateStatus, setTrafficGateStatus] = useState<TrafficGateStatus | null>(null);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string | null>(null);
  const [createdFromTemplateName, setCreatedFromTemplateName] = useState<string | null>(null);
  const [organizerEvents, setOrganizerEvents] = useState(() => loadOrganizerEvents());
  const [participantEventsRaw, setParticipantEvents] = useState(() => loadParticipantEvents());
  const organizerSlugs = useMemo(() => new Set(organizerEvents.map((eventItem) => eventItem.slug)), [organizerEvents]);
  const participantEvents = useMemo(
    () => participantEventsRaw.filter((eventItem) => !organizerSlugs.has(eventItem.slug)),
    [participantEventsRaw, organizerSlugs]
  );
  const weekdayOrder = useMemo(() => new Map(WEEKDAYS.map((day, index) => [day, index])), []);
  const isDetailsStep = wizardStep === 'details';
  const isAvailabilityStep = wizardStep === 'availability';
  const isShareStep = wizardStep === 'share';
  const isWorkspaceDesktop = !isMobileWizard;
  const showCreatedDesktopBoard = Boolean(created) && !isMobileWizard;
  const isSimplePlanningMode = planningMode === 'simple';
  const showQuickAvailabilityBlocks = planningMode === 'advanced' && isMobileWizard;
  const showAdvancedAvailabilityEditor = !isMobileWizard || allDayDuration || (planningMode === 'advanced' && showAdvancedGridEditorMobile);
  const createSharePrimaryVariant = useMemo<SharePrimaryActionVariant>(
    () => getExperimentVariant('create_share_primary_action', ['copy_link', 'share', 'email']),
    []
  );
  const showOverlayTools = planningMode === 'advanced' && calendarOverlayBetaEnabled;
  const useAvailabilitySideColumn = !isMobileWizard && showOverlayTools && !isWorkspaceDesktop;
  const availabilityEditorLayoutClass = isMobileWizard
    ? 'grid gap-2'
    : useAvailabilitySideColumn
      ? 'grid gap-3 xl:grid-cols-[minmax(0,1fr)_320px] xl:items-start'
      : 'grid gap-3';
  const showTemplateSheetDialog = showTemplateLibrary && showTemplateSheet && planningMode === 'advanced' && templates.length > 0;
  const noCalendarOAuthProvidersEnabled = !overlayProviders.google.enabled && !overlayProviders.outlook.enabled;
  const emptyOverlaySlots = useMemo(() => new Set<string>(), []);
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

  const toOverlaySlotKey = (block: CalendarOverlayBlock): string => `${block.day_key}${SLOT_KEY_SEP}${block.time_key}`;

  const closeTemplateSheet = useCallback(() => {
    setShowTemplateSheet(false);
  }, []);
  const closeCreatedQR = useCallback(() => {
    setShowCreatedQR(false);
  }, []);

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

  const clearOverlay = () => {
    setOverlayEnabled(false);
    setOverlayBusySlots(new Set());
    setOverlaySuggestedSlots(new Set());
    setOverlayImportError(null);
    setOverlayParsedEvents(0);
    setOverlayFileName(null);
  };

  const onEventTimezoneChange = (nextTimezone: string) => {
    clearOverlay();
    setTimezoneTouched(true);
    setEventTimezone(nextTimezone);
    trackEvent('timezone_changed', {
      scope: 'event_timezone',
      source: 'manual'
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
    if (!calendarOverlayBetaEnabled) {
      setOverlayProviders({
        google: defaultOverlayProviderStatus('google'),
        outlook: defaultOverlayProviderStatus('outlook')
      });
      return;
    }
    let active = true;
    getCalendarOverlayProviders()
      .then((response) => {
        if (!active) {
          return;
        }
        setOverlayProviders({
          google: normalizeOverlayProviderStatus('google', response.providers.google),
          outlook: normalizeOverlayProviderStatus('outlook', response.providers.outlook)
        });
      })
      .catch((err) => {
        trackApiError('/api/calendar/overlay/providers', err);
        if (!active) {
          return;
        }
        setOverlayProviders({
          google: defaultOverlayProviderStatus('google'),
          outlook: defaultOverlayProviderStatus('outlook')
        });
      });
    return () => {
      active = false;
    };
  }, [calendarOverlayBetaEnabled]);

  useEffect(() => {
    if (calendarOverlayBetaEnabled) {
      return;
    }
    setOverlayEnabled(false);
    setOverlayBusySlots(new Set());
    setOverlaySuggestedSlots(new Set());
    setOverlayImportBusy(false);
    setOverlayImportError(null);
    setOverlayFileName(null);
    setOverlayParsedEvents(0);
    setOverlayOAuthBusyProvider(null);
  }, [calendarOverlayBetaEnabled]);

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
    if (!showPricingExperiment) {
      setTrafficGateStatus(null);
      return;
    }
    let active = true;
    getTrafficGateStatus()
      .then((status) => {
        if (!active) {
          return;
        }
        setTrafficGateStatus(status);
      })
      .catch((err) => {
        trackApiError('/api/admin/traffic/rolling-30d', err);
        if (active) {
          setTrafficGateStatus(null);
        }
      });
    return () => {
      active = false;
    };
  }, [showPricingExperiment]);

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
    if (planningMode !== 'advanced') {
      setCustomSlugAvailabilityState('idle');
      setCustomSlugAvailabilityMessage(null);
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
  }, [customSlugInput, planningMode, pick]);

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
  const simpleDurationOptions = useMemo(() => {
    const next = SIMPLE_DURATION_PRESETS_MINUTES.filter(
      (minutes) => minutes >= MIN_SLOT_DURATION_MINUTES && minutes <= maxSlotDurationMinutes
    );
    if (slotDurationMinutes >= MIN_SLOT_DURATION_MINUTES && slotDurationMinutes <= maxSlotDurationMinutes && !next.includes(slotDurationMinutes)) {
      next.push(slotDurationMinutes);
    }
    return next.sort((a, b) => a - b);
  }, [maxSlotDurationMinutes, slotDurationMinutes]);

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
    if (!isMobileWizard && wizardStep !== 'details') {
      setWizardStep('details');
    }
  }, [isMobileWizard, wizardStep]);

  useEffect(() => {
    if (planningMode === 'simple' && slotGranularityMinutes !== DEFAULT_SLOT_GRANULARITY_MINUTES) {
      setSlotGranularityMinutes(DEFAULT_SLOT_GRANULARITY_MINUTES);
    }
  }, [planningMode, slotGranularityMinutes]);

  useEffect(() => {
    if (planningMode !== 'advanced' || templates.length === 0) {
      setShowTemplateSheet(false);
    }
  }, [planningMode, templates.length]);

  useEffect(() => {
    if (dayColumns.length === 0) {
      setBlockDayKey('');
      return;
    }
    if (!dayColumns.some((day) => day.key === blockDayKey)) {
      setBlockDayKey(dayColumns[0]?.key || '');
    }
  }, [dayColumns, blockDayKey]);

  useEffect(() => {
    if (!created) {
      return;
    }
    const handle = window.setTimeout(() => {
      createdSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      copyLinkButtonRef.current?.focus();
    }, 120);
    return () => window.clearTimeout(handle);
  }, [created]);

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

  function addOneTimeDay() {
    if (!dayInput) {
      return;
    }
    clearOverlay();
    setOneTimeDays((prev) => {
      if (prev.includes(dayInput)) {
        return prev;
      }
      if (prev.length >= 10) {
        setError(pick('One-time events support up to 10 days.', 'Одноразові події підтримують до 10 днів.'));
        return prev;
      }
      setError(null);
      return [...prev, dayInput].sort((a, b) => a.localeCompare(b));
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
      setOneTimeDays(nextDays.length > 0 ? nextDays : [todayISO()]);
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
      setRecurringWeekdays(nextWeekdays.length > 0 ? nextWeekdays : [1, 2, 3, 4, 5]);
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
        return prev.filter((value) => value !== weekday);
      }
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

  function applyOverlayResult(sourceLabel: string, response: CalendarOverlayResponse, source: 'ics' | 'oauth_google' | 'oauth_outlook') {
    const busy = new Set(response.busy_blocks.map(toOverlaySlotKey));
    const suggested = new Set(response.suggested_slots.map(toOverlaySlotKey));
    for (const key of busy) {
      suggested.delete(key);
    }

    setOverlayBusySlots(busy);
    setOverlaySuggestedSlots(suggested);
    setOverlayEnabled(true);
    setOverlayFileName(sourceLabel);
    setOverlayParsedEvents(response.parsed_events);
    trackEvent('calendar_overlay_imported', {
      mode: eventType,
      parsed_events: response.parsed_events,
      busy_blocks: busy.size,
      suggested_slots: suggested.size,
      source
    });
  }

  function waitForOAuthOverlayMessage(provider: CalendarOverlayProvider, popupWindow: Window): Promise<CalendarOverlayResponse> {
    return new Promise((resolve, reject) => {
      const timeoutID = window.setTimeout(() => {
        cleanup();
        reject(new Error(pick('Calendar connection timed out.', 'Час очікування підключення календаря вичерпано.')));
      }, 120000);
      const closedCheckID = window.setInterval(() => {
        if (!popupWindow.closed) {
          return;
        }
        cleanup();
        reject(new Error(pick('Failed to connect calendar.', 'Не вдалося підключити календар.')));
      }, 400);
      const onMessage = (event: MessageEvent) => {
        const data = event.data as CalendarOverlayOAuthMessage | null;
        if (!data || data.type !== 'when2plan_calendar_overlay_oauth' || data.provider !== provider) {
          return;
        }
        cleanup();
        if (data.status === 'success' && data.overlay) {
          resolve(data.overlay);
          return;
        }
        reject(new Error(data.error || pick('Failed to connect calendar.', 'Не вдалося підключити календар.')));
      };
      const cleanup = () => {
        window.clearTimeout(timeoutID);
        window.clearInterval(closedCheckID);
        window.removeEventListener('message', onMessage);
      };
      window.addEventListener('message', onMessage);
    });
  }

  async function onConnectCalendarProvider(provider: CalendarOverlayProvider) {
    if (!calendarOverlayBetaEnabled) {
      return;
    }
    if (dayColumns.length === 0) {
      setOverlayImportError('Select at least one day before importing a calendar overlay.');
      return;
    }
    const providerState = overlayProviders[provider];
    if (!providerState.enabled) {
      setOverlayImportError(
        providerState.setup_hint ||
          (provider === 'google'
            ? pick(
                'Google Calendar OAuth is not configured on this server yet. Use ICS import for now.',
                'OAuth Google Calendar ще не налаштований на цьому сервері. Тимчасово використайте імпорт ICS.'
              )
            : pick(
                'Outlook Calendar OAuth is not configured on this server yet. Use ICS import for now.',
                'OAuth Outlook Calendar ще не налаштований на цьому сервері. Тимчасово використайте імпорт ICS.'
              ))
      );
      return;
    }
    const popupWindow = window.open('', `when2plan-calendar-${provider}`, 'popup,width=520,height=700');
    if (!popupWindow) {
      setOverlayImportError(pick('Allow pop-ups to connect your calendar.', 'Дозвольте спливаючі вікна для підключення календаря.'));
      return;
    }

    setOverlayOAuthBusyProvider(provider);
    setOverlayImportError(null);
    try {
      const start = await startCalendarOverlayOAuth(provider, {
        event_type: eventType,
        day_keys: dayColumns.map((day) => day.key),
        event_timezone: eventTimezone,
        slot_duration_minutes: effectiveSlotDurationMinutes,
        range_start: slotRangeStart,
        range_end: slotRangeEnd
      });
      popupWindow.location.href = start.authorization_url;
      const overlay = await waitForOAuthOverlayMessage(provider, popupWindow);
      if (provider === 'google') {
        applyOverlayResult('Google calendar', overlay, 'oauth_google');
      } else {
        applyOverlayResult('Outlook calendar', overlay, 'oauth_outlook');
      }
    } catch (err) {
      trackApiError(`/api/calendar/overlay/oauth/${provider}/start`, err);
      setOverlayImportError(err instanceof Error ? err.message : pick('Failed to connect calendar.', 'Не вдалося підключити календар.'));
      setOverlayEnabled(false);
      setOverlayBusySlots(new Set());
      setOverlaySuggestedSlots(new Set());
      setOverlayParsedEvents(0);
    } finally {
      setOverlayOAuthBusyProvider(null);
      if (!popupWindow.closed) {
        popupWindow.close();
      }
    }
  }

  async function onImportCalendarOverlay(file: File | null) {
    if (!calendarOverlayBetaEnabled) {
      return;
    }
    if (!file) {
      return;
    }
    if (dayColumns.length === 0) {
      setOverlayImportError('Select at least one day before importing a calendar overlay.');
      return;
    }

    setOverlayImportBusy(true);
    setOverlayImportError(null);
    try {
      const icsText =
        typeof file.text === 'function'
          ? await file.text()
          : await new Promise<string>((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () => resolve(String(reader.result || ''));
              reader.onerror = () => reject(new Error('Failed to read calendar file.'));
              reader.readAsText(file);
            });
      const response = await parseCalendarOverlayICS({
        ics_text: icsText,
        event_type: eventType,
        day_keys: dayColumns.map((day) => day.key),
        event_timezone: eventTimezone,
        slot_duration_minutes: effectiveSlotDurationMinutes,
        range_start: slotRangeStart,
        range_end: slotRangeEnd
      });
      applyOverlayResult(file.name, response, 'ics');
    } catch (err) {
      trackApiError('/api/calendar/overlay/ics', err);
      setOverlayImportError(err instanceof Error ? err.message : 'Failed to import calendar overlay.');
      setOverlayEnabled(false);
      setOverlayBusySlots(new Set());
      setOverlaySuggestedSlots(new Set());
      setOverlayParsedEvents(0);
    } finally {
      setOverlayImportBusy(false);
    }
  }

  function onApplyOverlaySuggestions() {
    if (overlaySuggestedSlots.size === 0) {
      return;
    }
    setSelectedSlots((prev) => {
      const next = new Set(prev);
      for (const key of overlaySuggestedSlots) {
        if (!overlayBusySlots.has(key)) {
          next.add(key);
        }
      }
      return next;
    });
    trackEvent('calendar_overlay_suggestions_applied', {
      mode: eventType,
      suggested_slots: overlaySuggestedSlots.size
    });
  }

  function onApplyAvailabilityBlock() {
    const resolvedDayKey = blockDayKey || dayColumns[0]?.key || '';
    if (!resolvedDayKey) {
      setError(pick('Add days first, then paint proposed time slots.', 'Спочатку додайте дні, потім позначте запропоновані слоти.'));
      setAvailabilityBlockNotice(null);
      return;
    }
    if (resolvedDayKey !== blockDayKey) {
      setBlockDayKey(resolvedDayKey);
    }
    const blockStartMinutes = parseTimeToMinutes(blockStartInput);
    const blockEndMinutes = parseTimeToMinutes(blockEndInput);
    const visibleStartMinutes = parseTimeToMinutes(slotRangeStart);
    const visibleEndMinutes = parseTimeToMinutes(slotRangeEnd);
    if (
      blockStartMinutes === null ||
      blockEndMinutes === null ||
      visibleStartMinutes === null ||
      visibleEndMinutes === null ||
      blockEndMinutes <= blockStartMinutes
    ) {
      setError(pick('Choose a valid time window.', 'Оберіть коректне вікно часу.'));
      setAvailabilityBlockNotice(null);
      return;
    }
    const candidateStart = Math.max(blockStartMinutes, visibleStartMinutes);
    const candidateEnd = Math.min(blockEndMinutes, visibleEndMinutes);
    if (candidateEnd - candidateStart < effectiveSlotDurationMinutes) {
      setError(
        pick(
          'Availability block is too short for the selected event length.',
          'Блок доступності закороткий для вибраної тривалості події.'
        )
      );
      setAvailabilityBlockNotice(null);
      return;
    }
    const alignedStart = Math.ceil(candidateStart / slotGranularityMinutes) * slotGranularityMinutes;
    let addedCount = 0;
    const next = new Set(selectedSlots);
    for (let cursor = alignedStart; cursor + effectiveSlotDurationMinutes <= candidateEnd; cursor += slotGranularityMinutes) {
      const time = `${String(Math.floor(cursor / 60)).padStart(2, '0')}:${String(cursor % 60).padStart(2, '0')}`;
      const slotKey = `${resolvedDayKey}${SLOT_KEY_SEP}${time}`;
      if (!next.has(slotKey)) {
        next.add(slotKey);
        addedCount += 1;
      }
    }
    if (addedCount === 0) {
      if (next.size === 0) {
        setError(
          pick(
            'No valid starts could be added from that block. Try a wider block or adjust event length.',
            'З цього блоку не вдалося додати стартів. Спробуйте ширший блок або змініть тривалість події.'
          )
        );
      } else {
        setError(null);
        setAvailabilityBlockNotice(
          pick(
            'No new starts were added from that block.',
            'З цього блоку не додано нових стартів.'
          )
        );
      }
      return;
    }
    setSelectedSlots(next);
    setError(null);
    setAvailabilityBlockNotice(
      pick(
        'Added new starts from this block.',
        'Додано нові старти з цього блоку.'
      )
    );
    trackEvent('availability_block_added', {
      mode: eventType,
      day_key: resolvedDayKey,
      starts_added: addedCount,
      slot_duration_minutes: effectiveSlotDurationMinutes
    });
  }

  function onClearAvailabilityForDay() {
    const resolvedDayKey = blockDayKey || dayColumns[0]?.key || '';
    if (!resolvedDayKey) {
      return;
    }
    if (resolvedDayKey !== blockDayKey) {
      setBlockDayKey(resolvedDayKey);
    }
    setSelectedSlots((prev) => {
      const next = new Set<string>();
      for (const key of prev) {
        const parsed = parseProposedSlotKey(key);
        if (!parsed || parsed.dayKey !== resolvedDayKey) {
          next.add(key);
        }
      }
      return next;
    });
    setError(null);
    setAvailabilityBlockNotice(
      pick(
        'Cleared starts for selected day.',
        'Очищено старти для вибраного дня.'
      )
    );
  }

  function applyQuickStartPreset(preset: QuickStartPreset) {
    setTitle(preset.title);
    setEventType(preset.eventType);
    setSlotDurationMinutes(preset.durationMinutes);
    setAllDayDuration(false);
    setSlotGranularityMinutes(DEFAULT_SLOT_GRANULARITY_MINUTES);
    setSlotRangeStart(preset.start);
    setSlotRangeEnd(preset.end);
    setSelectedSlots(new Set());
    setError(null);
    setAvailabilityBlockNotice(null);
    setSelectedTemplateId(null);
    setCreatedFromTemplateName(null);
    if (preset.eventType === 'recurring') {
      setRecurringWeekdays(preset.weekdays || [1, 2, 3, 4, 5]);
    } else {
      const nextDay = oneTimeDays[0] || todayISO();
      setOneTimeDays([nextDay]);
      setDayInput(nextDay);
    }
    trackEvent('quick_start_applied', {
      quick_start_id: preset.id,
      mode: preset.eventType,
      slot_duration_minutes: preset.durationMinutes
    });
  }

  function validateDetailsStep(): string | null {
    if (planningMode === 'advanced') {
      if (customSlugInput.trim() && !isValidCustomSlug(customSlugInput.trim())) {
        return pick(
          'Custom URL must use 3-64 lowercase letters, numbers, and hyphens.',
          'Кастомна URL-назва має містити 3-64 символи: малі літери, цифри та дефіси.'
        );
      }
      if (customSlugAvailabilityState === 'taken') {
        return pick('Custom URL is already taken.', 'Кастомна URL-назва вже зайнята.');
      }
    }
    if (planningMode === 'advanced' && accessPasscodeInput.trim().length > 0 && accessPasscodeInput.trim().length < 4) {
      return pick('Event password must be at least 4 characters.', 'Пароль події має містити щонайменше 4 символи.');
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
    if (selectedSlots.size === 0) {
      return pick('Paint at least one proposed time slot.', 'Позначте щонайменше один запропонований часовий слот.');
    }
    return null;
  }

  function goToAvailabilityStep() {
    const validationError = validateDetailsStep();
    if (validationError) {
      setError(validationError);
      return;
    }
    setError(null);
    setWizardStep('availability');
  }

  function goToShareStep() {
    const validationError = validateAvailabilityStep();
    if (validationError) {
      setError(validationError);
      return;
    }
    setError(null);
    setWizardStep('share');
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const detailsValidationError = validateDetailsStep();
    if (detailsValidationError) {
      setError(detailsValidationError);
      if (isMobileWizard) {
        setWizardStep('details');
      }
      return;
    }
    const availabilityValidationError = validateAvailabilityStep();
    if (availabilityValidationError) {
      setError(availabilityValidationError);
      if (isMobileWizard) {
        setWizardStep('availability');
      }
      return;
    }

    const proposedSlots: Array<{ date?: string; weekday?: number; time: string }> = [];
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

    if (proposedSlots.length === 0) {
      setError(pick('No valid proposed slots found.', 'Не знайдено коректних запропонованих слотів.'));
      return;
    }

    const customSlug = planningMode === 'advanced' ? customSlugInput.trim() || undefined : undefined;
    const accessPasscode = planningMode === 'advanced' ? accessPasscodeInput.trim() || undefined : undefined;
    setLoading(true);
    try {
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
      const response = await createEvent({
        title,
        custom_slug: customSlug,
        access_passcode: accessPasscode,
        expiration_days: planningMode === 'advanced' ? expirationDays : DEFAULT_EXPIRATION_DAYS,
        event_type: eventType,
        event_timezone: eventTimezone,
        slot_duration_minutes: effectiveSlotDurationMinutes,
        allow_if_needed: true,
        anonymous_mode: planningMode === 'advanced' ? anonymousMode : false,
        proposed_slots: proposedSlots
      });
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
      setOrganizerEvents(loadOrganizerEvents());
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
    } catch (err) {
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
    const code = exportParticipantRecoveryCode();
    if (!code) {
      setRecoveryStatus({
        tone: 'error',
        message: pick('No organizer or participant access found yet.', 'Поки що немає доступу організатора або учасника для відновлення.')
      });
      return;
    }
    try {
      const restoreUrl = new URL(window.location.origin);
      restoreUrl.pathname = '/';
      restoreUrl.searchParams.set('restore', code);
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

  useEffect(() => {
    const restoreCode = new URLSearchParams(location.search).get('restore');
    if (!restoreCode) {
      return;
    }
    setRecoveryStatus(null);
    try {
      const restored = importParticipantRecoveryCode(restoreCode);
      setOrganizerEvents(loadOrganizerEvents());
      setParticipantEvents(loadParticipantEvents());
      setRecoveryStatus({
        tone: 'success',
        message: `${pick('Permanent organizer link restored.', 'Постійне посилання організатора відновлено.')} ${pick('Events restored', 'Відновлено подій')}: ${restored.restored}.`
      });
    } catch {
      setRecoveryStatus({
        tone: 'error',
        message: pick('Invalid recovery code.', 'Недійсний код відновлення.')
      });
    } finally {
      const cleanTarget = `${location.pathname}${location.hash || ''}`;
      navigate(cleanTarget, { replace: true });
    }
  }, [location.hash, location.pathname, location.search, navigate, pick]);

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
    if (navigator.share) {
      try {
        await navigator.share({
          title: title || pick('whenwemeet.io poll', 'опитування whenwemeet.io'),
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
      `${pick('Availability poll', 'Опитування доступності')}: ${title || created.slug}`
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
    const organizerToken = loadOrganizerToken(slug);
    if (!organizerToken) {
      setError(pick('Failed to delete event', 'Не вдалося видалити подію'));
      return;
    }
    const previousOrganizerEvents = loadOrganizerEvents();
    const previousParticipantEvents = loadParticipantEvents();
    removeOrganizerEvent(slug);
    removeParticipantEvent(slug);
    setOrganizerEvents(loadOrganizerEvents());
    setParticipantEvents(loadParticipantEvents());
    try {
      await deleteEvent(slug, organizerToken);
      trackEvent('event_deleted', { event_slug: slug });
    } catch (err) {
      trackApiError('/api/events/:slug', err);
      const message = err instanceof Error ? err.message : '';
      if (!isMissingEventError(message)) {
        setError(message || pick('Failed to delete event', 'Не вдалося видалити подію'));
        setOrganizerEvents(previousOrganizerEvents);
        setParticipantEvents(previousParticipantEvents);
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
    setParticipantEvents(loadParticipantEvents());
    const creds = loadParticipantCredentials(slug);
    if (!creds) {
      return;
    }
    hideParticipantEvent(slug, creds.participantId, creds.editToken).catch((err) => {
      trackApiError('/api/events/:slug/participants/:participant_id/hide', err);
    });
  }

  return (
    <main className="min-h-screen bg-canvas px-4 py-5 font-body text-ink sm:px-6">
      <div className="mx-auto max-w-[1920px]">
        {isWorkspaceDesktop ? (
          <header className="mb-4 rounded-2xl border border-emerald-100 bg-white p-3 shadow-panel">
            <div className="min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-slate-500">whenwemeet.io</p>
              <h1 className="mt-1 font-display text-[38px] leading-[0.98] tracking-[-0.025em] text-ink">
                {pick('Availability board', 'Дошка доступності')}
              </h1>
            </div>
            <div className="mt-3 grid gap-2 md:grid-cols-[minmax(160px,220px)_minmax(0,1fr)] md:items-end xl:grid-cols-[minmax(160px,220px)_minmax(220px,360px)_auto]">
              <div className="min-w-0">
                <LanguageSwitcher />
              </div>
              <label htmlFor="create-event-timezone-desktop" className="min-w-0">
                <span className="sr-only">{pick('Event timezone', 'Часовий пояс події')}</span>
                <TimezoneSelect id="create-event-timezone-desktop" value={eventTimezone} onChange={onEventTimezoneChange} />
              </label>
              <ThemeSwitcher className="max-w-full justify-self-start md:col-span-2 xl:col-span-1 xl:justify-self-end" />
            </div>
          </header>
        ) : (
          <header className="mb-5 rounded-2xl border border-emerald-100 bg-white p-4 shadow-panel sm:p-5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-slate-500">whenwemeet.io</p>
              <Link
                to="/about"
                className="inline-flex h-8 items-center rounded-lg border border-emerald-200 bg-white px-2.5 text-xs font-semibold text-slate-700"
              >
                {pick('About', 'Про сервіс')}
              </Link>
            </div>
            <div
              className={`mt-3 grid gap-2 ${
                isMobileWizard ? '' : 'lg:grid-cols-[220px_minmax(240px,320px)_auto] lg:items-end'
              }`}
            >
              <label className="grid gap-1 text-xs">
                <span className="px-1 font-semibold uppercase tracking-wide text-slate-600">{pick('Language', 'Мова')}</span>
                <div className="w-full max-w-full sm:w-[200px] lg:w-full">
                  <LanguageSwitcher />
                </div>
              </label>
              <label className="grid gap-1 text-xs">
                <span className="px-1 font-semibold uppercase tracking-wide text-slate-600">{pick('Event timezone', 'Часовий пояс події')}</span>
                <TimezoneSelect value={eventTimezone} onChange={onEventTimezoneChange} />
              </label>
              <ThemeSwitcher className="justify-self-start lg:justify-self-end" />
            </div>
            <h1 className="mt-4 font-display text-[27px] leading-[1.02] tracking-[-0.01em] text-ink sm:text-[32px]">
              {pick('Create your availability poll', 'Створіть опитування доступності')}
            </h1>
            <p className="mt-2 max-w-2xl text-[15px] leading-relaxed text-slate-700">
              {pick(
                'Coordinate in one timezone or across timezones without accounts or setup.',
                'Узгоджуйте час в одному чи між різними часовими поясами без акаунтів і налаштувань.'
              )}
            </p>
            <p className="mt-3 text-sm font-semibold text-emerald-800">{HERO_SLOGAN_BY_LOCALE[locale]}</p>
          </header>
        )}

        {created && (
          showCreatedDesktopBoard ? (
            <section className="mb-4 grid gap-4 xl:grid-cols-[minmax(360px,0.82fr)_minmax(0,1.18fr)] xl:items-start">
              <section
                ref={createdSectionRef}
                tabIndex={-1}
                aria-live="polite"
                className="rounded-3xl border border-emerald-200 bg-white p-5 shadow-panel outline-none focus:ring-2 focus:ring-emerald-400"
              >
                <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">
                  {pick('Event created', 'Подію створено')}
                </p>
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
                <p className="mt-3 break-all rounded-lg bg-soft px-3 py-2 text-sm">{created.share_url}</p>

                <div className="mt-4 border-t border-emerald-100 pt-4">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">{pick('Share', 'Поділитися')}</p>
                  <button
                    type="button"
                    onClick={() => void onCreatePrimaryShareAction()}
                    ref={createSharePrimaryVariant === 'copy_link' ? copyLinkButtonRef : undefined}
                    className="touch-target mt-2 w-full rounded-lg bg-accent px-3 text-xs font-semibold text-white"
                  >
                    {createPrimaryShareLabel}
                  </button>
                  <div className="mt-2 grid gap-2">
                    {createSharePrimaryVariant !== 'copy_link' && (
                      <button
                        ref={copyLinkButtonRef}
                        type="button"
                        onClick={onCopyLink}
                        className="touch-target rounded-lg border border-accent px-3 text-xs font-semibold text-accent"
                      >
                        {copyStatus === 'copied' ? pick('Copied', 'Скопійовано') : pick('Copy link', 'Копіювати посилання')}
                      </button>
                    )}
                    {createSharePrimaryVariant !== 'share' && (
                      <button
                        type="button"
                        onClick={onNativeShare}
                        className="touch-target rounded-lg border border-emerald-200 px-3 text-xs font-semibold text-ink"
                      >
                        {pick('Share', 'Поділитися')}
                      </button>
                    )}
                    {createSharePrimaryVariant !== 'email' && (
                      <button
                        type="button"
                        onClick={onShareByEmail}
                        className="touch-target inline-flex items-center justify-center rounded-lg border border-emerald-200 px-3 text-xs font-semibold text-ink"
                      >
                        {pick('Email', 'Email')}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void onOpenCreatedQR()}
                      className="touch-target rounded-lg border border-emerald-200 px-3 text-xs font-semibold text-ink"
                    >
                      {pick('QR code', 'QR-код')}
                    </button>
                    <Link
                      to={`/e/${created.slug}`}
                      className="touch-target inline-flex items-center justify-center rounded-lg bg-accent px-3 text-xs font-semibold text-white"
                    >
                      {pick('Open event', 'Відкрити подію')}
                    </Link>
                  </div>
                  {copyStatus === 'error' && <p className="mt-2 text-xs text-rose-700">{pick('Copy failed', 'Копіювання не вдалося')}</p>}
                </div>
              </section>

              <details className="rounded-2xl border border-emerald-100 bg-white p-3 shadow-panel" open>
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
                      <div key={eventItem.slug} className="flex flex-col gap-2 rounded-xl border border-emerald-100 bg-canvas/50 px-3 py-2 sm:flex-row sm:items-center sm:justify-between">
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
                            className="inline-flex h-9 items-center rounded-lg border border-accent px-3 text-xs font-semibold text-accent"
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
                  <p className="mt-3 rounded-xl border border-emerald-100 bg-canvas/50 px-3 py-2 text-xs text-slate-500">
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
              className="mb-4 rounded-3xl border border-emerald-200 bg-white p-5 shadow-panel outline-none focus:ring-2 focus:ring-emerald-400"
            >
              <div className={`grid gap-4 ${isMobileWizard ? '' : 'lg:grid-cols-[minmax(0,1.55fr)_minmax(360px,0.85fr)] lg:items-start'}`}>
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">
                    {pick('Event created', 'Подію створено')}
                  </p>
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
                  <p className="mt-1 break-all rounded-lg bg-soft px-3 py-2 text-sm">{created.share_url}</p>
                </div>

                <aside className="rounded-2xl border border-emerald-100 bg-canvas/40 p-3">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">{pick('Share', 'Поділитися')}</p>
                  <button
                    type="button"
                    onClick={() => void onCreatePrimaryShareAction()}
                    ref={createSharePrimaryVariant === 'copy_link' ? copyLinkButtonRef : undefined}
                    className="touch-target mt-2 w-full rounded-lg bg-accent px-3 text-xs font-semibold text-white"
                  >
                    {createPrimaryShareLabel}
                  </button>
                  <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-1">
                    {createSharePrimaryVariant !== 'copy_link' && (
                      <button
                        ref={copyLinkButtonRef}
                        type="button"
                        onClick={onCopyLink}
                        className="touch-target rounded-lg border border-accent px-3 text-xs font-semibold text-accent"
                      >
                        {copyStatus === 'copied' ? pick('Copied', 'Скопійовано') : pick('Copy link', 'Копіювати посилання')}
                      </button>
                    )}
                    {createSharePrimaryVariant !== 'share' && (
                      <button
                        type="button"
                        onClick={onNativeShare}
                        className="touch-target rounded-lg border border-emerald-200 px-3 text-xs font-semibold text-ink"
                      >
                        {pick('Share', 'Поділитися')}
                      </button>
                    )}
                    {createSharePrimaryVariant !== 'email' && (
                      <button
                        type="button"
                        onClick={onShareByEmail}
                        className="touch-target inline-flex items-center justify-center rounded-lg border border-emerald-200 px-3 text-xs font-semibold text-ink"
                      >
                        {pick('Email', 'Email')}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void onOpenCreatedQR()}
                      className="touch-target rounded-lg border border-emerald-200 px-3 text-xs font-semibold text-ink"
                    >
                      {pick('QR code', 'QR-код')}
                    </button>
                    <Link
                      to={`/e/${created.slug}`}
                      className="touch-target inline-flex items-center justify-center rounded-lg bg-accent px-3 text-xs font-semibold text-white"
                    >
                      {pick('Open event', 'Відкрити подію')}
                    </Link>
                  </div>
                  {copyStatus === 'error' && <p className="mt-2 text-xs text-rose-700">{pick('Copy failed', 'Копіювання не вдалося')}</p>}
                </aside>
              </div>
            </section>
          )
        )}

        {!showCreatedDesktopBoard && organizerEvents.length > 0 && (
          <details
            className="mb-4 rounded-2xl border border-emerald-100 bg-white p-3 shadow-panel"
            open={Boolean(created)}
          >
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
            <div className="mt-3 grid gap-2">
              {organizerEvents.map((eventItem) => (
                <div key={eventItem.slug} className="flex flex-col gap-2 rounded-xl border border-emerald-100 bg-canvas/50 px-3 py-2 sm:flex-row sm:items-center sm:justify-between">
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
                      className="inline-flex h-9 items-center rounded-lg border border-accent px-3 text-xs font-semibold text-accent"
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

        {participantEvents.length > 0 && (
          <details className="mb-4 rounded-2xl border border-emerald-100 bg-white p-3 shadow-panel">
            <summary className="cursor-pointer text-sm font-semibold text-ink">
              {pick('Events you joined', 'Події, де ви голосували')} ({participantEvents.length})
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
                <div key={eventItem.slug} className="flex flex-col gap-2 rounded-xl border border-emerald-100 bg-canvas/50 px-3 py-2 sm:flex-row sm:items-center sm:justify-between">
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
                      className="inline-flex h-9 items-center rounded-lg border border-accent px-3 text-xs font-semibold text-accent"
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

        <section className="mb-4 rounded-2xl border border-emerald-100 bg-white p-3 shadow-panel">
          <h3 className="text-sm font-semibold text-ink">{pick('Permanent organizer link', 'Постійне посилання організатора')}</h3>
          <p className="mt-2 text-xs text-slate-600">
            {pick(
              'Save this permanent organizer link in a safe place. If you lose access later, paste it here to recover your events.',
              'Збережіть це постійне посилання організатора у безпечному місці. Якщо пізніше втратите доступ, просто відкрийте його, щоб відновити свої події.'
            )}
          </p>
          <p className="mt-1 text-xs text-amber-700">
            {pick(
              'Do not share this link. Anyone with it can manage your events and edit votes.',
              'Не діліться цим посиланням. Будь-хто з ним зможе керувати вашими подіями та змінювати голоси.'
            )}
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onCopyRecoveryCode}
              className="inline-flex h-9 items-center rounded-lg border border-accent px-3 text-xs font-semibold text-accent"
            >
              {pick('Copy permanent organizer link', 'Скопіювати постійне посилання організатора')}
            </button>
          </div>
          <p className="mt-2 text-xs text-slate-600">
            {pick(
              'Opening this link on a browser restores organizer and voter access automatically.',
              'Відкриття цього посилання у браузері автоматично відновлює доступ організатора та голосуючого.'
            )}
          </p>
          {recoveryStatus && (
            <p className={`mt-2 text-xs ${recoveryStatus.tone === 'success' ? 'text-emerald-700' : 'text-rose-700'}`}>{recoveryStatus.message}</p>
          )}
        </section>

        {!created && (
          <section
            className={
              isWorkspaceDesktop ? 'grid gap-3' : 'rounded-3xl border border-emerald-100 bg-white p-5 shadow-panel'
            }
          >
            <h2 className={isWorkspaceDesktop ? 'sr-only' : 'font-display text-xl'}>{pick('Create event', 'Створити подію')}</h2>
            <form
              id="create-event-form"
              data-testid="create-event-form"
              className={`mt-4 grid min-w-0 gap-4 ${
                !isMobileWizard
                  ? isWorkspaceDesktop
                    ? 'xl:grid-cols-[minmax(360px,440px)_minmax(0,1fr)_minmax(220px,280px)] xl:items-start xl:gap-4'
                    : 'xl:grid-cols-[minmax(420px,560px)_minmax(0,1fr)] xl:items-start xl:gap-5'
                  : ''
              }`}
              onSubmit={onSubmit}
            >
            {isMobileWizard && (
              <section className="rounded-2xl border border-emerald-100 bg-canvas/50 p-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">{pick('Create flow', 'Створення')}</p>
                <div className="mt-2 grid grid-cols-3 gap-2 text-xs font-semibold">
                  <span
                    className={`inline-flex justify-center rounded-lg border px-2 py-2 ${
                      isDetailsStep ? 'border-accent bg-soft text-ink' : 'border-emerald-200 bg-white text-slate-600'
                    }`}
                  >
                    {pick('Details', 'Деталі')}
                  </span>
                  <span
                    className={`inline-flex justify-center rounded-lg border px-2 py-2 ${
                      isAvailabilityStep ? 'border-accent bg-soft text-ink' : 'border-emerald-200 bg-white text-slate-600'
                    }`}
                  >
                    {pick('Availability', 'Доступність')}
                  </span>
                  <span
                    className={`inline-flex justify-center rounded-lg border px-2 py-2 ${
                      isShareStep ? 'border-accent bg-soft text-ink' : 'border-emerald-200 bg-white text-slate-600'
                    }`}
                  >
                    {pick('Share', 'Поширення')}
                  </span>
                </div>
              </section>
            )}

            {(!isMobileWizard || isDetailsStep) && (
              <div
                data-testid="create-details-main"
                className={`grid min-w-0 gap-3 ${
                  !isMobileWizard
                    ? isWorkspaceDesktop
                      ? 'xl:col-start-1 xl:row-start-1 xl:sticky xl:top-4 rounded-2xl border border-slate-200 bg-white p-3 shadow-panel'
                      : 'xl:col-start-1 xl:row-start-1'
                    : ''
                }`}
              >
                <section className="rounded-2xl border border-emerald-100 bg-canvas/50 p-3">
                  <p className="text-sm font-medium">{pick('Planning mode', 'Режим планування')}</p>
                  <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <button
                      type="button"
                      onClick={() => {
                        setPlanningMode('simple');
                        setSlotGranularityMinutes(DEFAULT_SLOT_GRANULARITY_MINUTES);
                        setShowAdvancedGridEditorMobile(false);
                        setAnonymousMode(false);
                        setCustomSlugInput('');
                        setCustomSlugAvailabilityState('idle');
                        setCustomSlugAvailabilityMessage(null);
                        setAccessPasscodeInput('');
                        setExpirationDays(DEFAULT_EXPIRATION_DAYS);
                      }}
                      className={`touch-target rounded-xl border text-sm font-semibold ${
                        planningMode === 'simple' ? 'border-accent bg-soft text-ink' : 'border-emerald-200 bg-white text-slate-600'
                      }`}
                    >
                      {pick('Simple', 'Простий')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPlanningMode('advanced');
                        if (isMobileWizard) {
                          setShowAdvancedGridEditorMobile(true);
                        }
                      }}
                      className={`touch-target rounded-xl border text-sm font-semibold ${
                        planningMode === 'advanced' ? 'border-accent bg-soft text-ink' : 'border-emerald-200 bg-white text-slate-600'
                      }`}
                    >
                      {pick('Advanced', 'Розширений')}
                    </button>
                  </div>
                  <p className="mt-2 text-xs text-slate-600">
                    {planningMode === 'simple'
                      ? pick('Fast setup with day/time blocks only.', 'Швидке налаштування лише через день/часові блоки.')
                      : calendarOverlayBetaEnabled
                        ? pick('Full controls: calendar overlay and exact slot painting.', 'Повний контроль: календарний оверлей і точне позначення слотів.')
                        : pick('Full controls: exact slot painting.', 'Повний контроль: точне позначення слотів.')}
                  </p>
                </section>

                {planningMode === 'simple' && (
                  <section className="rounded-2xl border border-emerald-100 bg-canvas/50 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-medium">{pick('Quick starts', 'Швидкий старт')}</p>
                      <span className="text-xs text-slate-500">
                        {pick('One tap presets', 'Пресети в один дотик')}
                      </span>
                    </div>
                    <p className="mt-2 text-xs text-slate-600">
                      {pick(
                        'Pick a common planning intent and adjust only if needed.',
                        'Оберіть поширений сценарій планування й змінюйте лише за потреби.'
                      )}
                    </p>
                    <div className="mt-3 grid gap-2 sm:grid-cols-2">
                      {QUICK_START_PRESETS.map((preset) => (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => applyQuickStartPreset(preset)}
                          className="touch-target rounded-xl border border-emerald-200 bg-white px-3 py-3 text-left"
                        >
                          <p className="text-sm font-semibold text-ink">
                            {preset.id === 'team_sync'
                              ? pick('Team sync', 'Командна синхронізація')
                              : preset.id === 'study_group'
                                ? pick('Study group', 'Навчальна група')
                                : preset.id === 'dinner'
                                  ? pick('Dinner', 'Вечеря')
                                  : pick('Interview loop', 'Цикл співбесід')}
                          </p>
                          <p className="mt-1 text-xs text-slate-500">
                            {preset.eventType === 'recurring' ? pick('Recurring', 'Повторювана') : pick('One-time', 'Одноразова')} · {formatDurationLabel(preset.durationMinutes)}
                          </p>
                        </button>
                      ))}
                    </div>
                  </section>
                )}

                {showTemplateLibrary && planningMode === 'advanced' && templates.length > 0 && (
                  <section className="rounded-2xl border border-emerald-100 bg-canvas/50 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-medium">{pick('Template library', 'Бібліотека шаблонів')}</p>
                      <span className="text-xs text-slate-500">{templates.length} {pick('templates', 'шаблонів')}</span>
                    </div>
                    {isMobileWizard ? (
                      <div className="mt-2 space-y-2">
                        <button
                          type="button"
                          onClick={() => setShowTemplateSheet(true)}
                          className="touch-target w-full rounded-xl border border-emerald-300 bg-white px-3 text-sm font-semibold text-emerald-900"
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
                              selectedTemplateId === template.id ? 'border-accent bg-soft' : 'border-emerald-200 bg-white'
                            }`}
                          >
                            <p className="text-sm font-semibold text-ink">{template.name}</p>
                            <p className="mt-1 text-xs text-slate-600">{template.description}</p>
                            <p className="mt-1 text-[11px] text-slate-500">
                              {template.event_type === 'recurring' ? pick('Recurring', 'Повторювана') : pick('One-time', 'Одноразова')} · {template.slot_duration_minutes}{' '}
                              {pick('min', 'хв')}
                            </p>
                          </button>
                        ))}
                      </div>
                    )}
                  </section>
                )}

                <div className={`grid gap-3 ${isSimplePlanningMode && !isMobileWizard ? 'lg:grid-cols-2' : ''}`}>
                  <label className="grid gap-1 text-sm sm:col-span-2">
                    <span className="font-medium">{pick('Title', 'Назва')}</span>
                    <input
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      className="h-11 rounded-xl border border-emerald-200 px-3 outline-none focus:border-accent"
                      placeholder={pick('Team sync', 'Командна синхронізація')}
                    />
                  </label>

                  {planningMode === 'advanced' && (
                    <section className="grid gap-2 rounded-xl border border-emerald-200 bg-canvas/60 p-3 text-sm sm:col-span-2">
                      <label className="grid gap-1">
                        <span className="font-medium">{pick('Custom event URL', 'Кастомна URL-назва')}</span>
                        <div className="flex items-center gap-2 rounded-xl border border-emerald-300 bg-soft/60 px-3">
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
                        <span className="font-medium">{pick('Event password (optional)', "Пароль події (необов'язково)")}</span>
                        <input
                          type="password"
                          value={accessPasscodeInput}
                          onChange={(eventInput) => setAccessPasscodeInput(eventInput.target.value)}
                          placeholder={pick('Set password for voters', 'Встановіть пароль для учасників')}
                          className="h-11 rounded-xl border border-emerald-300 bg-white px-3 text-sm outline-none focus:border-accent"
                          autoComplete="new-password"
                          aria-label={pick('Event password', 'Пароль події')}
                        />
                        <p className="text-xs text-slate-600">
                          {pick('Voters must enter this password before they can vote.', 'Учасники мають ввести цей пароль перед голосуванням.')}
                        </p>
                      </label>
                      <label className="grid gap-1">
                        <span className="font-medium">{pick('Event expiration', 'Термін дії події')}</span>
                        <select
                          value={String(expirationDays)}
                          onChange={(eventInput) => setExpirationDays(Number.parseInt(eventInput.target.value, 10))}
                          className="h-11 rounded-xl border border-emerald-300 bg-white px-3 text-sm outline-none focus:border-accent"
                          aria-label={pick('Event expiration', 'Термін дії події')}
                        >
                          {EXPIRATION_DAY_OPTIONS.map((days) => (
                            <option key={days} value={days}>
                              {days === 1
                                ? pick('1 day', '1 день')
                                : days === 7
                                  ? pick('1 week', '1 тиждень')
                                  : days === 14
                                    ? pick('2 weeks', '2 тижні')
                                    : pick('1 month', '1 місяць')}
                            </option>
                          ))}
                        </select>
                        <p className="text-xs text-slate-600">
                          {pick(
                            'After expiration, this event, votes, and participant data are permanently deleted.',
                            'Після завершення терміну дії цю подію, голоси та дані учасників буде безповоротно видалено.'
                          )}
                        </p>
                      </label>
                    </section>
                  )}

                  <div className="grid gap-2 sm:col-span-2">
                    <span className="text-sm font-medium">{pick('Event type', 'Тип події')}</span>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <button
                        type="button"
                        data-testid="event-type-recurring-btn"
                        className={`touch-target min-w-0 rounded-xl border px-2 text-center font-semibold leading-tight ${
                          isWorkspaceDesktop ? 'text-[13px] xl:text-sm' : 'text-sm'
                        } ${
                          eventType === 'recurring' ? 'border-accent bg-soft text-ink' : 'border-emerald-200 bg-white text-slate-600'
                        }`}
                        onClick={() => {
                          clearOverlay();
                          setEventType('recurring');
                          setSelectedSlots(new Set());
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
                          eventType === 'one_time' ? 'border-accent bg-soft text-ink' : 'border-emerald-200 bg-white text-slate-600'
                        }`}
                        onClick={() => {
                          clearOverlay();
                          setEventType('one_time');
                          setSelectedSlots(new Set());
                        }}
                      >
                        {pick('One-time', 'Одноразова')}
                      </button>
                    </div>
                  </div>

                  {planningMode === 'advanced' && (
                    <section className="rounded-2xl border border-emerald-100 bg-canvas/50 p-3 sm:col-span-2">
                      <p className="text-sm font-medium">{pick('Participant identity', 'Ідентифікація учасників')}</p>
                      <label className="mt-2 inline-flex items-center gap-2 text-sm text-ink">
                        <input
                          type="checkbox"
                          checked={anonymousMode}
                          onChange={(eventInput) => setAnonymousMode(eventInput.target.checked)}
                          className="h-4 w-4 rounded border-emerald-300 text-accent focus:ring-accent"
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
                  )}

                  {eventType === 'one_time' ? (
                    <section className="rounded-2xl border border-emerald-100 bg-canvas/50 p-3 sm:col-span-2">
                      <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-[1fr_auto]">
                        <input
                          type="date"
                          value={dayInput}
                          onChange={(e) => setDayInput(e.target.value)}
                          className="h-11 rounded-lg border border-emerald-200 bg-white px-3"
                        />
                        <button
                          type="button"
                          onClick={addOneTimeDay}
                          className="touch-target rounded-lg border border-accent px-3 text-sm font-semibold text-accent"
                        >
                          {pick('Add day', 'Додати день')}
                        </button>
                      </div>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {oneTimeDays.map((day) => (
                          <button
                            key={day}
                            type="button"
                            onClick={() => removeOneTimeDay(day)}
                            className="touch-target rounded-full border border-emerald-200 bg-white px-3 py-1 text-xs text-slate-700"
                          >
                            {formatOneTimeDay(day, locale)} ×
                          </button>
                        ))}
                      </div>
                    </section>
                  ) : (
                    <section className="rounded-2xl border border-emerald-100 bg-canvas/50 p-3 sm:col-span-2">
                      <p className="text-sm font-medium">{pick('Select recurring weekdays', 'Оберіть повторювані дні тижня')}</p>
                      <div className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-4">
                        {WEEKDAYS.map((weekday) => {
                          const selected = recurringWeekdays.includes(weekday);
                          return (
                            <button
                              key={weekday}
                              type="button"
                              onClick={() => toggleRecurringWeekday(weekday)}
                              className={`touch-target rounded-lg border text-xs font-semibold ${
                                selected ? 'border-accent bg-soft text-ink' : 'border-emerald-200 bg-white text-slate-600'
                              }`}
                            >
                              {weekdayLabel(weekday)}
                            </button>
                          );
                        })}
                      </div>
                    </section>
                  )}

                  {isSimplePlanningMode ? (
                    <label className="grid gap-1 text-sm sm:col-span-2">
                      <span className="font-medium">{pick('Event length', 'Тривалість події')}</span>
                      <select
                        aria-label={pick('Event length', 'Тривалість події')}
                        value={allDayDuration ? 'all_day' : String(slotDurationMinutes)}
                        onChange={(event) => {
                          if (event.target.value === 'all_day') {
                            setAllDayDurationEnabled(true);
                            return;
                          }
                          const totalMinutes = Number.parseInt(event.target.value, 10);
                          setAllDayDurationEnabled(false);
                          setSlotDuration(Math.floor(totalMinutes / 60), totalMinutes % 60);
                        }}
                        className="h-11 rounded-xl border border-emerald-200 bg-white px-3 text-sm outline-none focus:border-accent"
                      >
                        <option value="all_day">{pick('Entire day (use start/end range)', 'Весь день (використати діапазон старт/фініш)')}</option>
                        {simpleDurationOptions.map((minutes) => (
                          <option key={minutes} value={minutes}>
                            {formatDurationLabel(minutes)}
                          </option>
                        ))}
                      </select>
                      <span className="text-xs text-slate-500">
                        {pick('Selected length', 'Вибрана тривалість')}:{' '}
                        {allDayDuration
                          ? `${allDayDurationLabel} (${slotRangeStart} ${pick('to', 'до')} ${slotRangeEnd})`
                          : formatDurationLabel(slotDurationMinutes)}
                        .
                      </span>
                    </label>
                  ) : (
                    <div className="grid gap-2 text-sm sm:col-span-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-medium">{pick('Event length', 'Тривалість події')}</span>
                        <button
                          type="button"
                          onClick={() => setAllDayDurationEnabled(!allDayDuration)}
                          className={`rounded-lg border px-2.5 py-1 text-xs font-semibold ${
                            allDayDuration ? 'border-accent bg-soft text-ink' : 'border-emerald-200 bg-white text-slate-600'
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
                            onChange={(e) => setSlotDuration(Number.parseInt(e.target.value, 10), slotDurationRemainder)}
                            disabled={allDayDuration}
                            className="h-11 w-full max-w-full rounded-xl border border-emerald-200 bg-white px-3 outline-none focus:border-accent disabled:bg-slate-100"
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
                            className="h-11 w-full max-w-full rounded-xl border border-emerald-200 bg-white px-3 outline-none focus:border-accent disabled:bg-slate-100"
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
                          className="h-11 rounded-xl border border-emerald-200 bg-white px-3 outline-none focus:border-accent"
                        >
                          {SLOT_GRANULARITY_OPTIONS.map((minutes) => (
                            <option key={minutes} value={minutes}>
                              {minutes} {pick('min', 'хв')}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                  )}
                </div>
                {isMobileWizard && (
                  <div className="grid">
                    <button
                      type="button"
                      onClick={goToAvailabilityStep}
                      className="touch-target rounded-xl bg-accent px-4 text-sm font-semibold text-white"
                    >
                      {pick('Continue to availability', 'До вибору доступності')}
                    </button>
                  </div>
                )}
              </div>
            )}

            {(!isMobileWizard || isAvailabilityStep) && (
              <div
                data-testid="create-availability-main"
                className={`grid min-w-0 gap-3 ${
                  !isMobileWizard
                    ? isWorkspaceDesktop
                      ? 'xl:col-start-2 xl:row-start-1 rounded-2xl border border-slate-200 bg-white p-3 shadow-panel'
                      : 'xl:col-start-2 xl:row-start-1'
                    : ''
                }`}
              >
                <div>
                  <p className="mb-2 text-sm font-medium">{pick('Paint proposed slots', 'Позначте запропоновані слоти')}</p>
                  {allDayDuration && (
                    <p className="mb-2 text-xs text-slate-600">
                      {pick(
                        'Entire day mode uses one start per selected day and spans from earliest start to latest end.',
                        'Режим "весь день" використовує один старт на кожен вибраний день і триває від найранішого до найпізнішого часу.'
                      )}
                    </p>
                  )}
                  {!showQuickAvailabilityBlocks && !allDayDuration && (
                    <p className="mb-2 text-xs text-slate-600">
                      {pick(
                        'Set earliest/latest time first, then tap start times. At least one proposed slot is required to create an event.',
                        'Спочатку встановіть найраніший/найпізніший час, потім оберіть часи старту. Для створення події потрібен щонайменше один слот.'
                      )}
                    </p>
                  )}
                  {showQuickAvailabilityBlocks && (
                    <section className="mb-3 rounded-2xl border border-emerald-100 bg-canvas/50 p-3">
                      <p className="text-sm font-medium text-ink">{pick('Quick availability blocks', 'Швидкі блоки доступності')}</p>
                      <p className="mt-1 text-xs text-slate-600">
                        {pick(
                          'Add a day + time block first. Use the advanced grid only if you need precise per-slot editing.',
                          'Спочатку додайте день і часовий блок. Розширену сітку використовуйте лише для точного редагування.'
                        )}
                      </p>
                      <div className="mt-2 grid gap-2 sm:grid-cols-3">
                        <label className="grid gap-1 text-xs text-slate-600">
                          <span>{pick('Earliest start time', 'Найраніший час старту')}</span>
                          <input
                            type="time"
                            step={slotGranularityMinutes * 60}
                            value={slotRangeStart}
                            onChange={(event) => onRangeStartChanged(event.target.value)}
                            className="h-10 rounded-lg border border-emerald-200 bg-white px-3 text-sm"
                          />
                        </label>
                        <label className="grid gap-1 text-xs text-slate-600">
                          <span>{pick('Latest end time', 'Найпізніший час завершення')}</span>
                          <input
                            type="time"
                            step={slotGranularityMinutes * 60}
                            value={slotRangeEnd}
                            onChange={(event) => onRangeEndChanged(event.target.value)}
                            className="h-10 rounded-lg border border-emerald-200 bg-white px-3 text-sm"
                          />
                        </label>
                      </div>
                      <div className="mt-2 grid gap-2 sm:grid-cols-3">
                        <label className="grid gap-1 text-xs text-slate-600">
                          <span>{pick('Day', 'День')}</span>
                          <select
                            value={blockDayKey}
                            onChange={(event) => setBlockDayKey(event.target.value)}
                            className="h-10 rounded-lg border border-emerald-200 bg-white px-3 text-sm"
                          >
                            {dayColumns.map((day) => (
                              <option key={day.key} value={day.key}>
                                {day.label}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="grid gap-1 text-xs text-slate-600">
                          <span>{pick('Start', 'Початок')}</span>
                          <input
                            type="time"
                            step={slotGranularityMinutes * 60}
                            value={blockStartInput}
                            onChange={(event) => setBlockStartInput(event.target.value)}
                            className="h-10 rounded-lg border border-emerald-200 bg-white px-3 text-sm"
                          />
                        </label>
                        <label className="grid gap-1 text-xs text-slate-600">
                          <span>{pick('End', 'Кінець')}</span>
                          <input
                            type="time"
                            step={slotGranularityMinutes * 60}
                            value={blockEndInput}
                            onChange={(event) => setBlockEndInput(event.target.value)}
                            className="h-10 rounded-lg border border-emerald-200 bg-white px-3 text-sm"
                          />
                        </label>
                      </div>
                      <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <button
                          type="button"
                          onClick={onApplyAvailabilityBlock}
                          className="touch-target rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white"
                        >
                          {pick('Add block', 'Додати блок')}
                        </button>
                        <button
                          type="button"
                          onClick={onClearAvailabilityForDay}
                          className="touch-target rounded-lg border border-emerald-300 px-3 text-xs font-semibold text-emerald-800"
                        >
                          {pick('Clear selected day', 'Очистити вибраний день')}
                        </button>
                      </div>
                      <p className="mt-2 text-xs text-slate-600">
                        {pick('Selected starts', 'Вибрані старти')}: {selectedSlots.size}
                      </p>
                      {availabilityBlockNotice && <p className="mt-1 text-xs text-emerald-700">{availabilityBlockNotice}</p>}
                      {planningMode === 'simple' ? (
                        <button
                          type="button"
                          onClick={() => {
                            setPlanningMode('advanced');
                            if (isMobileWizard) {
                              setShowAdvancedGridEditorMobile(true);
                            }
                          }}
                          className="touch-target mt-2 rounded-lg border border-emerald-300 px-3 text-xs font-semibold text-emerald-800"
                        >
                          {pick('Switch to advanced mode', 'Перейти в розширений режим')}
                        </button>
                      ) : (
                        isMobileWizard && (
                          <button
                            type="button"
                            onClick={() => setShowAdvancedGridEditorMobile((current) => !current)}
                            className="touch-target mt-2 rounded-lg border border-emerald-300 px-3 text-xs font-semibold text-emerald-800"
                          >
                            {showAdvancedGridEditorMobile
                              ? pick('Hide advanced grid editor', 'Сховати розширену сітку')
                              : pick('Switch to advanced grid editor', 'Перейти до розширеної сітки')}
                          </button>
                        )
                      )}
                    </section>
                  )}
                  {showAdvancedAvailabilityEditor && (
                    <div className={availabilityEditorLayoutClass}>
                      {showOverlayTools && (
                        <details
                          className={`rounded-2xl border border-emerald-100 bg-canvas/50 p-3 ${
                            useAvailabilitySideColumn ? 'xl:col-start-2 xl:row-start-1' : ''
                          }`}
                          open={!isMobileWizard}
                        >
                          <summary className="cursor-pointer text-sm font-medium text-ink">Calendar overlay (beta)</summary>
                          <p className="mt-2 text-xs text-slate-600">
                            {pick('Connect calendar (Google / Outlook)', 'Підключіть календар (Google / Outlook)')}
                          </p>
                          {noCalendarOAuthProvidersEnabled && (
                            <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-2 text-xs text-amber-900">
                              {pick(
                                'Google and Outlook OAuth are not configured on this server yet. You can still import an ICS file below.',
                                'OAuth для Google та Outlook ще не налаштований на цьому сервері. Ви все одно можете імпортувати ICS-файл нижче.'
                              )}
                            </p>
                          )}
                          <div className="mt-2 grid gap-2 sm:grid-cols-2">
                            <button
                              type="button"
                              onClick={() => void onConnectCalendarProvider('google')}
                              disabled={overlayOAuthBusyProvider !== null || !overlayProviders.google.enabled}
                              className={`touch-target rounded-lg border px-3 text-xs font-semibold disabled:opacity-50 ${
                                overlayProviders.google.enabled ? 'border-emerald-300 bg-white text-emerald-900' : 'border-slate-300 bg-slate-50 text-slate-600'
                              }`}
                            >
                              {overlayOAuthBusyProvider === 'google'
                                ? pick('Connecting...', 'Підключення...')
                                : overlayProviders.google.enabled
                                  ? pick('Connect Google Calendar', 'Підключити Google Calendar')
                                  : pick('Google setup required', 'Потрібне налаштування Google')}
                            </button>
                            <button
                              type="button"
                              onClick={() => void onConnectCalendarProvider('outlook')}
                              disabled={overlayOAuthBusyProvider !== null || !overlayProviders.outlook.enabled}
                              className={`touch-target rounded-lg border px-3 text-xs font-semibold disabled:opacity-50 ${
                                overlayProviders.outlook.enabled ? 'border-emerald-300 bg-white text-emerald-900' : 'border-slate-300 bg-slate-50 text-slate-600'
                              }`}
                            >
                              {overlayOAuthBusyProvider === 'outlook'
                                ? pick('Connecting...', 'Підключення...')
                                : overlayProviders.outlook.enabled
                                  ? pick('Connect Outlook Calendar', 'Підключити Outlook Calendar')
                                  : pick('Outlook setup required', 'Потрібне налаштування Outlook')}
                            </button>
                          </div>
                          <div className="mt-2 grid gap-2 text-[11px] text-slate-600 sm:grid-cols-2">
                            <div className="rounded-lg border border-emerald-100 bg-white px-2.5 py-2">
                              <p className="font-semibold text-ink">{overlayProviders.google.display_name}</p>
                              <p>{overlayProviders.google.setup_hint}</p>
                              {!overlayProviders.google.enabled && overlayProviders.google.missing_required_env && overlayProviders.google.missing_required_env.length > 0 && (
                                <p className="mt-1 text-slate-500">{overlayProviders.google.missing_required_env.join(', ')}</p>
                              )}
                            </div>
                            <div className="rounded-lg border border-emerald-100 bg-white px-2.5 py-2">
                              <p className="font-semibold text-ink">{overlayProviders.outlook.display_name}</p>
                              <p>{overlayProviders.outlook.setup_hint}</p>
                              {!overlayProviders.outlook.enabled &&
                                overlayProviders.outlook.missing_required_env &&
                                overlayProviders.outlook.missing_required_env.length > 0 && (
                                  <p className="mt-1 text-slate-500">{overlayProviders.outlook.missing_required_env.join(', ')}</p>
                                )}
                            </div>
                          </div>
                          <p className="mt-2 text-xs text-slate-600">
                            Upload an ICS file to mark busy windows and suggest free starts while keeping private details hidden.
                          </p>
                          <div className="mt-2 flex flex-wrap items-center gap-2">
                            <label className="touch-target inline-flex cursor-pointer items-center rounded-lg border border-emerald-300 bg-white px-3 text-xs font-semibold text-emerald-900">
                              {overlayImportBusy ? 'Importing...' : 'Import ICS'}
                              <input
                                aria-label="Import ICS file"
                                type="file"
                                accept=".ics,text/calendar"
                                className="sr-only"
                                onChange={(eventInput) => void onImportCalendarOverlay(eventInput.target.files?.[0] || null)}
                              />
                            </label>
                            <button
                              type="button"
                              onClick={onApplyOverlaySuggestions}
                              disabled={overlaySuggestedSlots.size === 0}
                              className="touch-target rounded-lg border border-emerald-300 px-3 text-xs font-semibold text-emerald-900 disabled:opacity-50"
                            >
                              Apply suggested free slots
                            </button>
                            <button
                              type="button"
                              onClick={clearOverlay}
                              disabled={overlayBusySlots.size === 0 && overlaySuggestedSlots.size === 0 && !overlayFileName}
                              className="touch-target rounded-lg border border-slate-300 px-3 text-xs font-semibold text-slate-600 disabled:opacity-50"
                            >
                              Reset overlay
                            </button>
                            <label className="inline-flex items-center gap-1 text-xs text-slate-600">
                              <input
                                type="checkbox"
                                checked={overlayEnabled}
                                onChange={(eventInput) => setOverlayEnabled(eventInput.target.checked)}
                                disabled={overlayBusySlots.size === 0 && overlaySuggestedSlots.size === 0}
                              />
                              Overlay on
                            </label>
                          </div>
                          <p className="mt-2 text-xs text-slate-600">
                            Source: {overlayFileName || 'none'} · Parsed events: {overlayParsedEvents} · Busy blocks: {overlayBusySlots.size} · Suggestions:{' '}
                            {overlaySuggestedSlots.size}
                          </p>
                          {overlayImportError && <p className="mt-2 text-xs text-rose-700">{overlayImportError}</p>}
                        </details>
                      )}
                      <DeferredMount
                        testId="proposed-slots-grid-panel"
                        className={`defer-render ${
                          isMobileWizard
                            ? 'overflow-auto rounded-2xl border border-emerald-100 bg-white p-2 sm:p-3 max-h-[70vh]'
                            : isWorkspaceDesktop
                              ? 'overflow-visible rounded-none border-0 bg-transparent p-0 xl:col-start-1 xl:row-start-1'
                              : 'overflow-auto rounded-2xl border border-emerald-100 bg-white p-2 sm:p-3 max-h-[70vh] xl:col-start-1 xl:row-start-1'
                        }`}
                        rootMargin="460px 0px"
                        minHeight={420}
                        placeholder={
                          <div className="flex min-h-[360px] items-center justify-center rounded-xl border border-emerald-100 bg-canvas/40 text-xs text-slate-600">
                            {pick('Loading availability grid...', 'Завантаження сітки доступності...')}
                          </div>
                        }
                      >
                        <ProposedSlotsPicker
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
                          overlayEnabled={calendarOverlayBetaEnabled && overlayEnabled}
                          overlayBusySlots={calendarOverlayBetaEnabled ? overlayBusySlots : emptyOverlaySlots}
                          overlaySuggestedSlots={calendarOverlayBetaEnabled ? overlaySuggestedSlots : emptyOverlaySlots}
                          denseDesktop={isWorkspaceDesktop}
                        />
                      </DeferredMount>
                      {!isWorkspaceDesktop && (
                        <p className={`mt-2 text-xs text-slate-500 ${isMobileWizard ? '' : 'xl:col-start-1'}`}>
                          {pick(
                            'Long grid? Scroll inside this panel to review times faster.',
                            'Дуже довга сітка? Прокручуйте всередині цієї панелі, щоб швидше переглядати часи.'
                          )}
                        </p>
                      )}
                    </div>
                  )}
                </div>
                {isMobileWizard && (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <button
                      type="button"
                      onClick={() => {
                        setError(null);
                        setWizardStep('details');
                      }}
                      className="touch-target rounded-xl border border-emerald-300 px-3 text-sm font-semibold text-emerald-800"
                    >
                      {pick('Back', 'Назад')}
                    </button>
                    <button
                      type="button"
                      onClick={goToShareStep}
                      className="touch-target rounded-xl bg-accent px-3 text-sm font-semibold text-white"
                    >
                      {pick('Continue to share', 'До поширення')}
                    </button>
                  </div>
                )}
              </div>
            )}

            {isMobileWizard && isShareStep && (
              <section className="rounded-2xl border border-emerald-100 bg-canvas/50 p-3">
                <p className="text-sm font-semibold text-ink">{pick('Share prep before create', 'Підготовка до поширення')}</p>
                <p className="mt-2 text-xs text-slate-600">
                  {pick('Title', 'Назва')}: {title || '—'}
                </p>
                <p className="mt-1 text-xs text-slate-600">
                  {pick('Type', 'Тип')}: {eventType === 'recurring' ? pick('Recurring', 'Повторювана') : pick('One-time', 'Одноразова')}
                </p>
                <p className="mt-1 text-xs text-slate-600">
                  {pick('Timezone', 'Часовий пояс')}: {eventTimezone}
                </p>
                <p className="mt-1 text-xs text-slate-600">
                  {pick('Selected starts', 'Вибрані старти')}: {selectedSlots.size}
                </p>
                <p className="mt-2 text-xs text-slate-600">
                  {pick(
                    'After create, you will get one share link plus organizer controls for reminders and finalization.',
                    'Після створення ви отримаєте одне посилання для поширення та інструменти організатора для нагадувань і фіналізації.'
                  )}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setWizardStep('availability');
                  }}
                  className="touch-target mt-3 rounded-xl border border-emerald-300 px-3 text-sm font-semibold text-emerald-800"
                >
                  {pick('Back to availability', 'Назад до доступності')}
                </button>
              </section>
            )}

            {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}

            {(!isMobileWizard || isShareStep) && (
              <div
                className={`safe-sticky-actions sticky z-20 w-full min-w-0 rounded-2xl border border-emerald-200 bg-white/95 p-3 shadow-panel backdrop-blur ${
                  isWorkspaceDesktop
                    ? 'xl:col-start-3 xl:row-start-1 xl:bottom-auto xl:top-4 xl:self-start border-slate-200 bg-white'
                    : !isMobileWizard
                      ? '-mx-1 xl:col-start-2 xl:self-start'
                      : ''
                }`}
              >
                {isWorkspaceDesktop && (
                  <div className="mb-3 space-y-1 rounded-xl border border-emerald-100 bg-canvas/50 p-2 text-xs text-slate-700">
                    <p className="font-semibold text-ink">{pick('Quick summary', 'Швидкий підсумок')}</p>
                    <p>
                      {pick('Starts selected', 'Вибрані старти')}: <span className="font-semibold text-ink">{selectedSlots.size}</span>
                    </p>
                    <p>
                      {pick('Type', 'Тип')}: <span className="font-semibold text-ink">{eventType === 'recurring' ? pick('Recurring', 'Повторювана') : pick('One-time', 'Одноразова')}</span>
                    </p>
                    <p>
                      {pick('Length', 'Тривалість')}:{' '}
                      <span className="font-semibold text-ink">
                        {allDayDuration ? `${allDayDurationLabel} (${slotRangeStart} ${pick('to', 'до')} ${slotRangeEnd})` : formatDurationLabel(slotDurationMinutes)}
                      </span>
                    </p>
                    <p className="truncate">
                      {pick('Timezone', 'Часовий пояс')}: <span className="font-semibold text-ink">{eventTimezone}</span>
                    </p>
                  </div>
                )}
                <p className="mb-2 text-xs text-slate-600">
                  {pick(
                    "We'll scroll to the ready section after create.",
                    "Після створення ми автоматично прокрутимо до блоку з посиланням."
                  )}
                </p>
                <button
                  type="submit"
                  disabled={loading}
                  className="touch-target w-full rounded-xl bg-accent px-4 font-semibold text-white transition hover:brightness-95 disabled:opacity-60"
                >
                  {loading ? pick('Creating...', 'Створення...') : pick('Create event', 'Створити подію')}
                </button>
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
                  className="safe-bottom-sheet fixed inset-x-0 bottom-0 z-50 max-h-[78vh] overflow-auto rounded-t-2xl border border-emerald-100 bg-white p-4 shadow-panel"
                >
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <p id="template-sheet-title" className="text-sm font-semibold text-ink">
                      {pick('Template library', 'Бібліотека шаблонів')}
                    </p>
                    <button
                      ref={templateSheetCloseRef}
                      type="button"
                      onClick={closeTemplateSheet}
                      className="touch-target rounded-lg border border-emerald-200 px-3 text-xs font-semibold text-ink"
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
                          selectedTemplateId === template.id ? 'border-accent bg-soft' : 'border-emerald-200 bg-white'
                        }`}
                      >
                        <p className="text-sm font-semibold text-ink">{template.name}</p>
                        <p className="mt-1 text-xs text-slate-600">{template.description}</p>
                        <p className="mt-1 text-[11px] text-slate-500">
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
              className="fixed inset-x-6 top-1/2 z-50 -translate-y-1/2 rounded-2xl border border-emerald-100 bg-white p-4 shadow-panel sm:inset-x-auto sm:left-1/2 sm:w-[360px] sm:-translate-x-1/2"
            >
              <div className="mb-2 flex items-center justify-between">
                <p className="text-sm font-semibold text-ink">{pick('Scan to join', 'Скануйте, щоб приєднатися')}</p>
                <button ref={createdQrCloseRef} type="button" onClick={closeCreatedQR} className="rounded-md px-2 py-1 text-xs text-slate-600">
                  {pick('Close', 'Закрити')}
                </button>
              </div>
              {createdQrDataUrl ? (
                <img src={createdQrDataUrl} alt={pick('Event QR code', 'QR-код події')} className="mx-auto h-64 w-64 rounded-lg border border-emerald-100" />
              ) : (
                <p className="py-16 text-center text-sm text-slate-600">{pick('Generating QR code...', 'Генеруємо QR-код...')}</p>
              )}
              <p className="mt-2 break-all text-[11px] text-slate-500">{created.share_url}</p>
            </div>
          </>
        )}

        {showPricingExperiment && (
          <section aria-label="Pricing experiment" className="mt-4 rounded-2xl border border-amber-200 bg-amber-50/70 p-4 shadow-panel">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-amber-800">Pricing experiment</p>
              <span className="rounded-full border border-amber-300 bg-white px-2 py-1 text-[11px] font-semibold text-amber-900">
                Variant: {trafficGateStatus?.pricing_experiment_variant || 'control'}
              </span>
            </div>
            <p className="mt-2 text-sm text-slate-700">
              Testing price framing while keeping the core scheduling flow free.
            </p>
            <p className="mt-2 text-xs text-slate-600">
              Rolling 30d unique visitors: {trafficGateStatus?.rolling_30d_unique_visitors ?? 0} /{' '}
              {trafficGateStatus?.ads_min_unique_visitors_30d ?? 100000}
            </p>
            {trafficGateStatus?.ads_enabled ? (
              <div data-testid="ad-slot" className="mt-3 rounded-xl border border-amber-300 bg-white p-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-amber-700">Ad slot active</p>
                <p className="mt-1 text-sm text-slate-700">Monetization slot is enabled because traffic threshold is met.</p>
              </div>
            ) : (
              <div data-testid="ad-slot-hidden" className="mt-3 rounded-xl border border-emerald-200 bg-white p-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">Ad slot hidden</p>
                <p className="mt-1 text-sm text-slate-700">Ads remain disabled until rolling 30-day unique visitors reaches 100,000.</p>
              </div>
            )}
          </section>
        )}

        <div className="mt-4 space-y-1 text-center text-xs text-slate-600">
          <p>
            {pick(
              'whenwemeet.io is free forever. If it helps, sharing it with friends is highly appreciated.',
              'whenwemeet.io безкоштовний назавжди. Якщо сервіс вам допоміг, будемо дуже вдячні за поширення серед друзів.'
            )}
          </p>
          <p>
            {pick('Questions, feedback, or partnership inquiries?', 'Питання, відгуки чи пропозиції співпраці?')}{' '}
            <a href="mailto:000yube@gmail.com" className="font-semibold text-accent underline">
              {pick('Contact', 'Контакт')}
            </a>
            {' · '}
            <Link to="/about" className="font-semibold text-accent underline">
              {pick('About', 'Про сервіс')}
            </Link>
          </p>
        </div>

      </div>
    </main>
  );
}
