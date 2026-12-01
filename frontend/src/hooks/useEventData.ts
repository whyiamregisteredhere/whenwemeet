import { useEffect, useRef, useState } from 'react';
import {
  ApiError,
  eventUpdatesUrl,
  getEventView,
  waitForEventUpdate,
} from '../api/client';
import {
  clearOrganizerToken,
  saveOrganizerAccessHint,
} from '../lib/sessionStore';
import { trackApiError, trackEvent } from '../lib/analytics';
import type { EventView, HeatmapSlot } from '../types/api';
import {
  type Credentials,
  type LiveSyncTransport,
  LONG_POLL_TIMEOUT_MS,
  LONG_POLL_MIN_TIMEOUT_MS,
  LONG_POLL_MAX_TIMEOUT_MS,
  LONG_POLL_IDLE_DELAY_MS,
  LONG_POLL_RETRY_BASE_DELAY_MS,
  LONG_POLL_RETRY_MAX_DELAY_MS,
  isMissingEventError,
  toSelectionKey,
  withJitter,
  clampPollDelay,
  normalizeEventView,
} from '../pages/eventPageUtils';

export interface EventDataDeps {
  slug: string;
  hasOrganizerAccess: boolean;
  organizerToken: string | null;
  credentials: Credentials | null;
  participantTimezone: string;
  dirty: boolean;
  saving: boolean;
  locking: boolean;
  pick: (en: string, uk: string) => string;
  syncOrganizerEventSummary: (event: EventView['event']) => void;
  syncParticipantEventSummary: (event: EventView['event'], createdAt?: string) => void;
  setSelectedSlots: React.Dispatch<React.SetStateAction<Set<string>>>;
  setIfNeededSlots: React.Dispatch<React.SetStateAction<Set<string>>>;
  setCannotMakeSlots: React.Dispatch<React.SetStateAction<Set<string>>>;
  setTimezoneTouched: React.Dispatch<React.SetStateAction<boolean>>;
  setParticipantTimezone: React.Dispatch<React.SetStateAction<string>>;
  setHasOrganizerAccess: React.Dispatch<React.SetStateAction<boolean>>;
  setLockSlots: React.Dispatch<React.SetStateAction<string[]>>;
  lastSynced: React.MutableRefObject<{ slotsKey: string; timezone: string }>;
}

