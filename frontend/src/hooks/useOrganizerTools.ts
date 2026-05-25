import { useCallback, useEffect, useRef, useState } from 'react';

import {
  deleteEvent,
  duplicateEvent,
  fetchResultsImage,
  getReminderStatus,
  lockEvent,
  updateLockedEvent,
  sendReminderNudge,
  updateEvent,
  updateReminderConfig,
} from '../api/client';
import {
  clearOrganizerToken,
  removeOrganizerEvent,
  removeParticipantEvent,
  saveOrganizerAccessHint,
  saveOrganizerEvent,
  saveOrganizerToken,
} from '../lib/sessionStore';
import { trackApiError, trackEvent } from '../lib/analytics';
import { useDialogA11y } from '../lib/useDialogA11y';
import type { EventView, ReminderStatus } from '../types/api';
import {
  type Credentials,
  type OrganizerSharePrimaryVariant,
  buildFinalizeIdempotencyKey,
  copyToClipboard,
} from '../pages/eventPageUtils';

export interface OrganizerToolsDeps {
  slug: string;
  view: EventView | null;
  credentials: Credentials | null;
  hasOrganizerAccess: boolean;
  organizerToken: string | null;
  isOrganizerView: boolean;
  organizerSharePrimaryVariant: OrganizerSharePrimaryVariant;
  participantCount: number;
  votingOpen: boolean;
  eventShareUrl: string;
  inviteText: string;
  organizerEmailHref: string;
  pick: (en: string, uk: string) => string;
  setError: (error: string | null) => void;
  setLoading: (loading: boolean) => void;
  setView: React.Dispatch<React.SetStateAction<EventView | null>>;
  setConfirmDialog: React.Dispatch<React.SetStateAction<{
    title: string; message: string; confirmLabel?: string; destructive?: boolean;
    onConfirm: () => void;
  } | null>>;
  refresh: (creds: Credentials | null, opts?: { setBusy?: boolean; syncMine?: boolean; suppressErrors?: boolean }) => Promise<unknown>;
  syncOrganizerEventSummary: (event: EventView['event']) => void;
  refreshStoredEvents: () => void;
  navigate: (path: string, opts?: { replace?: boolean }) => void;
  lockSlots: string[];
  setLockSlots: React.Dispatch<React.SetStateAction<string[]>>;
  locking: boolean;
  setLocking: React.Dispatch<React.SetStateAction<boolean>>;
}

