# API Reference

WhenWeMeet API is a REST service for creating events, managing participants, and recording votes. All endpoints return JSON and support HTTPS only.

## Base URL

- **Local**: `http://localhost:8080`
- **Production**: `https://api.whenwemeet.io`

## Authentication

WhenWeMeet uses **URL-based and header-based authentication** with no persistent sessions.

### Organizer Authentication

1. Event organizer receives a passcode at event creation.
2. Include passcode in Authorization header for organizer endpoints:

```
Authorization: Bearer <organizer_passcode>
```

### Participant Authentication

1. Participant receives a token in the join link: `/events/{eventId}?p={participantId}&t={token}`
2. Include token in Authorization header for participant endpoints:

```
Authorization: Bearer <participant_token>
```

## Rate Limiting

- **Per IP**: 10 requests/minute for create/finalize operations, 30 requests/minute for votes
- **Per participant**: 100 requests/minute
- Limit headers in response:

```
X-RateLimit-Limit: 600
X-RateLimit-Remaining: 599
X-RateLimit-Reset: 1719619200
```

Over limit: HTTP 429 Too Many Requests.

## Error Responses

All errors return JSON with error code and message:

```json
{
  "error": "invalid_input",
  "message": "Event title must be 1-255 characters",
  "statusCode": 400
}
```

### Common Error Codes

| Code | Status | Meaning |
|------|--------|---------|
| `invalid_input` | 400 | Missing or malformed request body |
| `validation_error` | 400 | Business logic validation failed (e.g., date in past) |
| `not_found` | 404 | Event or participant not found |
| `unauthorized` | 401 | Invalid organizer passcode or participant token |
| `forbidden` | 403 | Participant trying to finalize (organizer-only action) |
| `conflict` | 409 | Duplicate action (e.g., vote on same slot twice) |
| `rate_limited` | 429 | Too many requests from this IP/participant |
| `internal_error` | 500 | Server error; see logs |

## Endpoints

### Events

#### Create Event

Create a new scheduling event with time slots.

```
POST /events
```

**Request**:

```json
{
  "title": "Q3 Planning Meeting",
  "description": "Discuss roadmap and resources",
  "eventType": "one_time",
  "date": "2026-08-15",
  "startTime": "09:00",
  "endTime": "17:00",
  "granularity": "30m",
  "timezone": "America/New_York",
  "organizerEmail": "organizer@example.com"
}
```

**Parameters**:

| Field | Type | Required | Notes |
|-------|------|----------|-------|
| `title` | string | yes | 1-255 characters |
| `description` | string | no | Plain text, 0-1000 chars |
| `eventType` | string | yes | `one_time` or `recurring` |
| `date` | string | yes (one_time) | ISO 8601: `2026-08-15` |
| `startTime` | string | yes | 24-hour format: `09:00` |
| `endTime` | string | yes | Must be after startTime |
| `granularity` | string | yes | `15m`, `30m`, `1h` |
| `timezone` | string | yes | IANA timezone: `America/New_York` |
| `recurringDays` | array | yes (recurring) | `["Mon", "Tue", ...]` for weekly recurrence |
| `recurringWeeks` | integer | no | Weeks to repeat (default 4) |
| `organizerEmail` | string | no | Contact info, not stored with event |

**Response** (201 Created):

```json
{
  "eventId": "evt_abc123def456",
  "organizer": {
    "passcode": "pass_xyz789",
    "joinLink": "https://whenwemeet.io/events/evt_abc123def456?organizer=pass_xyz789"
  },
  "participantLink": "https://whenwemeet.io/events/evt_abc123def456",
  "slots": [
    { "id": 0, "time": "2026-08-15T09:00:00Z", "votes": 0 },
    { "id": 1, "time": "2026-08-15T09:30:00Z", "votes": 0 }
  ],
  "createdAt": "2026-07-28T14:30:00Z"
}
```

**Errors**:
- 400: Invalid date (must be future), invalid timezone, missing required fields
- 429: Rate limited (10 creates/minute per IP)

---

#### Get Event

Fetch event details, slots, and vote counts. Returns different data for organizer vs. participant.

```
GET /events/{eventId}
```

**Headers**:

```
Authorization: Bearer <organizer_passcode>  (optional, shows more detail if organizer)
```

**Response** (200 OK):

```json
{
  "eventId": "evt_abc123def456",
  "title": "Q3 Planning Meeting",
  "description": "Discuss roadmap and resources",
  "eventType": "one_time",
  "date": "2026-08-15",
  "timezone": "America/New_York",
  "slots": [
    {
      "id": 0,
      "time": "2026-08-15T09:00:00Z",
      "votes": 3,
      "voters": ["Alice", "Bob", "Charlie"]  (organizer only)
    }
  ],
  "lockedAt": null,
  "finalizedSlots": [],
  "participantCount": 5,
  "createdAt": "2026-07-28T14:30:00Z",
  "updatedAt": "2026-07-28T15:45:00Z"
}
```

**Errors**:
- 404: Event not found

---

#### Delete Event

Organizer deletes event (marks as deleted, not hard-deleted).

```
DELETE /events/{eventId}
Authorization: Bearer <organizer_passcode>
```

**Response** (204 No Content):

Empty body.

