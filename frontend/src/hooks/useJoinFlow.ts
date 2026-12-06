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
import { telegramFirstName } from '../lib/telegram';

export interface JoinFlowDeps {
  slug: string;
  view: EventView | null;
  credentials: Credentials | null;
  organizerToken: string | null;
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
  refresh: (creds: Credentials | null, opts?: { setBusy?: boolean; syncMine?: boolean }) => Promise<unknown>;
  refreshStoredEvents: () => void;
  runJoinChallenge: () => Promise<string | undefined>;
}

export function useJoinFlow(deps: JoinFlowDeps) {
  const d = useRef(deps);
  d.current = deps;
  const pendingJoinRef = useRef<Promise<Credentials | null> | null>(null);

  // Inside Telegram the voter's name is already known; they can still change it.
  const [joinName, setJoinName] = useState(() => telegramFirstName());
  const [joinNameError, setJoinNameError] = useState(false);
  const [joinPasscode, setJoinPasscode] = useState('');
  const [joinPasscodeError, setJoinPasscodeError] = useState<string | null>(null);
  const [joinContactError, setJoinContactError] = useState<string | null>(null);
  const [joinNoteError, setJoinNoteError] = useState<string | null>(null);
  const [joiningParticipant, setJoiningParticipant] = useState(false);

  const joinSectionRef = useRef<HTMLElement | null>(null);
  const joinNameRef = useRef<HTMLInputElement | null>(null);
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
      eventPasscodeRequired, shouldHideJoinNameField, isOrganizerView, organizerToken,
      setError, setCredentials, setRestoredParticipantAccess,
      runJoinChallenge, refresh, refreshStoredEvents
    } = d.current;

    if (credentials) {
      return credentials;
    }
    if (pendingJoinRef.current) {
      return pendingJoinRef.current;
    }
    if (!slug) {
      return null;
    }
    // Another tab of this browser may have joined meanwhile: vote as that participant
    // instead of creating a second one with the same name.
    const joinedElsewhere = loadParticipantCredentials(slug);
    if (joinedElsewhere) {
      setCredentials(joinedElsewhere);
      return joinedElsewhere;
    }
    const trimmedName = joinName.trim();
    const organizerFallback = pick('Organizer', 'Організатор');
    const shouldJoinAnonymous = Boolean(view?.event.anonymous_mode) && !view?.is_organizer_view;
    const resolvedName = shouldJoinAnonymous ? '' : trimmedName || (isOrganizerView ? organizerFallback : '');
    if (!shouldJoinAnonymous && !resolvedName) {
      setError(null);
      setJoinNameError(true);
      setJoinPasscodeError(null);
      joinSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      window.setTimeout(() => joinNameRef.current?.focus(), 50);
      return null;
    }
    const normalizedPasscode = joinPasscode.trim();
    if (eventPasscodeRequired && normalizedPasscode === '') {
      setError(null);
      setJoinNameError(false);
      setJoinPasscodeError(pick('Enter the voting passcode before voting.', 'Введіть код доступу для голосування перед голосуванням.'));
      joinSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      window.setTimeout(() => joinPasscodeRef.current?.focus(), 50);
      return null;
    }
    if (!shouldJoinAnonymous && !trimmedName && isOrganizerView) {
      setJoinName(organizerFallback);
    }
    const normalizedContact = contactDraft.trim();
    const normalizedNote = noteDraft.trim();
    if (!isOrganizerView && view?.event.require_contact && normalizedContact === '') {
      setJoinContactError(pick('Please add a contact detail.', 'Будь ласка, додайте контакт.'));
      joinSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return null;
    }
    if (!isOrganizerView && view?.event.require_comment && normalizedNote === '') {
      setJoinNoteError(pick('Please add a short note.', 'Будь ласка, додайте нотатку.'));
      joinSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return null;
    }
    setJoinNameError(false);
    setJoinPasscodeError(null);
    setJoinContactError(null);
    setJoinNoteError(null);
    setError(null);
    const joinPromise = (async () => {
      try {
        setJoiningParticipant(true);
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
      }, isOrganizerView && organizerToken ? { organizerToken } : undefined);
      if (!joined?.participant?.id || typeof joined.edit_token !== 'string') {
        throw new Error(pick('Failed to join event', 'Не вдалося приєднатися до події'));
      }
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
      await refresh(newCreds, { setBusy: false, syncMine: false });
      trackEvent('participant_joined', {
        event_slug: slug,
        anonymous: shouldJoinAnonymous,
        event_type: view?.event.event_type || 'unknown'
      });
      return newCreds;
    } catch (err) {
      trackApiError('/api/events/:slug/participants', err);
      const rawMessage = err instanceof Error ? err.message : '';
      const lowerMessage = rawMessage.toLowerCase();
      const message =
        err instanceof Error && 'status' in err && Number((err as { status?: unknown }).status) === 429
          ? pick('Too many attempts. Wait a moment and try again.', 'Забагато спроб. Зачекайте трохи і спробуйте ще раз.')
          : rawMessage || pick('Failed to join event', 'Не вдалося приєднатися до події');
      // Go backend says "access_passcode ...", the Cloudflare API says "Invalid access passcode".
      if (eventPasscodeRequired && /access[_ ]passcode/.test(lowerMessage)) {
        setJoinPasscodeError(pick('Incorrect voting passcode.', 'Неправильний код доступу для голосування.'));
      } else {
        setJoinPasscodeError(null);
      }
      setError(message);
      return null;
      } finally {
        pendingJoinRef.current = null;
        setJoiningParticipant(false);
      }
    })();
    pendingJoinRef.current = joinPromise;
    return joinPromise;
  }, [joinName, joinPasscode]);

  return {
    joinName, setJoinName,
    joinNameError, setJoinNameError,
    joinPasscode, setJoinPasscode,
    joinPasscodeError, setJoinPasscodeError,
    joinContactError, setJoinContactError,
    joinNoteError, setJoinNoteError,
    joiningParticipant,
    joinSectionRef,
    joinNameRef,
    joinPasscodeRef,
    ensureParticipant,
  };
}
