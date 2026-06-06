import { describe, expect, it } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EventContextStore } from '../infra/eventContextStore.js';
import { postStatusPreview } from '../routes/postStatusPreview.js';
import type { BotConfig } from '../config.js';

const config: BotConfig = {
  port: 8090,
  telegramWebhookSecret: 'secret',
  telegramBotToken: 'telegram-token',
  telegramApiBaseUrl: 'https://api.telegram.org',
  opsToken: 'ops-secret',
  claimSecret: 'claim-secret',
  disableCreate: false,
  disableProviderCalls: false,
  disableGroupUsage: false,
  backendBaseUrl: 'http://127.0.0.1:8080',
  backendToken: 'backend-secret',
  stateFilePath: 'data/state.json',
  eventContextFilePath: 'data/context.json',
  webhookDedupeFilePath: 'data/dedupe.json',
  draftTtlHours: 24,
  claimTtlMinutes: 60,
  eventContextTtlDays: 30,
  dedupeTtlMinutes: 15,
  clarificationCap: 5,
  userRequestsPerMinute: 12,
  chatRequestsPerMinute: 30,
  aiExtractionsPerHour: 20,
  aiProviderInputChars: 1200,
  aiProviderTimeoutMs: 8000,
  aiProvider: 'disabled',
  aiModel: 'gpt-4.1-mini',
  openAIKey: '',
  openAIBaseUrl: 'https://api.openai.com/v1',
  openRouterKey: '',
  openRouterBaseUrl: 'https://openrouter.ai/api/v1'
};

describe('postStatusPreview', () => {
  it('requires ops auth', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'status-preview-'));
    try {
      const store = new EventContextStore(join(dir, 'context.json'), 24 * 60 * 60 * 1000);
      const result = await postStatusPreview({
        authorizationHeader: 'Bearer wrong',
        config,
        slug: 'demo',
        eventContextStore: store,
        backendClient: {
          health: async () => ({ ok: true, baseUrl: '' }),
          createEvent: async () => { throw new Error('unused'); },
          status: async () => ({ title: 'Demo', participantCount: 0, topSlots: [], finalLabel: '', participantUrl: 'https://whenwemeet.io/e/demo', isLocked: false }),
          registerChatContext: async () => {}
        }
      });
      expect(result.status).toBe(401);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('posts into the stored chat/thread context', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'status-preview-'));
    try {
      const store = new EventContextStore(join(dir, 'context.json'), 24 * 60 * 60 * 1000);
      await store.put({
        slug: 'demo',
        chatId: 100,
        threadId: '55',
        createdByUserId: 200,
        participantUrl: 'https://whenwemeet.io/e/demo',
        title: 'Demo',
        createdAt: '2026-06-06T12:00:00Z',
        updatedAt: '2026-06-06T12:00:00Z'
      }, new Date('2026-06-06T12:00:00Z'));
      let sent: { chatId: number; threadId?: string; text: string } | null = null;
      const result = await postStatusPreview({
        authorizationHeader: 'Bearer ops-secret',
        config,
        slug: 'demo',
        eventContextStore: store,
        backendClient: {
          health: async () => ({ ok: true, baseUrl: '' }),
          createEvent: async () => { throw new Error('unused'); },
          status: async () => ({
            title: 'Demo',
            participantCount: 2,
            topSlots: [{ label: 'Tue 18:00', availableCount: 2, ifNeededCount: 0, cannotMakeCount: 0 }],
            finalLabel: '',
            participantUrl: 'https://whenwemeet.io/e/demo',
            isLocked: false
          }),
          registerChatContext: async () => {}
        },
        sendPublic: async ({ chatId, threadId, text }) => {
          sent = { chatId, threadId, text };
          return true;
        }
      });
      expect(result.status).toBe(200);
      expect(sent).not.toBeNull();
      expect(sent!.chatId).toBe(100);
      expect(sent!.threadId).toBe('55');
      expect(sent!.text).toContain('Current status for Demo');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
