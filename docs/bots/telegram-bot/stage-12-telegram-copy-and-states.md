# Stage 12 - Telegram Copy and State Inventory

Last updated: 2026-06-06

## Objective

Define the exact user-facing states and copy inventory for the Telegram adapter.

This document exists to keep the bot predictable, short, and trustworthy.
The bot should sound like a scheduling tool, not a generic assistant.

## Copy principles

- one action per message where possible
- one clarification at a time
- no marketing language
- no provider-explanatory language
- no hidden assumptions presented as facts
- organizer-control links stay out of shared chats unless the chat is private

## State inventory

### State 1 - Group mention, no usable scheduling intent

#### Trigger

- user tags the bot but provides no meaningful request
- example: `@whenwemeetbot help` in a noisy group

#### Bot action

- explain what the bot can do
- give one short example
- do not start a draft

#### Group copy

```text
I can create a scheduling poll here.

Try something like:
@whenwemeetbot create a vote for next week after 6pm
```

### State 2 - Group mention with partial valid intent

#### Trigger

- request has intent but is missing required fields
- example: `@whenwemeetbot make a poll for next week`

#### Bot action

- create draft
- ask one missing field only

#### Group copy examples

Missing timezone:

```text
What timezone should I use for this poll?
Example: America/Toronto
```

Missing duration:

```text
How long is each session?
Example: 60 minutes
```

Missing one-time dates:

```text
Which days should I include?
Example: Jun 10 and Jun 12
```

### State 3 - Group mention with enough information to create

#### Trigger

- draft is complete and valid

#### Bot action

- create event through internal backend API
- post participant link in group
- DM organizer link if possible

#### Group copy

```text
Poll created.
Vote here: {participant_url}

Timezone: {timezone}
{date_summary}
{time_summary}
Duration: {duration_summary}
```

#### Private DM copy

```text
Your poll is ready.

Organizer link:
{organizer_url}

Participant link:
{participant_url}
```

### State 4 - Group create succeeded, DM delivery succeeded

#### Trigger

- organizer link sent privately

#### Group copy addendum

```text
I sent the organizer link to you privately.
```

### State 5 - Group create succeeded, DM delivery failed

#### Trigger

- bot cannot DM requester

#### Bot action

- do not post organizer link in the group
- issue claim instruction

#### Group copy

```text
Poll created.
Vote here: {participant_url}

I could not send you the organizer link privately.
Start a private chat with me, then send /claim {claim_code}
```

#### Private claim success copy

```text
Here is your organizer link:
{organizer_url}
```

### State 6 - Private chat create flow

#### Trigger

- requester starts in DM

#### Bot action

- same clarification logic
- organizer link may be returned in the same chat

#### DM create success copy

```text
Poll created.

Organizer link:
{organizer_url}
Participant link:
{participant_url}

{date_summary}
{time_summary}
Duration: {duration_summary}
```

### State 7 - Status request, open poll with no votes

#### Trigger

- `/status` or status request against a known event

#### Copy

```text
No one has voted yet.
Share this link with participants:
{participant_url}
```

### State 8 - Status request, open poll with votes

#### Copy

```text
Current status for {title}

Responses: {participant_count}
Top times:
1. {slot_1}
2. {slot_2}
3. {slot_3}
```

### State 9 - Status request, locked poll

#### Copy

```text
{title} is finalized.
Final time: {final_label}
```

### State 10 - Cancel draft

#### Trigger

- `/cancel`

#### Copy

```text
Draft canceled.
Start again anytime by tagging me with a scheduling request.
```

### State 11 - Unsupported request

#### Trigger

- request is out of scope
- examples:
  - asking bot to vote for people
  - asking bot to finalize event from Phase 1
  - asking for unrelated tasks

#### Copy

```text
I can help create scheduling polls and show poll status.
I cannot do that action here.
```

### State 12 - Abuse or prompt-style oversized request

#### Trigger

- prompt exceeds caps or violates intent policy

#### Copy

```text
That request is too large or too broad for the bot.
Please send a shorter scheduling request.
```

### State 13 - Clarification loop cap hit

#### Trigger

- requester keeps answering vaguely

#### Copy

```text
I still do not have enough clear information to create the poll.
Please send the dates, timezone, and duration in one message.
```

### State 14 - Backend create failure

#### Trigger

- validated draft fails at backend create endpoint

#### Copy

```text
I could not create that poll right now.
Please try again in a moment.
```

### State 15 - Rate limited

#### Trigger

- per-user or per-chat limit reached

#### Copy

```text
You are sending requests too quickly.
Please wait a moment and try again.
```

## State-to-command mapping

| State | Primary trigger | Channel | Action class |
|---|---|---|---|
| 1 | mention with no scheduling intent | group/private | help |
| 2 | incomplete draft | group/private | clarify |
| 3 | valid draft | group | create |
| 4 | valid draft + DM ok | group + DM | create |
| 5 | valid draft + DM fail | group | create + claim |
| 6 | valid draft in DM | private | create |
| 7 | status, no votes | group/private | status |
| 8 | status, votes present | group/private | status |
| 9 | status, locked | group/private | status |
| 10 | cancel | group/private | cancel |
| 11 | unsupported action | group/private | reject |
| 12 | input abuse | group/private | reject |
| 13 | clarification cap | group/private | reject |
| 14 | backend failure | group/private | failure |
| 15 | rate limit | group/private | reject |

## First-release readiness

This stage is ready for implementation when:

1. every Phase 1 user state has one canonical copy block
2. group vs DM behavior is explicit
3. organizer-link privacy behavior is explicit
4. claim-flow wording exists before code is written

## Current readiness

- Status: ready for implementation
- Blocking gaps: none
- Follow-on refinement expected: localized copy, button labels, richer previews
