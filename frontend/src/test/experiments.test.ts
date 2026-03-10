import { describe, expect, it } from 'vitest';

import { getExperimentVariant } from '../lib/experiments';

describe('getExperimentVariant', () => {
  it('returns the control variant in tests', () => {
    const first = getExperimentVariant('share_primary_action', ['share_sheet', 'copy_link', 'email_invite'] as const);
    const second = getExperimentVariant('share_primary_action', ['share_sheet', 'copy_link', 'email_invite'] as const);
    expect(first).toBe(second);
    expect(first).toBe('share_sheet');
  });

  it('supports single-variant experiments', () => {
    const variant = getExperimentVariant('single_variant', ['control'] as const);
    expect(variant).toBe('control');
  });
});
