# Stage 3 - Telegram Build Plan: Phase 1 and Parity Path

## Objective

Build a production-safe Telegram integration in phases, starting with a safe first release and ending with full create-time parity.

## Recommended command surface

Support both mention-based and slash-style entry points, but implement slash commands explicitly.

Suggested commands:

- `/create <free text>`
- `/status`
- `/top`
- `/cancel`
- `/help`

Mention parsing can be added, but slash commands reduce ambiguity and abuse.

## Phase 1 conversation flow

### Flow A - `/create`

1. user sends:
   - `/create next week after work for 1 hour`
2. bot creates draft
3. extraction layer returns partial structured intent
4. deterministic validator computes missing fields
5. bot asks one clarification question at a time
6. once draft is valid, bot creates event
7. bot replies in chat with participant link
8. bot DMs organizer link to requester

### Flow B - `/status`

1. bot finds the latest event linked to that chat/thread
2. bot fetches compact event status from backend
3. bot posts:
   - response count
   - top candidate slots
   - locked time if finalized

### Flow C - `/cancel`

1. mark draft cancelled
2. clear active draft pointer
3. reply with a short confirmation

## Clarification strategy

Ask one question at a time.

Order:

1. timezone
2. date/date range
3. duration
4. time mode

Good:

- `Which timezone should I use for this poll?`

Bad:

- `I need your timezone, dates, duration, preferred windows, and whether this is recurring or one-time.`

## Suggested deterministic defaults

If user says `next week` but no timezone:

- ask timezone

If user gives dates and no duration:

- default to `60 minutes`
- mention the assumption in the summary before create

If user says `any time` implicitly:

- choose any-time mode with default visible range

If user says `Tuesday evening`:

- map to bounded evening window policy
- document that mapping centrally, for example:
  - evening = `17:00-21:00`

Do not let the provider invent these mappings ad hoc.

## Backend changes recommended

### Internal create endpoint

Add a backend endpoint for bot-safe creation.

Phase 1 input shape:

- `title`
- `event_type = one_time`
- `timezone`
- `selected_dates`
- `duration_minutes`
- `time_mode`
- `time_range` or `proposed_slots`
- bot metadata
  - `platform`
  - `requester_id_hash`
  - `chat_id_hash`

Output shape:

- `slug`
- `participant_link`
- `organizer_link`
- summary payload

Final parity input shape must later expand to include the full create contract, including:

- `event_type = recurring`
- weekday recurrence configuration
- any current advanced settings still supported by the web UI
- all create-time combinations accepted by the web form

### Compact status endpoint

Return only summary-safe data for chat previews:

- title
- response count
- locked status
- top slots summary
- final locked time summary

## Phase 2 parity expansion

After Phase 1 is stable, expand the conversation engine to support:

1. recurring event creation
2. weekday selection and recurrence phrasing
3. advanced create settings parity
4. richer summaries for advanced events before final create confirmation

Recommended recurring clarification order:

1. timezone
2. recurring vs one-time if ambiguous
3. weekday pattern
4. duration
5. any-time vs exact-time mode
6. advanced settings only if requested or implied

Recommended advanced-setting handling:

- keep deterministic parsing for booleans and enumerations
- expose them only after the core draft is understandable
- avoid dumping all advanced questions at once

## Telegram message UX

### Create success in group

Post:

- event title
- short explanation
- participant vote link
- short note that organizer link was sent privately if DM worked

### Create success in DM

Post:

- organizer link
- participant link
- short summary of timezone, dates, and duration

### Status preview format

Keep it compact.

Example:

- `3 responses so far`
- `Top times:`
- `Tue 7:00 PM - 8:00 PM (2 can make, 1 if needed)`
- `Wed 6:30 PM - 7:30 PM (2 can make)`

## Failure handling

### If DM delivery fails

Reply in group:

- `I created the poll, but I couldn't send your organizer link privately. Start a DM with me and send /claim to receive it.`

### If provider extraction fails

Reply:

- `I couldn't understand that well enough to create a poll safely. Try a shorter request or use the web app.`

### If backend create fails

Reply with a generic failure, not raw server details.

## Test plan for Phase 1

### Unit tests

- intent normalization
- missing-field computation
- clarification sequencing
- budget cutoff behavior
- organizer-link delivery decision logic

### Integration tests

- webhook payload ingest
- dedupe on repeated Telegram update delivery
- internal bot create endpoint
- status preview endpoint

### Abuse tests

- huge prompt rejected/truncated
- repeated create spam throttled
- non-scheduling prompts rejected
- organizer link never emitted into a group by default

### Manual checks

- group create
- DM create
- DM unavailable case
- timezone clarification
- status fetch after votes exist
- locked-event summary

## Success criteria for Stage 3

This stage is complete when:

1. a Telegram user can create a one-time poll from chat safely
2. recurring and advanced-setting parity are designed into the contracts, not bolted on later
3. participant link is posted safely
4. organizer link is delivered privately or via safe claim fallback
5. status preview works
6. abuse ceilings are enforced
