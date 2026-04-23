import { useCallback, useEffect, useRef, useState } from 'react';
import { createParticipant } from '../api/client';
import { trackApiError, trackEvent } from '../lib/analytics';
import {
  loadParticipantCredentials,
  saveParticipantCredentials,
  saveParticipantEvent
} from '../lib/sessionStore';
import type { EventView } from '../types/api';
import type { Credentials } from '../pages/eventPageUtils';

export interface JoinFlowDeps {
  slug: string;
  view: EventView | null;
  credentials: Credentials | null;
  isOrganizerView: boolean;
  isParticipantView: boolean;
  participantTimezone: string;
  eventPasscodeRequired: boolean;
  shouldHideJoinNameField: boolean;
  pick: (en: string, uk: string) => string;
  contactDraft: string;
  noteDraft: string;
  setError: (error: string | null) => void;
  setCredentials: React.Dispatch<React.SetStateAction<Credentials | null>>;
  setRestoredParticipantAccess: React.Dispatch<React.SetStateAction<boolean>>;
  refresh: (creds: Credentials | null, opts?: { setBusy?: boolean; syncMine?: boolean }) => Promise<void>;
  refreshStoredEvents: () => void;
  runJoinChallenge: () => Promise<string | undefined>;
}

export function useJoinFlow(deps: JoinFlowDeps) {
  const d = useRef(deps);
  d.current = deps;

  const [joinName, setJoinName] = useState('');
  const [joinNameError, setJoinNameError] = useState(false);
  const [joinNotificationEmail, setJoinNotificationEmail] = useState('');
  const [joinNotifyOnFinalize, setJoinNotifyOnFinalize] = useState(false);
  const [joinNotificationError, setJoinNotificationError] = useState<string | null>(null);
  const [joinPasscode, setJoinPasscode] = useState('');
  const [joinPasscodeError, setJoinPasscodeError] = useState<string | null>(null);
  const [joinContactError, setJoinContactError] = useState<string | null>(null);
  const [joinNoteError, setJoinNoteError] = useState<string | null>(null);

  const joinSectionRef = useRef<HTMLElement | null>(null);
  const joinNameRef = useRef<HTMLInputElement | null>(null);
  const joinEmailRef = useRef<HTMLInputElement | null>(null);
  const joinPasscodeRef = useRef<HTMLInputElement | null>(null);

  // Clear name error when anonymous mode toggled
  useEffect(() => {
    if (deps.shouldHideJoinNameField && joinNameError) {
      setJoinNameError(false);
    }
  }, [deps.shouldHideJoinNameField, joinNameError]);

  // Clear passcode error when not required
  useEffect(() => {
    if (!deps.eventPasscodeRequired && joinPasscodeError) {
      setJoinPasscodeError(null);
    }
  }, [deps.eventPasscodeRequired, joinPasscodeError]);

  // Auto-focus name or passcode input
  useEffect(() => {
    if (!deps.isParticipantView || deps.credentials) {
      return;
    }
    if (deps.shouldHideJoinNameField) {
      if (deps.eventPasscodeRequired && joinPasscodeRef.current && document.activeElement === document.body) {
        joinPasscodeRef.current.focus();
      }
      return;
    }
    if (joinNameRef.current && document.activeElement === document.body) {
      joinNameRef.current.focus();
    }
  }, [deps.credentials, deps.eventPasscodeRequired, deps.isParticipantView, deps.shouldHideJoinNameField]);

  const ensureParticipant = useCallback(async (): Promise<Credentials | null> => {
    const {
      slug, view, credentials, participantTimezone, pick, contactDraft, noteDraft,
      eventPasscodeRequired, shouldHideJoinNameField, isOrganizerView,
      setError, setCredentials, setRestoredParticipantAccess,
      runJoinChallenge, refresh, refreshStoredEvents
    } = d.current;

    if (credentials) {
      return credentials;
    }
    if (!slug) {
      return null;
    }
    const trimmedName = joinName.trim();
    const organizerFallback = pick('Organizer', 'Організатор');
    const shouldJoinAnonymous = Boolean(view?.event.anonymous_mode) && !view?.is_organizer_view;
    const resolvedName = shouldJoinAnonymous ? '' : trimmedName || (isOrganizerView ? organizerFallback : '');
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
    if (!shouldJoinAnonymous && !trimmedName && isOrganizerView) {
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
        refreshStoredEvents();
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
  }, [joinName, joinPasscode, joinNotificationEmail, joinNotifyOnFinalize]);

  return {
    joinName, setJoinName,
    joinNameError, setJoinNameError,
    joinNotificationEmail, setJoinNotificationEmail,
    joinNotifyOnFinalize, setJoinNotifyOnFinalize,
    joinNotificationError, setJoinNotificationError,
    joinPasscode, setJoinPasscode,
    joinPasscodeError, setJoinPasscodeError,
    joinContactError, setJoinContactError,
    joinNoteError, setJoinNoteError,
    joinSectionRef,
    joinNameRef,
    joinEmailRef,
    joinPasscodeRef,
    ensureParticipant,
  };
}
