import { afterEach, describe, expect, it } from 'vitest';
import { buildVoterLink, consumeVoterLink } from '../lib/voterLink';
import { clearParticipantCredentials, loadParticipantCredentials } from '../lib/sessionStore';

describe('voter edit link', () => {
  afterEach(() => {
    clearParticipantCredentials('abc');
    window.history.replaceState(null, '', '/');
  });

  it('puts credentials only in the fragment', () => {
    const link = buildVoterLink('https://whenwemeet.io', 'abc', { participantId: 'p1', editToken: 't/1' });
    expect(link).toBe('https://whenwemeet.io/e/abc#voter=p1&key=t%2F1');
    expect(buildVoterLink('https://whenwemeet.io', 'abc', { participantId: 'p1' })).toBeNull();
  });

  it('stores credentials from the link and strips them from the address bar', () => {
    window.history.replaceState(null, '', '/e/abc?x=1#voter=p1&key=t%2F1');
    expect(consumeVoterLink('abc')).toBe(true);
    expect(loadParticipantCredentials('abc')).toEqual({ participantId: 'p1', editToken: 't/1' });
    expect(window.location.hash).toBe('');
    expect(window.location.search).toBe('?x=1');
  });

  it('ignores ordinary event links', () => {
    window.history.replaceState(null, '', '/e/abc');
    expect(consumeVoterLink('abc')).toBe(false);
    expect(loadParticipantCredentials('abc')).toBeNull();
  });
});
