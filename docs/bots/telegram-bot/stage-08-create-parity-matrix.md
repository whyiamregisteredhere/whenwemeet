# Stage 8 - Web Create to Telegram Create Parity Matrix

## Objective

Map every create-time capability currently supported by the web product to a Telegram bot representation.

This is the source of truth for parity work.

## Principles

- Parity means the bot can express the same valid create-time outcomes as the web UI.
- Parity does not mean the bot must ask about every field by default.
- Advanced fields should only be asked when requested, implied, or required.
- The bot should reuse the backend create contract, not invent a second meaning for event creation.

## Current create contract inventory

Derived from:

- `/Users/yube/git/when2plan/frontend/src/pages/CreateEventPage.tsx`
- `/Users/yube/git/when2plan/backend-go/internal/service/service.go`
- `/Users/yube/git/when2plan/backend-go/internal/models/models.go`

## Field matrix

| Web create capability | Backend field(s) | Meaning in current product | Telegram representation | Default behavior | Clarification trigger | Phase | Guardrail notes |
|---|---|---|---|---|---|---|---|
| Title | `title` | Optional event title | free text title | `Untitled event` if omitted by backend | ask only if request is too vague and title helps clarity | 1 | limit length, strip control chars |
| Event type | `event_type` | `one_time` or `recurring` | explicit event-type dimension in draft | assume `one_time` if not implied | ask if recurrence is ambiguous | 1 for one-time, 2 for recurring | must not let provider invent unsupported type |
| Event timezone | `event_timezone` | canonical timezone for scheduling logic | timezone field | required before create | ask if missing or weakly inferred | 1 | validate against supported tz list |
| Slot duration | `slot_duration_minutes` | event duration in minutes | duration field | default `60` for bot Phase 1, backend default `30` if omitted elsewhere | ask if critical ambiguity remains | 1 | enforce backend min/max/increment |
| Allow if needed | `allow_if_needed` | enables can / if-needed / can't-make voting model | boolean capability, likely always true to match web create behavior | true | no clarification unless future product changes | 1 | deterministic, not LLM-decided |
| Anonymous mode | `anonymous_mode` | participants may vote without name | boolean advanced field | false unless explicitly requested | ask only if user asks for anonymous responses or no names | 2 | affects join gating and privacy |
| Require contact | `require_contact` | participant must provide contact value | boolean advanced field | false | ask only if user explicitly wants contact requirement | 2 | requires public-chat privacy-safe summary behavior |
| Contact label | `contact_label` | label for required contact field | optional string advanced field | backend/default label if omitted | ask only if require_contact is true and no label provided | 2 | limit length and strip unsafe text |
| Require note/comment | `require_comment` | participant must provide organizer-facing note | boolean advanced field | false | ask only if explicitly requested | 2 | affects join flow complexity |
| Comment label | `comment_label` | label for required note field | optional string advanced field | backend/default label if omitted | ask only if require_comment is true and label omitted | 2 | limit length |
| Access passcode | `access_passcode` | voters must know passcode to join | optional advanced field | unset | ask only if explicitly requested | 2 | do not echo passcode back into public chat |
| Expiration window | `expiration_days` | delete event after N days | advanced field | `14` days | ask only if explicitly requested | 2 | enforce allowed options |
| One-time dates | `one_time_dates` | specific calendar dates | list of dates | required for one-time | ask until clear | 1 | max 10 days on current web flow |
| Recurring weekdays | `recurring_weekdays` | weekly pattern days | weekday list | default workweek only if product wants helpful assumption; safer to ask | ask whenever event is recurring and weekdays absent | 2 | deterministic mapping from language to weekday set |
| Any-time mode | `any_time` + `daily_start_time` + `daily_end_time` | participants may vote anywhere in range | explicit time mode | if user does not ask for exact slots, prefer any-time | ask if request does not imply any-time vs exact-time | 1 | range must remain valid |
| Specific-times mode | `proposed_slots` | organizer preselects exact candidate slots | structured slot list | not default unless user asks for exact times or provides explicit windows | ask if exactness is implied but incomplete | 1 simple, 2 complex recurring parity | slot count must be capped |
| Visible daily start | `daily_start_time` | first allowed start in any-time mode | range start | default policy if omitted | ask when user gives vague part-of-day insufficient for safe mapping | 1 | strict HH:MM validation |
| Visible daily end | `daily_end_time` | end boundary in any-time mode | range end | default policy if omitted | ask when needed | 1 | must be after start |
| Custom slug | `custom_slug` | custom share URL | optional advanced field | unset | ask only if explicitly requested | 2 | availability check must be deterministic and rate-limited |
| Background image data | `background_image_data_url` | currently part of backend contract, not part of practical bot scope | none for Telegram | unsupported in bot | never ask | out of scope | should remain unsupported unless product adds a clear chat UX |

## Derived parity rules

### Rule 1 - Exact slots vs any-time must be explicit in bot state

The bot cannot rely on vague natural language alone. It must normalize requests into:

- `time_mode = any_time`
- or `time_mode = specific_slots`

### Rule 2 - Recurring parity must not reuse one-time heuristics blindly

Recurring events require:

- weekday extraction
- stable reference-date mapping
- specific handling for phrases like `every Tue/Thu`, `weekdays`, `weekends`, `Mon-Wed`

### Rule 3 - Advanced fields belong behind progressive clarification

Even with full parity, the bot should not ask about:

- passcode
- expiration
- anonymous mode
- contact label
- comment label
- custom slug

unless:

- user explicitly asks
- or the chosen flow requires them

### Rule 4 - Some web defaults are not bot defaults

The backend default duration is `30m`, but the bot may choose `60m` as its conversational default if that produces a better first-use outcome.

Any such difference must be intentional and documented.

## Recommended phase mapping

### Phase 1

- one-time
- title
- timezone
- duration
- one-time dates
- any-time mode
- simple specific-times mode
- status preview

### Phase 2

- recurring events
- weekday extraction / recurrence phrasing
- advanced field parity:
  - anonymous mode
  - contact requirement + label
  - comment requirement + label
  - passcode
  - expiration
  - custom slug

## Parity test requirement

Add future parity tests that prove:

1. a valid web-create payload can be represented by a bot draft for supported phases
2. bot-created payloads are accepted by the same backend validation rules
3. advanced fields do not leak sensitive values in group-chat responses
4. recurring language maps to valid deterministic recurring payloads

## Missing or deferred parity areas

Currently deferred intentionally:

- background image payloads
- any future monetization-only or experiment-only create fields

If those ever become core web create fields, revisit this matrix.
