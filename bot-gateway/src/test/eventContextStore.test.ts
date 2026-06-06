import { describe, expect, it } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EventContextStore } from '../infra/eventContextStore.js';

describe('EventContextStore', () => {
  it('returns latest event for a chat', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'event-context-'));
    try {
      const store = new EventContextStore(join(dir, 'contexts.json'), 24 * 60 * 60 * 1000);
      await store.put({
        slug: 'demo',
        chatId: 100,
        createdByUserId: 200,
        participantUrl: 'https://whenwemeet.io/e/demo',
        title: 'Demo',
        createdAt: '2026-06-06T12:00:00Z',
        updatedAt: '2026-06-06T12:00:00Z'
      }, new Date('2026-06-06T12:00:00Z'));
      const found = await store.getLatestForChat(100, new Date('2026-06-06T12:10:00Z'));
      expect(found?.slug).toBe('demo');
      expect(found?.participantUrl).toContain('/e/demo');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('prunes expired chat context', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'event-context-'));
    try {
      const store = new EventContextStore(join(dir, 'contexts.json'), 60 * 1000);
      await store.put({
        slug: 'old',
        chatId: 100,
        createdByUserId: 200,
        participantUrl: 'https://whenwemeet.io/e/old',
        createdAt: '2026-06-06T12:00:00Z',
        updatedAt: '2026-06-06T12:00:00Z'
      }, new Date('2026-06-06T12:00:00Z'));
      const found = await store.getLatestForChat(100, new Date('2026-06-06T12:02:00Z'));
      expect(found).toBeNull();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
