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
      const found = await store.getLatestForChat(100, undefined, new Date('2026-06-06T12:10:00Z'));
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
      const found = await store.getLatestForChat(100, undefined, new Date('2026-06-06T12:02:00Z'));
      expect(found).toBeNull();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('keeps thread contexts separate inside one chat', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'event-context-'));
    try {
      const store = new EventContextStore(join(dir, 'contexts.json'), 24 * 60 * 60 * 1000);
      await store.put({
        slug: 'thread-a',
        chatId: 100,
        threadId: '10',
        createdByUserId: 200,
        participantUrl: 'https://whenwemeet.io/e/thread-a',
        createdAt: '2026-06-06T12:00:00Z',
        updatedAt: '2026-06-06T12:00:00Z'
      }, new Date('2026-06-06T12:00:00Z'));
      await store.put({
        slug: 'thread-b',
        chatId: 100,
        threadId: '20',
        createdByUserId: 201,
        participantUrl: 'https://whenwemeet.io/e/thread-b',
        createdAt: '2026-06-06T12:01:00Z',
        updatedAt: '2026-06-06T12:01:00Z'
      }, new Date('2026-06-06T12:01:00Z'));
      const a = await store.getLatestForChat(100, '10', new Date('2026-06-06T12:10:00Z'));
      const b = await store.getLatestForChat(100, '20', new Date('2026-06-06T12:10:00Z'));
      expect(a?.slug).toBe('thread-a');
      expect(b?.slug).toBe('thread-b');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('does not fall back from a topic to the root chat context', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'event-context-'));
    try {
      const store = new EventContextStore(join(dir, 'contexts.json'), 24 * 60 * 60 * 1000);
      await store.put({
        slug: 'root-chat',
        chatId: 100,
        createdByUserId: 200,
        participantUrl: 'https://whenwemeet.io/e/root-chat',
        createdAt: '2026-06-06T12:00:00Z',
        updatedAt: '2026-06-06T12:00:00Z'
      }, new Date('2026-06-06T12:00:00Z'));
      const found = await store.getLatestForChat(100, '55', new Date('2026-06-06T12:10:00Z'));
      expect(found).toBeNull();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
