import {
  loadOrganizerEvents,
  loadOrganizerToken,
  loadParticipantCredentials,
  loadParticipantEvents,
  removeOrganizerEvent,
  removeParticipantEvent,
  saveOrganizerEvent,
  saveParticipantCredentials,
  saveParticipantEvent
} from '../lib/sessionStore';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { formatInTimeZone } from 'date-fns-tz';

import { createParticipant, eventUpdatesUrl, getEvent, icsUrl, lockEvent, replaceAvailability } from '../api/client';
import { AvailabilityGrid } from '../components/AvailabilityGrid';
import { LanguageSwitcher } from '../components/LanguageSwitcher';
import { ThemeSwitcher } from '../components/ThemeSwitcher';
import { trackApiError, trackEvent } from '../lib/analytics';
import { getDateFnsLocale, getIntlLocale, type Locale, useI18n } from '../lib/i18n';
import { buildInviteText } from '../lib/invite';
import { TimezoneSelect } from '../components/TimezoneSelect';
import { detectTimezone, detectTimezoneWithFallback, type TimezoneDetection } from '../lib/timezone';
import type { EventSlot, EventView, HeatmapSlot } from '../types/api';

type Credentials = {
  participantId: string;
  editToken: string;
};

type SlotVoteState = 'none' | 'available';
type LiveSyncTransport = 'sse' | 'polling';
type SummarySlot = {
  slot_start_utc: string;
  day_key: string;
  day_label: string;
  day_sort: number;
  start_label: string;
  end_label: string;
  count: number;
  percent: number;
};
type BestTimesSummary = {
  hasVotes: boolean;
  overallTop: SummarySlot[];
  groupedByDay: Array<{
    day_key: string;
    day_label: string;
    day_sort: number;
    slots: SummarySlot[];
  }>;
};

const LIVE_REFRESH_MS = 8000;

function isMissingEventError(error: string | null): boolean {
  if (!error) {
    return false;
  }
  const normalized = error.toLowerCase();
  return normalized.includes('not found') || normalized.includes('deleted') || normalized.includes('expired');
}

