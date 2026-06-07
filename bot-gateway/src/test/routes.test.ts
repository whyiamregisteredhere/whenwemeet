import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { healthResponse } from '../routes/health.js';
import { handleTelegramWebhook } from '../routes/telegramWebhook.js';
import { BotStateStore } from '../infra/botStateStore.js';
import { EventContextStore } from '../infra/eventContextStore.js';
import { WebhookDedupeStore } from '../infra/webhookDedupeStore.js';
import { RequestRateLimiter } from '../guardrails/rateLimits.js';
import { ExtractionBudgetStore } from '../guardrails/tokenBudget.js';
import type { BotConfig } from '../config.js';
import type { BotDraft } from '../domain/types.js';
import type { IntentProvider } from '../providers/types.js';

class FakeProvider implements IntentProvider {
  public calls = 0;
  constructor(private readonly patch: Partial<BotDraft>) {}
  async extractIntent(input: { text: string; nowIso: string }) {
    this.calls += 1;
    return { rawText: input.text, ...this.patch };
  }
}

class FakeBackendClient {
  public createdDrafts: BotDraft[] = [];
  public registeredChats: Array<{ slug: string; chatId: number; threadId?: string }> = [];
  async health() {
    return { ok: true, baseUrl: 'http://127.0.0.1:8080' };
  }
  async createEvent(draft: BotDraft) {
    this.createdDrafts.push(draft);
    return {
      slug: 'demo',
      participantUrl: 'https://whenwemeet.io/e/demo',
      organizerUrl: 'https://whenwemeet.io/e/demo?organizer_token=secret',
      timezone: draft.timezone ?? 'UTC',
      dateSummary: '2026-06-09, 2026-06-10',
      timeSummary: 'Any time between 18:00 and 21:00',
      durationSummary: `${draft.durationMinutes ?? 60} minutes`
    };
  }
  async status(): Promise<{ title: string; participantCount: number; topSlots: Array<{ label: string; availableCount: number; ifNeededCount: number; cannotMakeCount: number }>; finalLabel: string; participantUrl?: string; isLocked: boolean }> {
    return {
      title: 'Demo',
      participantCount: 0,
      topSlots: [],
      finalLabel: '',
      participantUrl: 'https://whenwemeet.io/e/demo',
      isLocked: false
    };
  }
  async registerChatContext(input: { slug: string; chatId: number; threadId?: string }) {
    this.registeredChats.push(input);
  }
}

describe('healthResponse', () => {
  it('returns healthy status', () => {
    expect(healthResponse()).toContain('ok');
  });
});

