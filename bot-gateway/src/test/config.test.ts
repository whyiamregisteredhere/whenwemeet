import { describe, expect, it } from 'vitest';
import { loadConfig, runtimeConfigIssues } from '../config.js';

describe('runtimeConfigIssues', () => {
  it('reports missing required runtime secrets', () => {
    const config = loadConfig({
      BOT_GATEWAY_PORT: '8090',
      BOT_AI_PROVIDER: 'disabled'
    });
    expect(runtimeConfigIssues(config)).toEqual(expect.arrayContaining([
      'missing_telegram_webhook_secret',
      'missing_telegram_bot_token',
      'missing_backend_token',
      'missing_ops_token',
      'missing_claim_secret'
    ]));
  });

  it('requires provider-specific key only for enabled provider', () => {
    const openaiConfig = loadConfig({
      TELEGRAM_WEBHOOK_SECRET: 'secret',
      TELEGRAM_BOT_TOKEN: 'token',
      BOT_BACKEND_BASE_URL: 'http://127.0.0.1:8080',
      BOT_BACKEND_TOKEN: 'backend',
      BOT_OPS_TOKEN: 'ops',
      BOT_CLAIM_SECRET: 'claim',
      BOT_AI_PROVIDER: 'openai'
    });
    expect(runtimeConfigIssues(openaiConfig)).toContain('missing_openai_api_key');

    const disabledConfig = loadConfig({
      TELEGRAM_WEBHOOK_SECRET: 'secret',
      TELEGRAM_BOT_TOKEN: 'token',
      BOT_BACKEND_BASE_URL: 'http://127.0.0.1:8080',
      BOT_BACKEND_TOKEN: 'backend',
      BOT_OPS_TOKEN: 'ops',
      BOT_CLAIM_SECRET: 'claim',
      BOT_AI_PROVIDER: 'disabled'
    });
    expect(runtimeConfigIssues(disabledConfig)).not.toContain('missing_openai_api_key');
  });
});