export function useEventData(deps: EventDataDeps) {
  const d = useRef(deps);
  d.current = deps;

  const [view, setView] = useState<EventView | null>(null);
  const [heatmap, setHeatmap] = useState<HeatmapSlot[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<Date | null>(null);
  const [liveTransport, setLiveTransport] = useState<LiveSyncTransport>('long_poll');
  const [manualRefreshing, setManualRefreshing] = useState(false);

  const refreshRef = useRef(refresh);
  const credentialsRef = useRef<Credentials | null>(deps.credentials);
  const interactionRef = useRef({ dirty: false, saving: false, locking: false });
  const liveModeTrackedRef = useRef<LiveSyncTransport | null>(null);
  const liveTransportRef = useRef<LiveSyncTransport>('long_poll');
  const longPollRevisionRef = useRef(0);
  const credentialsKeyRef = useRef('');

  async function refresh(
    currentCreds: Credentials | null,
    options?: { setBusy?: boolean; syncMine?: boolean; suppressErrors?: boolean }
  ): Promise<{ ok: boolean; transient: boolean }> {
    const { slug, hasOrganizerAccess, organizerToken, participantTimezone, pick,
      syncOrganizerEventSummary, syncParticipantEventSummary,
      setSelectedSlots, setIfNeededSlots, setCannotMakeSlots,
      setTimezoneTouched, setParticipantTimezone, setHasOrganizerAccess, setLockSlots,
      lastSynced } = d.current;

    if (!slug) {
      return { ok: false, transient: false };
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

      if (currentCreds && syncMine && !d.current.dirty) {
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
      return { ok: true, transient: false };
    } catch (err) {
      const message = err instanceof Error ? err.message : d.current.pick('Failed to load event', 'Не вдалося завантажити подію');
      const permanent = isMissingEventError(err);
      if (!suppressErrors) {
        trackApiError('/api/events/:slug', err);
        setError(message);
      }
      return { ok: false, transient: !permanent };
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

  // Keep refs in sync
  useEffect(() => {
    refreshRef.current = refresh;
  });

  // Stale event purge is handled by EventPage onClick handlers
  // and useStoredEvents background housekeeping — no auto-purge here
  // to avoid a state race that flickers the error heading.

  useEffect(() => {
    credentialsRef.current = d.current.credentials;
  }, [deps.credentials]);

  useEffect(() => {
    interactionRef.current = {
      dirty: d.current.dirty,
      saving: d.current.saving,
      locking: d.current.locking
    };
  }, [deps.dirty, deps.saving, deps.locking]);

  useEffect(() => {
    liveTransportRef.current = liveTransport;
  }, [liveTransport]);

  // Live mode analytics
  useEffect(() => {
    const { slug } = d.current;
    if (!slug || liveModeTrackedRef.current === liveTransport) {
      return;
    }
    liveModeTrackedRef.current = liveTransport;
    trackEvent('live_sync_mode', {
      event_slug: slug,
      mode: liveTransport
    });
  }, [liveTransport]);

  // SSE connection
  useEffect(() => {
    const { slug } = d.current;
    if (!slug) {
      setLiveTransport('long_poll');
      return;
    }
    // The production Cloudflare Pages API has no SSE stream; only the self-hosted Go
    // backend does. Opt in explicitly so production never opens a doomed connection.
    if (import.meta.env.VITE_ENABLE_SSE !== 'true' || typeof window.EventSource === 'undefined') {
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
  }, [deps.slug]);

  // Initial fetch with retry on transient failures
  useEffect(() => {
    const { slug, credentials, pick } = d.current;
    if (!slug) {
      setError(pick('Event slug missing', 'Відсутній ідентифікатор події'));
      setLoading(false);
      return;
    }
    longPollRevisionRef.current = 0;
    let attempt = 0;
    let cancelled = false;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    const tryFetch = async () => {
      attempt++;
      const result = await refresh(credentials, { setBusy: true, syncMine: true });
      if (cancelled || result.ok || !result.transient || attempt >= 3) return;
      const delay = attempt * 1500;
      retryTimer = setTimeout(tryFetch, delay);
    };
    tryFetch();
    return () => {
      cancelled = true;
      if (retryTimer !== null) clearTimeout(retryTimer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deps.hasOrganizerAccess, deps.organizerToken, deps.slug]);

  // When participant credentials appear after the first fetch, refetch quietly
  // so "my availability" is hydrated from the authenticated event view.
  useEffect(() => {
    const { slug, credentials } = d.current;
    const nextKey = credentials ? `${credentials.participantId}:${credentials.editToken ?? ''}` : '';
    const previousKey = credentialsKeyRef.current;
    credentialsKeyRef.current = nextKey;

    if (!slug || !credentials || !nextKey || nextKey === previousKey) {
      return;
    }
    const timer = window.setTimeout(() => {
      if (interactionRef.current.dirty || interactionRef.current.saving || interactionRef.current.locking) {
        return;
      }
      refresh(credentials, {
        setBusy: false,
        syncMine: true,
        suppressErrors: true
      }).catch(() => undefined);
    }, 250);

    return () => window.clearTimeout(timer);
  }, [deps.slug, deps.credentials?.participantId, deps.credentials?.editToken, deps.dirty, deps.saving, deps.locking]);

  // Long-poll loop
  useEffect(() => {
    const { slug } = d.current;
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
          // Revisions are opaque: the Go backend counts up, the Cloudflare API returns a
          // content fingerprint. Always adopt the server's latest value.
          if (Number.isFinite(response.revision) && response.revision > 0) {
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
  }, [deps.slug]);

  return {
    view, setView,
    heatmap, setHeatmap,
    error, setError,
    loading, setLoading,
    lastUpdatedAt,
    liveTransport,
    manualRefreshing,
    refresh,
    refreshManually,
    longPollRevisionRef,
  };
}
