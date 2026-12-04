import { beforeEach, describe, expect, it } from 'vitest';

import { migrateLegacyStorage } from '../lib/legacyStorage';
import { loadOrganizerEvents, loadOrganizerToken, loadParticipantCredentials } from '../lib/sessionStore';

function clearCookies(): void {
  for (const raw of document.cookie ? document.cookie.split(';') : []) {
    const name = raw.split('=')[0]?.trim();
    if (name) document.cookie = `${name}=; Max-Age=0; Path=/`;
  }
}

describe('legacy storage migration', () => {
  beforeEach(() => {
    window.localStorage.clear();
    clearCookies();
  });

  it('moves commontime and when2plan keys to whenwemeet names so access survives', () => {
    window.localStorage.setItem('commontime:org:abc', 'organizer-token');
    window.localStorage.setItem('commontime:participant:abc', JSON.stringify({ participantId: 'p1', editToken: 't1' }));
    window.localStorage.setItem('when2plan_locale', 'fr');
    window.localStorage.setItem('when2plan_theme', 'dark');
    window.localStorage.setItem('unrelated', 'keep');

    migrateLegacyStorage();

    expect(loadOrganizerToken('abc')).toBe('organizer-token');
    expect(loadParticipantCredentials('abc')).toEqual({ participantId: 'p1', editToken: 't1' });
    expect(window.localStorage.getItem('whenwemeet_locale')).toBe('fr');
    expect(window.localStorage.getItem('whenwemeet_theme')).toBe('dark');
    expect(window.localStorage.getItem('unrelated')).toBe('keep');
    expect(window.localStorage.getItem('commontime:org:abc')).toBeNull();
    expect(window.localStorage.getItem('when2plan_locale')).toBeNull();
  });

  it('never overwrites a value already stored under the new name', () => {
    window.localStorage.setItem('when2plan_locale', 'fr');
    window.localStorage.setItem('whenwemeet_locale', 'de');
    migrateLegacyStorage();
    expect(window.localStorage.getItem('whenwemeet_locale')).toBe('de');
    expect(window.localStorage.getItem('when2plan_locale')).toBeNull();
  });

  it('moves ct_ backup cookies to the new cookie names', () => {
    const events = JSON.stringify([{
      slug: 'abc', title: 'Lunch', eventType: 'one_time', shareUrl: 'https://whenwemeet.io/e/abc',
      createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z',
    }]);
    document.cookie = `ct_${encodeURIComponent('commontime:org:events')}=${encodeURIComponent(events)}; Path=/`;

    migrateLegacyStorage();

    expect(document.cookie).not.toContain('ct_');
    expect(loadOrganizerEvents().map((e) => e.slug)).toEqual(['abc']);
  });
});
