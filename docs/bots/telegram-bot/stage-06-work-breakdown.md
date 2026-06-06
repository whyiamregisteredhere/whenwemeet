# Stage 6 - Concrete Work Breakdown

## Objective

Translate the bot program into implementation-sized work packages tied to repository surfaces, tests, and ship gates.

## Work package 1 - Internal backend contract for bot create/status

### Goal

Expose a narrow, authenticated bot-only backend surface without disturbing public web behavior.

### Expected backend files

- `backend-go/internal/handlers/bot_internal.go`
- `backend-go/internal/service/service.go`
- `backend-go/internal/service/service_test.go`
- `backend-go/internal/handlers/handlers.go`
- `backend-go/internal/middleware/rate_limit.go` if bot-specific limits are centralized there
- new migrations for bot state tables if state is stored in the main DB

### Deliverables

- authenticated internal create endpoint
- authenticated internal status endpoint
- authenticated top-slots endpoint
- request/response structs with strict validation
- audit logging
- versioned payload design that can support full create-time parity, not just one-time events

### Tests

- Go handler tests
- Go service tests
- auth failure tests
- rate-limit tests for bot endpoints

## Work package 2 - Bot state schema and repository

### Goal

Persist conversations and drafts safely.

### Expected files

- `backend-go/migrations/0007_bot_conversations.sql` or next free migration number
- `backend-go/internal/models/models.go`
- `backend-go/internal/repository/...` for bot conversation state if state lives in Go service

Alternative if bot state stays in separate Node service DB layer:

- state schema in `bot-gateway/` plus migration tooling there

### Deliverables

- bot conversations table
- bot drafts table
- message log table
- idempotency / dedupe storage

### Tests

- migration smoke
- repository CRUD tests
- idempotency tests

## Work package 3 - Bot gateway scaffold

### Goal

Create a thin isolated runtime that accepts Telegram webhooks and talks to the internal backend.

### Expected new tree

```text
bot-gateway/
  package.json
  tsconfig.json
  src/
    index.ts
    config.ts
    server.ts
    routes/telegramWebhook.ts
    domain/
    providers/
    telemetry/
  Dockerfile
```

### Deliverables

- basic server
- webhook signature/secret validation
- config loading
- health endpoints
- structured logging

### Tests

- unit config tests
- webhook route tests
- health tests

## Work package 4 - Provider abstraction and extraction policy

### Goal

Add a provider layer that can start with OpenAI and later swap to OpenRouter.

### Expected files

- `bot-gateway/src/providers/types.ts`
- `bot-gateway/src/providers/openai.ts`
- `bot-gateway/src/providers/openrouter.ts` placeholder or full implementation
- `bot-gateway/src/domain/extractionPolicy.ts`
- `bot-gateway/src/domain/normalizeIntent.ts`
- `bot-gateway/src/domain/validateIntent.ts`

### Deliverables

- strict extraction schema
- prompt templates
- truncation logic
- confidence handling
- provider-specific adapter wrappers

### Tests

- normalization tests
- schema rejection tests
- truncation tests
- provider mock tests

## Work package 5 - Conversation engine

### Goal

Implement deterministic draft progression.

### Expected files

- `bot-gateway/src/domain/conversationEngine.ts`
- `bot-gateway/src/domain/missingFields.ts`
- `bot-gateway/src/domain/defaults.ts`
- `bot-gateway/src/domain/clarification.ts`
- `bot-gateway/src/domain/commands.ts`

### Deliverables

- Phase 1:
  - `/create`
  - `/status`
  - `/top`
  - `/cancel`
  - `/help`
  - one-question-at-a-time clarification logic
  - draft ready-to-create transition
- Phase 2:
  - recurring creation support
  - advanced-setting parity support
  - create-summary confirmation for complex drafts

### Tests

- state-machine tests
- clarification-loop cap tests
- duplicate-create prevention tests
- recurring draft tests
- advanced-setting parity tests

## Work package 6 - Telegram adapter

### Goal

Adapt the conversation engine to Telegram-specific webhook payloads and messaging behavior.

### Expected files

- `bot-gateway/src/platforms/telegram/parseUpdate.ts`
- `bot-gateway/src/platforms/telegram/sendMessage.ts`
- `bot-gateway/src/platforms/telegram/sendDm.ts`
- `bot-gateway/src/platforms/telegram/formatters.ts`
- `bot-gateway/src/platforms/telegram/registerCommands.ts`

### Deliverables

- command parsing
- group vs DM handling
- organizer-link DM behavior
- failure fallback for DM-disabled users
- support for progressive clarification on complex recurring and advanced drafts

### Tests

- payload parsing tests
- formatting tests
- DM fallback tests

## Work package 7 - Abuse and token guardrails

### Goal

Enforce the policy from Stage 2 in code.

### Expected files

- `bot-gateway/src/guardrails/inputLimits.ts`
- `bot-gateway/src/guardrails/tokenBudget.ts`
- `bot-gateway/src/guardrails/intentPolicy.ts`
- `bot-gateway/src/guardrails/rateLimits.ts`
- `bot-gateway/src/guardrails/redaction.ts`

### Deliverables

- message-size truncation
- per-user and per-chat token budgets
- rejected intent fallback
- rate-limit behavior
- log redaction

### Tests

- abuse tests
- cost-budget tests
- prompt-injection rejection tests

## Work package 8 - Deployment and smoke scripts

### Goal

Ship the bot safely without affecting current release operations.

### Expected files

- `tools/build_bot_gateway.sh`
- `tools/deploy_bot_gateway.sh`
- `tools/smoke_bot_gateway.sh`
- `deploy/.env.bot.example`
- optional bot runtime Terraform or compose wiring if needed

### Deliverables

- reproducible build
- reproducible deploy
- health smoke
- internal endpoint connectivity smoke

### Tests

- script dry runs where possible
- staging smoke
- prod smoke after deploy

## Work package 9 - Release gate integration

### Goal

Add bot-specific verification without polluting the main web release gate too early.

### Recommendation

Do not immediately wire bot tests into `./tools/tests_release.sh`.

Instead:

- add a dedicated `./tools/tests_bot_release.sh`
- only fold it into default publish once the bot is public and stable

### Deliverables

- bot-focused release script
- bot smoke script
- docs update for operator flow

## Suggested implementation order

1. work package 1
2. work package 2
3. work package 3
4. work package 4
5. work package 5
6. work package 7
7. work package 6
8. work package 8
9. work package 9

Parity expansion after Phase 1 stability:

10. recurring create contract expansion
11. advanced-setting parity expansion
12. recurring + advanced abuse/regression coverage

Reason:

- guardrails belong before platform polish
- backend contract and state must exist before Telegram-specific UX

## Definition of done for first public Telegram release

A release is ready only when:

1. user can create a one-time event from Telegram reliably
2. organizer link is not leaked in public chats
3. provider costs are bounded and observable
4. abusive prompts are rejected safely
5. status preview works
6. bot deploy can fail or be disabled without affecting the web app
7. release scripts and docs are reproducible

## Definition of done for full Telegram create parity

Parity is complete only when:

1. Telegram can express both one-time and recurring events
2. Telegram can configure the create-time advanced options still present in the web UI
3. recurring and advanced drafts remain bounded by the same abuse guardrails
4. parity tests prove that valid web-create combinations map to valid bot-create combinations
5. complexity has not broken the main Telegram usability target