export function useOrganizerTools(deps: OrganizerToolsDeps) {
  const d = useRef(deps);
  d.current = deps;

  const { lockSlots, setLockSlots, locking, setLocking } = deps;
  const [shareStatus, setShareStatus] = useState<'idle' | 'copied' | 'error'>('idle');
  const [resultsExportStatus, setResultsExportStatus] = useState<'idle' | 'done' | 'error'>('idle');
  const [exportingResultsImage, setExportingResultsImage] = useState(false);
  const [duplicatingFrom, setDuplicatingFrom] = useState<'idle' | 'organizer' | 'participant'>('idle');
  const [reminderStatus, setReminderStatus] = useState<ReminderStatus | null>(null);
  const [reminderDeadlineInput, setReminderDeadlineInput] = useState('');
  const [savingReminderConfig, setSavingReminderConfig] = useState(false);
  const [sendingReminderNudge, setSendingReminderNudge] = useState(false);
  const [eventTitleDraft, setEventTitleDraft] = useState('');
  const [savingEventTitle, setSavingEventTitle] = useState(false);
  const [eventTitleError, setEventTitleError] = useState<string | null>(null);
  const [eventTitleSaved, setEventTitleSaved] = useState(false);
  const [showAdvancedOrganizerTools, setShowAdvancedOrganizerTools] = useState(false);
  const [showShareSheet, setShowShareSheet] = useState(false);
  const [showFinalizeMode, setShowFinalizeMode] = useState(false);
  const [finalizeError, setFinalizeError] = useState<string | null>(null);
  const [showQR, setShowQR] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);

  const shareDialogRef = useRef<HTMLDivElement | null>(null);
  const shareDialogCloseRef = useRef<HTMLButtonElement | null>(null);
  const qrDialogRef = useRef<HTMLDivElement | null>(null);
  const qrDialogCloseRef = useRef<HTMLButtonElement | null>(null);
  const organizerShareExposureRef = useRef<string | null>(null);

  // --- Effects ---

  useEffect(() => {
    if (!deps.view) {
      setEventTitleDraft('');
      return;
    }
    setEventTitleDraft(deps.view.event.title);
  }, [deps.view?.event.title]);

  useEffect(() => {
    if (!deps.isOrganizerView) {
      setShowShareSheet(false);
    }
  }, [deps.isOrganizerView]);

  useEffect(() => {
    if (!deps.isOrganizerView || deps.view?.event.is_locked) {
      setShowFinalizeMode(false);
    }
  }, [deps.isOrganizerView, deps.view?.event.is_locked]);

  useEffect(() => {
    if (!showFinalizeMode) {
      setFinalizeError(null);
    }
  }, [showFinalizeMode]);

  useEffect(() => {
    if (!reminderDeadlineInput) {
      const nextDay = new Date(Date.now() + 24 * 60 * 60 * 1000);
      setReminderDeadlineInput(nextDay.toISOString().slice(0, 16));
    }
  }, [reminderDeadlineInput]);

  useEffect(() => {
    if (!deps.slug || !deps.hasOrganizerAccess || !deps.view?.is_organizer_view) {
      setReminderStatus(null);
      return;
    }
    let active = true;
    getReminderStatus(deps.slug, deps.organizerToken || undefined)
      .then((status) => {
        if (active) {
          setReminderStatus(status);
          if (status.deadline_utc) {
            const deadline = new Date(status.deadline_utc);
            if (!Number.isNaN(deadline.getTime())) {
              setReminderDeadlineInput(deadline.toISOString().slice(0, 16));
            }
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
  }, [deps.hasOrganizerAccess, deps.organizerToken, deps.slug, deps.view?.is_organizer_view]);

  useEffect(() => {
    if (!deps.view || !deps.slug || !deps.isOrganizerView) {
      return;
    }
    if (organizerShareExposureRef.current === deps.slug) {
      return;
    }
    organizerShareExposureRef.current = deps.slug;
    trackEvent('ui_experiment_exposed', {
      poll_id: deps.slug,
      experiment: 'organizer_share_primary_action',
      variant: deps.organizerSharePrimaryVariant,
      surface: deps.view.event.is_locked ? 'locked_summary' : 'share_panel'
    });
  }, [deps.isOrganizerView, deps.organizerSharePrimaryVariant, deps.slug, deps.view]);

  // --- Callbacks ---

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

  // --- Action functions ---

  async function onLock(finalSlots: string[] = lockSlots) {
    const { slug, hasOrganizerAccess, organizerToken, view, credentials, pick, setError, refresh } = d.current;
    if (!slug || !hasOrganizerAccess) {
      return;
    }
    setError(null);
    setFinalizeError(null);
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
      const participantCount = d.current.participantCount;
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
      const message =
        err instanceof Error
          ? err.message
          : view?.event.is_locked
            ? pick('Failed to update final time', 'Не вдалося оновити фінальний час')
            : pick('Failed to lock slot', 'Не вдалося зафіксувати слот');
      setFinalizeError(message);
      setError(message);
    } finally {
      setLocking(false);
    }
  }

  async function onChooseBestTimeSlot(slotStartUTC: string) {
    if (!d.current.votingOpen || locking) {
      return;
    }
    trackEvent('choose_top_slot_clicked', {
      poll_id: d.current.slug,
      slot_start_utc: slotStartUTC,
    });
    setLockSlots([slotStartUTC]);
    await onLock([slotStartUTC]);
  }

  async function onExportResultsImage() {
    const { slug, view, participantCount } = d.current;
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
    const { slug, view, organizerSharePrimaryVariant } = d.current;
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
    window.location.assign(d.current.organizerEmailHref);
  }

  async function onCopyLink() {
    const { slug, view, organizerSharePrimaryVariant, eventShareUrl } = d.current;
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
    const { slug, view, organizerSharePrimaryVariant, eventShareUrl, inviteText, pick } = d.current;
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
    const { slug, organizerSharePrimaryVariant, eventShareUrl } = d.current;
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
    const { slug, view, votingOpen, organizerSharePrimaryVariant } = d.current;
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
    const { slug, view, hasOrganizerAccess, organizerToken, pick, setView, syncOrganizerEventSummary } = d.current;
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
    const { slug, hasOrganizerAccess, organizerToken, pick, setError, setLoading, setConfirmDialog, refreshStoredEvents, navigate } = d.current;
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
          refreshStoredEvents();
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
    const { slug, organizerToken, pick, setError, refreshStoredEvents, navigate } = d.current;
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
      refreshStoredEvents();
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
    const { slug, hasOrganizerAccess, organizerToken, pick, setError } = d.current;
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
    const { slug, hasOrganizerAccess, organizerToken, pick, setError } = d.current;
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

  return {
    // State
    shareStatus,
    resultsExportStatus,
    exportingResultsImage,
    duplicatingFrom,
    reminderStatus,
    reminderDeadlineInput, setReminderDeadlineInput,
    savingReminderConfig,
    sendingReminderNudge,
    eventTitleDraft, setEventTitleDraft,
    savingEventTitle,
    eventTitleError, setEventTitleError,
    eventTitleSaved, setEventTitleSaved,
    showAdvancedOrganizerTools, setShowAdvancedOrganizerTools,
    showShareSheet, setShowShareSheet,
    showFinalizeMode, setShowFinalizeMode,
    finalizeError, setFinalizeError,
    showQR,
    qrDataUrl,
    // Refs
    shareDialogRef, shareDialogCloseRef,
    qrDialogRef, qrDialogCloseRef,
    // Callbacks
    closeShareSheet, closeQR,
    // Actions
    onLock,
    onChooseBestTimeSlot,
    onExportResultsImage,
    onShareByEmail,
    onCopyLink,
    onNativeShare,
    onOpenQR,
    onOrganizerPrimaryShareAction,
    onSaveEventTitle,
    onRemoveOrganizerEvent,
    onDuplicate,
    onSaveReminderConfig,
    onSendReminder,
    trackShareByEmail,
  };
}
