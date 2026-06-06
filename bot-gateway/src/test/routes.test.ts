import { describe, expect, it } from 'vitest';
import { healthResponse } from '../routes/health.js';
import { handleTelegramWebhook } from '../routes/telegramWebhook.js';

describe('healthResponse', () => {
  it('returns healthy status', () => {
    expect(healthResponse()).toContain('ok');
  });
});

describe('handleTelegramWebhook', () => {
  it('rejects wrong secret', async () => {
    const result = await handleTelegramWebhook({ secretHeader: 'wrong', expectedSecret: 'secret', body: '{}' });
    expect(result.status).toBe(401);
  });

  it('accepts valid secret', async () => {
    const result = await handleTelegramWebhook({ secretHeader: 'secret', expectedSecret: 'secret', body: JSON.stringify({ message: { text: 'create a vote' } }) });
    expect(result.status).toBe(202);
  });
});
