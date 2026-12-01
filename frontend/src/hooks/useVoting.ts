import { useCallback, useEffect, useRef, useState } from 'react';
import { replaceAvailability } from '../api/client';
import { clearAvailabilityDraft, clearParticipantCredentials, saveAvailabilityDraft } from '../lib/sessionStore';
import { trackApiError, trackEvent } from '../lib/analytics';
import type { HeatmapSlot, EventView } from '../types/api';
import { type Credentials, type SlotVoteState, toSelectionKey } from '../pages/eventPageUtils';

const VOTE_SAVE_DEBOUNCE_MS = 1500;

export interface VotingDeps {
  slug: string;
  credentials: Credentials | null;
  participantTimezone: string;
  view: EventView | null;
  isOrganizerView: boolean;
  pick: (en: string, uk: string) => string;
  joinNameRequiredMessage: string;
  selectedSlots: Set<string>;
  ifNeededSlots: Set<string>;
  cannotMakeSlots: Set<string>;
  dirty: boolean;
  saving: boolean;
  setSelectedSlots: React.Dispatch<React.SetStateAction<Set<string>>>;
  setIfNeededSlots: React.Dispatch<React.SetStateAction<Set<string>>>;
  setCannotMakeSlots: React.Dispatch<React.SetStateAction<Set<string>>>;
  setDirty: React.Dispatch<React.SetStateAction<boolean>>;
  setSaving: React.Dispatch<React.SetStateAction<boolean>>;
  setHeatmap: React.Dispatch<React.SetStateAction<HeatmapSlot[]>>;
  setError: (error: string | null) => void;
  setCredentials: React.Dispatch<React.SetStateAction<Credentials | null>>;
  setRestoredParticipantAccess: React.Dispatch<React.SetStateAction<boolean>>;
  refresh: (creds: Credentials | null, opts?: { setBusy?: boolean; syncMine?: boolean; suppressErrors?: boolean }) => Promise<unknown>;
  ensureParticipant: () => Promise<Credentials | null>;
  participantPrerequisitesLocked: boolean;
  lastSynced: React.MutableRefObject<{ slotsKey: string; timezone: string }>;
}

type SlotStateUpdate = {
  slotStartUTC: string;
  nextState: SlotVoteState;
};

