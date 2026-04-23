import { useCallback, useEffect, useRef, useState } from 'react';
import { updateParticipant } from '../api/client';
import { trackApiError, trackEvent } from '../lib/analytics';
import type { EventView, Participant } from '../types/api';
import type { Credentials } from '../pages/eventPageUtils';

export interface ParticipantEditDeps {
  slug: string;
  credentials: Credentials | null;
  currentParticipant: Participant | null;
  pick: (en: string, uk: string) => string;
  setView: React.Dispatch<React.SetStateAction<EventView | null>>;
}

export function useParticipantEdit(deps: ParticipantEditDeps) {
  const d = useRef(deps);
  d.current = deps;

  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const [nameSaveError, setNameSaveError] = useState<string | null>(null);
  const [contactDraft, setContactDraft] = useState('');
  const [noteDraft, setNoteDraft] = useState('');
  const [savingName, setSavingName] = useState(false);

  // Sync nameDraft when participant name changes (and not currently editing)
  useEffect(() => {
    if (!editingName) {
      setNameDraft(deps.currentParticipant?.name || '');
    }
  }, [deps.currentParticipant?.name, editingName]);

  const onSaveName = useCallback(async () => {
    const { slug, credentials, currentParticipant, pick, setView } = d.current;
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
  }, [nameDraft]);

  return {
    editingName, setEditingName,
    nameDraft, setNameDraft,
    nameSaveError, setNameSaveError,
    contactDraft, setContactDraft,
    noteDraft, setNoteDraft,
    savingName,
    onSaveName,
  };
}
