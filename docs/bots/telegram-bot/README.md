# Telegram Bot Program for whenwemeet.io

Last updated: 2026-06-06

## Goal

Add a Telegram bot that lets users create and track scheduling polls from chat without weakening the existing web product.

The bot should:

1. accept a natural-language request in Telegram
2. ask only the minimum follow-up questions needed to create a valid event
3. create the event using the existing backend contract
4. send the organizer link privately to the requester when possible
5. post the participant voting link in the chat
6. optionally post status previews and final locked time back into Telegram

## Product principles

- Preserve the current web hot path. The bot is an acquisition and orchestration surface, not a replacement UI.
- End-state target: the bot must be able to express the same create-time functionality the web UI supports.
- Rollout should still be phased. Production-safe staged delivery matters more than feature parity on day one.
- Favor structured clarification over free-form chat magic.
- Treat token usage, prompt abuse, and write abuse as first-class threats.
- Build one reusable bot core first, then thin platform adapters.

## Why Telegram first

Telegram is the best first platform because it has:

- simple bot setup
- clean DM and group-chat patterns
- low platform overhead compared with Slack
- fewer installation and permission headaches than Slack
- enough primitives for buttons, deep links, and follow-up questions

Discord should reuse the same core later. Slack should come last.

## Scope target

Final target scope:

- one-time events
- recurring events
- timezone selection
- duration selection
- any-time mode
- specific-times mode
- advanced create settings that exist in the web UI
  - passcode
  - contact requirement
  - note/comment requirement
  - custom slug if retained in web UI
  - expiration if exposed in web UI
  - anonymous mode and related create controls

## Recommended phased delivery

Phase 1 should support:

- one-time polls only
- explicit timezone required
- explicit duration required
- date range or explicit dates
- any-time or simple specific-times selection
- organizer link delivery
- participant link delivery
- status summary preview

Phase 1 should not try to support:

- full in-chat voting
- reminders
- editing every event property from chat
- natural-language finalization actions

Phase 2 should add:

- recurring event creation
- weekday-based recurring clarification
- full create-surface advanced-setting parity
- stronger status summaries for advanced event types

## Program map

- [Stage 0 - Product Contract and Non-Goals](./stage-00-product-contract.md)
- [Stage 1 - Architecture and Data Model](./stage-01-architecture.md)
- [Stage 2 - Guardrails and Threat Model](./stage-02-guardrails.md)
- [Stage 3 - Telegram V1 Build Plan](./stage-03-telegram-v1.md)
- [Stage 4 - Deployment and Operations](./stage-04-deployment-ops.md)
- [Stage 5 - Rollout, Metrics, and Discord Reuse](./stage-05-rollout-and-discord.md)
- [Stage 6 - Concrete Work Breakdown](./stage-06-work-breakdown.md)
- [Stage 7 - Phase Execution Matrix](./stage-07-phase-execution-matrix.md)
- [Stage 8 - Create Parity Matrix](./stage-08-create-parity-matrix.md)
- [Stage 9 - Internal Backend API Contract](./stage-09-internal-api-contract.md)
- [Stage 10 - Bot Gateway Scaffold](./stage-10-bot-gateway-scaffold.md)
- [Stage 11 - Plan Audit](./stage-11-plan-audit.md)
- [Stage 12 - Telegram Copy and State Inventory](./stage-12-telegram-copy-and-states.md)
- [Stage 13 - Phrase-to-Meaning Mapping Catalog](./stage-13-phrase-mapping-catalog.md)
- [Stage 74 - Multilingual Normalization Design](./stage-74-multilingual-normalization.md)

## Implementation progress