function toKey(slots: string[]): string {
  return slots.slice().sort().join('|');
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
  return `${baseLabel} (${counts.count} ${pick('available', 'доступно')})`;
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

function buildBestTimesSummary(
  eventType: 'one_time' | 'recurring',
  eventSlots: EventSlot[],
  heatmap: HeatmapSlot[],
  participantTimezone: string,
  participantCount: number,
  locale: Locale
): BestTimesSummary {
  const countMap = new Map(heatmap.map((slot) => [slot.slot_start_utc, slot.count]));
  const denominator = participantCount > 0 ? participantCount : 0;
  const normalized: SummarySlot[] = eventSlots
    .map((slot) => {
      const count = countMap.get(slot.slot_start_utc) || 0;
      const startDate = new Date(slot.slot_start_utc);
      const endDate = new Date(slot.slot_end_utc);

      const dayKey = eventType === 'one_time'
        ? formatInTimeZone(startDate, participantTimezone, 'yyyy-MM-dd')
        : formatInTimeZone(startDate, participantTimezone, 'i');
      const dayLabel = eventType === 'one_time'
        ? formatInTimeZone(startDate, participantTimezone, 'EEE d MMM', { locale: getDateFnsLocale(locale) })
        : formatInTimeZone(startDate, participantTimezone, 'EEE', { locale: getDateFnsLocale(locale) });
      const daySort = eventType === 'one_time'
        ? Number.parseInt(dayKey.replace(/-/g, ''), 10)
        : Number.parseInt(dayKey, 10);

      return {
        slot_start_utc: slot.slot_start_utc,
        day_key: dayKey,
        day_label: dayLabel,
        day_sort: Number.isNaN(daySort) ? 0 : daySort,
        start_label: formatInTimeZone(startDate, participantTimezone, 'HH:mm'),
        end_label: formatInTimeZone(endDate, participantTimezone, 'HH:mm'),
        count,
        percent: denominator > 0 ? Math.round((count / denominator) * 100) : 0
      };
    })
    .filter((item) => item.count > 0)
    .sort((a, b) => (b.count - a.count) || a.slot_start_utc.localeCompare(b.slot_start_utc));

  if (normalized.length === 0) {
    return {
      hasVotes: false,
      overallTop: [],
      groupedByDay: []
    };
  }

  const byDayMap = new Map<string, Array<SummarySlot>>();
  for (const item of normalized) {
    const current = byDayMap.get(item.day_key) || [];
    current.push(item);
    byDayMap.set(item.day_key, current);
  }

  const groupedByDay = [...byDayMap.entries()]
    .map(([dayKey, slots]) => ({
      day_key: dayKey,
      day_label: slots[0]?.day_label || dayKey,
      day_sort: slots[0]?.day_sort || 0,
      slots: slots.slice(0, eventType === 'recurring' ? 2 : 1)
    }))
    .sort((a, b) => a.day_sort - b.day_sort);

  return {
    hasVotes: true,
    overallTop: normalized.slice(0, 3),
    groupedByDay
  };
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
  const initialTimezoneDetection = useMemo(() => detectTimezone(), []);
  const [timezoneDetection, setTimezoneDetection] = useState<TimezoneDetection>(initialTimezoneDetection);
  const [timezoneTouched, setTimezoneTouched] = useState(false);

  const [view, setView] = useState<EventView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<Date | null>(null);

  const [joinName, setJoinName] = useState('');
  const [joinNameError, setJoinNameError] = useState(false);
  const [participantTimezone, setParticipantTimezone] = useState(initialTimezoneDetection.timezone);
  const [credentials, setCredentials] = useState<Credentials | null>(slug ? loadParticipantCredentials(slug) : null);
  const [organizerEvents, setOrganizerEvents] = useState(() => loadOrganizerEvents());
  const [participantEvents, setParticipantEvents] = useState(() => loadParticipantEvents());

  const [selectedSlots, setSelectedSlots] = useState<Set<string>>(new Set());
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);

  const [lockSlot, setLockSlot] = useState('');
  const [locking, setLocking] = useState(false);
  const [liveTransport, setLiveTransport] = useState<LiveSyncTransport>('polling');
  const [shareStatus, setShareStatus] = useState<'idle' | 'copied' | 'error'>('idle');
  const [showQR, setShowQR] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);

  const lastSynced = useRef<{ slotsKey: string; timezone: string }>({
    slotsKey: '',
    timezone: initialTimezoneDetection.timezone
  });
  const indexedOrganizerEventRef = useRef(false);
  const joinSectionRef = useRef<HTMLElement | null>(null);
  const joinNameRef = useRef<HTMLInputElement | null>(null);
  const refreshRef = useRef(refresh);
  const credentialsRef = useRef<Credentials | null>(credentials);
  const interactionRef = useRef({ dirty: false, saving: false, locking: false });
  const openedEventSlugRef = useRef<string | null>(null);
  const liveModeTrackedRef = useRef<LiveSyncTransport | null>(null);
  const organizerToken = slug ? loadOrganizerToken(slug) : null;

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
  }, [slug]);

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
      const data = await getEvent(slug, {
        participantId: currentCreds?.participantId,
        editToken: currentCreds?.editToken,
        organizerToken: organizerToken || undefined
      });
      setView(data);
      setLastUpdatedAt(new Date());

      if (organizerToken && data.is_organizer_view && !indexedOrganizerEventRef.current) {
        const shareUrl = `${window.location.origin}/e/${data.event.slug}`;
        saveOrganizerEvent({
          slug: data.event.slug,
          title: data.event.title,
          eventType: data.event.event_type,
          shareUrl,
          createdAt: data.event.created_at
        });
        setOrganizerEvents(loadOrganizerEvents());
        indexedOrganizerEventRef.current = true;
      }

      if (currentCreds && !data.is_organizer_view) {
        const shareUrl = `${window.location.origin}/e/${data.event.slug}`;
        saveParticipantEvent({
          slug: data.event.slug,
          title: data.event.title,
          eventType: data.event.event_type,
          shareUrl,
          joinedAt: data.participants.find((p) => p.id === currentCreds.participantId)?.created_at
        });
        setParticipantEvents(loadParticipantEvents());
      }

      if (currentCreds && syncMine) {
        const mine = new Set(data.my_availability);
        setSelectedSlots(mine);
        let syncedTimezone = participantTimezone;

        const me = data.participants.find((p) => p.id === currentCreds.participantId);
        if (me) {
          setTimezoneTouched(true);
          setParticipantTimezone(me.timezone);
          syncedTimezone = me.timezone;
        }
        lastSynced.current = {
          slotsKey: toKey([...mine]),
          timezone: syncedTimezone
        };
      }
      setLockSlot((current) => {
        if (data.event.is_locked && data.event.locked_slot_start_utc) {
          return data.event.locked_slot_start_utc;
        }
        if (current && data.event_slots.some((slot) => slot.slot_start_utc === current)) {
          return current;
        }
        if (data.event_slots.length > 0) {
          return data.event_slots[0].slot_start_utc;
        }
        return '';
      });
    } catch (err) {
      if (!suppressErrors) {
        trackApiError('/api/events/:slug', err);
        setError(err instanceof Error ? err.message : pick('Failed to load event', 'Не вдалося завантажити подію'));
      }
    } finally {
      if (setBusy) {
        setLoading(false);
      }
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
    trackEvent('event_page_opened', {
      event_slug: slug,
      event_type: view.event.event_type
    });
  }, [slug, view]);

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
      setLiveTransport('polling');
      return;
    }
    if (typeof window.EventSource === 'undefined') {
      setLiveTransport('polling');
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

    source.addEventListener('event_updated', () => {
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
        setLiveTransport('polling');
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
    refresh(credentials, { setBusy: true, syncMine: true }).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug]);

  useEffect(() => {
    if (!slug) {
      return;
    }
    if (liveTransport === 'sse') {
      return;
    }

    const poll = async () => {
      if (document.visibilityState !== 'visible') {
        return;
      }
      if (dirty || saving || locking) {
        return;
      }
      await refresh(credentials, {
        setBusy: false,
        syncMine: Boolean(credentials),
        suppressErrors: true
      });
    };

    const interval = window.setInterval(() => {
      poll().catch(() => undefined);
    }, LIVE_REFRESH_MS);

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        poll().catch(() => undefined);
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug, credentials, dirty, saving, locking, liveTransport, pick]);

  useEffect(() => {
    if (!slug || !credentials || !dirty || !view || view.event.is_locked) {
      return;
    }
    const slotsKey = toKey([...selectedSlots]);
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
          if_needed_slot_start_utc: []
        };
        const response = await replaceAvailability(slug, credentials.participantId, payload);
        lastSynced.current = { slotsKey, timezone: participantTimezone };
        setDirty(false);
        setView((prev) => (prev ? { ...prev, heatmap: response.heatmap } : prev));
        setLastUpdatedAt(new Date());
        trackEvent('availability_saved', {
          event_slug: slug,
          slots_count: selectedSlots.size,
          is_first_vote: wasPreviouslyEmpty && selectedSlots.size > 0
        });
      } catch (err) {
        trackApiError('/api/events/:slug/participants/:participant_id/availability', err);
        setError(err instanceof Error ? err.message : pick('Failed to save availability', 'Не вдалося зберегти доступність'));
      } finally {
        setSaving(false);
      }
    }, 450);

    return () => window.clearTimeout(handle);
  }, [slug, credentials, dirty, selectedSlots, participantTimezone, view]);

  async function ensureParticipant(): Promise<Credentials | null> {
    if (credentials) {
      return credentials;
    }
    if (!slug) {
      return null;
    }
    const trimmedName = joinName.trim();
    if (!trimmedName) {
      setError(pick('Please enter your name to vote.', 'Будь ласка, введіть імʼя, щоб голосувати.'));
      setJoinNameError(true);
      joinSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      window.setTimeout(() => joinNameRef.current?.focus(), 50);
      return null;
    }
    setJoinNameError(false);
    setError(null);
    try {
      const joined = await createParticipant(slug, {
        name: trimmedName,
        timezone: participantTimezone,
        anonymous: false
      });
      const newCreds = {
        participantId: joined.participant.id,
        editToken: joined.edit_token
      };
      saveParticipantCredentials(slug, newCreds);
      setCredentials(newCreds);
      if (view) {
        const shareUrl = `${window.location.origin}/e/${view.event.slug}`;
        saveParticipantEvent({
          slug: view.event.slug,
          title: view.event.title,
          eventType: view.event.event_type,
          shareUrl
        });
        setParticipantEvents(loadParticipantEvents());
      }
      await refresh(newCreds, { setBusy: true, syncMine: true });
      trackEvent('participant_joined', {
        event_slug: slug,
        anonymous: false,
        event_type: view?.event.event_type || 'unknown'
      });
      return newCreds;
    } catch (err) {
      trackApiError('/api/events/:slug/participants', err);
      setError(err instanceof Error ? err.message : pick('Failed to join event', 'Не вдалося приєднатися до події'));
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
  }

  async function onSetSlot(slotStartUTC: string, nextState: SlotVoteState) {
    if (!credentials) {
      const joined = await ensureParticipant();
      if (!joined) {
        return;
      }
    }
    setSelectedSlots((prev) => {
      const next = new Set(prev);
      if (nextState === 'available') {
        next.add(slotStartUTC);
      } else {
        next.delete(slotStartUTC);
      }
      return next;
    });
    setDirty(true);
  }

  async function onLock() {
    if (!slug || !organizerToken || !lockSlot) {
      return;
    }
    setError(null);
    setLocking(true);
    try {
      await lockEvent(slug, organizerToken, lockSlot);
      await refresh(credentials, { setBusy: true, syncMine: true });
      trackEvent('event_locked', {
        event_slug: slug,
        event_type: view?.event.event_type || 'unknown'
      });
    } catch (err) {
      trackApiError('/api/events/:slug/lock', err);
      setError(err instanceof Error ? err.message : pick('Failed to lock slot', 'Не вдалося зафіксувати слот'));
    } finally {
      setLocking(false);
    }
  }

  const eventShareUrl = new URL(`/e/${slug}`, window.location.origin).toString();
  const inviteText = buildInviteText(view?.event.title, eventShareUrl, {
    inviteTitle: pick('whenwemeet.io invite', 'запрошення whenwemeet.io'),
    eventLabel: pick('Event', 'Подія'),
    linkLabel: pick('Link', 'Посилання'),
    noAccount: pick('No account needed.', 'Без облікового запису.')
  });
  const emailSubject = view ? `${pick('Availability poll', 'Опитування доступності')}: ${view.event.title}` : pick('Availability poll', 'Опитування доступності');
  const emailBody = inviteText;

  async function onCopyLink() {
    const ok = await copyToClipboard(eventShareUrl);
    setShareStatus(ok ? 'copied' : 'error');
    trackEvent('share_action', {
      event_slug: slug,
      method: 'copy_link',
      result: ok ? 'success' : 'error'
    });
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
        trackEvent('share_action', {
          event_slug: slug,
          method: 'native_share',
          result: 'success'
        });
        return;
      } catch {
        // user cancelled or share failed
      }
    }
    await onCopyLink();
  }

  async function onOpenQR() {
    setShowQR(true);
    trackEvent('share_action', {
      event_slug: slug,
      method: 'qr_open',
      result: 'success'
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

  function onRemoveOrganizerEvent(slugToRemove: string, titleText: string) {
    const confirmed = window.confirm(
      `${pick('Remove event from your local list?', 'Видалити подію з локального списку?')}\n${titleText}\n${pick(
        'This does not delete the event for others.',
        'Це не видаляє подію для інших.'
      )}`
    );
    if (!confirmed) {
      return;
    }
    removeOrganizerEvent(slugToRemove);
    trackEvent('event_deleted_local', { event_slug: slugToRemove });
    setOrganizerEvents(loadOrganizerEvents());
  }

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
      return (
        <main className="min-h-screen bg-canvas px-4 py-8 font-body text-ink">
          <div className="mx-auto max-w-4xl rounded-2xl border border-amber-200 bg-white p-6 shadow-panel">
            <p className="text-xs font-semibold uppercase tracking-wide text-amber-700">
              {pick('Link unavailable', 'Посилання недоступне')}
            </p>
            <h1 className="mt-2 font-display text-3xl text-ink">{pick('Event not found', 'Подію не знайдено')}</h1>
            <p className="mt-2 text-sm text-slate-700">
              {pick(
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

  const participantCount = view.participants.length;
  const votingOpen = !view.event.is_locked;
  const countMap = new Map(view.heatmap.map((slot) => [slot.slot_start_utc, slot]));
  const isOrganizerView = Boolean(view.is_organizer_view);
  const slotVotes = view.slot_votes || {};
  const selectedSlotVoters = lockSlot ? slotVotes[lockSlot] || [] : [];
  const lastUpdatedLabel = lastUpdatedAt ? lastUpdatedAt.toLocaleTimeString(getIntlLocale(locale), { hour: '2-digit', minute: '2-digit' }) : pick('Not yet', 'Ще ні');
  const slotChoices = view.event_slots.slice().sort((a, b) => {
    if (a.day_sort === b.day_sort) {
      return a.time_sort - b.time_sort;
    }
    return a.day_sort - b.day_sort;
  });
  const isParticipantView = !isOrganizerView;
  const bestTimes = buildBestTimesSummary(
    view.event.event_type,
    view.event_slots,
    view.heatmap,
    participantTimezone,
    participantCount,
    locale
  );

  return (
    <main className="min-h-screen bg-canvas px-4 pb-24 pt-5 font-body text-ink sm:pb-8 sm:pt-6">
      <div className="mx-auto max-w-5xl space-y-4">
        <header className={`rounded-2xl border border-emerald-100 bg-white shadow-panel ${isParticipantView ? 'p-3 sm:p-4' : 'p-4 sm:p-5'}`}>
          <div className="flex items-center justify-between gap-2">
            <p className="truncate text-[11px] font-semibold uppercase tracking-[0.1em] text-slate-500">whenwemeet.io</p>
            <div className="flex flex-wrap items-center justify-end gap-2">
              {isOrganizerView && (
                <Link
                  to="/"
                  className="inline-flex h-8 items-center rounded-lg border border-accent px-2.5 text-xs font-semibold text-accent"
                >
                  {pick('Create new event', 'Створити нову подію')}
                </Link>
              )}
              <Link
                to="/about"
                className="inline-flex h-8 items-center rounded-lg border border-emerald-200 bg-white px-2.5 text-xs font-semibold text-slate-700"
              >
                {pick('About', 'Про сервіс')}
              </Link>
            </div>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <div className="w-[160px] max-w-full">
              <LanguageSwitcher />
            </div>
            <ThemeSwitcher />
          </div>
          <div className="mt-3">
            <h1
              className={`truncate font-display leading-[0.96] tracking-[-0.02em] text-ink ${isParticipantView ? 'text-[27px] sm:text-[32px]' : 'text-[32px] sm:text-[40px]'}`}
            >
              {view.event.title}
            </h1>
            <p className="mt-1.5 text-sm text-slate-700">
              {view.event.event_type === 'recurring' ? pick('Recurring weekly options', 'Щотижневі повторювані варіанти') : pick('One-time date options', 'Варіанти для одноразової дати')}
            </p>
            <div className="mt-2.5 flex flex-wrap gap-2 text-[11px] font-medium text-slate-700">
              <span className="rounded-full border border-emerald-100 bg-canvas/60 px-2.5 py-1">
                {pick('Event timezone', 'Часовий пояс події')}: {view.event.event_timezone}
              </span>
              <span className="rounded-full border border-emerald-100 bg-canvas/60 px-2.5 py-1">
                {pick('Event length', 'Тривалість події')}: {view.event.slot_duration_minutes} {pick('min', 'хв')}
              </span>
            </div>
          </div>
          {error && <p className="relative mt-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
        </header>

        {isOrganizerView && organizerEvents.length > 0 && (
          <details className="rounded-2xl border border-emerald-100 bg-white p-3 shadow-panel">
            <summary className="cursor-pointer text-sm font-semibold text-ink">{pick('Your events', 'Ваші події')} ({organizerEvents.length})</summary>
            <p className="mt-2 text-xs text-slate-500">{pick('Saved on this browser', 'Збережено у цьому браузері')}</p>
            <div className="mt-3 grid gap-2">
              {organizerEvents.map((eventItem) => (
                <div key={eventItem.slug} className="flex items-center justify-between rounded-xl border border-emerald-100 bg-canvas/40 px-3 py-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-ink">{eventItem.title}</p>
                    <p className="text-xs text-slate-500">
                      {eventItem.eventType === 'recurring' ? pick('Recurring', 'Повторювана') : pick('One-time', 'Одноразова')} ·{' '}
                      {new Date(eventItem.updatedAt).toLocaleString(getIntlLocale(locale))}
                    </p>
                  </div>
                  <div className="ml-3 flex items-center gap-2">
                    <Link to={`/e/${eventItem.slug}`} className="inline-flex h-9 items-center rounded-lg border border-accent px-3 text-xs font-semibold text-accent">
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

        {isParticipantView && participantEvents.length > 0 && (
          <details className="rounded-2xl border border-emerald-100 bg-white p-3 shadow-panel" open>
            <summary className="cursor-pointer text-sm font-semibold text-ink">{pick('My votes', 'Мої голоси')} ({participantEvents.length})</summary>
            <p className="mt-2 text-xs text-slate-500">{pick('Saved on this browser', 'Збережено у цьому браузері')}</p>
            <div className="mt-3 grid gap-2">
              {participantEvents.map((eventItem) => (
                <div key={eventItem.slug} className="flex items-center justify-between rounded-xl border border-emerald-100 bg-canvas/50 px-3 py-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-ink">{eventItem.title}</p>
                    <p className="text-xs text-slate-500">
                      {eventItem.eventType === 'recurring' ? pick('Recurring', 'Повторювана') : pick('One-time', 'Одноразова')} ·{' '}
                      {new Date(eventItem.updatedAt).toLocaleString(getIntlLocale(locale))}
                    </p>
                  </div>
                  <div className="ml-3 flex items-center gap-2">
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

        {isOrganizerView && (
          <section className="rounded-2xl border border-emerald-100 bg-white p-3 shadow-panel">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-600">{pick('Share event', 'Поділитися подією')}</p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <button
                type="button"
                onClick={onCopyLink}
                className="h-10 rounded-lg border border-emerald-200 bg-white text-xs font-semibold text-ink"
              >
                {shareStatus === 'copied' ? pick('Copied', 'Скопійовано') : pick('Copy link', 'Копіювати посилання')}
              </button>
              <button
                type="button"
                onClick={onNativeShare}
                className="h-10 rounded-lg border border-emerald-200 bg-white text-xs font-semibold text-ink"
              >
                {pick('Share', 'Поділитися')}
              </button>
              <a
                href={`mailto:?subject=${encodeURIComponent(emailSubject)}&body=${encodeURIComponent(emailBody)}`}
                onClick={() =>
                  trackEvent('share_action', {
                    event_slug: slug,
                    method: 'email',
                    result: 'success'
                  })
                }
                className="flex h-10 items-center justify-center rounded-lg border border-emerald-200 bg-white text-xs font-semibold text-ink"
              >
                {pick('Email', 'Email')}
              </a>
              <button
                type="button"
                onClick={onOpenQR}
                className="h-10 rounded-lg border border-emerald-200 bg-white text-xs font-semibold text-ink"
              >
                {pick('QR code', 'QR-код')}
              </button>
            </div>
            {shareStatus === 'error' && (
              <p className="mt-2 text-xs text-rose-700">{pick('Copy failed in this browser.', 'Копіювання не вдалося у цьому браузері.')}</p>
            )}
          </section>
        )}

        {isOrganizerView && (
          <section className="sticky top-2 z-30 rounded-2xl border border-emerald-200 bg-white/95 p-3 shadow-panel backdrop-blur">
            <div className="grid grid-cols-2 gap-3 text-xs text-slate-600 sm:grid-cols-4">
              <div>
                <p className="font-semibold text-slate-700">{votingOpen ? pick('Voting open', 'Голосування відкрите') : pick('Time selected', 'Час обрано')}</p>
              </div>
              <div>
                <p className="text-slate-500">{pick('Participants', 'Учасники')}</p>
                <p className="font-semibold text-slate-700">{participantCount}</p>
              </div>
              <div>
                <p className="text-slate-500">{pick('Your timezone', 'Ваш часовий пояс')}</p>
                <p className="truncate font-semibold text-slate-700">{participantTimezone}</p>
              </div>
              <div>
                <p className="text-slate-500">{pick('Last update', 'Останнє оновлення')}</p>
                <p className="font-semibold text-slate-700">{lastUpdatedLabel}</p>
              </div>
            </div>
          </section>
        )}

        <section
          className={`rounded-2xl border p-4 shadow-panel ${
            votingOpen ? 'border-emerald-200 bg-emerald-50/60' : 'border-amber-300 bg-amber-50'
          }`}
        >
          <p className={`text-xs font-semibold uppercase tracking-wide ${votingOpen ? 'text-emerald-700' : 'text-amber-900'}`}>
            {votingOpen ? pick('Voting open', 'Голосування відкрите') : pick('Time selected', 'Час обрано')}
          </p>
          {votingOpen ? (
            <>
              <p className="mt-1 text-sm text-slate-700">
                {pick('No final time selected yet. Use the grid counts and color intensity to decide what works.', 'Фінальний час ще не обрано. Використовуйте підрахунки та інтенсивність кольору, щоб знайти найкращий варіант.')}
              </p>
              <p className="mt-1 text-sm text-slate-700">
                {liveTransport === 'sse'
                  ? pick(
                      'Live heatmap updates instantly while this page is open. Locking is optional.',
                      'Теплокарта оновлюється миттєво, поки сторінка відкрита. Фіксація часу необовʼязкова.'
                    )
                  : pick(
                      'Live heatmap updates automatically every 8 seconds while this page is open. Locking is optional.',
                      'Теплокарта оновлюється автоматично кожні 8 секунд, поки сторінка відкрита. Фіксація часу необовʼязкова.'
                    )}
              </p>
            </>
          ) : (
            <p className="mt-1 text-sm text-amber-900">
              {pick('Organizer selected final time', 'Організатор обрав фінальний час')}:{' '}
              {view.event.locked_slot_start_utc
                ? `${formatInTimeZone(new Date(view.event.locked_slot_start_utc), participantTimezone, 'EEE d MMM HH:mm', { locale: getDateFnsLocale(locale) })} (${participantTimezone})`
                : pick('Locked', 'Зафіксовано')}
            </p>
          )}

        </section>

        {!credentials && (
          <section ref={joinSectionRef} className="rounded-3xl border border-emerald-100 bg-white p-5 shadow-panel">
            <h2 className="font-display text-xl">{pick('Your details', 'Ваші дані')}</h2>
            <p className="mt-2 text-xs text-slate-600">
              {pick('Enter your name to start voting. We will show it to the organizer.', 'Введіть імʼя, щоб голосувати. Ми покажемо його організатору.')}
            </p>
            <div className="mt-4 grid gap-3">
              <label className="grid gap-1 text-sm">
                <span className="font-medium">{pick('Your name', "Ваше ім'я")}</span>
                <input
                  required
                  value={joinName}
                  onChange={(e) => {
                    setJoinName(e.target.value);
                    if (joinNameError && e.target.value.trim()) {
                      setJoinNameError(false);
                    }
                  }}
                  ref={joinNameRef}
                  className={`h-11 rounded-xl border px-3 outline-none focus:border-accent ${
                    joinNameError ? 'border-rose-400 focus:border-rose-500' : 'border-emerald-200'
                  }`}
                  placeholder={pick('Alex', 'Олексій')}
                />
                {joinNameError && (
                  <span className="text-xs text-rose-600">
                    {pick('Name is required before selecting a time.', 'Імʼя потрібно вказати перед вибором часу.')}
                  </span>
                )}
              </label>
              <label className="grid gap-1 text-sm">
                <span className="font-medium">{pick('Your timezone', 'Ваш часовий пояс')}</span>
                <TimezoneSelect
                  value={participantTimezone}
                  onChange={(nextTimezone) => {
                    setTimezoneTouched(true);
                    setParticipantTimezone(nextTimezone);
                    trackEvent('timezone_changed', {
                      event_slug: slug,
                      scope: 'participant_timezone',
                      source: 'manual_prejoin'
                    });
                  }}
                />
              </label>
              <p className="text-xs text-slate-600">
                {pick('Tip: once you tap a slot, your vote is saved automatically.', 'Порада: коли ви натиснете на слот, голос збережеться автоматично.')}
              </p>
            </div>
          </section>
        )}

        <AvailabilityGrid
          event={view.event}
          eventSlots={view.event_slots}
          participantTimezone={participantTimezone}
          selectedSlots={selectedSlots}
          heatmap={view.heatmap}
          participantCount={participantCount}
          isEventLocked={view.event.is_locked}
          isReadOnly={!votingOpen}
          onSetSlot={(slotStartUTC, nextState) => {
            void onSetSlot(slotStartUTC, nextState);
          }}
          lockedSlotStartUTC={view.event.locked_slot_start_utc}
        />

        {credentials && (
          <p className="mt-1 text-xs text-emerald-700">{saving || dirty ? pick('Saving changes...', 'Збереження змін...') : pick('Your vote saved', 'Ваш голос збережено')}</p>
        )}

        <section className="rounded-2xl border border-emerald-100 bg-white p-4 shadow-panel">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">{pick('Best times right now', 'Найкращі слоти зараз')}</p>
          {!bestTimes.hasVotes ? (
            <p className="mt-2 text-sm text-slate-600">
              {pick('No votes yet. Share the link to collect responses.', 'Поки немає голосів. Поділіться посиланням, щоб зібрати відповіді.')}
            </p>
          ) : view.event.event_type === 'one_time' ? (
            <div className="mt-2">
              <p className="text-xs font-semibold text-slate-700">{pick('Top overall', 'Топ загалом')}</p>
              <ul className="mt-1 space-y-1 text-xs text-slate-700">
                {bestTimes.overallTop.map((slot) => (
                  <li key={`overall-${slot.slot_start_utc}`}>
                    {slot.day_label} {slot.start_label}-{slot.end_label} - {slot.count}/{participantCount || 0} ({slot.percent}%)
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <div className="mt-2">
              <p className="text-xs font-semibold text-slate-700">{pick('Best by weekday', 'Найкраще за днями тижня')}</p>
              <ul className="mt-1 space-y-1 text-xs text-slate-700">
                {bestTimes.groupedByDay.map((group) => (
                  <li key={`weekday-${group.day_key}`}>
                    {group.day_label}:{' '}
                    {group.slots
                      .map((slot) => `${slot.start_label}-${slot.end_label} - ${slot.count}/${participantCount || 0} (${slot.percent}%)`)
                      .join(' | ')}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>

        {credentials && (
          <>
            <section className="rounded-3xl border border-emerald-100 bg-white p-4 shadow-panel">
              <div>
                <p className="text-xs text-slate-500">{pick('Participants', 'Учасники')}</p>
                <p className="font-display text-2xl">{participantCount}</p>
                <p className="mt-2 text-xs text-slate-500">{pick('Your timezone', 'Ваш часовий пояс')}</p>
                <TimezoneSelect
                  value={participantTimezone}
                  onChange={(value) => {
                    setTimezoneTouched(true);
                    setParticipantTimezone(value);
                    setDirty(true);
                    trackEvent('timezone_changed', {
                      event_slug: slug,
                      scope: 'participant_timezone',
                      source: 'manual_postjoin'
                    });
                  }}
                />
              </div>
            </section>

            <section className="rounded-3xl border border-emerald-100 bg-white p-4 shadow-panel">
              <p className="text-xs text-slate-500">{pick('Live sync', 'Жива синхронізація')}</p>
              <p className="text-sm text-slate-700">
                {saving ? pick('Saving changes...', 'Збереження змін...') : pick('All changes synced', 'Усі зміни синхронізовано')}{' '}
                {liveTransport === 'sse'
                  ? pick('Live stream connected. Updates arrive instantly.', 'Підключено живий потік. Оновлення надходять миттєво.')
                  : pick('Live updates from others every 8 seconds.', 'Живі оновлення від інших кожні 8 секунд.')}
              </p>

              {isOrganizerView && !view.event.is_locked && (
                <details className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3">
                  <summary className="cursor-pointer text-sm font-semibold text-amber-900">
                    {pick('Optional organizer tool: lock final time', 'Додатковий інструмент організатора: зафіксувати фінальний час')}
                  </summary>
                  <p className="mt-2 text-xs text-amber-800">
                    {pick('Most groups skip this and decide outside the page. Use lock only when you want to freeze one final slot.', 'Більшість груп пропускають це та вирішують поза сторінкою. Використовуйте фіксацію лише коли хочете закріпити один фінальний слот.')}
                  </p>
                  <div className="mt-2 grid gap-2 sm:grid-cols-[1fr_auto]">
                    <select
                      value={lockSlot}
                      onChange={(e) => setLockSlot(e.target.value)}
                      className="h-11 rounded-xl border border-emerald-200 px-3"
                    >
                      <option value="">{pick('Select slot to lock', 'Оберіть слот для фіксації')}</option>
                      {slotChoices.map((slot) => (
                        <option key={slot.slot_start_utc} value={slot.slot_start_utc}>
                          {formatSlotChoice(slot, countMap.get(slot.slot_start_utc), participantTimezone, locale, pick)}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={onLock}
                      disabled={!lockSlot || locking}
                      className="h-11 rounded-xl bg-amber-500 px-4 text-sm font-semibold text-white disabled:opacity-50"
                    >
                      {locking ? pick('Locking...', 'Фіксуємо...') : pick('Lock final time', 'Зафіксувати фінальний час')}
                    </button>
                  </div>
                  {lockSlot && (
                    <p className="mt-2 text-xs text-slate-600">
                      {pick('Selected lock slot', 'Обраний слот для фіксації')}:{' '}
                      {formatSlotRange(lockSlot, view.event.slot_duration_minutes, participantTimezone, locale)} ({participantTimezone})
                    </p>
                  )}
                </details>
              )}

              {isOrganizerView && (
                <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50/60 p-3">
                  <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">{pick('Organizer vote details', 'Деталі голосування організатора')}</p>
                  <p className="mt-1 text-xs text-slate-600">{pick('See who can make each slot. Anonymous voters are shown as Anonymous.', 'Подивіться, хто може кожен слот. Анонімні голоси показуються як Анонімно.')}</p>
                  <div className="mt-2 grid gap-2 sm:grid-cols-[1fr_auto]">
                    <select
                      value={lockSlot}
                      onChange={(e) => setLockSlot(e.target.value)}
                      className="h-11 rounded-xl border border-emerald-200 px-3"
                    >
                      <option value="">{pick('Select slot to inspect', 'Оберіть слот для перегляду')}</option>
                      {slotChoices.map((slot) => (
                        <option key={slot.slot_start_utc} value={slot.slot_start_utc}>
                          {formatSlotChoice(slot, countMap.get(slot.slot_start_utc), participantTimezone, locale, pick)}
                        </option>
                      ))}
                    </select>
                    <p className="self-center text-xs text-slate-600">
                      {selectedSlotVoters.length} {pick('voter(s)', 'голосів')}
                    </p>
                  </div>
                  {lockSlot && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {selectedSlotVoters.length === 0 ? (
                        <p className="text-xs text-slate-600">{pick('No voters for this slot yet.', 'Для цього слота ще немає голосів.')}</p>
                      ) : (
                        selectedSlotVoters.map((voter) => (
                          <span
                            key={`${lockSlot}-${voter.participant_id}`}
                            className={`rounded-full px-2 py-1 text-xs ${
                              voter.anonymous ? 'bg-slate-200 text-slate-700' : 'bg-emerald-100 text-emerald-900'
                            }`}
                          >
                            {voter.anonymous ? pick('Anonymous', 'Анонімно') : voter.name}
                          </span>
                        ))
                      )}
                    </div>
                  )}
                </div>
              )}

              {view.event.is_locked && view.event.locked_slot_start_utc && (
                <div className="mt-4 rounded-xl border border-amber-300 bg-amber-50 px-3 py-3 text-sm text-amber-900">
                  <p className="font-semibold">{pick('Final time locked', 'Фінальний час зафіксовано')}</p>
                  <p className="mt-1">
                    {formatSlotRange(view.event.locked_slot_start_utc, view.event.slot_duration_minutes, participantTimezone, locale)} ({participantTimezone})
                  </p>
                  <a
                    href={icsUrl(slug)}
                    onClick={() =>
                      trackEvent('ics_downloaded', {
                        event_slug: slug
                      })
                    }
                    className="mt-2 inline-block underline"
                  >
                    {pick('Download ICS', 'Завантажити ICS')}
                  </a>
                </div>
              )}
            </section>
          </>
        )}

        {showQR && (
          <>
            <button
              type="button"
              aria-label={pick('Close QR code', 'Закрити QR-код')}
              onClick={() => setShowQR(false)}
              className="fixed inset-0 z-40 bg-black/30"
            />
            <div className="fixed inset-x-6 top-1/2 z-50 -translate-y-1/2 rounded-2xl border border-emerald-100 bg-white p-4 shadow-panel sm:inset-x-auto sm:left-1/2 sm:w-[360px] sm:-translate-x-1/2">
              <div className="mb-2 flex items-center justify-between">
                <p className="text-sm font-semibold text-ink">{pick('Scan to join', 'Скануйте, щоб приєднатися')}</p>
                <button type="button" onClick={() => setShowQR(false)} className="rounded-md px-2 py-1 text-xs text-slate-600">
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

      {!credentials && (
        <div className="fixed inset-x-3 bottom-3 z-40 sm:hidden">
          <button
            type="button"
            onClick={() => joinSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
            className="h-12 w-full rounded-xl bg-accent text-sm font-semibold text-white shadow-panel"
          >
            {pick('Join and vote', 'Приєднатися та голосувати')}
          </button>
        </div>
      )}
    </main>
  );
}