describe('handleTelegramWebhook', () => {
  let dir: string;
  let stateStore: BotStateStore;
  let backend: FakeBackendClient;
  let eventContextStore: EventContextStore;
  let dedupeStore: WebhookDedupeStore;
  let rateLimiter: RequestRateLimiter;
  let extractionBudget: ExtractionBudgetStore;
  let config: BotConfig;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'bot-gateway-'));
    stateStore = new BotStateStore(join(dir, 'state.json'), 24 * 60 * 60 * 1000);
    backend = new FakeBackendClient();
    eventContextStore = new EventContextStore(join(dir, 'event-context.json'), 30 * 24 * 60 * 60 * 1000);
    dedupeStore = new WebhookDedupeStore(join(dir, 'dedupe.json'), 15 * 60 * 1000);
    rateLimiter = new RequestRateLimiter();
    extractionBudget = new ExtractionBudgetStore();
    config = {
      port: 8090,
      telegramWebhookSecret: 'secret',
      telegramBotToken: '',
      telegramApiBaseUrl: 'https://api.telegram.org',
      opsToken: 'ops-secret',
      claimSecret: 'claim-secret',
      disableCreate: false,
      disableProviderCalls: false,
      disableGroupUsage: false,
      backendBaseUrl: 'http://127.0.0.1:8080',
      backendToken: 'backend-secret',
      stateFilePath: join(dir, 'state.json'),
      eventContextFilePath: join(dir, 'event-context.json'),
      webhookDedupeFilePath: join(dir, 'dedupe.json'),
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
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('rejects wrong secret', async () => {
    const result = await handleTelegramWebhook({ secretHeader: 'wrong', config, body: '{}', stateStore, eventContextStore, dedupeStore, rateLimiter, extractionBudget, backendClient: backend });
    expect(result.status).toBe(401);
  });

  it('rejects invalid json after webhook secret verification', async () => {
    const result = await handleTelegramWebhook({
      secretHeader: 'secret',
      config,
      body: '{not-json',
      stateStore,
      eventContextStore,
      dedupeStore,
      rateLimiter,
      extractionBudget,
      backendClient: backend,
      sendPublic: async () => {
        throw new Error('should_not_send');
      }
    });
    expect(result.status).toBe(400);
    expect(result.body).toContain('invalid_json');
    expect(result.meta.outcome).toBe('invalid_json');
    expect(backend.createdDrafts).toHaveLength(0);
  });

  it('keeps wrong-secret invalid json on the unauthorized path', async () => {
    const result = await handleTelegramWebhook({
      secretHeader: 'wrong',
      config,
      body: '{not-json',
      stateStore,
      eventContextStore,
      dedupeStore,
      rateLimiter,
      extractionBudget,
      backendClient: backend
    });
    expect(result.status).toBe(401);
    expect(result.body).toContain('unauthorized');
  });

  it('rate limits repeated user requests', async () => {
    const strictConfig = { ...config, userRequestsPerMinute: 1 };
    const first = await handleTelegramWebhook({
      secretHeader: 'secret', config: strictConfig, body: JSON.stringify({ update_id: 123, message: { message_id: 1, text: '@whenwemeetbot help', chat: { id: 100, type: 'group' }, from: { id: 200 } } }), stateStore, eventContextStore, dedupeStore, rateLimiter, extractionBudget, backendClient: backend, sendPublic: async () => true
    });
    const second = await handleTelegramWebhook({
      secretHeader: 'secret', config: strictConfig, body: JSON.stringify({ update_id: 124, message: { message_id: 2, text: '@whenwemeetbot help', chat: { id: 100, type: 'group' }, from: { id: 200 } } }), stateStore, eventContextStore, dedupeStore, rateLimiter, extractionBudget, backendClient: backend, sendPublic: async () => true
    });
    expect(first.status).toBe(202);
    expect(second.body).toContain('rate_limited');
  });

  it('dedupes repeated update id', async () => {
    const first = await handleTelegramWebhook({
      secretHeader: 'secret',
      config,
      body: JSON.stringify({ update_id: 223, message: { message_id: 1, text: '@whenwemeetbot help', chat: { id: 100, type: 'group' }, from: { id: 200 } } }),
      stateStore,
      eventContextStore,
      dedupeStore,
      rateLimiter,
      extractionBudget,
      backendClient: backend,
      sendPublic: async () => true
    });
    const second = await handleTelegramWebhook({
      secretHeader: 'secret',
      config,
      body: JSON.stringify({ update_id: 223, message: { message_id: 1, text: '@whenwemeetbot help', chat: { id: 100, type: 'group' }, from: { id: 200 } } }),
      stateStore,
      eventContextStore,
      dedupeStore,
      rateLimiter,
      extractionBudget,
      backendClient: backend,
      sendPublic: async () => true
    });
    expect(first.status).toBe(202);
    expect(second.body).toContain('duplicate');
  });

  it('does not create a second poll or send a second message for duplicate create updates', async () => {
    let publicSends = 0;
    const payload = JSON.stringify({
      update_id: 224,
      message: {
        message_id: 1,
        text: '@whenwemeetbot create a vote next week evening America/Toronto 60 minutes',
        chat: { id: 100, type: 'group' },
        from: { id: 200 }
      }
    });
    const first = await handleTelegramWebhook({
      secretHeader: 'secret',
      config,
      body: payload,
      stateStore,
      eventContextStore,
      dedupeStore,
      rateLimiter,
      extractionBudget,
      backendClient: backend,
      sendPublic: async () => {
        publicSends += 1;
        return true;
      },
      sendPrivate: async () => true,
      now: new Date('2026-06-06T12:00:00Z')
    });
    const second = await handleTelegramWebhook({
      secretHeader: 'secret',
      config,
      body: payload,
      stateStore,
      eventContextStore,
      dedupeStore,
      rateLimiter,
      extractionBudget,
      backendClient: backend,
      sendPublic: async () => {
        publicSends += 1;
        return true;
      },
      sendPrivate: async () => true,
      now: new Date('2026-06-06T12:00:05Z')
    });
    expect(first.status).toBe(202);
    expect(second.body).toContain('duplicate');
    expect(backend.createdDrafts).toHaveLength(1);
    expect(publicSends).toBe(1);
  });

  it('asks for timezone first when missing', async () => {
    const result = await handleTelegramWebhook({
      secretHeader: 'secret',
      config,
      stateStore,
      eventContextStore,
      dedupeStore,
      rateLimiter,
      extractionBudget,
      backendClient: backend,
      body: JSON.stringify({ update_id: 1, message: { message_id: 1, text: '@whenwemeetbot create a vote next week evening', chat: { id: 100, type: 'group' }, from: { id: 200 } } }),
      now: new Date('2026-06-06T12:00:00Z')
    });
    expect(result.status).toBe(202);
    const saved = await stateStore.get('100:200');
    expect(saved?.draft.oneTimeDates?.length).toBe(7);
    expect(saved?.draft.dailyStartTime).toBe('18:00');
    expect(saved?.draft.timezone).toBeUndefined();
  });

  it('returns explicit usage text when /status is missing a slug and no chat context exists', async () => {
    let captured = '';
    const result = await handleTelegramWebhook({
      secretHeader: 'secret',
      config,
      stateStore,
      eventContextStore,
      dedupeStore,
      rateLimiter,
      extractionBudget,
      backendClient: backend,
      sendPublic: async ({ text }) => {
        captured = text;
        return true;
      },
      body: JSON.stringify({ update_id: 42, message: { message_id: 1, text: '/status', chat: { id: 100, type: 'private' }, from: { id: 200 } } })
    });
    expect(result.status).toBe(202);
    expect(captured).toContain('/status EVENT_SLUG');
  });

  it('resolves /status from the latest chat event context when slug is omitted', async () => {
    let captured = '';
    await handleTelegramWebhook({
      secretHeader: 'secret',
      config,
      stateStore,
      eventContextStore,
      dedupeStore,
      rateLimiter,
      extractionBudget,
      backendClient: backend,
      sendPublic: async () => true,
      sendPrivate: async () => true,
      body: JSON.stringify({
        update_id: 43,
        message: {
          message_id: 1,
          text: '/create team sync next week America/Toronto 60 minutes evening',
          chat: { id: 100, type: 'private' },
          from: { id: 200 }
        }
      }),
      now: new Date('2026-06-06T12:00:00Z')
    });
    backend.status = async () => ({
      title: 'Team sync',
      participantCount: 2,
      topSlots: [{ label: 'Tue 18:00', availableCount: 2, ifNeededCount: 0, cannotMakeCount: 0 }],
      finalLabel: '',
      participantUrl: 'https://whenwemeet.io/e/demo',
      isLocked: false
    });
    const result = await handleTelegramWebhook({
      secretHeader: 'secret',
      config,
      stateStore,
      eventContextStore,
      dedupeStore,
      rateLimiter,
      extractionBudget,
      backendClient: backend,
      sendPublic: async ({ text }) => {
        captured = text;
        return true;
      },
      body: JSON.stringify({
        update_id: 44,
        message: {
          message_id: 2,
          text: '/status',
          chat: { id: 100, type: 'private' },
          from: { id: 200 }
        }
      })
    });
    expect(result.status).toBe(202);
    expect(captured).toContain('Current status for Team sync');
  });

  it('resolves /status slug from replied poll message link', async () => {
    let captured = '';
    backend.status = async (slug?: never) => ({
      title: 'Demo',
      participantCount: 2,
      topSlots: [{ label: 'Tue 18:00', availableCount: 2, ifNeededCount: 0, cannotMakeCount: 0 }],
      finalLabel: '',
      participantUrl: 'https://whenwemeet.io/e/demo',
      isLocked: false
    });
    const result = await handleTelegramWebhook({
      secretHeader: 'secret',
      config,
      stateStore,
      eventContextStore,
      dedupeStore,
      rateLimiter,
      extractionBudget,
      backendClient: backend,
      sendPublic: async ({ text }) => {
        captured = text;
        return true;
      },
      body: JSON.stringify({ update_id: 48, message: { message_id: 1, text: '/status', reply_to_message: { text: 'Poll created.\nVote here: https://whenwemeet.io/e/demo' }, chat: { id: 100, type: 'private' }, from: { id: 200 } } })
    });
    expect(result.status).toBe(202);
    expect(captured).toContain('Current status for Demo');
  });

  it('does not resolve /status from root chat context inside an unrelated topic', async () => {
    await eventContextStore.put({
      slug: 'demo',
      chatId: 100,
      createdByUserId: 200,
      participantUrl: 'https://whenwemeet.io/e/demo',
      title: 'Demo',
      createdAt: '2026-06-06T12:00:00Z',
      updatedAt: '2026-06-06T12:00:00Z'
    }, new Date('2026-06-06T12:00:00Z'));
    let captured = '';
    const result = await handleTelegramWebhook({
      secretHeader: 'secret',
      config,
      stateStore,
      eventContextStore,
      dedupeStore,
      rateLimiter,
      extractionBudget,
      backendClient: backend,
      sendPublic: async ({ text }) => {
        captured = text;
        return true;
      },
      body: JSON.stringify({ update_id: 64, message: { message_id: 1, message_thread_id: 55, text: '/status', chat: { id: 100, type: 'supergroup' }, from: { id: 200 } } })
    });
    expect(result.status).toBe(202);
    expect(captured).toContain('/status EVENT_SLUG');
  });

  it('resolves /top slug from pasted poll URL', async () => {
    let captured = '';
    backend.status = async () => ({
      title: 'Demo',
      participantCount: 3,
      topSlots: [{ label: 'Tue 18:00', availableCount: 2, ifNeededCount: 1, cannotMakeCount: 0 }],
      finalLabel: '',
      participantUrl: 'https://whenwemeet.io/e/demo',
      isLocked: false
    });
    const result = await handleTelegramWebhook({
      secretHeader: 'secret',
      config,
      stateStore,
      eventContextStore,
      dedupeStore,
      rateLimiter,
      extractionBudget,
      backendClient: backend,
      sendPublic: async ({ text }) => {
        captured = text;
        return true;
      },
      body: JSON.stringify({ update_id: 49, message: { message_id: 1, text: '/top https://whenwemeet.io/e/demo', chat: { id: 100, type: 'private' }, from: { id: 200 } } })
    });
    expect(result.status).toBe(202);
    expect(captured).toContain('Top times for Demo');
  });

  it('returns ranked slot details for /top', async () => {
    backend.status = async () => ({
      title: 'Demo',
      participantCount: 3,
      topSlots: [
        { label: 'Tue 18:00', availableCount: 2, ifNeededCount: 1, cannotMakeCount: 0 },
        { label: 'Thu 19:30', availableCount: 1, ifNeededCount: 1, cannotMakeCount: 1 }
      ],
      finalLabel: '',
      participantUrl: 'https://whenwemeet.io/e/demo',
      isLocked: false
    });
    let captured = '';
    const result = await handleTelegramWebhook({
      secretHeader: 'secret',
      config,
      stateStore,
      eventContextStore,
      dedupeStore,
      rateLimiter,
      extractionBudget,
      backendClient: backend,
      sendPublic: async ({ text }) => {
        captured = text;
        return true;
      },
      body: JSON.stringify({ update_id: 43, message: { message_id: 1, text: '/top demo', chat: { id: 100, type: 'private' }, from: { id: 200 } } })
    });
    expect(result.status).toBe(202);
    expect(captured).toContain('Top times for Demo');
    expect(captured).toContain('2 can make, 1 if needed, 0 can\'t make');
  });

  it('returns a safe failure message when status lookup fails', async () => {
    backend.status = async () => {
      throw new Error('backend_status_failed:404');
    };
    let captured = '';
    const result = await handleTelegramWebhook({
      secretHeader: 'secret',
      config,
      stateStore,
      eventContextStore,
      dedupeStore,
      rateLimiter,
      extractionBudget,
      backendClient: backend,
      sendPublic: async ({ text }) => {
        captured = text;
        return true;
      },
      body: JSON.stringify({ update_id: 44, message: { message_id: 1, text: '/status bad-slug', chat: { id: 100, type: 'private' }, from: { id: 200 } } })
    });
    expect(result.status).toBe(202);
    expect(captured).toContain('could not load that poll');
  });

  it('returns a claim token when private delivery is unavailable', async () => {
    let publicText = '';
    let publicThreadId: string | undefined;
    await handleTelegramWebhook({
      secretHeader: 'secret',
      config: { ...config, telegramBotToken: 'token' },
      stateStore,
      eventContextStore,
      dedupeStore,
      rateLimiter,
      extractionBudget,
      backendClient: backend,
      sendPublic: async ({ text, threadId }) => {
        publicText = text;
        publicThreadId = threadId;
        return true;
      },
      sendPrivate: async () => false,
      body: JSON.stringify({ update_id: 2, message: { message_id: 1, message_thread_id: 77, text: '@whenwemeetbot create a vote next week evening America/Toronto 60 minutes', chat: { id: 100, type: 'group' }, from: { id: 200 } } }),
      now: new Date('2026-06-06T12:00:00Z')
    });
    expect(publicText).toContain('/claim ');
    expect(publicText).toContain('I could not send the organizer link privately yet.');
    expect(publicThreadId).toBe('77');
  });

  it('preserves message thread id for public topic replies', async () => {
    let publicThreadId: string | undefined;
    let publicText = '';
    const result = await handleTelegramWebhook({
      secretHeader: 'secret',
      config,
      stateStore,
      eventContextStore,
      dedupeStore,
      rateLimiter,
      extractionBudget,
      backendClient: backend,
      sendPublic: async ({ text, threadId }) => {
        publicText = text;
        publicThreadId = threadId;
        return true;
      },
      body: JSON.stringify({
        update_id: 39,
        message: {
          message_id: 1,
          message_thread_id: 55,
          text: '/top demo',
          chat: { id: 100, type: 'supergroup' },
          from: { id: 200 }
        }
      })
    });
    expect(result.status).toBe(202);
    expect(publicText).toContain('Top times');
    expect(publicThreadId).toBe('55');
  });

  it('returns organizer details when a valid encrypted claim token is redeemed by the same user', async () => {
    let publicText = '';
    await handleTelegramWebhook({
      secretHeader: 'secret',
      config: { ...config, telegramBotToken: 'token' },
      stateStore,
      eventContextStore,
      dedupeStore,
      rateLimiter,
      extractionBudget,
      backendClient: backend,
      sendPublic: async ({ text }) => {
        publicText = text;
        return true;
      },
      sendPrivate: async () => false,
      body: JSON.stringify({ update_id: 3, message: { message_id: 1, text: '@whenwemeetbot create a vote next week evening America/Toronto 60 minutes', chat: { id: 100, type: 'group' }, from: { id: 200 } } }),
      now: new Date('2026-06-06T12:00:00Z')
    });
    const claimToken = publicText.match(/\/claim\s+(\S+)/)?.[1] ?? '';
    let claimReply = '';
    const result = await handleTelegramWebhook({
      secretHeader: 'secret',
      config,
      stateStore,
      eventContextStore,
      dedupeStore,
      rateLimiter,
      extractionBudget,
      backendClient: backend,
      sendPublic: async ({ text }) => {
        claimReply = text;
        return true;
      },
      body: JSON.stringify({ update_id: 4, message: { message_id: 2, text: `/claim ${claimToken}`, chat: { id: 100, type: 'private' }, from: { id: 200 } } }),
      now: new Date('2026-06-06T12:05:00Z')
    });
    expect(result.status).toBe(202);
    expect(claimReply).toContain('Organizer link:');
    expect(claimReply).toContain('Participant link:');
  });

  it('rejects claim redemption by a different user', async () => {
    let publicText = '';
    await handleTelegramWebhook({
      secretHeader: 'secret',
      config: { ...config, telegramBotToken: 'token' },
      stateStore,
      eventContextStore,
      dedupeStore,
      rateLimiter,
      extractionBudget,
      backendClient: backend,
      sendPublic: async ({ text }) => {
        publicText = text;
        return true;
      },
      sendPrivate: async () => false,
      body: JSON.stringify({ update_id: 62, message: { message_id: 1, text: '@whenwemeetbot create a vote next week evening America/Toronto 60 minutes', chat: { id: 100, type: 'group' }, from: { id: 200 } } }),
      now: new Date('2026-06-06T12:00:00Z')
    });
    const claimToken = publicText.match(/\/claim\s+(\S+)/)?.[1] ?? '';
    let claimReply = '';
    const result = await handleTelegramWebhook({
      secretHeader: 'secret',
      config,
      stateStore,
      eventContextStore,
      dedupeStore,
      rateLimiter,
      extractionBudget,
      backendClient: backend,
      sendPublic: async ({ text }) => {
        claimReply = text;
        return true;
      },
      body: JSON.stringify({ update_id: 63, message: { message_id: 2, text: `/claim ${claimToken}`, chat: { id: 300, type: 'private' }, from: { id: 300 } } }),
      now: new Date('2026-06-06T12:05:00Z')
    });
    expect(result.status).toBe(202);
    expect(claimReply).toContain('invalid or expired');
  });

  it('returns explicit feedback for invalid claim codes', async () => {
    let captured = '';
    const result = await handleTelegramWebhook({
      secretHeader: 'secret',
      config,
      stateStore,
      eventContextStore,
      dedupeStore,
      rateLimiter,
      extractionBudget,
      backendClient: backend,
      sendPublic: async ({ text }) => {
        captured = text;
        return true;
      },
      body: JSON.stringify({ update_id: 38, message: { message_id: 1, text: '/claim BADCODE', chat: { id: 100, type: 'private' }, from: { id: 200 } } }),
      now: new Date('2026-06-06T12:00:00Z')
    });
    expect(result.status).toBe(202);
    expect(captured).toContain('invalid or expired');
  });

  it('uses provider fallback when deterministic parsing is incomplete', async () => {
    const provider = new FakeProvider({ timezone: 'America/Toronto', durationMinutes: 60, oneTimeDates: ['2026-06-09'], timeMode: 'any_time', dailyStartTime: '18:00', dailyEndTime: '21:00' });
    const result = await handleTelegramWebhook({
      secretHeader: 'secret',
      config,
      stateStore,
      eventContextStore,
      dedupeStore,
      rateLimiter,
      extractionBudget,
      backendClient: backend,
      provider,
      body: JSON.stringify({ update_id: 3, message: { message_id: 1, text: '@whenwemeetbot create a vote for planning', chat: { id: 100, type: 'group' }, from: { id: 200 } } }),
      now: new Date('2026-06-06T12:00:00Z')
    });
    expect(result.status).toBe(202);
    expect(backend.createdDrafts).toHaveLength(1);
    expect(backend.createdDrafts[0].timezone).toBe('America/Toronto');
  });

  it('disables provider calls when feature flag is on', async () => {
    const provider = new FakeProvider({ timezone: 'America/Toronto', durationMinutes: 60, oneTimeDates: ['2026-06-09'], timeMode: 'any_time', dailyStartTime: '18:00', dailyEndTime: '21:00' });
    const result = await handleTelegramWebhook({
      secretHeader: 'secret',
      config: { ...config, disableProviderCalls: true },
      stateStore,
      eventContextStore,
      dedupeStore,
      rateLimiter,
      extractionBudget,
      backendClient: backend,
      provider,
      body: JSON.stringify({ update_id: 33, message: { message_id: 1, text: '@whenwemeetbot create a vote for planning', chat: { id: 100, type: 'group' }, from: { id: 200 } } }),
      now: new Date('2026-06-06T12:00:00Z')
    });
    expect(result.status).toBe(202);
    expect(backend.createdDrafts).toHaveLength(0);
    const saved = await stateStore.get('100:200');
    expect(saved).not.toBeNull();
  });

  it('blocks create when create feature flag is on', async () => {
    const result = await handleTelegramWebhook({
      secretHeader: 'secret',
      config: { ...config, disableCreate: true },
      stateStore,
      eventContextStore,
      dedupeStore,
      rateLimiter,
      extractionBudget,
      backendClient: backend,
      body: JSON.stringify({ update_id: 34, message: { message_id: 1, text: '@whenwemeetbot create a vote next week evening America/Toronto 60 minutes', chat: { id: 100, type: 'group' }, from: { id: 200 } } }),
      now: new Date('2026-06-06T12:00:00Z')
    });
    expect(result.status).toBe(202);
    expect(result.body).toContain('accepted');
    expect(backend.createdDrafts).toHaveLength(0);
  });

  it('blocks group usage when group feature flag is on', async () => {
    let captured = '';
    const result = await handleTelegramWebhook({
      secretHeader: 'secret',
      config: { ...config, disableGroupUsage: true },
      stateStore,
      eventContextStore,
      dedupeStore,
      rateLimiter,
      extractionBudget,
      backendClient: backend,
      sendPublic: async ({ text }) => {
        captured = text;
        return true;
      },
      body: JSON.stringify({ update_id: 35, message: { message_id: 1, text: '@whenwemeetbot create a vote next week evening America/Toronto 60 minutes', chat: { id: 100, type: 'group' }, from: { id: 200 } } }),
      now: new Date('2026-06-06T12:00:00Z')
    });
    expect(result.body).toContain('group_disabled');
    expect(captured).toContain('direct message');
    expect(backend.createdDrafts).toHaveLength(0);
  });

  it('caps provider fallback usage per user', async () => {
    const provider = new FakeProvider({ timezone: 'America/Toronto', durationMinutes: 60, oneTimeDates: ['2026-06-09'], timeMode: 'any_time', dailyStartTime: '18:00', dailyEndTime: '21:00' });
    const strictConfig = { ...config, aiExtractionsPerHour: 1 };
    await handleTelegramWebhook({
      secretHeader: 'secret', config: strictConfig, stateStore, eventContextStore, dedupeStore, rateLimiter, extractionBudget, backendClient: backend, provider,
      body: JSON.stringify({ update_id: 31, message: { message_id: 1, text: '@whenwemeetbot create a vote for planning', chat: { id: 100, type: 'group' }, from: { id: 200 } } }), now: new Date('2026-06-06T12:00:00Z')
    });
    const second = await handleTelegramWebhook({
      secretHeader: 'secret', config: strictConfig, stateStore, eventContextStore, dedupeStore, rateLimiter, extractionBudget, backendClient: backend, provider,
      body: JSON.stringify({ update_id: 32, message: { message_id: 2, text: '@whenwemeetbot another planning poll', chat: { id: 100, type: 'group' }, from: { id: 200 } } }), now: new Date('2026-06-06T12:05:00Z')
    });
    expect(second.status).toBe(202);
    const saved = await stateStore.get('100:200');
    expect(saved).not.toBeNull();
  });

  it('does not spend provider budget on commands that do not need extraction', async () => {
    const provider = new FakeProvider({ timezone: 'America/Toronto', durationMinutes: 60, oneTimeDates: ['2026-06-09'], timeMode: 'any_time', dailyStartTime: '18:00', dailyEndTime: '21:00' });
    const strictConfig = { ...config, aiExtractionsPerHour: 1 };
    await handleTelegramWebhook({
      secretHeader: 'secret',
      config: strictConfig,
      stateStore,
      eventContextStore,
      dedupeStore,
      rateLimiter,
      extractionBudget,
      backendClient: backend,
      provider,
      body: JSON.stringify({ update_id: 67, message: { message_id: 1, text: '/help', chat: { id: 100, type: 'group' }, from: { id: 200 } } }),
      now: new Date('2026-06-06T12:00:00Z')
    });
    await handleTelegramWebhook({
      secretHeader: 'secret',
      config: strictConfig,
      stateStore,
      eventContextStore,
      dedupeStore,
      rateLimiter,
      extractionBudget,
      backendClient: backend,
      provider,
      body: JSON.stringify({ update_id: 68, message: { message_id: 2, text: '@whenwemeetbot create a vote for planning', chat: { id: 100, type: 'group' }, from: { id: 200 } } }),
      now: new Date('2026-06-06T12:01:00Z')
    });
    expect(provider.calls).toBe(1);
    expect(backend.createdDrafts).toHaveLength(1);
  });

  it('creates from indirect scheduling asks when enough fields are present', async () => {
    await handleTelegramWebhook({
      secretHeader: 'secret',
      config,
      stateStore,
      eventContextStore,
      dedupeStore,
      rateLimiter,
      extractionBudget,
      backendClient: backend,
      body: JSON.stringify({ update_id: 77, message: { message_id: 1, text: '@whenwemeetbot help me find a time for team meeting on 2026-06-10 from 18:00 to 20:00 America/Toronto for 60 minutes', chat: { id: 100, type: 'group' }, from: { id: 200 } } }),
      now: new Date('2026-06-06T12:00:00Z')
    });
    expect(backend.createdDrafts).toHaveLength(1);
    expect(backend.createdDrafts[0].oneTimeDates).toEqual(['2026-06-10']);
    expect(backend.createdDrafts[0].dailyStartTime).toBe('18:00');
    expect(backend.createdDrafts[0].dailyEndTime).toBe('20:00');
  });

  it('uses provider extraction for indirect asks when deterministic fields are missing', async () => {
    const provider = new FakeProvider({ timezone: 'America/Toronto', durationMinutes: 60, oneTimeDates: ['2026-06-10'], timeMode: 'any_time', dailyStartTime: '18:00', dailyEndTime: '20:00' });
    await handleTelegramWebhook({
      secretHeader: 'secret',
      config,
      stateStore,
      eventContextStore,
      dedupeStore,
      rateLimiter,
      extractionBudget,
      backendClient: backend,
      provider,
      body: JSON.stringify({ update_id: 78, message: { message_id: 1, text: '@whenwemeetbot when works for team meeting next Wednesday evening?', chat: { id: 100, type: 'group' }, from: { id: 200 } } }),
      now: new Date('2026-06-06T12:00:00Z')
    });
    expect(provider.calls).toBe(1);
    expect(backend.createdDrafts).toHaveLength(1);
    expect(backend.createdDrafts[0].timezone).toBe('America/Toronto');
  });

  it('uses provider extraction for multilingual scheduling intent without a slash command', async () => {
    const provider = new FakeProvider({ timezone: 'Europe/Kyiv', durationMinutes: 60, oneTimeDates: ['2026-06-10'], timeMode: 'any_time', dailyStartTime: '18:00', dailyEndTime: '20:00' });
    await handleTelegramWebhook({
      secretHeader: 'secret',
      config,
      stateStore,
      eventContextStore,
      dedupeStore,
      rateLimiter,
      extractionBudget,
      backendClient: backend,
      provider,
      body: JSON.stringify({ update_id: 73, message: { message_id: 1, text: '@whenwemeetbot створи голосування для зустрічі команди 2026-06-10 з 18:00 до 20:00 Europe/Kyiv, тривалість 60 хвилин', chat: { id: 100, type: 'group' }, from: { id: 200 } } }),
      now: new Date('2026-06-06T12:00:00Z')
    });
    expect(provider.calls).toBe(1);
    expect(backend.createdDrafts).toHaveLength(1);
    expect(backend.createdDrafts[0].timezone).toBe('Europe/Kyiv');
  });

  it('uses provider extraction for Russian scheduling intent without a slash command', async () => {
    const provider = new FakeProvider({ timezone: 'Europe/Moscow', durationMinutes: 60, oneTimeDates: ['2026-06-13'], timeMode: 'any_time', dailyStartTime: '18:00', dailyEndTime: '20:00' });
    await handleTelegramWebhook({
      secretHeader: 'secret',
      config,
      stateStore,
      eventContextStore,
      dedupeStore,
      rateLimiter,
      extractionBudget,
      backendClient: backend,
      provider,
      body: JSON.stringify({ update_id: 76, message: { message_id: 1, text: '@whenwemeetbot создай опрос для встречи команды 2026-06-13 с 18:00 до 20:00 Europe/Moscow, длительность 60 минут', chat: { id: 100, type: 'group' }, from: { id: 200 } } }),
      now: new Date('2026-06-06T12:00:00Z')
    });
    expect(provider.calls).toBe(1);
    expect(backend.createdDrafts).toHaveLength(1);
    expect(backend.createdDrafts[0].timezone).toBe('Europe/Moscow');
  });

  it('caps provider extraction for multilingual scheduling spam', async () => {
    const provider = new FakeProvider({ timezone: 'Europe/Kyiv' });
    const strictConfig = { ...config, aiExtractionsPerHour: 1 };
    await handleTelegramWebhook({
      secretHeader: 'secret',
      config: strictConfig,
      stateStore,
      eventContextStore,
      dedupeStore,
      rateLimiter,
      extractionBudget,
      backendClient: backend,
      provider,
      body: JSON.stringify({ update_id: 74, message: { message_id: 1, text: '@whenwemeetbot створи голосування для зустрічі', chat: { id: 100, type: 'group' }, from: { id: 200 } } }),
      now: new Date('2026-06-06T12:00:00Z')
    });
    await handleTelegramWebhook({
      secretHeader: 'secret',
      config: strictConfig,
      stateStore,
      eventContextStore,
      dedupeStore,
      rateLimiter,
      extractionBudget,
      backendClient: backend,
      provider,
      body: JSON.stringify({ update_id: 75, message: { message_id: 2, text: '@whenwemeetbot ще одне голосування для зустрічі', chat: { id: 100, type: 'group' }, from: { id: 200 } } }),
      now: new Date('2026-06-06T12:01:00Z')
    });
    expect(provider.calls).toBe(1);
    expect(backend.createdDrafts).toHaveLength(0);
  });

  it('honors configured provider input char cap', async () => {
    const provider = new FakeProvider({ timezone: 'America/Toronto' });
    const strictConfig = { ...config, aiProviderInputChars: 10 };
    await handleTelegramWebhook({
      secretHeader: 'secret', config: strictConfig, stateStore, eventContextStore, dedupeStore, rateLimiter, extractionBudget, backendClient: backend, provider,
      body: JSON.stringify({ update_id: 50, message: { message_id: 1, text: '@whenwemeetbot create a vote for planning next week', chat: { id: 100, type: 'group' }, from: { id: 200 } } }), now: new Date('2026-06-06T12:00:00Z')
    });
    expect(provider.calls).toBe(0);
  });

  it('stops after clarification cap', async () => {
    const strictConfig = { ...config, clarificationCap: 1 };
    let captured = '';
    await handleTelegramWebhook({
      secretHeader: 'secret',
      config: strictConfig,
      stateStore,
      eventContextStore,
      dedupeStore,
      rateLimiter,
      extractionBudget,
      backendClient: backend,
      sendPublic: async ({ text }) => {
        captured = text;
        return true;
      },
      body: JSON.stringify({ update_id: 4, message: { message_id: 1, text: '@whenwemeetbot create a vote next week', chat: { id: 100, type: 'group' }, from: { id: 200 } } }),
      now: new Date('2026-06-06T12:00:00Z')
    });
    expect(captured).toContain('timezone');
    const second = await handleTelegramWebhook({
      secretHeader: 'secret',
      config: strictConfig,
      stateStore,
      eventContextStore,
      dedupeStore,
      rateLimiter,
      extractionBudget,
      backendClient: backend,
      sendPublic: async ({ text }) => {
        captured = text;
        return true;
      },
      body: JSON.stringify({ update_id: 5, message: { message_id: 2, text: 'still not enough', chat: { id: 100, type: 'group' }, from: { id: 200 } } }),
      now: new Date('2026-06-06T12:01:00Z')
    });
    expect(second.body).toContain('accepted');
    expect(captured).toContain('enough clear information');
    const saved = await stateStore.get('100:200');
    expect(saved).toBeNull();
  });

  it('repeats the next required question for incorrect clarification answers until the cap', async () => {
    const strictConfig = { ...config, clarificationCap: 3 };
    const replies: string[] = [];
    const sendPublic = async ({ text }: { text: string }) => {
      replies.push(text);
      return true;
    };
    await handleTelegramWebhook({
      secretHeader: 'secret',
      config: strictConfig,
      stateStore,
      eventContextStore,
      dedupeStore,
      rateLimiter,
      extractionBudget,
      backendClient: backend,
      sendPublic,
      body: JSON.stringify({ update_id: 69, message: { message_id: 1, text: '@whenwemeetbot create a vote next week evening', chat: { id: 100, type: 'group' }, from: { id: 200 } } }),
      now: new Date('2026-06-06T12:00:00Z')
    });
    await handleTelegramWebhook({
      secretHeader: 'secret',
      config: strictConfig,
      stateStore,
      eventContextStore,
      dedupeStore,
      rateLimiter,
      extractionBudget,
      backendClient: backend,
      sendPublic,
      body: JSON.stringify({ update_id: 70, message: { message_id: 2, text: 'banana', chat: { id: 100, type: 'group' }, from: { id: 200 } } }),
      now: new Date('2026-06-06T12:01:00Z')
    });
    await handleTelegramWebhook({
      secretHeader: 'secret',
      config: strictConfig,
      stateStore,
      eventContextStore,
      dedupeStore,
      rateLimiter,
      extractionBudget,
      backendClient: backend,
      sendPublic,
      body: JSON.stringify({ update_id: 71, message: { message_id: 3, text: 'still wrong', chat: { id: 100, type: 'group' }, from: { id: 200 } } }),
      now: new Date('2026-06-06T12:02:00Z')
    });
    await handleTelegramWebhook({
      secretHeader: 'secret',
      config: strictConfig,
      stateStore,
      eventContextStore,
      dedupeStore,
      rateLimiter,
      extractionBudget,
      backendClient: backend,
      sendPublic,
      body: JSON.stringify({ update_id: 72, message: { message_id: 4, text: 'wrong again', chat: { id: 100, type: 'group' }, from: { id: 200 } } }),
      now: new Date('2026-06-06T12:03:00Z')
    });

    expect(replies.slice(0, 3).every((reply) => reply.includes('timezone'))).toBe(true);
    expect(replies[3]).toContain('enough clear information');
    expect(await stateStore.get('100:200')).toBeNull();
    expect(backend.createdDrafts).toHaveLength(0);
  });

  it('progresses draft and creates when required fields are complete', async () => {
    await handleTelegramWebhook({
      secretHeader: 'secret',
      config,
      stateStore,
      eventContextStore,
      dedupeStore,
      rateLimiter,
      extractionBudget,
      backendClient: backend,
      body: JSON.stringify({ update_id: 6, message: { message_id: 1, text: '@whenwemeetbot create a vote next week evening', chat: { id: 100, type: 'group' }, from: { id: 200 } } }),
      now: new Date('2026-06-06T12:00:00Z')
    });
    await handleTelegramWebhook({
      secretHeader: 'secret',
      config,
      stateStore,
      eventContextStore,
      dedupeStore,
      rateLimiter,
      extractionBudget,
      backendClient: backend,
      body: JSON.stringify({ update_id: 7, message: { message_id: 2, text: 'America/Toronto', chat: { id: 100, type: 'group' }, from: { id: 200 } } }),
      now: new Date('2026-06-06T12:00:00Z')
    });
    const finalResult = await handleTelegramWebhook({
      secretHeader: 'secret',
      config,
      stateStore,
      eventContextStore,
      dedupeStore,
      rateLimiter,
      extractionBudget,
      backendClient: backend,
      body: JSON.stringify({ update_id: 8, message: { message_id: 3, text: '60 minutes', chat: { id: 100, type: 'group' }, from: { id: 200 } } }),
      now: new Date('2026-06-06T12:00:00Z')
    });
    expect(finalResult.status).toBe(202);
    expect(backend.createdDrafts).toHaveLength(1);
    expect(backend.createdDrafts[0].timezone).toBe('America/Toronto');
    expect(backend.createdDrafts[0].durationMinutes).toBe(60);
    expect(backend.registeredChats).toEqual([{ slug: 'demo', chatId: 100 }]);
    const saved = await stateStore.get('100:200');
    expect(saved).toBeNull();
  });

  it('creates recurring event when weekdays are explicit', async () => {
    const result = await handleTelegramWebhook({
      secretHeader: 'secret',
      config,
      stateStore,
      eventContextStore,
      dedupeStore,
      rateLimiter,
      extractionBudget,
      backendClient: backend,
      body: JSON.stringify({ update_id: 36, message: { message_id: 1, text: '@whenwemeetbot create a recurring vote every Tuesday and Thursday evening America/Toronto 60 minutes', chat: { id: 100, type: 'group' }, from: { id: 200 } } }),
      now: new Date('2026-06-06T12:00:00Z')
    });
    expect(result.status).toBe(202);
    expect(backend.createdDrafts).toHaveLength(1);
    expect(backend.createdDrafts[0].eventType).toBe('recurring');
    expect(backend.createdDrafts[0].recurringWeekdays).toEqual([2, 4]);
  });

  it('creates one-time exact-slot event from explicit date-time pairs', async () => {
    const result = await handleTelegramWebhook({
      secretHeader: 'secret',
      config,
      stateStore,
      eventContextStore,
      dedupeStore,
      rateLimiter,
      extractionBudget,
      backendClient: backend,
      body: JSON.stringify({ update_id: 39, message: { message_id: 1, text: '@whenwemeetbot create a vote 2026-06-10 18:00 and 2026-06-11 19:30 America/Toronto 60 minutes', chat: { id: 100, type: 'group' }, from: { id: 200 } } }),
      now: new Date('2026-06-06T12:00:00Z')
    });
    expect(result.status).toBe(202);
    expect(backend.createdDrafts).toHaveLength(1);
    expect(backend.createdDrafts[0].timeMode).toBe('specific_slots');
    expect(backend.createdDrafts[0].proposedSlots).toEqual([
      { date: '2026-06-10', time: '18:00' },
      { date: '2026-06-11', time: '19:30' }
    ]);
  });

  it('creates recurring exact-slot event from weekday-time pairs', async () => {
    const result = await handleTelegramWebhook({
      secretHeader: 'secret',
      config,
      stateStore,
      eventContextStore,
      dedupeStore,
      rateLimiter,
      extractionBudget,
      backendClient: backend,
      body: JSON.stringify({ update_id: 40, message: { message_id: 1, text: '@whenwemeetbot create a recurring vote every Tuesday 18:00 and Thursday 19:30 America/Toronto 60 minutes', chat: { id: 100, type: 'group' }, from: { id: 200 } } }),
      now: new Date('2026-06-06T12:00:00Z')
    });
    expect(result.status).toBe(202);
    expect(backend.createdDrafts).toHaveLength(1);
    expect(backend.createdDrafts[0].timeMode).toBe('specific_slots');
    expect(backend.createdDrafts[0].proposedSlots).toEqual([
      { weekday: 2, time: '18:00' },
      { weekday: 4, time: '19:30' }
    ]);
  });

  it('creates event with explicit advanced fields', async () => {
    const result = await handleTelegramWebhook({
      secretHeader: 'secret',
      config,
      stateStore,
      eventContextStore,
      dedupeStore,
      rateLimiter,
      extractionBudget,
      backendClient: backend,
      body: JSON.stringify({ update_id: 41, message: { message_id: 1, text: '@whenwemeetbot create anonymous poll require email require note passcode Alpha1234 slug team-sync expire in 10 days next week evening America/Toronto 60 minutes', chat: { id: 100, type: 'group' }, from: { id: 200 } } }),
      now: new Date('2026-06-06T12:00:00Z')
    });
    expect(result.status).toBe(202);
    expect(backend.createdDrafts).toHaveLength(1);
    expect(backend.createdDrafts[0].anonymousMode).toBe(true);
    expect(backend.createdDrafts[0].requireContact).toBe(true);
    expect(backend.createdDrafts[0].contactLabel).toBe('Email');
    expect(backend.createdDrafts[0].requireComment).toBe(true);
    expect(backend.createdDrafts[0].commentLabel).toBe('Note');
    expect(backend.createdDrafts[0].accessPasscode).toBe('Alpha1234');
    expect(backend.createdDrafts[0].customSlug).toBe('team-sync');
    expect(backend.createdDrafts[0].expirationDays).toBe(10);
  });

  it('creates event with the full advanced create surface from one request', async () => {
    const result = await handleTelegramWebhook({
      secretHeader: 'secret',
      config,
      stateStore,
      eventContextStore,
      dedupeStore,
      rateLimiter,
      extractionBudget,
      backendClient: backend,
      body: JSON.stringify({ update_id: 79, message: { message_id: 1, text: '@whenwemeetbot create anonymous poll called "Planning sync" require Slack handle require agenda password Secret123 slug planning-sync expire in 14 days 2026-06-10 and 2026-06-12 start 18:00 end 20:00 America/Toronto for 90 minutes', chat: { id: 100, type: 'group' }, from: { id: 200 } } }),
      now: new Date('2026-06-06T12:00:00Z')
    });
    expect(result.status).toBe(202);
    expect(backend.createdDrafts).toHaveLength(1);
    expect(backend.createdDrafts[0]).toMatchObject({
      title: 'Planning sync',
      eventType: 'one_time',
      timezone: 'America/Toronto',
      durationMinutes: 90,
      anonymousMode: true,
      requireContact: true,
      contactLabel: 'Slack handle',
      requireComment: true,
      commentLabel: 'Agenda',
      accessPasscode: 'Secret123',
      customSlug: 'planning-sync',
      expirationDays: 14,
      oneTimeDates: ['2026-06-10', '2026-06-12'],
      timeMode: 'any_time',
      dailyStartTime: '18:00',
      dailyEndTime: '20:00',
      allowIfNeeded: true
    });
  });

  it('creates event with extracted title from quoted text', async () => {
    const result = await handleTelegramWebhook({
      secretHeader: 'secret',
      config,
      stateStore,
      eventContextStore,
      dedupeStore,
      rateLimiter,
      extractionBudget,
      backendClient: backend,
      body: JSON.stringify({ update_id: 45, message: { message_id: 1, text: '@whenwemeetbot create a vote called "Team sync" next week evening America/Toronto 60 minutes', chat: { id: 100, type: 'group' }, from: { id: 200 } } }),
      now: new Date('2026-06-06T12:00:00Z')
    });
    expect(result.status).toBe(202);
    expect(backend.createdDrafts[0].title).toBe('Team sync');
  });


  it('uses replied message text as a safe title hint when current command has none', async () => {
    const result = await handleTelegramWebhook({
      secretHeader: 'secret',
      config,
      stateStore,
      eventContextStore,
      dedupeStore,
      rateLimiter,
      extractionBudget,
      backendClient: backend,
      body: JSON.stringify({ update_id: 46, message: { message_id: 1, text: '@whenwemeetbot create a vote next week evening America/Toronto 60 minutes', reply_to_message: { text: 'Design review' }, chat: { id: 100, type: 'group' }, from: { id: 200 } } }),
      now: new Date('2026-06-06T12:00:00Z')
    });
    expect(result.status).toBe(202);
    expect(backend.createdDrafts[0].title).toBe('Design review');
  });

  it('supports /create as a first-class command path', async () => {
    const result = await handleTelegramWebhook({
      secretHeader: 'secret',
      config,
      stateStore,
      eventContextStore,
      dedupeStore,
      rateLimiter,
      extractionBudget,
      backendClient: backend,
      body: JSON.stringify({ update_id: 47, message: { message_id: 1, text: '/create next week evening America/Toronto 60 minutes', chat: { id: 100, type: 'private' }, from: { id: 200 } } }),
      now: new Date('2026-06-06T12:00:00Z')
    });
    expect(result.status).toBe(202);
    expect(backend.createdDrafts).toHaveLength(1);
    expect(backend.createdDrafts[0].timezone).toBe('America/Toronto');
  });

  it('supports Telegram bot-username suffixes on /create commands', async () => {
    const result = await handleTelegramWebhook({
      secretHeader: 'secret',
      config,
      stateStore,
      eventContextStore,
      dedupeStore,
      rateLimiter,
      extractionBudget,
      backendClient: backend,
      body: JSON.stringify({ update_id: 65, message: { message_id: 1, text: '/create@whenwemeetbot next week evening America/Toronto 60 minutes', chat: { id: 100, type: 'group' }, from: { id: 200 } } }),
      now: new Date('2026-06-06T12:00:00Z')
    });
    expect(result.status).toBe(202);
    expect(backend.createdDrafts).toHaveLength(1);
    expect(backend.createdDrafts[0].timezone).toBe('America/Toronto');
  });

  it('supports leading bot mentions before slash create commands', async () => {
    const result = await handleTelegramWebhook({
      secretHeader: 'secret',
      config,
      stateStore,
      eventContextStore,
      dedupeStore,
      rateLimiter,
      extractionBudget,
      backendClient: backend,
      body: JSON.stringify({ update_id: 67, message: { message_id: 1, text: '@whenwemeetbot /create next week evening America/Toronto 60 minutes', chat: { id: 100, type: 'group' }, from: { id: 200 } } }),
      now: new Date('2026-06-06T12:00:00Z')
    });
    expect(result.status).toBe(202);
    expect(backend.createdDrafts).toHaveLength(1);
    expect(backend.createdDrafts[0].timezone).toBe('America/Toronto');
  });

  it('supports leading bot mentions before slash status commands', async () => {
    let captured = '';
    backend.status = async () => ({
      title: 'Demo',
      participantCount: 1,
      topSlots: [{ label: 'Tue 18:00', availableCount: 1, ifNeededCount: 0, cannotMakeCount: 0 }],
      finalLabel: '',
      participantUrl: 'https://whenwemeet.io/e/demo',
      isLocked: false
    });
    const result = await handleTelegramWebhook({
      secretHeader: 'secret',
      config,
      stateStore,
      eventContextStore,
      dedupeStore,
      rateLimiter,
      extractionBudget,
      backendClient: backend,
      sendPublic: async ({ text }) => {
        captured = text;
        return true;
      },
      body: JSON.stringify({ update_id: 68, message: { message_id: 1, text: '@whenwemeetbot /status demo', chat: { id: 100, type: 'group' }, from: { id: 200 } } }),
      now: new Date('2026-06-06T12:00:00Z')
    });
    expect(result.status).toBe(202);
    expect(captured).toContain('Current status for Demo');
  });

  it('shows help for an empty /create command with a Telegram bot-username suffix', async () => {
    let captured = '';
    const result = await handleTelegramWebhook({
      secretHeader: 'secret',
      config,
      stateStore,
      eventContextStore,
      dedupeStore,
      rateLimiter,
      extractionBudget,
      backendClient: backend,
      sendPublic: async ({ text }) => {
        captured = text;
        return true;
      },
      body: JSON.stringify({ update_id: 66, message: { message_id: 1, text: '/create@whenwemeetbot', chat: { id: 100, type: 'group' }, from: { id: 200 } } }),
      now: new Date('2026-06-06T12:00:00Z')
    });
    const saved = await stateStore.get('100:200');
    expect(result.status).toBe(202);
    expect(captured).toContain('I can create a scheduling poll here.');
    expect(saved).toBeNull();
    expect(backend.createdDrafts).toHaveLength(0);
  });

  it('keeps same-user clarification drafts isolated across different topics', async () => {
    let firstReply = '';
    let secondReply = '';

    await handleTelegramWebhook({
      secretHeader: 'secret',
      config,
      stateStore,
      eventContextStore,
      dedupeStore,
      rateLimiter,
      extractionBudget,
      backendClient: backend,
      sendPublic: async ({ text }) => {
        firstReply = text;
        return true;
      },
      body: JSON.stringify({
        update_id: 48,
        message: {
          message_id: 1,
          message_thread_id: 10,
          text: '/create next week evening',
          chat: { id: 100, type: 'supergroup' },
          from: { id: 200 }
        }
      }),
      now: new Date('2026-06-06T12:00:00Z')
    });

    await handleTelegramWebhook({
      secretHeader: 'secret',
      config,
      stateStore,
      eventContextStore,
      dedupeStore,
      rateLimiter,
      extractionBudget,
      backendClient: backend,
      sendPublic: async ({ text }) => {
        secondReply = text;
        return true;
      },
      body: JSON.stringify({
        update_id: 49,
        message: {
          message_id: 2,
          message_thread_id: 20,
          text: '/create tomorrow afternoon',
          chat: { id: 100, type: 'supergroup' },
          from: { id: 200 }
        }
      }),
      now: new Date('2026-06-06T12:01:00Z')
    });

    const topicA = await stateStore.get('100:10:200', new Date('2026-06-06T12:05:00Z'));
    const topicB = await stateStore.get('100:20:200', new Date('2026-06-06T12:05:00Z'));

    expect(firstReply).toContain('timezone');
    expect(secondReply).toContain('timezone');
    expect(topicA?.draft.oneTimeDates).toEqual(['2026-06-08', '2026-06-09', '2026-06-10', '2026-06-11', '2026-06-12', '2026-06-13', '2026-06-14']);
    expect(topicB?.draft.oneTimeDates).toEqual(['2026-06-07']);
  });

  it('asks for recurring weekdays when recurring request is vague', async () => {
    const result = await handleTelegramWebhook({
      secretHeader: 'secret',
      config,
      stateStore,
      eventContextStore,
      dedupeStore,
      rateLimiter,
      extractionBudget,
      backendClient: backend,
      body: JSON.stringify({ update_id: 37, message: { message_id: 1, text: '@whenwemeetbot create a recurring vote evening America/Toronto 60 minutes', chat: { id: 100, type: 'group' }, from: { id: 200 } } }),
      now: new Date('2026-06-06T12:00:00Z')
    });
    expect(result.status).toBe(202);
    const saved = await stateStore.get('100:200');
    expect(saved?.draft.eventType).toBe('recurring');
    expect(saved?.draft.recurringWeekdays).toBeUndefined();
  });
});