| Stage | Purpose | Status | Readiness |
|---|---|---|---|
| Stage 12 | Telegram copy and state inventory | complete | ready for implementation |
| Stage 13 | Phrase-to-meaning mapping catalog | complete | ready for implementation |
| Stage 14 | Internal backend contract implementation | partial | create/status/top-slots wired; claim flow still pending |
| Stage 15 | Bot-gateway scaffold implementation | partial | deterministic flow, claim recovery, guarded provider fallback, retention, and dedupe working |
| Stage 16 | Local runtime and smoke wiring | partial | local start and health/smoke path working |
| Stage 17 | Telegram operator API wiring | partial | webhook and command scripts ready for real token use |
| Stage 18 | Bot kill switches and runtime narrowing | partial | create/provider/group kill switches wired and test-covered |
| Stage 19 | Remote bot runtime deploy | partial | isolated systemd deploy script wired for VM rollout |
| Stage 20 | Weekly recurring poll support | partial | recurring weekday extraction and clarification wired |
| Stage 21 | Event-to-chat context registration | partial | create path now registers Telegram chat context best-effort |
| Stage 22 | Claim flow hardening | partial | secure claim code generation and invalid-claim feedback wired |
| Stage 23 | Exact-slot create support | partial | explicit date-time and weekday-time specific-slots wired |
| Stage 24 | Deterministic advanced create flags | partial | anonymous/contact/note/passcode/slug/expiration parsing wired |
| Stage 25 | Richer Telegram status and top summaries | partial | distinct /status and /top flows with safer errors wired |
| Stage 26 | Deterministic title extraction | partial | quoted and named title extraction wired into create flow |
| Stage 27 | Reply-context title hints | partial | replied message text can seed poll title safely |
| Stage 28 | First-class /create command support | partial | slash-command create path now uses the same draft engine |
| Stage 29 | Provider timeout and schema hardening | partial | provider calls are time-bounded and extracted intent is sanitized |
| Stage 30 | Structured webhook observability | partial | request IDs and webhook outcome logs wired |
| Stage 31 | Richer readiness diagnostics | partial | /readyz now exposes provider state and kill switches |
| Stage 32 | Smoke coverage for readiness contract | partial | smoke_bot_gateway now checks readyz metadata shape |
| Stage 33 | Reply-aware status lookup | partial | /status and /top can resolve slug from reply or pasted poll URL |
| Stage 34 | Env-gated live provider smoke | partial | dedicated smoke script for real provider extraction added |
| Stage 35 | Config-backed provider input ceiling | partial | aiProviderInputChars now actually controls extraction eligibility |
| Stage 36 | Local chat event context registry | partial | bot can resolve the latest chat poll without an explicit slug and reuse the context later for proactive updates |
| Stage 37 | Thread-aware Telegram event context | partial | latest-poll lookup now scopes correctly inside Telegram topics instead of only at whole-chat level |
| Stage 38 | Authenticated Telegram status-preview post path | partial | bot can post a fresh status preview back into the stored chat context through a narrow ops-only endpoint |
| Stage 39 | Smoke coverage for Telegram ops surface | partial | smoke_bot_gateway now asserts the ops-only preview endpoint stays unauthorized by default |
| Stage 40 | Operator script for Telegram status preview posting | partial | reproducible wrapper added for posting status or top-times previews through the ops endpoint |
| Stage 41 | Encrypted stateless Telegram claim recovery | partial | organizer-link recovery no longer depends on local claim files and survives restarts without exposing raw organizer data in group-visible tokens |
| Stage 42 | Readiness diagnostics for recovery and ops | partial | /readyz now exposes whether encrypted claim recovery and the ops token are actually configured |
| Stage 43 | Bot env validation and deploy parity | partial | start and deploy tooling now enforce BOT_CLAIM_SECRET and BOT_OPS_TOKEN and no longer reference the removed claim file path |
| Stage 44 | Runtime config validation in process | partial | /readyz now fails on missing critical bot config and startup logs surface misconfiguration even without the shell wrappers |
| Stage 45 | Telegram operator script parity | partial | webhook and command registration now reuse bot env validation and the registered command copy matches the current bot behavior |
| Stage 46 | Webhook registration verification | partial | set_telegram_webhook now confirms Telegram stored the expected webhook URL instead of assuming success from the initial API call |
| Stage 47 | Public bot surface verification | partial | deploy path can now verify BOT_PUBLIC_BASE_URL health and readiness before webhook registration |
| Stage 48 | One-command Telegram bootstrap sequence | partial | operator wrapper now chains env validation, public verification, webhook registration, and command registration in the safe order |
| Stage 49 | Live bring-up runbook | partial | step-by-step operator runbook added for safe first production activation and rollback |
| Stage 50 | Remote inspect and rollback wrappers | partial | operators now have reproducible scripts for remote status/log inspection and clean bot rollback |
| Stage 51 | Public auth-surface verification | partial | public verification now confirms webhook and ops endpoints reject unauthorized requests before activation |
| Stage 52 | Local preflight wrapper | partial | one-command local preflight now validates env and runs a reproducible bot build/test sequence |
| Stage 53 | Dry-run Telegram activation path | partial | webhook verification and bootstrap scripts can now print the exact activation sequence without hitting Telegram or the public host |
| Stage 54 | Local end-to-end bot smoke | partial | a fake-backend and fake-Telegram smoke now exercises create, duplicate-delivery idempotence, same-user cross-topic draft isolation, DM delivery, claim recovery, thread-scoped context resolution, topic no-root-fallback, chat-context registration, and status preview without external services |
| Stage 55 | Bot confidence bundle | partial | one command now runs bot unit tests, TypeScript build, and the local end-to-end smoke together |
| Stage 56 | Deploy path uses bot confidence bundle | partial | bot deploy now runs the bot confidence runner by default instead of only compiling the package |
| Stage 57 | Preflight includes activation rehearsal | partial | local preflight now runs the bot confidence bundle and a dry-run Telegram bootstrap sequence against the configured env |
| Stage 58 | Topic-scoped draft isolation | partial | conversation draft state is now scoped by chat, topic, and user so same-user drafts cannot collide across Telegram topics |
| Stage 59 | Deploy uses full preflight | partial | bot deploy now runs env validation, confidence checks, and dry-run activation rehearsal before remote sync |
| Stage 60 | Duplicate webhook idempotence | partial | duplicate Telegram create updates are now explicitly covered so they cannot create a second poll or send duplicate public output |
| Stage 61 | Backend bot seam handler coverage | partial | focused Go handler tests now cover bot chat-context acceptance and explicit claim-flow-not-ready behavior |
| Stage 62 | Backend bot read-path coverage | partial | focused Go handler tests now cover `/status` and `/top-slots` against real created events, participant votes, and locked final time state |
| Stage 63 | Backend bot missing-slug coverage | partial | focused Go handler tests now verify `/status` and `/top-slots` return clean 404 behavior for missing events |
| Stage 64 | Backend bot error-contract coverage | partial | focused Go handler tests now verify stable bot-internal error codes for invalid create payloads and invalid chat-context payloads |
| Stage 65 | Topic context no-root-fallback | partial | Telegram topic lookups now require topic-local context instead of silently inheriting a root-chat poll, preventing wrong-poll previews in unrelated topics and proving that path in the local smoke |
| Stage 66 | Malformed webhook body contract | partial | Telegram webhook handling now rejects invalid JSON with a stable 400 response after secret verification instead of falling into a generic internal-error path |
| Stage 67 | Telegram command username normalization | partial | Slash commands with Telegram bot suffixes, such as `/create@whenwemeetbot`, now behave like their plain command equivalents and keep empty create commands on the help path |
| Stage 68 | Tagged slash-command normalization | partial | Messages that tag the bot before a slash command, such as `@whenwemeetbot /status demo`, now route through the same command handling path as direct slash commands |
| Stage 69 | Provider smoke placeholder guard | partial | The live provider smoke now rejects placeholder OpenAI/OpenRouter keys before attempting any provider request, matching the stricter env validator |
| Stage 70 | Multilingual provider smoke matrix | partial | The live provider smoke can now run explicit scheduling prompts in English, Ukrainian, Russian, Hindi, Spanish, French, and Japanese and assert key extracted fields |
| Stage 71 | Provider key-shape validation | partial | Bot env validation and provider smoke now reject wrong-shaped OpenAI/OpenRouter keys before network use, catching copy/paste mistakes such as non-`sk-` OpenAI keys |
| Stage 72 | Clarification and provider-budget guardrails | partial | Wrong clarification answers now stay bounded by the clarification cap, and AI extraction budget is only spent when provider extraction is actually attempted |
| Stage 73 | Multilingual intent reachability guardrails | partial | Non-English scheduling phrases covered by the live provider smoke now reach provider extraction without `/create`, while multilingual spam remains capped by the extraction budget |
| Stage 74 | Multilingual normalization design | partial | Multilingual support now has an explicit canonical-schema design and rollout checklist: provider translates intent internally into normalized fields instead of producing translated prose or adding a separate translation step |
| Stage 75 | Direct and indirect create-intent coverage | partial | Bot tests now cover direct and indirect create asks for one or more dates, recurring weekdays, durations, time windows, and provider fallback, including a parser fix for date hyphens versus time ranges |
| Stage 76 | Advanced create-surface coverage | partial | Bot tests now cover the full advanced create surface from one request, including title, duration, start/end window, password/passcode, custom slug, expiration, anonymous mode, required contact, and required comment labels |

## Owner input required

The plan is designed to need minimal owner input. The only truly required inputs before implementation are:

1. Telegram bot token
2. LLM provider keys for initial production use
   - recommended first: OpenAI API key
   - supported later through provider abstraction: OpenRouter or another OpenAI-compatible provider
3. Production webhook public URL and secret values
4. Decision on whether organizer links must always be delivered by DM or may fall back to the originating chat when the chat is private

## Recommended implementation order

1. Stage 0
2. Stage 1
3. Stage 2
4. Stage 3
5. Stage 4
6. Stage 5

Do not skip Stage 2. Guardrails are part of core functionality, not polish.
