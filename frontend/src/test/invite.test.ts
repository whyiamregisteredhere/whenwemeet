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

  it('appends finalized summary lines when provided', () => {
    const text = buildInviteText('Weekly Sync', 'https://commontime.app/e/abc', {
      inviteTitle: 'whenwemeet.io invite',
      eventLabel: 'Event',
      linkLabel: 'Link',
      noAccount: 'No account needed.',
      summaryLabel: 'Final answer',
      summaryItems: ['Mon Jan 5 09:00-09:30 (America/Toronto)', 'Wed Jan 7 10:00-10:30 (America/Toronto)']
    });

    expect(text).toBe(
      'whenwemeet.io invite\nEvent: Weekly Sync\nLink: https://commontime.app/e/abc\nNo account needed.\nFinal answer:\n- Mon Jan 5 09:00-09:30 (America/Toronto)\n- Wed Jan 7 10:00-10:30 (America/Toronto)'
    );
  });
});
