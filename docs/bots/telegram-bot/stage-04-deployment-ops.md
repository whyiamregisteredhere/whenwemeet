# Stage 4 - Deployment and Operations

## Objective

Deploy the bot without weakening current production stability and with clear rollback paths.

## Runtime recommendation

Run the bot as a separate service.

Do not co-host it inside the frontend build or Cloudflare Pages worker.

Preferred production shape:

- one small containerized bot gateway service
- deployed alongside current GCP runtime footprint
- public HTTPS webhook endpoint
- separate env file and health checks

## Why separate runtime is correct

- isolates webhook and provider failures from the main web app
- isolates token cost from frontend/API hosting
- allows independent scaling and throttling
- easier to disable without touching the main product

## Proposed repository additions

- `bot-gateway/`
- `bot-gateway/Dockerfile`
- `bot-gateway/src/...`
- `tools/deploy_bot_gateway.sh`
- `tools/smoke_bot_gateway.sh`
- `deploy/.env.bot.example`
- `deploy/.env.bot` local real secrets only

## Environment variables

Suggested variables:

- `BOT_PLATFORM=telegram`
- `TELEGRAM_BOT_TOKEN`
- `TELEGRAM_WEBHOOK_SECRET`
- `BOT_PROVIDER=openai`
- `OPENAI_API_KEY`
- `OPENAI_MODEL`
- `OPENROUTER_API_KEY` optional later
- `OPENROUTER_MODEL` optional later
- `BOT_INTERNAL_API_BASE`
- `BOT_INTERNAL_API_TOKEN`
- `BOT_MAX_MESSAGE_CHARS`
- `BOT_MAX_PROVIDER_INPUT_CHARS`
- `BOT_DAILY_CHAT_TOKEN_BUDGET`
- `BOT_DAILY_USER_TOKEN_BUDGET`
- `BOT_CREATE_RATE_LIMIT_PER_HOUR`
- `BOT_STATUS_RATE_LIMIT_PER_MINUTE`
- `BOT_GROUP_ORGANIZER_LINK_MODE`
- `BOT_DISABLE_CREATE`
- `BOT_DISABLE_PROVIDER_CALLS`
- `BOT_DISABLE_GROUP_USAGE`

## Backend auth for bot internal endpoints

Use a dedicated internal service token.

Do not reuse organizer or public participant auth.

Recommended protection:

- static shared secret initially
- sent as internal auth header
- validated only on bot-internal endpoints

Later upgrade path:

- service-to-service identity if needed

## Health and observability

### Required health endpoints

Bot gateway should expose:

- `/healthz`
- `/readyz`

### Required metrics

At minimum log and aggregate:

- webhook requests received
- invalid webhook attempts
- provider calls count
- provider failures count
- average prompt size
- token usage estimate per provider
- drafts created
- events created
- status requests
- throttled requests
- DM delivery failures

### Alert-worthy conditions

- provider failure spike
- sudden token burn increase
- repeated Telegram webhook auth failures
- bot create error rate increase
- internal API auth failures

## Deployment scripts

Add:

- `tools/build_bot_gateway.sh`
- `tools/deploy_bot_gateway.sh`
- `tools/smoke_bot_gateway.sh`

`smoke_bot_gateway.sh` should verify:

1. health endpoint
2. webhook secret validation behavior
3. bot internal create endpoint connectivity
4. safe dry-run extraction call path if enabled

## Rollback plan

Fast rollback options:

1. disable create via env flag
2. disable provider calls via env flag
3. disable group usage via env flag
4. scale bot service down to zero if required

Main site must keep working even if the bot is fully disabled.

## Production-quality rollout order

1. local dev with Telegram sandbox bot
2. staging or isolated prod service with webhook secret
3. private DM-only beta
4. private group beta
5. public Telegram rollout

Do not start with open group support.

## Success criteria for Stage 4

This stage is complete when:

1. bot runtime is isolated
2. env and secret boundaries are explicit
3. health checks exist
4. smoke scripts exist
5. rollback can disable the bot without touching the web app
