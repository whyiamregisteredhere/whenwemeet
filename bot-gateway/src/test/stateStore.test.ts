import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { BotStateStore } from '../infra/botStateStore.js';
import { ClaimStore } from '../infra/claimStore.js';
import { WebhookDedupeStore } from '../infra/webhookDedupeStore.js';

describe('stores', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'state-store-'));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('persists conversation entries across instances', async () => {
    const file = join(dir, 'state.json');
    const first = new BotStateStore(file, 24 * 60 * 60 * 1000);
    await first.put({
      key: '100:200',
      chatId: 100,
      userId: 200,
      chatType: 'group',
      draft: { timezone: 'UTC', allowIfNeeded: true },
      clarificationCount: 1,
      updatedAt: '2026-06-06T00:00:00Z'
    });

    const second = new BotStateStore(file, 24 * 60 * 60 * 1000);
    const loaded = await second.get('100:200', new Date('2026-06-06T00:05:00Z'));
    expect(loaded?.draft.timezone).toBe('UTC');
  });

  it('drops expired conversation entries', async () => {
    const file = join(dir, 'state.json');
    const store = new BotStateStore(file, 60 * 1000);
    await store.put({
      key: '100:200',
      chatId: 100,
      userId: 200,
      chatType: 'group',
      draft: { timezone: 'UTC', allowIfNeeded: true },
      clarificationCount: 1,
      updatedAt: '2026-06-06T00:00:00Z'
    });
    const loaded = await store.get('100:200', new Date('2026-06-06T00:05:00Z'));
    expect(loaded).toBeNull();
  });

  it('expires old claim records', async () => {
    const file = join(dir, 'claims.json');
    const store = new ClaimStore(file, 60 * 1000);
    await store.put({ code: 'abc123', userId: 200, privateText: 'secret', createdAt: '2026-06-06T00:00:00Z' });
    const found = await store.consume('abc123', 200, new Date('2026-06-06T00:05:00Z'));
    expect(found).toBeNull();
  });

  it('dedupes webhook update ids during ttl window', async () => {
    const file = join(dir, 'dedupe.json');
    const store = new WebhookDedupeStore(file, 5 * 60 * 1000);
    expect(await store.seen('1001', new Date('2026-06-06T00:00:00Z'))).toBe(false);
    expect(await store.seen('1001', new Date('2026-06-06T00:01:00Z'))).toBe(true);
    expect(await store.seen('1001', new Date('2026-06-06T00:10:00Z'))).toBe(false);
  });
});
