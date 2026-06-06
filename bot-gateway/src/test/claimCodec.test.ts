import { describe, expect, it } from 'vitest';
import { decodeClaim, encodeClaim } from '../infra/claimCodec.js';

describe('claimCodec', () => {
  it('round-trips private text for the same user before expiry', () => {
    const token = encodeClaim({
      secret: 'test-secret',
      userId: 200,
      privateText: 'secret organizer payload',
      expiresAtMs: Date.parse('2026-06-06T13:00:00Z')
    });
    const decoded = decodeClaim({
      secret: 'test-secret',
      token,
      userId: 200,
      nowMs: Date.parse('2026-06-06T12:00:00Z')
    });
    expect(decoded).toBe('secret organizer payload');
  });

  it('rejects a different user', () => {
    const token = encodeClaim({
      secret: 'test-secret',
      userId: 200,
      privateText: 'secret organizer payload',
      expiresAtMs: Date.parse('2026-06-06T13:00:00Z')
    });
    const decoded = decodeClaim({
      secret: 'test-secret',
      token,
      userId: 201,
      nowMs: Date.parse('2026-06-06T12:00:00Z')
    });
    expect(decoded).toBeNull();
  });

  it('rejects expired claims', () => {
    const token = encodeClaim({
      secret: 'test-secret',
      userId: 200,
      privateText: 'secret organizer payload',
      expiresAtMs: Date.parse('2026-06-06T12:01:00Z')
    });
    const decoded = decodeClaim({
      secret: 'test-secret',
      token,
      userId: 200,
      nowMs: Date.parse('2026-06-06T12:02:00Z')
    });
    expect(decoded).toBeNull();
  });
});
