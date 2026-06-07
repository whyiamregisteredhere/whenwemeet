import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitFor(fn, timeoutMs, label) {
  const start = Date.now();
  let lastError = null;
  while (Date.now() - start < timeoutMs) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      await sleep(100);
    }
  }
  throw new Error(`${label}_timeout${lastError instanceof Error ? `:${lastError.message}` : ''}`);
}

async function startJsonServer(handler) {
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    const body = Buffer.concat(chunks).toString('utf8');
    try {
      await handler(req, res, body);
    } catch (error) {
      res.writeHead(500, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: error instanceof Error ? error.message : 'server_error' }));
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('server_address_missing');
  }
  return {
    server,
    url: `http://127.0.0.1:${address.port}`
  };
}

async function getFreePort() {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('free_port_missing');
  }
  const port = address.port;
  await new Promise((resolve) => server.close(resolve));
  return port;
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

async function main() {
  const repoRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
  const botRoot = path.join(repoRoot, 'bot-gateway');
  const tempRoot = await mkdtemp(path.join(tmpdir(), 'bot-local-smoke-'));
  const backendState = {
    contexts: [],
    createCalls: 0
  };
  const telegramMessages = [];
  const dmFailures = new Set([8001]);

  const backend = await startJsonServer(async (req, res, body) => {
    const auth = req.headers.authorization ?? '';
    if (req.url === '/healthz' && req.method === 'GET') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }
    if (auth !== 'Bearer smoke-backend-token') {
      res.writeHead(401, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'unauthorized' }));
      return;
    }
    if (req.url === '/internal/bot/v1/events/create' && req.method === 'POST') {
      backendState.createCalls += 1;
      const parsed = JSON.parse(body || '{}');
      assert(typeof parsed?.draft?.event_timezone === 'string' && parsed.draft.event_timezone.length > 0, 'backend_create_missing_timezone');
      const slug = `test-slug-${backendState.createCalls}`;
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({
        links: {
          participant_url: `https://whenwemeet.io/e/${slug}`,
          organizer_url: `https://whenwemeet.io/e/${slug}?organizer=1`
        },
        event: {
          slug,
          event_timezone: 'America/Toronto'
        },
        summary: {
          date_summary: 'Next week',
          time_summary: '18:00-21:00',
          duration_summary: '60 minutes'
        }
      }));
      return;
    }
    if (/^\/internal\/bot\/v1\/events\/test-slug-\d+\/status$/.test(req.url || '') && req.method === 'GET') {
      const slug = String(req.url).match(/\/events\/([^/]+)\/status$/)?.[1] ?? 'test-slug-1';
      const slugIndex = Number(slug.split('-').pop() ?? '1');
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({
        event: { title: 'Team Sync', is_locked: false },
        responses: { participant_count: 2 },
        top_slots: [
          { label: `Slot ${slugIndex}A`, available_count: 2, if_needed_count: 0, cannot_make_count: 0 },
          { label: `Slot ${slugIndex}B`, available_count: 1, if_needed_count: 1, cannot_make_count: 0 }
        ],
        locked: { final_label: '' },
        links: { participant_url: `https://whenwemeet.io/e/${slug}` }
      }));
      return;
    }
    if (/^\/internal\/bot\/v1\/events\/test-slug-\d+\/register-chat-context$/.test(req.url || '') && req.method === 'POST') {
      backendState.contexts.push(JSON.parse(body || '{}'));
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }
    res.writeHead(404, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'not_found' }));
  });

  const telegram = await startJsonServer(async (req, res, body) => {
    if (req.url === '/bot123456:SMOKETOKEN/sendMessage' && req.method === 'POST') {
      const parsed = JSON.parse(body || '{}');
      if (Number(parsed.chat_id) === 8001 && dmFailures.has(8001)) {
        dmFailures.delete(8001);
        res.writeHead(403, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error_code: 403, description: 'Forbidden: bot was blocked by the user' }));
        return;
      }
      telegramMessages.push(parsed);
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, result: { message_id: telegramMessages.length } }));
      return;
    }
    res.writeHead(404, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'not_found' }));
  });

  const botPort = await getFreePort();
  const botEnv = {
    ...process.env,
    BOT_GATEWAY_PORT: String(botPort),
    TELEGRAM_WEBHOOK_SECRET: 'smoke-webhook-secret',
    TELEGRAM_BOT_TOKEN: '123456:SMOKETOKEN',
    TELEGRAM_API_BASE_URL: telegram.url,
    BOT_BACKEND_BASE_URL: backend.url,
    BOT_BACKEND_TOKEN: 'smoke-backend-token',
    BOT_OPS_TOKEN: 'smoke-ops-token',
    BOT_CLAIM_SECRET: 'smoke-claim-secret',
    BOT_AI_PROVIDER: 'disabled',
    BOT_STATE_FILE_PATH: path.join(tempRoot, 'bot-state.json'),
    BOT_EVENT_CONTEXT_FILE_PATH: path.join(tempRoot, 'bot-context.json'),
    BOT_WEBHOOK_DEDUPE_FILE_PATH: path.join(tempRoot, 'bot-dedupe.json')
  };

  const bot = spawn('node', ['--loader', 'ts-node/esm', 'src/index.ts'], {
    cwd: botRoot,
    env: botEnv,
    stdio: ['ignore', 'pipe', 'pipe']
  });

  let botStdout = '';
  let botStderr = '';
  bot.stdout.on('data', (chunk) => {
    botStdout += String(chunk);
  });
  bot.stderr.on('data', (chunk) => {
    botStderr += String(chunk);
  });

  try {
    await waitFor(async () => {
      const response = await fetch(`http://127.0.0.1:${botPort}/readyz`);
      if (!response.ok) {
        throw new Error(`ready_status_${response.status}`);
      }
      const parsed = await response.json();
      if (parsed.status !== 'ready') {
        throw new Error(`ready_body_${JSON.stringify(parsed)}`);
      }
      return parsed;
    }, 10_000, 'bot_ready');

    const createResponse = await fetch(`http://127.0.0.1:${botPort}/telegram/webhook`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-telegram-bot-api-secret-token': 'smoke-webhook-secret'
      },
      body: JSON.stringify({
        update_id: 1001,
        message: {
          message_id: 2001,
          from: { id: 7001, is_bot: false, first_name: 'Yurii' },
          chat: { id: -9001, type: 'group', title: 'Test Group' },
          text: '/create for Team Sync next week evening America/Toronto 60 minutes'
        }
      })
    });
    assert(createResponse.status === 202, `create_webhook_status_${createResponse.status}`);

    await waitFor(async () => {
      if (telegramMessages.length < 2) {
        throw new Error(`telegram_messages_${telegramMessages.length}`);
      }
      return true;
    }, 5_000, 'telegram_create_messages');

    assert(backendState.createCalls === 1, 'backend_create_not_called');
    assert(backendState.contexts.length === 1, 'chat_context_not_registered');
    assert(telegramMessages.some((message) => String(message.chat_id) === '-9001' && String(message.text).includes('https://whenwemeet.io/e/test-slug-1')), 'missing_group_vote_link');
    assert(telegramMessages.some((message) => String(message.chat_id) === '7001' && String(message.text).includes('organizer=1')), 'missing_private_organizer_link');

    const duplicateCreateResponse = await fetch(`http://127.0.0.1:${botPort}/telegram/webhook`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-telegram-bot-api-secret-token': 'smoke-webhook-secret'
      },
      body: JSON.stringify({
        update_id: 1001,
        message: {
          message_id: 2001,
          from: { id: 7001, is_bot: false, first_name: 'Yurii' },
          chat: { id: -9001, type: 'group', title: 'Test Group' },
          text: '/create for Team Sync next week evening America/Toronto 60 minutes'
        }
      })
    });
    assert(duplicateCreateResponse.status === 202, `duplicate_create_status_${duplicateCreateResponse.status}`);
    assert(backendState.createCalls === 1, 'duplicate_create_triggered_backend');
    assert(telegramMessages.length === 2, 'duplicate_create_sent_extra_message');

    const topicStatusWithoutContext = await fetch(`http://127.0.0.1:${botPort}/telegram/webhook`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-telegram-bot-api-secret-token': 'smoke-webhook-secret'
      },
      body: JSON.stringify({
        update_id: 1012,
        message: {
          message_id: 2012,
          message_thread_id: 99,
          from: { id: 7000, is_bot: false, first_name: 'RootUser' },
          chat: { id: -9001, type: 'supergroup', title: 'Smoke Group' },
          text: '/status'
        }
      })
    });
    assert(topicStatusWithoutContext.status === 202, `topic_status_without_context_status_${topicStatusWithoutContext.status}`);

    await waitFor(async () => {
      const missingContext = telegramMessages.find((message) => (
        Number(message.chat_id) === -9001
        && Number(message.message_thread_id) === 99
        && String(message.text).includes('/status EVENT_SLUG')
      ));
      if (!missingContext) {
        throw new Error('topic_status_missing_slug_message_missing');
      }
      assert(!String(missingContext.text).includes('Current status'), 'topic_status_leaked_root_context_status');
      assert(!String(missingContext.text).includes('Slot 1A'), 'topic_status_leaked_root_context_slot');
      return true;
    }, 5_000, 'topic_status_without_context');

    const previewResponse = await fetch(`http://127.0.0.1:${botPort}/ops/telegram/events/test-slug-1/status-preview`, {
      method: 'POST',
      headers: {
        authorization: 'Bearer smoke-ops-token',
        'x-bot-status-mode': 'top'
      }
    });
    assert(previewResponse.status === 200, `ops_preview_status_${previewResponse.status}`);

    await waitFor(async () => {
      const preview = telegramMessages.find((message) => String(message.text).includes('Slot 1A'));
      if (!preview) {
        throw new Error('missing_top_slot_preview');
      }
      return true;
    }, 5_000, 'telegram_preview_message');

    const claimCreateResponse = await fetch(`http://127.0.0.1:${botPort}/telegram/webhook`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-telegram-bot-api-secret-token': 'smoke-webhook-secret'
      },
      body: JSON.stringify({
        update_id: 1002,
        message: {
          message_id: 2002,
          from: { id: 8001, is_bot: false, first_name: 'BlockedUser' },
          chat: { id: -9002, type: 'group', title: 'Claim Group' },
          text: '/create for Claim Test next week evening America/Toronto 60 minutes'
        }
      })
    });
    assert(claimCreateResponse.status === 202, `claim_create_webhook_status_${claimCreateResponse.status}`);

    await waitFor(async () => {
      const claimMessage = telegramMessages.find((message) => String(message.chat_id) === '-9002' && String(message.text).includes('/claim '));
      if (!claimMessage) {
        throw new Error('claim_message_missing');
      }
      return claimMessage;
    }, 5_000, 'claim_message');

    const claimMessage = telegramMessages.find((message) => String(message.chat_id) === '-9002' && String(message.text).includes('/claim '));
    const claimToken = String(claimMessage.text).match(/\/claim\s+(\S+)/)?.[1];
    assert(claimToken, 'claim_token_missing');

    const claimResponse = await fetch(`http://127.0.0.1:${botPort}/telegram/webhook`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-telegram-bot-api-secret-token': 'smoke-webhook-secret'
      },
      body: JSON.stringify({
        update_id: 1003,
        message: {
          message_id: 2003,
          from: { id: 8001, is_bot: false, first_name: 'BlockedUser' },
          chat: { id: 8001, type: 'private' },
          text: `/claim ${claimToken}`
        }
      })
    });
    assert(claimResponse.status === 202, `claim_recovery_status_${claimResponse.status}`);

    await waitFor(async () => {
      const recovered = telegramMessages.find((message) => String(message.chat_id) === '8001' && String(message.text).includes('organizer=1'));
      if (!recovered) {
        throw new Error('claim_recovery_missing');
      }
      return recovered;
    }, 5_000, 'claim_recovery');

    const threadedCreateA = await fetch(`http://127.0.0.1:${botPort}/telegram/webhook`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-telegram-bot-api-secret-token': 'smoke-webhook-secret'
      },
      body: JSON.stringify({
        update_id: 1004,
        message: {
          message_id: 2004,
          message_thread_id: 10,
          from: { id: 7100, is_bot: false, first_name: 'TopicA' },
          chat: { id: -9100, type: 'supergroup', title: 'Topic Group' },
          text: '/create for Topic A next week evening America/Toronto 60 minutes'
        }
      })
    });
    assert(threadedCreateA.status === 202, `threaded_create_a_status_${threadedCreateA.status}`);

    const threadedCreateB = await fetch(`http://127.0.0.1:${botPort}/telegram/webhook`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-telegram-bot-api-secret-token': 'smoke-webhook-secret'
      },
      body: JSON.stringify({
        update_id: 1005,
        message: {
          message_id: 2005,
          message_thread_id: 20,
          from: { id: 7200, is_bot: false, first_name: 'TopicB' },
          chat: { id: -9100, type: 'supergroup', title: 'Topic Group' },
          text: '/create for Topic B next week evening America/Toronto 60 minutes'
        }
      })
    });
    assert(threadedCreateB.status === 202, `threaded_create_b_status_${threadedCreateB.status}`);

    const topThreadA = await fetch(`http://127.0.0.1:${botPort}/telegram/webhook`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-telegram-bot-api-secret-token': 'smoke-webhook-secret'
      },
      body: JSON.stringify({
        update_id: 1006,
        message: {
          message_id: 2006,
          message_thread_id: 10,
          from: { id: 7100, is_bot: false, first_name: 'TopicA' },
          chat: { id: -9100, type: 'supergroup', title: 'Topic Group' },
          text: '/top'
        }
      })
    });
    assert(topThreadA.status === 202, `top_thread_a_status_${topThreadA.status}`);

    const topThreadB = await fetch(`http://127.0.0.1:${botPort}/telegram/webhook`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-telegram-bot-api-secret-token': 'smoke-webhook-secret'
      },
      body: JSON.stringify({
        update_id: 1007,
        message: {
          message_id: 2007,
          message_thread_id: 20,
          from: { id: 7200, is_bot: false, first_name: 'TopicB' },
          chat: { id: -9100, type: 'supergroup', title: 'Topic Group' },
          text: '/top'
        }
      })
    });
    assert(topThreadB.status === 202, `top_thread_b_status_${topThreadB.status}`);

    await waitFor(async () => {
      const a = telegramMessages.find((message) => Number(message.chat_id) === -9100 && Number(message.message_thread_id) === 10 && String(message.text).includes('Slot 3A'));
      const b = telegramMessages.find((message) => Number(message.chat_id) === -9100 && Number(message.message_thread_id) === 20 && String(message.text).includes('Slot 4A'));
      if (!a || !b) {
        throw new Error('threaded_top_missing');
      }
      return true;
    }, 5_000, 'threaded_top');

    const topicDraftA = await fetch(`http://127.0.0.1:${botPort}/telegram/webhook`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-telegram-bot-api-secret-token': 'smoke-webhook-secret'
      },
      body: JSON.stringify({
        update_id: 1008,
        message: {
          message_id: 2008,
          message_thread_id: 30,
          from: { id: 7300, is_bot: false, first_name: 'TopicDraftUser' },
          chat: { id: -9200, type: 'supergroup', title: 'Draft Group' },
          text: '/create next week evening 60 minutes'
        }
      })
    });
    assert(topicDraftA.status === 202, `topic_draft_a_status_${topicDraftA.status}`);

    const topicDraftB = await fetch(`http://127.0.0.1:${botPort}/telegram/webhook`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-telegram-bot-api-secret-token': 'smoke-webhook-secret'
      },
      body: JSON.stringify({
        update_id: 1009,
        message: {
          message_id: 2009,
          message_thread_id: 40,
          from: { id: 7300, is_bot: false, first_name: 'TopicDraftUser' },
          chat: { id: -9200, type: 'supergroup', title: 'Draft Group' },
          text: '/create tomorrow afternoon 60 minutes'
        }
      })
    });
    assert(topicDraftB.status === 202, `topic_draft_b_status_${topicDraftB.status}`);

    const topicDraftCompleteA = await fetch(`http://127.0.0.1:${botPort}/telegram/webhook`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-telegram-bot-api-secret-token': 'smoke-webhook-secret'
      },
      body: JSON.stringify({
        update_id: 1010,
        message: {
          message_id: 2010,
          message_thread_id: 30,
          from: { id: 7300, is_bot: false, first_name: 'TopicDraftUser' },
          chat: { id: -9200, type: 'supergroup', title: 'Draft Group' },
          text: 'America/Toronto'
        }
      })
    });
    assert(topicDraftCompleteA.status === 202, `topic_draft_complete_a_status_${topicDraftCompleteA.status}`);

    const topicDraftCompleteB = await fetch(`http://127.0.0.1:${botPort}/telegram/webhook`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-telegram-bot-api-secret-token': 'smoke-webhook-secret'
      },
      body: JSON.stringify({
        update_id: 1011,
        message: {
          message_id: 2011,
          message_thread_id: 40,
          from: { id: 7300, is_bot: false, first_name: 'TopicDraftUser' },
          chat: { id: -9200, type: 'supergroup', title: 'Draft Group' },
          text: 'Europe/London'
        }
      })
    });
    assert(topicDraftCompleteB.status === 202, `topic_draft_complete_b_status_${topicDraftCompleteB.status}`);

    await waitFor(async () => {
      const createdA = telegramMessages.find((message) => Number(message.chat_id) === -9200 && Number(message.message_thread_id) === 30 && String(message.text).includes('Poll created.') && String(message.text).includes('Vote here:'));
      const createdB = telegramMessages.find((message) => Number(message.chat_id) === -9200 && Number(message.message_thread_id) === 40 && String(message.text).includes('Poll created.') && String(message.text).includes('Vote here:'));
      if (!createdA || !createdB) {
        const relevant = telegramMessages
          .filter((message) => Number(message.chat_id) === -9200)
          .map((message) => ({ thread: message.message_thread_id, text: message.text }));
        throw new Error(`topic_draft_create_missing:${JSON.stringify(relevant)}`);
      }
      return true;
    }, 5_000, 'topic_draft_create');
    assert(backendState.createCalls === 6, 'topic_draft_create_count_mismatch');

    console.log(JSON.stringify({
      ok: true,
      backend_create_calls: backendState.createCalls,
      registered_contexts: backendState.contexts.length,
      telegram_messages: telegramMessages.length,
      claim_recovery_verified: true,
      thread_context_verified: true,
      duplicate_delivery_verified: true,
      topic_draft_isolation_verified: true,
      topic_no_root_fallback_verified: true
    }));
  } finally {
    bot.kill('SIGTERM');
    await new Promise((resolve) => bot.once('exit', resolve));
    await new Promise((resolve) => backend.server.close(resolve));
    await new Promise((resolve) => telegram.server.close(resolve));
    await rm(tempRoot, { recursive: true, force: true });
    if (bot.exitCode && bot.exitCode !== 0) {
      console.error(botStdout);
      console.error(botStderr);
      process.exitCode = bot.exitCode;
    }
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
