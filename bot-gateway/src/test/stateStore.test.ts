import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { BotStateStore } from '../infra/botStateStore.js';

describe('BotStateStore', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'state-store-'));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('persists conversation entries across instances', async () => {
    const file = join(dir, 'state.json');
    const first = new BotStateStore(file);
    await first.put({
      key: '100:200',
      chatId: 100,
      userId: 200,
      chatType: 'group',
      draft: { timezone: 'UTC', allowIfNeeded: true },
      updatedAt: '2026-06-06T00:00:00Z'
    });

    const second = new BotStateStore(file);
    const loaded = await second.get('100:200');
    expect(loaded?.draft.timezone).toBe('UTC');
  });
});
