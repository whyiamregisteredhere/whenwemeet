# Stage 0 - Product Contract and Non-Goals

## Objective

Define the exact user contract for the Telegram bot before code exists.

This stage prevents accidental scope creep and avoids building a second product inside chat.

## User stories

### Story A - Create from group chat

A user writes in a Telegram group:

- `@whenwemeetbot create a vote for next week after work`

The bot should:

1. acknowledge the request
2. extract what it can
3. ask only missing required questions
4. create the poll
5. post the participant link in the group
6. send the organizer link privately to the requester if possible

### Story B - Create from direct message

A user writes in a private Telegram chat:

- `Create a scheduling poll for Tue and Wed evening, 1 hour, Toronto timezone`

The bot should:

1. ask only for missing details
2. create the poll
3. provide both organizer and participant links
4. show a short summary

### Story C - Check status later

A user writes:

- `@whenwemeetbot status`
- `@whenwemeetbot show top times`

The bot should:

1. know which event in that thread/chat is being referenced
2. show response count and top candidate slots
3. avoid leaking organizer-only data in public chat

### Story D - Final result notification

Once the organizer locks a final time in the web app, the bot may later post:

- final time
- event timezone
- participant-facing result link if useful

This is optional for the first cut, but the architecture should support it.

## Final scope target

The final Telegram bot must support the same event-creation capability surface the web UI exposes.

That means the architecture must be able to represent:

- one-time events
- recurring events
- timezone changes
- duration changes
- any-time mode
- specific-times mode
- advanced settings already present in the web UI

This does **not** mean every feature should ship in the first public Telegram release.

## Phase 1 scope

### Supported intents

- create poll
- answer clarification questions
- show poll status
- show top times
- show final time once locked
- help / cancel current draft

### Required event inputs for Phase 1

Minimum event draft fields:

- title
- organizer timezone
- one-time date selection or date range
- duration
- time mode
  - any time in range
  - or simple specific-times selection

### Full create parity required after Phase 1

Later phases must add bot support for:

- recurring events
- weekday pattern selection
- all current create-time advanced settings that remain in the web UI
- event-creation combinations that the web UI already treats as valid

The bot must not become a permanently reduced create surface if the product decision is full parity.

### Default assumptions

If missing, the bot should prefer sane defaults instead of over-asking:

- event type: one-time
- duration: 60 minutes
- any-time mode if the user did not request exact slots
- date interpretation anchored to the organizer timezone

### Clarification prompts should ask only for these items when missing

1. timezone
2. duration
3. dates/date range
4. whether the user means any time or exact time windows

## Explicit non-goals for Phase 1

Do not implement in the first public Telegram release:

- participant voting from inside Telegram
- free-form organizer management workflows beyond status
- reminders
- share image generation inside Telegram
- Slack or Discord support in the same release

## Why phased rollout is still correct

The main product already works on the web. The bot should reduce friction to creation and discovery, not multiply complexity.

The moment the bot tries to mirror the full web UI without staging, you inherit:

- more ambiguity
- more bug surface
- more token cost
- more abuse surface
- more maintenance burden across platforms

So the correct interpretation is:

- full create parity is the end-state target
- staged rollout is the safety mechanism

## Success criteria for Stage 0

This stage is complete when the following are frozen:

1. final target is full create-time parity with the web UI
2. Phase 1 is explicitly narrower and safe
3. Phase 1 does not attempt in-chat voting
4. phased rollout rules are agreed
5. organizer and participant link safety rules are fixed
