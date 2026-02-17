import { describe, expect, it } from 'vitest';

import { buildInviteText } from '../lib/invite';

describe('buildInviteText', () => {
  it('builds stable text with event title and link', () => {
    const text = buildInviteText('Weekly Sync', 'https://commontime.app/e/abc');
    expect(text).toBe(
      'whenwemeet.io invite\nEvent: Weekly Sync\nLink: https://commontime.app/e/abc\nNo account needed.'
    );
  });

  it('normalizes title whitespace for predictable output', () => {
    const text = buildInviteText('  Weekly   \n  Sync  ', 'https://commontime.app/e/abc');
    expect(text).toBe(
      'whenwemeet.io invite\nEvent: Weekly Sync\nLink: https://commontime.app/e/abc\nNo account needed.'
    );
  });

  it('omits empty title line', () => {
    const text = buildInviteText('   ', 'https://commontime.app/e/abc');
    expect(text).toBe('whenwemeet.io invite\nLink: https://commontime.app/e/abc\nNo account needed.');
  });
});
