import { beforeEach, describe, expect, it } from 'vitest';

import {
  exportParticipantRecoveryCode,
  importParticipantRecoveryCode,
  loadOrganizerEvents,
  loadOrganizerToken,
  loadParticipantCredentials,
  loadParticipantEvents,
  saveOrganizerEvent,
  saveOrganizerToken,
  saveParticipantCredentials,
  saveParticipantEvent
} from '../lib/sessionStore';

function clearAllClientState(): void {
  window.localStorage.clear();
  const cookies = document.cookie ? document.cookie.split(';') : [];
  for (const rawCookie of cookies) {
    const key = rawCookie.split('=')[0]?.trim();
    if (!key) {
      continue;
    }
    document.cookie = `${key}=; Max-Age=0; Path=/; SameSite=Lax`;
  }
}

describe('participant recovery code', () => {
  beforeEach(() => {
    clearAllClientState();
  });

  it('exports and restores participant and organizer access', () => {
    saveOrganizerEvent({
      slug: 'event-org',
      title: 'Organizer Event',
      eventType: 'recurring',
      shareUrl: 'https://whenwemeet.io/s/event-org'
    });
    saveOrganizerToken('event-org', 'organizer-token-a');

    saveParticipantEvent({
      slug: 'event-a',
      title: 'Event A',
      eventType: 'recurring',
      shareUrl: 'https://whenwemeet.io/s/event-a'
    });
    saveParticipantCredentials('event-a', {
      participantId: 'p-event-a',
      editToken: 'token-a'
    });
    saveParticipantEvent({
      slug: 'event-b',
      title: 'Event B',
      eventType: 'one_time',
      shareUrl: 'https://whenwemeet.io/s/event-b'
    });
    saveParticipantCredentials('event-b', {
      participantId: 'p-event-b',
      editToken: 'token-b'
    });

    const recoveryCode = exportParticipantRecoveryCode();
    expect(recoveryCode).toBeTruthy();
    expect(recoveryCode?.startsWith('wwm1_')).toBe(true);

    clearAllClientState();
    const restored = importParticipantRecoveryCode(recoveryCode || '');
    expect(restored.restored).toBe(3);
    expect(restored.skipped).toBe(0);

    const organizerEvents = loadOrganizerEvents();
    expect(organizerEvents.length).toBe(1);
    expect(organizerEvents.some((eventItem) => eventItem.slug === 'event-org')).toBe(true);
    expect(loadOrganizerToken('event-org')).toBe('organizer-token-a');

    const events = loadParticipantEvents();
    expect(events.length).toBe(2);
    expect(events.some((eventItem) => eventItem.slug === 'event-a')).toBe(true);
    expect(events.some((eventItem) => eventItem.slug === 'event-b')).toBe(true);
    expect(loadParticipantCredentials('event-a')).toEqual({
      participantId: 'p-event-a',
      editToken: 'token-a'
    });
    expect(loadParticipantCredentials('event-b')).toEqual({
      participantId: 'p-event-b',
      editToken: 'token-b'
    });
  });

  it('rejects invalid recovery code input', () => {
    expect(() => importParticipantRecoveryCode('invalid')).toThrow(/invalid recovery code/i);
  });
});
