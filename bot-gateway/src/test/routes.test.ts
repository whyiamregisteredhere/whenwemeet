import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { healthResponse } from '../routes/health.js';
import { handleTelegramWebhook } from '../routes/telegramWebhook.js';
import { BotStateStore } from '../infra/botStateStore.js';
import { ClaimStore } from '../infra/claimStore.js';
import type { BotConfig } from '../config.js';
import type { BotDraft } from '../domain/types.js';
import type { IntentProvider } from '../providers/types.js';


class FakeProvider implements IntentProvider {
  constructor(private readonly patch: Partial<BotDraft>) {}
  async extractIntent(input: { text: string; nowIso: string }) {
    return { rawText: input.text, ...this.patch };
  }
}

class FakeBackendClient {
  public createdDrafts: BotDraft[] = [];
  async health() {
    return { ok: true, baseUrl: 'http://127.0.0.1:8080' };
  }
  async createEvent(draft: BotDraft) {
    this.createdDrafts.push(draft);
    return {
      participantUrl: 'https://whenwemeet.io/e/demo',
      organizerUrl: 'https://whenwemeet.io/e/demo?organizer_token=secret',
      timezone: draft.timezone ?? 'UTC',
      dateSummary: '2026-06-09, 2026-06-10',
      timeSummary: 'Any time between 18:00 and 21:00',
      durationSummary: `${draft.durationMinutes ?? 60} minutes`
    };
  }
  async status() {
    return {
      title: 'Demo',
      participantCount: 0,
      topSlots: [],
      finalLabel: '',
      participantUrl: 'https://whenwemeet.io/e/demo',
      isLocked: false
    };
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
  let claimStore: ClaimStore;
  let config: BotConfig;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'bot-gateway-'));
    stateStore = new BotStateStore(join(dir, 'state.json'));
    backend = new FakeBackendClient();
    claimStore = new ClaimStore(join(dir, 'claims.json'));
    config = {
      port: 8090,
      telegramWebhookSecret: 'secret',
      telegramBotToken: '',
      backendBaseUrl: 'http://127.0.0.1:8080',
      backendToken: 'backend-secret',
      stateFilePath: join(dir, 'state.json'),
      claimFilePath: join(dir, 'claims.json'),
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
    const result = await handleTelegramWebhook({ secretHeader: 'wrong', config, body: '{}', stateStore, claimStore, backendClient: backend });
    expect(result.status).toBe(401);
  });

  it('asks for timezone first when missing', async () => {
    const result = await handleTelegramWebhook({
      secretHeader: 'secret',
      config,
      stateStore,
      claimStore,
      backendClient: backend,
      body: JSON.stringify({ message: { message_id: 1, text: '@whenwemeetbot create a vote next week evening', chat: { id: 100, type: 'group' }, from: { id: 200 } } }),
      now: new Date('2026-06-06T12:00:00Z')
    });
    expect(result.status).toBe(202);
    const saved = await stateStore.get('100:200');
    expect(saved?.draft.oneTimeDates?.length).toBe(7);
    expect(saved?.draft.dailyStartTime).toBe('18:00');
    expect(saved?.draft.timezone).toBeUndefined();
  });

  it('stores claim when private delivery is unavailable', async () => {
    await handleTelegramWebhook({
      secretHeader: 'secret',
      config: { ...config, telegramBotToken: 'token' },
      stateStore,
      claimStore,
      backendClient: backend,
      sendPublic: async () => true,
      sendPrivate: async () => false,
      body: JSON.stringify({ message: { message_id: 1, text: '@whenwemeetbot create a vote next week evening America/Toronto 60 minutes', chat: { id: 100, type: 'group' }, from: { id: 200 } } }),
      now: new Date('2026-06-06T12:00:00Z')
    });
    const claim = await claimStore.consume(Object.keys(JSON.parse(await (await import('node:fs/promises')).readFile(join(dir, 'claims.json'), 'utf8')))[0], 200);
    expect(claim?.privateText).toContain('Organizer link:');
  });

  it('uses provider fallback when deterministic parsing is incomplete', async () => {
    const provider = new FakeProvider({ timezone: 'America/Toronto', durationMinutes: 60, oneTimeDates: ['2026-06-09'], timeMode: 'any_time', dailyStartTime: '18:00', dailyEndTime: '21:00' });
    const result = await handleTelegramWebhook({
      secretHeader: 'secret',
      config,
      stateStore,
      claimStore,
      backendClient: backend,
      provider,
      body: JSON.stringify({ message: { message_id: 1, text: '@whenwemeetbot create a vote for planning', chat: { id: 100, type: 'group' }, from: { id: 200 } } }),
      now: new Date('2026-06-06T12:00:00Z')
    });
    expect(result.status).toBe(202);
    expect(backend.createdDrafts).toHaveLength(1);
    expect(backend.createdDrafts[0].timezone).toBe('America/Toronto');
  });

  it('progresses draft and creates when required fields are complete', async () => {
    await handleTelegramWebhook({
      secretHeader: 'secret',
      config,
      stateStore,
      claimStore,
      backendClient: backend,
      body: JSON.stringify({ message: { message_id: 1, text: '@whenwemeetbot create a vote next week evening', chat: { id: 100, type: 'group' }, from: { id: 200 } } }),
      now: new Date('2026-06-06T12:00:00Z')
    });
    await handleTelegramWebhook({
      secretHeader: 'secret',
      config,
      stateStore,
      claimStore,
      backendClient: backend,
      body: JSON.stringify({ message: { message_id: 2, text: 'America/Toronto', chat: { id: 100, type: 'group' }, from: { id: 200 } } }),
      now: new Date('2026-06-06T12:00:00Z')
    });
    const finalResult = await handleTelegramWebhook({
      secretHeader: 'secret',
      config,
      stateStore,
      claimStore,
      backendClient: backend,
      body: JSON.stringify({ message: { message_id: 3, text: '60 minutes', chat: { id: 100, type: 'group' }, from: { id: 200 } } }),
      now: new Date('2026-06-06T12:00:00Z')
    });
    expect(finalResult.status).toBe(202);
    expect(backend.createdDrafts).toHaveLength(1);
    expect(backend.createdDrafts[0].timezone).toBe('America/Toronto');
    expect(backend.createdDrafts[0].durationMinutes).toBe(60);
    const saved = await stateStore.get('100:200');
    expect(saved).toBeNull();
  });
});
