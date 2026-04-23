import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { getEvent } from '../api/client';
import {
  loadOrganizerEvents,
  loadParticipantCredentials,
  loadParticipantEvents,
  purgeStoredEvent,
  saveOrganizerEvent,
  saveParticipantEvent,
} from '../lib/sessionStore';
import type { EventView } from '../types/api';
import { isMissingEventError } from '../pages/eventPageUtils';

export function useStoredEvents(slug: string) {
  const [organizerEvents, setOrganizerEvents] = useState(() => loadOrganizerEvents());
  const [participantEventsRaw, setParticipantEvents] = useState(() => loadParticipantEvents());

  const organizerSlugs = useMemo(() => new Set(organizerEvents.map(e => e.slug)), [organizerEvents]);
  const participantEvents = useMemo(
    () => participantEventsRaw.filter((e) => e.slug !== slug && !organizerSlugs.has(e.slug)),
    [participantEventsRaw, organizerSlugs, slug]
  );

  const indexedOrganizerEventRef = useRef(false);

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

  const refreshStoredEvents = useCallback(() => {
    setOrganizerEvents(loadOrganizerEvents());
    setParticipantEvents(loadParticipantEvents());
  }, []);

  // Reset index ref on slug change
  useEffect(() => {
    indexedOrganizerEventRef.current = false;
  }, [slug]);

  // Sync event lists on focus/storage/visibility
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

  // Startup: purge deleted/expired stored events via API probe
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

  return {
    organizerEvents,
    participantEvents,
    syncOrganizerEventSummary,
    syncParticipantEventSummary,
    refreshStoredEvents,
  };
}
