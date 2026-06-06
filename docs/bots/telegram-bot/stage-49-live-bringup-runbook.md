# Stage 49 - Live Bring-Up Runbook

Status: partial  
Readiness: ready for a real operator once secrets and public routing exist

## Purpose

Turn the existing Telegram bot code and operator scripts into a repeatable live bring-up sequence with minimal guesswork.

This runbook assumes:

- `deploy/.env.bot` exists locally with real values
- the isolated bot VM is reachable over SSH
- `BOT_PUBLIC_BASE_URL` already points at the public HTTPS hostname intended for the bot

## Preconditions

Before doing anything else:

1. verify the env file locally
2. deploy the bot runtime
3. verify the public surface
4. only then register the Telegram webhook

Do not register the webhook first. Telegram will start pushing traffic immediately, and a bad public surface creates noisy false failures.

## Required local files

- `deploy/.env.bot`
- `~/.ssh/when2plan_ed25519`

## Required env values

These must be present and non-placeholder:

- `TELEGRAM_WEBHOOK_SECRET`
- `TELEGRAM_BOT_TOKEN`
- `BOT_BACKEND_BASE_URL`
- `BOT_BACKEND_TOKEN`
- `BOT_OPS_TOKEN`
- `BOT_CLAIM_SECRET`
- `BOT_PUBLIC_BASE_URL`

## Safe bring-up order

### 1. Validate bot env

```bash
./tools/validate_bot_env.sh --env-file deploy/.env.bot --require-public-url
```

Expected:

- exits `0`
- reports `Bot env validation passed`

### 2. Build bot locally

```bash
./tools/build_bot_gateway.sh
```

Expected:

- tests pass
- TypeScript build passes

### 3. Deploy isolated bot runtime

```bash
./tools/deploy_bot_gateway.sh --env-file deploy/.env.bot
```

By default this now runs the full local preflight before syncing the release:

```bash
./tools/preflight_bot_gateway.sh --env-file deploy/.env.bot
```

Expected:

- remote loopback health passes
- public verification passes unless explicitly skipped

### 4. Verify public surface directly

```bash
./tools/verify_bot_public_surface.sh --env-file deploy/.env.bot
```

Expected:

- `healthz` reachable
- `readyz` reachable
- `config_issues` is empty
- `ops_ready` is `true`
- `claim_recovery_ready` is `true`
- public `/telegram/webhook` rejects unauthorized requests with `401`
- public `/ops/telegram/events/.../status-preview` rejects unauthorized requests with `401`

### 5. Register webhook and commands

One-command path:

```bash
./tools/bootstrap_telegram_bot.sh --env-file deploy/.env.bot
```

Manual path:

```bash
./tools/set_telegram_webhook.sh
./tools/register_telegram_commands.sh
```

Expected:

- webhook URL matches `BOT_PUBLIC_BASE_URL/telegram/webhook`
- Telegram commands register successfully

### 6. Inspect webhook state

```bash
./tools/get_telegram_webhook_info.sh
```

Check:

- `url` is correct
- `pending_update_count` is not climbing unexpectedly
- `last_error_message` is empty or absent

## First live smoke

Use Telegram after bootstrap:

1. DM the bot:
   - `/create team sync next week America/Toronto 60 minutes evening`
2. verify:
   - poll created response
   - organizer link shown in DM
3. in a group:
   - mention the bot with a simple create request
4. verify:
   - participant link is posted publicly
   - organizer recovery still works if DM is unavailable

## Failure triage

### `validate_bot_env.sh` fails

Cause:

- missing required env key
- placeholder value
- invalid `BOT_PUBLIC_BASE_URL`

Action:

- fix `deploy/.env.bot`

### `deploy_bot_gateway.sh` loopback health fails

Cause:

- bad remote Node runtime
- bad systemd unit
- broken env on VM

Action:

- inspect:
  - `./tools/bot_gateway_remote_status.sh`

### `verify_bot_public_surface.sh` fails

Cause:

- DNS
- TLS
- reverse proxy
- firewall
- public hostname not routed to bot service

Action:

- fix public ingress before registering webhook

### `set_telegram_webhook.sh` fails verification

Cause:

- Telegram accepted call but stored a different URL
- stale webhook state

Action:

- inspect with:
  - `./tools/get_telegram_webhook_info.sh`
- if needed:
  - `./tools/delete_telegram_webhook.sh`
  - rerun webhook setup

### `readyz` has `config_issues`

Cause:

- runtime is alive but not truly ready

Action:

- do not point Telegram at the service yet
- fix env or provider config first

## Recommended first production mode

For first public rollout:

- keep `BOT_AI_PROVIDER=disabled` or tightly controlled
- keep deterministic parsing as the default
- only enable provider extraction after observing real request quality

## Rollback

If live behavior is bad:

1. delete webhook
2. stop using the bot publicly
3. leave main site unaffected

Commands:

```bash
./tools/rollback_bot_gateway.sh --delete-webhook
```

The bot runtime is intentionally isolated so rollback should not touch the main product.
