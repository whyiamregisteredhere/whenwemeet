import { beforeEach, describe, expect, it } from 'vitest';

import {
  clearOrganizerToken,
  clearParticipantCredentials,
  hasOrganizerAccessHint,
  loadOrganizerToken,
  loadParticipantCredentials,
  saveOrganizerAccessHint,
  saveOrganizerToken,
  saveParticipantCredentials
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

describe('session-store auth hardening', () => {
  beforeEach(() => {
    clearAllClientState();
  });

  it('stores organizer access as a non-secret browser hint', () => {
    saveOrganizerAccessHint('event-org');

    expect(hasOrganizerAccessHint('event-org')).toBe(true);
    expect(window.localStorage.getItem('commontime:org:hint:event-org')).toBe('1');
    expect(document.cookie).not.toContain('organizer-token');
  });

  it('stores organizer token locally for organizer-only actions', () => {
    saveOrganizerToken('event-org', 'organizer-token-a');

    expect(hasOrganizerAccessHint('event-org')).toBe(true);
    expect(window.localStorage.getItem('commontime:org:event-org')).toBe('organizer-token-a');
    expect(loadOrganizerToken('event-org')).toBe('organizer-token-a');
    expect(document.cookie).not.toContain('organizer-token-a');
  });

  it('stores participant credentials without persisting edit tokens', () => {
    saveParticipantCredentials('event-a', {
      participantId: 'p-event-a'
    });

    expect(loadParticipantCredentials('event-a')).toEqual({
      participantId: 'p-event-a'
    });
    expect(String(window.localStorage.getItem('commontime:participant:event-a') || '')).not.toContain('editToken');
    expect(document.cookie).not.toContain('editToken');
  });

  it('migrates legacy participant storage down to participant id only', () => {
    window.localStorage.setItem(
      'commontime:participant:event-a',
      JSON.stringify({ participantId: 'p-event-a', editToken: 'secret-token' })
    );

    expect(loadParticipantCredentials('event-a')).toEqual({
      participantId: 'p-event-a'
    });
    expect(window.localStorage.getItem('commontime:participant:event-a')).toBe(JSON.stringify({ participantId: 'p-event-a' }));
  });

  it('clears organizer and participant browser hints', () => {
    saveOrganizerAccessHint('event-org');
    saveParticipantCredentials('event-a', { participantId: 'p-event-a' });

    clearOrganizerToken('event-org');
    clearParticipantCredentials('event-a');

    expect(hasOrganizerAccessHint('event-org')).toBe(false);
    expect(loadParticipantCredentials('event-a')).toBeNull();
  });
});
