import { createServer, IncomingMessage, ServerResponse } from 'node:http';
import { randomUUID } from 'node:crypto';
import { loadConfig, runtimeConfigIssues } from './config.js';
import { log } from './logger.js';
import { healthResponse } from './routes/health.js';
import { postStatusPreview } from './routes/postStatusPreview.js';
import { handleTelegramWebhook } from './routes/telegramWebhook.js';
import { BotStateStore } from './infra/botStateStore.js';
import { BackendClient } from './infra/backendClient.js';
import { EventContextStore } from './infra/eventContextStore.js';
import { buildIntentProvider } from './providers/factory.js';
import { WebhookDedupeStore } from './infra/webhookDedupeStore.js';
import { RequestRateLimiter } from './guardrails/rateLimits.js';
import { ExtractionBudgetStore } from './guardrails/tokenBudget.js';
import { parseTelegramUpdate } from './platforms/telegram/parseUpdate.js';

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString('utf8');
}

export function buildServer() {
  const config = loadConfig();
  const stateStore = new BotStateStore(config.stateFilePath, config.draftTtlHours * 60 * 60 * 1000);
  const eventContextStore = new EventContextStore(config.eventContextFilePath, config.eventContextTtlDays * 24 * 60 * 60 * 1000);
  const dedupeStore = new WebhookDedupeStore(config.webhookDedupeFilePath, config.dedupeTtlMinutes * 60 * 1000);
  const rateLimiter = new RequestRateLimiter();
  const extractionBudget = new ExtractionBudgetStore();
  const backendClient = new BackendClient(config);
  const provider = buildIntentProvider(config);
  const configIssues = runtimeConfigIssues(config);
  return createServer(async (req: IncomingMessage, res: ServerResponse) => {
    const requestId = randomUUID();
    if (req.url === '/healthz' && req.method === 'GET') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(healthResponse());
      return;
    }
    if (req.url === '/readyz' && req.method === 'GET') {
      const backend = await backendClient.health();
      const stateOk = await stateStore.ping();
      const ready = backend.ok && stateOk && configIssues.length === 0;
      res.writeHead(ready ? 200 : 503, { 'content-type': 'application/json' });
      res.end(JSON.stringify({
        status: ready ? 'ready' : 'not_ready',
        backend,
        state_ok: stateOk,
        config_issues: configIssues,
        ai_provider: config.aiProvider,
        provider_enabled: provider !== null,
        ops_ready: config.opsToken !== '',
        claim_recovery_ready: config.claimSecret !== '',
        kill_switches: {
          disable_create: config.disableCreate,
          disable_provider_calls: config.disableProviderCalls,
          disable_group_usage: config.disableGroupUsage
        }
      }));
      return;
    }
    if (req.url === '/telegram/webhook' && req.method === 'POST') {
      const body = await readBody(req);
      const parsed = (() => {
        try {
          return parseTelegramUpdate(JSON.parse(body || '{}'));
        } catch {
          return { updateId: undefined, chatId: undefined, threadId: undefined, userId: undefined, messageId: undefined, chatType: 'unknown' as const, text: '', replyText: undefined };
        }
      })();
      try {
        const result = await handleTelegramWebhook({
          secretHeader: String(req.headers['x-telegram-bot-api-secret-token'] ?? ''),
          config,
          body,
          stateStore,
          eventContextStore,
          dedupeStore,
          rateLimiter,
          extractionBudget,
          backendClient,
          provider
        });
        log('info', 'telegram webhook handled', {
          requestId,
          route: '/telegram/webhook',
          status: result.status,
          chatId: parsed.chatId,
          userId: parsed.userId,
          messageId: parsed.messageId,
          updateId: parsed.updateId,
          chatType: parsed.chatType,
          ...result.meta
        });
        res.writeHead(result.status, { 'content-type': 'application/json' });
        res.end(result.body);
      } catch (error) {
        log('error', 'telegram webhook failed', {
          requestId,
          route: '/telegram/webhook',
          chatId: parsed.chatId,
          userId: parsed.userId,
          messageId: parsed.messageId,
          updateId: parsed.updateId,
          chatType: parsed.chatType,
          error: error instanceof Error ? error.message : 'unknown_error'
        });
        res.writeHead(500, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: 'internal_error' }));
      }
      return;
    }
    if (req.method === 'POST' && req.url?.startsWith('/ops/telegram/events/') && req.url.endsWith('/status-preview')) {
      const slug = decodeURIComponent(req.url.slice('/ops/telegram/events/'.length, -'/status-preview'.length)).replace(/\/+$/, '');
      const mode = req.headers['x-bot-status-mode'] === 'top' ? 'top' : 'status';
      try {
        const result = await postStatusPreview({
          authorizationHeader: String(req.headers.authorization ?? ''),
          config,
          slug,
          mode,
          eventContextStore,
          backendClient
        });
        log('info', 'ops status preview handled', {
          requestId,
          route: '/ops/telegram/events/:slug/status-preview',
          slug,
          mode,
          status: result.status,
          ...result.meta
        });
        res.writeHead(result.status, { 'content-type': 'application/json' });
        res.end(result.body);
      } catch (error) {
        log('error', 'ops status preview failed', {
          requestId,
          route: '/ops/telegram/events/:slug/status-preview',
          slug,
          error: error instanceof Error ? error.message : 'unknown_error'
        });
        res.writeHead(500, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: 'internal_error' }));
      }
      return;
    }
    res.writeHead(404, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'not found' }));
  }).on('listening', () => {
    log('info', 'bot gateway listening', { port: config.port, aiProvider: config.aiProvider });
  });
}
