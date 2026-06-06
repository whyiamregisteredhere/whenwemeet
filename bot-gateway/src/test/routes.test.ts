import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { healthResponse } from '../routes/health.js';
import { handleTelegramWebhook } from '../routes/telegramWebhook.js';
import { BotStateStore } from '../infra/botStateStore.js';
import type { BotConfig } from '../config.js';
import type { BotDraft } from '../domain/types.js';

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
  let config: BotConfig;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'bot-gateway-'));
    stateStore = new BotStateStore(join(dir, 'state.json'));
    backend = new FakeBackendClient();
    config = {
      port: 8090,
      telegramWebhookSecret: 'secret',
      telegramBotToken: '',
      backendBaseUrl: 'http://127.0.0.1:8080',
      backendToken: 'backend-secret',
      stateFilePath: join(dir, 'state.json')
    };
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('rejects wrong secret', async () => {
    const result = await handleTelegramWebhook({ secretHeader: 'wrong', config, body: '{}', stateStore, backendClient: backend });
    expect(result.status).toBe(401);
  });

  it('asks for timezone first when missing', async () => {
    const result = await handleTelegramWebhook({
      secretHeader: 'secret',
      config,
      stateStore,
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

  it('progresses draft and creates when required fields are complete', async () => {
    await handleTelegramWebhook({
      secretHeader: 'secret',
      config,
      stateStore,
      backendClient: backend,
      body: JSON.stringify({ message: { message_id: 1, text: '@whenwemeetbot create a vote next week evening', chat: { id: 100, type: 'group' }, from: { id: 200 } } }),
      now: new Date('2026-06-06T12:00:00Z')
    });
    await handleTelegramWebhook({
      secretHeader: 'secret',
      config,
      stateStore,
      backendClient: backend,
      body: JSON.stringify({ message: { message_id: 2, text: 'America/Toronto', chat: { id: 100, type: 'group' }, from: { id: 200 } } }),
      now: new Date('2026-06-06T12:00:00Z')
    });
    const finalResult = await handleTelegramWebhook({
      secretHeader: 'secret',
      config,
      stateStore,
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
