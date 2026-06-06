# Stage 1 - Architecture and Data Model

## Objective

Design a bot architecture that is secure, provider-agnostic, and reusable for Discord later without risking the current production web flows.

## High-level architecture

```text
Telegram webhook
  -> bot gateway service
    -> command / event router
      -> conversation state engine
        -> LLM extraction layer (guarded)
        -> deterministic validation / normalization layer
        -> whenwemeet bot application service
          -> existing whenwemeet backend APIs
          -> bot state store
          -> message outbox / webhook reply adapter
```

## Core design rule

The LLM is not the source of truth.

The LLM may help with:

- intent extraction
- date/time phrase extraction
- ambiguity classification
- follow-up question generation in bounded form

The deterministic application layer remains responsible for:

- schema validation
- limits
- bot permissions
- organizer link handling
- API calls
- retries
- idempotency

## Recommended placement in repo

Recommended new service:

- `bot-gateway/`

Reason:

- keeps bot runtime isolated from the frontend and main Go server
- allows separate deployment and rate-limiting
- avoids destabilizing existing hot-path APIs
- easier to swap runtime language if needed later

Recommended language/runtime:

- TypeScript + Node.js

Why:

- easiest for Telegram SDKs
- easy OpenAI / OpenRouter integration
- consistent with frontend tooling and fast iteration
- enough for a thin orchestration service

Alternative acceptable choice:

- Go

Why not first choice:

- stronger operational simplicity long-term
- but slower to iterate on provider SDKs and conversation tooling for V1

## Integration boundaries

### Existing backend remains source of truth for events

The bot must use existing event APIs or a small new bot-safe creation endpoint.

Preferred approach:

1. add a narrowly scoped internal bot create endpoint in `backend-go`
2. allow bot payloads to create events through the same domain service used by web create
3. do not let the bot write directly to storage outside the service layer

### New bot-only internal backend endpoints recommended

Add a small internal surface protected by a bot secret or service auth.

Suggested endpoints:

- `POST /internal/bot/events/create`
- `GET /internal/bot/events/:slug/status`
- `GET /internal/bot/events/:slug/top-slots`
- `POST /internal/bot/events/:slug/claim-organizer-link`

Why internal endpoints instead of reusing public web endpoints directly:

- cleaner auth boundary
- stable bot-specific payload contract
- easier audit logging
- easier provider / platform metadata capture
- easier rate-limiting by bot action type

## Conversation state model

A bot conversation needs explicit draft state.

Recommended entities:

### `bot_conversations`

Fields:

- `id`
- `platform` (`telegram` now, `discord` later)
- `chat_id`
- `thread_id` nullable
- `requester_platform_user_id`
- `conversation_state`
  - `idle`
  - `drafting`
  - `created`
  - `cancelled`
  - `errored`
- `active_draft_id` nullable
- `last_message_at`
- `created_at`
- `updated_at`

### `bot_event_drafts`

Fields:

- `id`
- `conversation_id`
- `requester_platform_user_id`
- `title`
- `timezone`
- `event_type`
- `date_mode`
- `date_values_json`
- `duration_minutes`
- `time_mode`
- `time_window_json`
- `missing_fields_json`
- `normalized_request_json`
- `provider_trace_json` minimal, redacted
- `status`
  - `drafting`
  - `ready_to_create`
  - `created`
  - `abandoned`
- `created_event_slug` nullable
- `created_at`
- `updated_at`

### `bot_message_log`

Fields:

- `id`
- `platform`
- `chat_id`
- `message_id`
- `conversation_id`
- `direction` (`inbound` / `outbound`)
- `message_kind`
  - `user_text`
  - `clarification`
  - `status_preview`
  - `final_answer`
  - `error`
- `token_cost_estimate`
- `created_at`

## Suggested storage

Preferred first choice:

- Postgres table set inside existing `backend-go` database footprint

Why:

- existing migrations pattern already exists
- bot state is relational and operationally important
- easier auditing and recovery than KV

Do not store conversation state only in memory.

## Provider abstraction

Create a provider abstraction from day one.

Suggested interface:

- `ExtractIntent(input, policy) -> StructuredIntentResult`
- `GenerateClarification(input, missingFields, policy) -> ClarificationResult`

The rest of the bot must never depend on provider-specific request formats.

Suggested provider modules:

- `provider/openai`
- `provider/openrouter`

Initial production choice:

- OpenAI first for simplicity

Why:

- better known behavior
- easier debugging
- simpler operational start

OpenRouter support should be added as a runtime-selectable adapter later, not baked into business logic.

## Minimal bot application service responsibilities

The application layer should expose deterministic operations:

- `startConversation`
- `ingestMessage`
- `extractDraftChanges`
- `computeMissingFields`
- `createEventFromDraft`
- `buildParticipantShareMessage`
- `buildOrganizerDeliveryMessage`
- `buildStatusPreview`

## Idempotency and dedupe

Telegram can retry webhooks.

Use:

- inbound event id dedupe table or cache
- create-event idempotency key derived from conversation + draft revision
- outbound message dedupe for status updates

## Success criteria for Stage 1

This stage is complete when:

1. repository placement is decided
2. state tables are defined
3. provider abstraction is fixed
4. internal bot endpoint strategy is fixed
5. create, status, and organizer-link flow boundaries are documented
