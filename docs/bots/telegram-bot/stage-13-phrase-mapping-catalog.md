# Stage 13 - Phrase-to-Meaning Mapping Catalog

Last updated: 2026-06-06

## Objective

Define deterministic interpretations for common scheduling phrases before implementing provider-assisted extraction.

The model may propose structure, but the bot must normalize to these rules or ask for clarification.

## Principles

- ambiguous date phrases must resolve relative to the chat message timestamp
- unclear phrases should trigger clarification, not hidden guesses
- recurring phrasing needs stricter handling than one-time phrasing
- part-of-day phrases map to defaults only when those defaults are documented here

## Reference assumptions

- all examples assume message timezone has not yet been fixed unless explicitly stated
- final create payload uses canonical timezone names, never raw abbreviations alone
- if timezone is unknown, date phrase interpretation may still be provisional but must not create until timezone is resolved

## One-time date phrase catalog

| Input phrase | Intended meaning | Deterministic normalization | Clarify? | Notes |
|---|---|---|---|---|
| today | current local calendar day | `one_time_dates=[today]` | yes if timezone missing | safe only with timezone |
| tomorrow | next local calendar day | `one_time_dates=[tomorrow]` | yes if timezone missing | safe only with timezone |
| this weekend | upcoming Saturday and Sunday | `one_time_dates=[sat,sun]` | yes if timezone missing | if already weekend, use next upcoming weekend, not past days |
| next week | next Monday through Sunday block | `one_time_dates=[next_mon..next_sun]` for any-time, or provisional date window | yes | do not guess exact times |
| next Tuesday | next calendar occurrence of Tuesday | one date | yes if timezone missing | |
| Tue and Wed | next occurrences of Tuesday and Wednesday in same upcoming window | two dates | yes if timezone missing | preserve order by date |
| Jun 10 and Jun 12 | exact stated dates | two dates | no if year inferable safely | if year omitted, use current year unless date already passed, then clarify or use next year only if product decides |
| 10/06 | locale-ambiguous numeric date | none | yes | reject hidden locale assumptions |
| sometime this month | too vague | none | yes | ask for dates or range |

## Recurring phrase catalog

| Input phrase | Intended meaning | Normalization | Clarify? | Notes |
|---|---|---|---|---|
| every Tuesday | weekly recurring on Tuesday | `event_type=recurring`, `recurring_weekdays=[tue]` | yes if timezone missing | |
| every Tue/Thu | weekly recurring Tue + Thu | recurring weekdays | yes if timezone missing | |
| weekdays | Monday-Friday recurring | recurring weekdays workweek | yes | safe shorthand |
| weekends | Saturday-Sunday recurring | recurring weekdays weekend | yes | |
| every other week | unsupported in first recurring version | none | yes / reject | do not pretend weekly parity exists |
| biweekly | ambiguous | none | yes | reject until recurrence model supports it |
| monthly | unsupported in current parity target | none | yes / reject | |

## Time-mode phrase catalog

| Input phrase | Meaning | Normalization | Clarify? | Notes |
|---|---|---|---|---|
| any time | wide window voting | `any_time=true` | yes if no visible range | ask for range if none implied |
| sometime after work | likely any-time within evening range | provisional `any_time=true` | yes | must ask what time window counts as after work |
| exact times only | organizer wants proposed slots | `any_time=false`, `proposed_slots[...]` | yes if slots missing | |
| pick from these times | exact slots | `any_time=false` | yes if slots incomplete | |

## Part-of-day mapping catalog

These mappings are allowed only when the product accepts opinionated defaults. If you do not want opinionated defaults, treat them as clarification triggers instead.

| Phrase | Default window | Clarify? | Notes |
|---|---|---|---|
| morning | `09:00-12:00` | recommended yes | could be user-specific |
| afternoon | `12:00-17:00` | recommended yes | |
| evening | `18:00-21:00` | recommended yes | currently the safest product copy is to restate assumed window |
| after work | `18:00-21:00` | yes | ask before create unless user confirmed |
| lunch | `12:00-13:00` | yes | too narrow to assume silently |

## Duration phrase catalog

| Input phrase | Normalization | Clarify? | Notes |
|---|---|---|---|
| 30 min | `30` | no | |
| 1 hour | `60` | no | |
| 90 minutes | `90` | no | |
| a couple hours | none | yes | too vague |
| quick sync | none | yes | do not map silently |

## Timezone phrase catalog

| Input phrase | Normalization | Clarify? | Notes |
|---|---|---|---|
| America/Toronto | canonical timezone | no | preferred format |
| EST | provisional only | yes | abbreviation ambiguous by season/location |
| London time | map to `Europe/London` | yes if high confidence threshold not met | allow via deterministic alias table |
| my time | none | yes | depends on Telegram context you do not have |

## Rejection / clarification catalog

Always clarify or reject these instead of guessing:

- locale-ambiguous numeric dates
- biweekly / every other week in first recurring implementation
- monthly recurrence
- phrases requiring participant-specific timezone inference
- giant pasted agendas where the scheduling request is not extractable under token budget
- multiple unrelated scheduling requests in one message

## Clarification ordering

When multiple fields are missing, ask in this order unless a stricter blocker applies:

1. timezone
2. one-time vs recurring
3. dates / weekdays
4. duration
5. any-time vs exact-times
6. advanced settings

Reason:

- timezone and recurrence affect date interpretation
- duration and time mode are easier once dates are known
- advanced settings should not interrupt the core path

## Readiness for implementation

This stage is ready when:

1. common phrases have deterministic handling or explicit clarification rules
2. unsupported recurrence language is explicitly rejected
3. clarification ordering is fixed before provider prompts are written
4. provider output can be checked against this catalog in tests

## Current readiness

- Status: ready for implementation
- Blocking gaps: none for Phase 1
- Known deferred scope: monthly and interval recurrence, locale-specific date parsing, richer natural-language ranges
