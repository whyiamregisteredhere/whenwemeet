# Stage 9 - Internal Backend API Contract for Bot Integration

## Objective

Define the internal backend API contract that the Telegram bot uses.

This contract must:

- reuse current domain validation
- stay narrower than public endpoints
- support phased rollout and later full parity
- avoid leaking organizer secrets accidentally

## Design rules

1. Internal bot endpoints are authenticated with service auth, not organizer/participant auth.
2. Internal bot endpoints are versioned.
3. Responses are summary-oriented and redacted where needed.
4. The bot never writes directly to storage.
5. The bot does not bypass existing domain service validation.

## Base path

Recommended base path:

- `/internal/bot/v1`

## Auth

Required request header:

- `Authorization: Bearer <BOT_INTERNAL_API_TOKEN>`

Optional additional hardening:

- source IP allowlisting where practical
- request-id header propagation
- mTLS later if desired

## Endpoint 1 - Create event

### Route

- `POST /internal/bot/v1/events/create`

### Purpose

Create an event from a normalized bot draft.

### Request shape

```json
{
  "request_id": "uuid",
  "platform": "telegram",
  "requester": {
    "platform_user_id_hash": "...",
    "chat_id_hash": "...",
    "chat_type": "private|group|supergroup"
  },
  "draft": {
    "title": "Team sync",
    "event_type": "one_time",
    "event_timezone": "America/Toronto",
    "slot_duration_minutes": 60,
    "allow_if_needed": true,
    "anonymous_mode": false,
    "require_contact": false,
    "contact_label": "",
    "require_comment": false,
    "comment_label": "",
    "access_passcode": "",
    "expiration_days": 14,
    "any_time": true,
    "one_time_dates": ["2026-06-10", "2026-06-11"],
    "recurring_weekdays": [],
    "daily_start_time": "17:00",
    "daily_end_time": "21:00",
    "proposed_slots": [],
    "custom_slug": ""
  }
}
```

### Notes

- `draft` must be designed to expand to full parity.
- Phase 1 may reject unsupported recurring/advanced combinations with a clear bot-safe error code.

### Response shape

```json
{
  "event": {
    "slug": "abc123",
    "event_type": "one_time",
    "title": "Team sync",
    "event_timezone": "America/Toronto",
    "is_locked": false,
    "expires_at": "2026-06-20T00:00:00Z"
  },
  "links": {
    "participant_url": "https://whenwemeet.io/e/abc123",
    "organizer_url": "https://whenwemeet.io/e/abc123?organizer_token=..."
  },
  "summary": {
    "date_summary": "Jun 10-11",
    "time_summary": "Any time between 5:00 PM and 9:00 PM",
    "duration_summary": "60 minutes"
  }
}
```

### Error codes

Recommended stable machine codes:

- `unsupported_phase_scope`
- `invalid_draft`
- `invalid_timezone`
- `invalid_duration`
- `invalid_dates`
- `invalid_recurring_pattern`
- `invalid_custom_slug`
- `custom_slug_taken`
- `bot_rate_limited`
- `internal_auth_failed`
- `internal_create_failed`

## Endpoint 2 - Status summary

### Route

- `GET /internal/bot/v1/events/:slug/status`

### Purpose

Return a chat-safe event summary.

### Query params

Optional:

- `view=summary`

### Response shape

```json
{
  "event": {
    "slug": "abc123",
    "title": "Team sync",
    "event_timezone": "America/Toronto",
    "is_locked": false
  },
  "responses": {
    "participant_count": 4
  },
  "top_slots": [
    {
      "slot_start_utc": "2026-06-10T23:00:00Z",
      "slot_end_utc": "2026-06-11T00:00:00Z",
      "label": "Wed 7:00 PM - 8:00 PM",
      "available_count": 2,
      "if_needed_count": 1,
      "cannot_make_count": 0
    }
  ],
  "locked": {
    "final_label": "",
    "final_result_url": ""
  }
}
```

### Privacy rule

This endpoint must not return:

- participant names
- contact values
- organizer notes
- organizer edit links

## Endpoint 3 - Top slots only

### Route

- `GET /internal/bot/v1/events/:slug/top-slots`

### Purpose

Small response used when the bot only needs ranking text.

### Response shape

A reduced form of status summary containing only ranked slots and locked status.

## Endpoint 4 - Organizer link claim

### Route

- `POST /internal/bot/v1/events/:slug/claim-organizer-link`

### Purpose

Allow safe recovery of organizer link when DM delivery fails.

### Request shape

```json
{
  "request_id": "uuid",
  "platform": "telegram",
  "requester": {
    "platform_user_id_hash": "...",
    "chat_id_hash": "..."
  },
  "claim_token": "opaque-short-lived-token"
}
```

### Response shape

```json
{
  "organizer_url": "https://whenwemeet.io/e/abc123?organizer_token=...",
  "expires_at": "2026-06-06T20:00:00Z"
}
```

### Security notes

- claim token must be short-lived
- claim token must be single-use
- claim token must be bound to requester identity where possible

## Endpoint 5 - Bot event registration

### Route

- `POST /internal/bot/v1/events/:slug/register-chat-context`

### Purpose

Associate the created event with Telegram chat/thread context for future `/status` calls.

### Response

- simple acknowledgement

## Auth failure behavior

All bot-internal routes must return:

- `401` or `403`
- stable machine code
- no secret detail leakage

## Observability requirements

Each request should log:

- request id
- route
- outcome
- duration
- platform
- hashed requester/chat identifiers
- machine error code where applicable

Do not log raw organizer links or raw passcodes.

## Compatibility rule

If the bot and backend drift, the backend must reject unsupported fields explicitly rather than silently ignore them.

This is critical for parity rollout safety.
