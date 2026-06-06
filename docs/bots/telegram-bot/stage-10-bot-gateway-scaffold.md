# Stage 10 - Bot Gateway Scaffold and Runtime Layout

## Objective

Define the exact repository scaffold for the `bot-gateway` service, including packages, config boundaries, and scripts.

## Runtime recommendation

- Node.js
- TypeScript
- one process
- stateless application runtime
- persistent state stored externally

## Proposed repository tree

```text
bot-gateway/
  package.json
  tsconfig.json
  vitest.config.ts
  Dockerfile
  src/
    index.ts
    server.ts
    config.ts
    logger.ts
    routes/
      health.ts
      telegramWebhook.ts
    platforms/
      telegram/
        parseUpdate.ts
        formatters.ts
        sendMessage.ts
        sendDm.ts
        registerCommands.ts
    providers/
      types.ts
      openai.ts
      openrouter.ts
    domain/
      commands.ts
      conversationEngine.ts
      defaults.ts
      missingFields.ts
      normalizeIntent.ts
      extractionPolicy.ts
      validateIntent.ts
      createSummary.ts
      statusSummary.ts
    guardrails/
      inputLimits.ts
      intentPolicy.ts
      rateLimits.ts
      tokenBudget.ts
      redaction.ts
    infra/
      backendClient.ts
      botStateStore.ts
      webhookDedupeStore.ts
    test/
      ...
```

## Package responsibilities

### `routes/`

- HTTP wiring only
- parse request
- auth/secret verification
- call domain service
- return HTTP response

### `platforms/telegram/`

- Telegram-specific payload parsing
- Telegram-specific message formatting
- DM vs group behavior
- command registration

### `providers/`

- provider adapters only
- no business logic

### `domain/`

- all platform-neutral bot behavior
- conversation state machine
- draft completion logic
- clarification decision logic
- create/status orchestration

### `guardrails/`

- all abuse ceilings and limits
- no provider or Telegram-specific code where avoidable

### `infra/`

- backend HTTP client
- persistence implementations
- dedupe stores

## Required configuration files

### `package.json`

Should include scripts for:

- `build`
- `dev`
- `test`
- `test:unit`
- `test:integration`
- `lint` if adopted

### `tsconfig.json`

- strict mode on
- no loose implicit any
- path aliases only if truly useful

### `Dockerfile`

- small production image
- non-root user if practical
- health endpoint support

## Env file design

### Committed example

- `deploy/.env.bot.example`

### Local/prod real secret file

- `deploy/.env.bot`

Suggested content groups:

1. Telegram
2. provider
3. backend internal auth
4. token/rate limits
5. feature flags / kill switches

## Required scripts

### `tools/build_bot_gateway.sh`

- install deps if needed
- run tests required for bot release
- build the bot service

### `tools/deploy_bot_gateway.sh`

- verify clean env requirements
- build/push artifact if needed
- deploy runtime
- configure webhook if part of deploy step

### `tools/smoke_bot_gateway.sh`

- health endpoint
- secret rejection
- webhook ingest sanity
- internal backend connectivity
- optional dry-run provider extraction path

## Release gating recommendation

Do not immediately put the bot into the main publish pipeline.

Recommended progression:

1. bot has its own release script
2. bot has its own smoke script
3. main publish remains independent
4. only merge pipelines later if operationally justified

## Logging shape

Every bot-gateway log line should carry:

- request id
- route
- phase / command name
- conversation id if present
- platform
- success/failure code

## Error-handling rules

- no raw provider error text returned to end users
- no backend stack traces returned to Telegram
- machine-readable internal error classes
- short user-facing fallback copy

## First implementation milestone for scaffold

Scaffold is complete when:

1. `bot-gateway` builds
2. `/healthz` works
3. Telegram webhook route exists with secret validation
4. provider interface compiles
5. backend client stub compiles
6. tests and scripts exist, even if some are placeholder-red initially