**Errors**:
- 401: Invalid passcode
- 404: Event not found
- 403: Event already finalized

---

#### Finalize Event

Organizer locks final time and ends voting.

```
POST /events/{eventId}/finalize
Authorization: Bearer <organizer_passcode>
```

**Request**:

```json
{
  "selectedSlots": [0, 1],
  "message": "We'll meet 9:00-10:30 AM"
}
```

**Parameters**:

| Field | Type | Required | Notes |
|-------|------|----------|-------|
| `selectedSlots` | array | yes | Slot indices (empty array allowed) |
| `message` | string | no | Final time display message |

**Response** (200 OK):

```json
{
  "eventId": "evt_abc123def456",
  "finalized": true,
  "finalizedSlots": [
    { "id": 0, "time": "2026-08-15T09:00:00Z" },
    { "id": 1, "time": "2026-08-15T09:30:00Z" }
  ],
  "message": "We'll meet 9:00-10:30 AM",
  "lockedAt": "2026-07-28T15:50:00Z"
}
```

**Errors**:
- 401: Invalid passcode
- 404: Event not found
- 409: Already finalized

---

### Participants

#### Join Event

Participant joins event. Returns participant token and event details.

```
POST /participants
```

**Request**:

```json
{
  "eventId": "evt_abc123def456",
  "name": "Alice"
}
```

**Parameters**:

| Field | Type | Required | Notes |
|-------|------|----------|-------|
| `eventId` | string | yes | Event ID from link |
| `name` | string | yes | 1-100 characters |

**Response** (201 Created):

```json
{
  "participantId": "part_xyz123",
  "token": "tok_secret456",
  "name": "Alice",
  "joinedAt": "2026-07-28T14:35:00Z",
  "joinLink": "https://whenwemeet.io/events/evt_abc123def456?p=part_xyz123&t=tok_secret456"
}
```

**Errors**:
- 400: Event ID missing, name empty or too long
- 404: Event not found
- 409: Already joined this event

---

#### Update Participant

Change participant name.

```
PATCH /participants/{participantId}
Authorization: Bearer <participant_token>
```

**Request**:

```json
{
  "name": "Alice Smith"
}
```

**Response** (200 OK):

```json
{
  "participantId": "part_xyz123",
  "name": "Alice Smith",
  "updatedAt": "2026-07-28T14:40:00Z"
}
```

**Errors**:
- 401: Invalid token
- 400: Name invalid

---

#### Record Vote

Participant votes on slots.

```
POST /participants/{participantId}/votes
Authorization: Bearer <participant_token>
```

**Request**:

```json
{
  "eventId": "evt_abc123def456",
  "slotIndices": [0, 1, 3]
}
```

**Parameters**:

| Field | Type | Required | Notes |
|-------|------|----------|-------|
| `eventId` | string | yes | Must match participant's event |
| `slotIndices` | array | yes | Slot IDs (0-based), empty to unvote |

**Response** (200 OK):

```json
{
  "participantId": "part_xyz123",
  "eventId": "evt_abc123def456",
  "slotIndices": [0, 1, 3],
  "voteCount": 3,
  "recordedAt": "2026-07-28T14:42:00Z"
}
```

**Errors**:
- 401: Invalid token
- 404: Participant or event not found
- 409: Event is finalized (no more votes)

---

#### Leave Event

Participant removes themselves from event.

```
DELETE /participants/{participantId}
Authorization: Bearer <participant_token>
```

**Response** (204 No Content):

Empty body.

**Errors**:
- 401: Invalid token
- 404: Participant not found

---

### Groups (Optional)

#### Create Group

Organizer groups events for easier management.

```
POST /groups
Authorization: Bearer <organizer_passcode>
```

**Request**:

```json
{
  "name": "Q3 Meetings",
  "description": "All Q3 planning sessions"
}
```

**Response** (201 Created):

```json
{
  "groupId": "grp_abc123",
  "name": "Q3 Meetings",
  "description": "All Q3 planning sessions",
  "events": [],
  "createdAt": "2026-07-28T14:30:00Z"
}
```

---

#### Add Event to Group

```
POST /groups/{groupId}/events
Authorization: Bearer <organizer_passcode>
```

**Request**:

```json
{
  "eventId": "evt_abc123def456"
}
```

**Response** (200 OK):

```json
{
  "groupId": "grp_abc123",
  "events": ["evt_abc123def456"]
}
```

---

## Webhook Events (Future)

Webhooks for event state changes are planned but not yet implemented. Check [docs/KNOWN_ISSUES.md](/docs/KNOWN_ISSUES.md) for status.

## Rate Limit Best Practices

1. **Poll sparingly**: Get event every 5-10 seconds, not 1 second
2. **Batch operations**: Vote on multiple slots in one POST, not separate requests
3. **Exponential backoff**: If 429 received, wait 2^n seconds before retry
4. **Cache locally**: Store event details in localStorage, validate against server

## SDK / Client Libraries

Currently, only the frontend uses the API directly. Server-side SDKs are not yet available. Open an issue if you'd like to build one.

## Changelog

- **v1.0.0** (2026-08-01): Initial release
  - Events (create, get, finalize, delete)
  - Participants (join, vote, update, leave)
  - Groups (create, add event)
  - Rate limiting via Cloudflare Workers
