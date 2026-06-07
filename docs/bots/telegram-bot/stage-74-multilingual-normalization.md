# Stage 74 - Multilingual Normalization Design

## Objective

Support non-English Telegram scheduling requests without turning the bot into a translation assistant or general chat system.

## Decision

Use provider-assisted structured normalization, not a separate translation step.

The bot should:

- accept localized user text
- extract scheduling intent into the existing canonical bot schema
- validate and sanitize that schema deterministically
- ask clarifying questions using the current bot copy
- never expose provider-generated prose directly to users

## Why Not Translate First

Separate translation creates avoidable risk:

- doubles provider calls and token cost
- adds another prompt-injection surface
- can mistranslate dates, time ranges, or weekdays before extraction
- makes it harder to prove what the bot actually acted on

Instead, one extraction prompt should tell the provider to internally translate meaning into normalized fields.

## Canonical Schema

Provider output must normalize into app-owned fields only:

- `event_type`
- `timezone`
- `slot_duration_minutes`
- `one_time_dates`
- `recurring_weekdays`
- `time_mode`
- `daily_start_time`
- `daily_end_time`
- `proposed_slots`
- `anonymous_mode`
- `require_contact`
- `contact_label`
- `require_comment`
- `comment_label`
- `access_passcode`
- `custom_slug`
- `expiration_days`

User-facing free text may be preserved only for:

- `title`
- `contact_label`
- `comment_label`
- `custom_slug`
- `access_passcode`

Everything else must be normalized values, not translated sentences.

## Guardrails

- Deterministic parser runs first.
- Provider runs only when missing fields remain.
- Provider input is length-capped.
- Provider output is sanitized by allowlist.
- Unknown provider fields are discarded.
- Clarification loops are capped.
- Provider budget is charged only when extraction is attempted.
- Multilingual prompts still count against the same per-user extraction budget.

## Language Rollout

Current explicit-smoke coverage:

- English
- Ukrainian
- Russian
- Hindi
- Spanish
- French
- Japanese

Start with explicit-date prompts before vague relative dates.

Safe first pattern:

```text
Create a poll on 2026-06-10 from 18:00 to 20:00 Europe/Berlin, 60 minutes.
```

Avoid relying on locale-specific relative phrases until tests exist for:

- local weekday names
- date formats
- ambiguous day/month ordering
- local "evening" ranges
- non-Gregorian calendar wording

## Best Practices For Adding A Language

Add languages as a product and abuse-control decision, not as a blanket translation feature.

Each new language must have:

- at least one deterministic scheduling-intent keyword or phrase
- one live provider smoke case with ISO date, IANA timezone, duration, and explicit time window
- one route-level test proving the message reaches provider extraction without `/create`
- no new user-visible provider prose
- no extra provider call before normalization

Prefer adding languages in this order:

1. languages common in the target user base
2. languages with reliable date/time phrasing in short prompts
3. languages where ISO-date plus IANA-timezone prompts work consistently in live smoke

Defer broad natural-language support for a language until explicit prompts are stable.

## Test Strategy

For every supported language:

1. live provider smoke with explicit ISO date, IANA timezone, duration, and time window
2. route-level test that the language reaches provider extraction without `/create`
3. budget test proving repeated multilingual vague prompts cannot drain unlimited provider calls
4. sanitizer test proving prompt-injected or extra fields are ignored

## Production Behavior

If extraction is incomplete, ask the next missing-field question instead of guessing.

If repeated answers are invalid, stop at the clarification cap and direct the user to provide dates, timezone, and duration in one message or use the web app.