export function useVoting(deps: VotingDeps) {
  const d = useRef(deps);
  d.current = deps;
  const pendingSaveTimeoutRef = useRef<number | null>(null);
  const saveInFlightRef = useRef<Promise<void> | null>(null);

  const [hasLocalOnlyDraft, setHasLocalOnlyDraft] = useState(Boolean(deps.dirty));

  const voteStartedTrackedRef = useRef(false);
  const firstVoteSavedTrackedRef = useRef(false);
  const voteCompletedTrackedRef = useRef(false);

  const applyOptimisticHeatmapUpdates = useCallback((updates: Array<{ slotStartUTC: string; previousState: SlotVoteState; nextState: SlotVoteState }>) => {
    const deltas = new Map<string, { count: number; available: number; ifNeeded: number; cannotMake: number }>();

    const applyStateDelta = (slotStartUTC: string, state: SlotVoteState, direction: 1 | -1) => {
      const current = deltas.get(slotStartUTC) ?? { count: 0, available: 0, ifNeeded: 0, cannotMake: 0 };
      if (state === 'available') {
        current.available += direction;
        current.count += direction;
      } else if (state === 'if_needed') {
        current.ifNeeded += direction;
        current.count += direction;
      } else if (state === 'cannot_make') {
        current.cannotMake += direction;
      }
      deltas.set(slotStartUTC, current);
    };

    for (const { slotStartUTC, previousState, nextState } of updates) {
      if (previousState === nextState) {
        continue;
      }
      applyStateDelta(slotStartUTC, previousState, -1);
      applyStateDelta(slotStartUTC, nextState, 1);
    }

    if (deltas.size === 0) {
      return;
    }

    d.current.setHeatmap((previousHeatmap) =>
      previousHeatmap.map((slot) => {
        const delta = deltas.get(slot.slot_start_utc);
        if (!delta) {
          return slot;
        }
        return {
          ...slot,
          count: Math.max(0, (slot.count ?? 0) + delta.count),
          available_count: Math.max(0, (slot.available_count ?? Math.max(0, (slot.count ?? 0) - (slot.if_needed_count ?? 0))) + delta.available),
          if_needed_count: Math.max(0, (slot.if_needed_count ?? 0) + delta.ifNeeded),
          cannot_make_count: Math.max(0, (slot.cannot_make_count ?? 0) + delta.cannotMake)
        };
      })
    );
  }, []);

  const flushPendingSave = useCallback((options?: { keepalive?: boolean }) => {
    const { slug, credentials, view, participantTimezone, pick, lastSynced,
      selectedSlots, ifNeededSlots, cannotMakeSlots, dirty,
      setSelectedSlots, setIfNeededSlots, setCannotMakeSlots, setDirty, setSaving,
      setHeatmap, setError, setCredentials, setRestoredParticipantAccess,
      refresh, joinNameRequiredMessage, ensureParticipant, participantPrerequisitesLocked } = d.current;

    if (pendingSaveTimeoutRef.current !== null) {
      window.clearTimeout(pendingSaveTimeoutRef.current);
      pendingSaveTimeoutRef.current = null;
    }

    if (!slug || !dirty || !view || view.event.is_locked) {
      return Promise.resolve();
    }
    const slotsKey = toSelectionKey([...selectedSlots], [...ifNeededSlots], [...cannotMakeSlots]);
    const slotsChanged = slotsKey !== lastSynced.current.slotsKey;
    const timezoneChanged = participantTimezone !== lastSynced.current.timezone;

    if (!slotsChanged && !timezoneChanged) {
      setDirty(false);
      setHasLocalOnlyDraft(false);
      clearAvailabilityDraft(slug);
      return Promise.resolve();
    }

    if (saveInFlightRef.current) {
      return saveInFlightRef.current;
    }

    const joinAndSave = async () => {
      if (credentials) {
        return credentials;
      }
      if (participantPrerequisitesLocked) {
        setHasLocalOnlyDraft(true);
        return null;
      }
      const joined = await ensureParticipant();
      if (!joined) {
        setHasLocalOnlyDraft(true);
        return null;
      }
      return joined;
    };

    const savePromise = (async () => {
      let activeCredentials: Credentials | null = null;
      try {
        activeCredentials = await joinAndSave();
      } finally {
        if (!activeCredentials) {
          // Joining failed (wrong passcode, rate limit, offline). Release the in-flight slot,
          // or every later save would reuse this settled promise and never reach the server.
          saveInFlightRef.current = null;
        }
      }
      if (!activeCredentials) {
        return;
      }
      try {
        setHasLocalOnlyDraft(false);
        setSaving(true);
        const wasPreviouslyEmpty = lastSynced.current.slotsKey === '';
        const payload = {
          timezone: participantTimezone,
          ...(activeCredentials.editToken ? { edit_token: activeCredentials.editToken } : {}),
          slot_start_utc: [...selectedSlots].sort(),
          if_needed_slot_start_utc: [...ifNeededSlots].sort(),
          cannot_make_slot_start_utc: [...cannotMakeSlots].sort()
        };
        const response = await replaceAvailability(
          slug,
          activeCredentials.participantId,
          payload,
          options?.keepalive ? { keepalive: true } : undefined
        );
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
        setError(null);
        clearAvailabilityDraft(slug);
      } catch (err) {
        trackApiError('/api/events/:slug/participants/:participant_id/availability', err);
        const message = err instanceof Error ? err.message : '';
        if (message.toLowerCase().includes('not found')) {
          clearParticipantCredentials(slug);
          clearAvailabilityDraft(slug);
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
        setHasLocalOnlyDraft(true);
        setError(message || pick('Failed to save availability', 'Не вдалося зберегти доступність'));
      } finally {
        setSaving(false);
        saveInFlightRef.current = null;
      }
    })();

    saveInFlightRef.current = savePromise;
    return savePromise;
  }, []);

  // Debounced save effect
  useEffect(() => {
    const { slug, participantTimezone, selectedSlots, ifNeededSlots, cannotMakeSlots, credentials, dirty, view } = d.current;
    if (!slug || !view || view.event.is_locked) {
      return;
    }
    if (!dirty && !hasLocalOnlyDraft) {
      return;
    }
    saveAvailabilityDraft(slug, {
      participantId: credentials?.participantId,
      timezone: participantTimezone,
      selectedSlots: [...selectedSlots].sort(),
      ifNeededSlots: [...ifNeededSlots].sort(),
      cannotMakeSlots: [...cannotMakeSlots].sort(),
      updatedAt: new Date().toISOString()
    });
  }, [
    deps.slug,
    deps.credentials,
    deps.participantTimezone,
    deps.selectedSlots,
    deps.ifNeededSlots,
    deps.cannotMakeSlots,
    deps.dirty,
    deps.view,
    hasLocalOnlyDraft
  ]);

  useEffect(() => {
    const { slug, view, participantTimezone, lastSynced,
      selectedSlots, ifNeededSlots, cannotMakeSlots, dirty, setDirty } = d.current;

    if (!slug || !dirty || !view || view.event.is_locked) {
      return;
    }
    const slotsKey = toSelectionKey([...selectedSlots], [...ifNeededSlots], [...cannotMakeSlots]);
    const slotsChanged = slotsKey !== lastSynced.current.slotsKey;
    const timezoneChanged = participantTimezone !== lastSynced.current.timezone;

    if (!slotsChanged && !timezoneChanged) {
      setDirty(false);
      return;
    }

    pendingSaveTimeoutRef.current = window.setTimeout(() => {
      pendingSaveTimeoutRef.current = null;
      void flushPendingSave();
    }, VOTE_SAVE_DEBOUNCE_MS);

    return () => {
      if (pendingSaveTimeoutRef.current !== null) {
        window.clearTimeout(pendingSaveTimeoutRef.current);
        pendingSaveTimeoutRef.current = null;
      }
    };
  }, [
    deps.dirty,
    deps.selectedSlots,
    deps.ifNeededSlots,
    deps.cannotMakeSlots,
    deps.participantTimezone,
    deps.view,
    deps.credentials,
    deps.participantPrerequisitesLocked,
    flushPendingSave
  ]);

  useEffect(() => {
    const flushIfHidden = () => {
      if (document.visibilityState === 'hidden') {
        void flushPendingSave({ keepalive: true });
      }
    };
    const flushOnPageHide = () => {
      void flushPendingSave({ keepalive: true });
    };

    document.addEventListener('visibilitychange', flushIfHidden);
    window.addEventListener('pagehide', flushOnPageHide);

    return () => {
      document.removeEventListener('visibilitychange', flushIfHidden);
      window.removeEventListener('pagehide', flushOnPageHide);
    };
  }, [flushPendingSave]);

  function onSetSlot(slotStartUTC: string, nextState: SlotVoteState) {
    const { slug, credentials, isOrganizerView, view,
      setSelectedSlots, setIfNeededSlots, setCannotMakeSlots, setDirty } = d.current;
    if (!isOrganizerView && !voteStartedTrackedRef.current) {
      voteStartedTrackedRef.current = true;
      trackEvent('vote_started', {
        poll_id: slug,
        mode: view?.event.event_type || 'unknown',
      });
    }
    if (!credentials) {
      setHasLocalOnlyDraft(true);
    }
    const previousState =
      d.current.selectedSlots.has(slotStartUTC)
        ? 'available'
        : d.current.ifNeededSlots.has(slotStartUTC)
          ? 'if_needed'
          : d.current.cannotMakeSlots.has(slotStartUTC)
            ? 'cannot_make'
            : 'none';

    applyOptimisticHeatmapUpdates([{ slotStartUTC, previousState, nextState }]);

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

  function onSetManySlots(updates: SlotStateUpdate[]) {
    if (updates.length === 0) {
      return;
    }
    const { slug, credentials, isOrganizerView, view,
      setSelectedSlots, setIfNeededSlots, setCannotMakeSlots, setDirty } = d.current;

    if (!isOrganizerView && !voteStartedTrackedRef.current) {
      voteStartedTrackedRef.current = true;
      trackEvent('vote_started', {
        poll_id: slug,
        mode: view?.event.event_type || 'unknown',
      });
    }
    if (!credentials) {
      setHasLocalOnlyDraft(true);
    }

    const available = new Set(d.current.selectedSlots);
    const ifNeeded = new Set(d.current.ifNeededSlots);
    const cannotMake = new Set(d.current.cannotMakeSlots);
    const optimisticUpdates: Array<{ slotStartUTC: string; previousState: SlotVoteState; nextState: SlotVoteState }> = [];

    for (const { slotStartUTC, nextState } of updates) {
      const previousState: SlotVoteState = available.has(slotStartUTC)
        ? 'available'
        : ifNeeded.has(slotStartUTC)
          ? 'if_needed'
          : cannotMake.has(slotStartUTC)
            ? 'cannot_make'
            : 'none';
      available.delete(slotStartUTC);
      ifNeeded.delete(slotStartUTC);
      cannotMake.delete(slotStartUTC);
      if (nextState === 'available') {
        available.add(slotStartUTC);
      } else if (nextState === 'if_needed') {
        ifNeeded.add(slotStartUTC);
      } else if (nextState === 'cannot_make') {
        cannotMake.add(slotStartUTC);
      }
      optimisticUpdates.push({ slotStartUTC, previousState, nextState });
    }

    applyOptimisticHeatmapUpdates(optimisticUpdates);
    setSelectedSlots(available);
    setIfNeededSlots(ifNeeded);
    setCannotMakeSlots(cannotMake);
    setDirty(true);
  }

  const resetTracking = useCallback(() => {
    voteStartedTrackedRef.current = false;
    firstVoteSavedTrackedRef.current = false;
    voteCompletedTrackedRef.current = false;
  }, []);

  return {
    hasLocalOnlyDraft,
    onSetSlot,
    onSetManySlots,
    resetTracking,
  };
}
