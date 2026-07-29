# Architecture

WhenWeMeet is a lightweight group scheduling tool with a simple, scalable architecture optimized for mobile, low friction, and stateless operations.

## System Overview

```
┌─────────────────────────────────────────┐
│      Static Frontend Hosting            │
│  React + Vite + Tailwind                │
│  └─ /api/* routed to the API            │
└──────────────┬──────────────────────────┘
               │ HTTPS
┌──────────────┴──────────────────────────┐
│   Optional Edge Layer                   │
│  Rate limiting and request filtering    │
│  └─ /api/... -> backend API             │
└──────────────┬──────────────────────────┘
               │ HTTPS
┌──────────────┴──────────────────────────┐
│   Go API Runtime                        │
│  REST API, event logic, voting          │
│  └─ PostgreSQL driver                   │
└──────────────┬──────────────────────────┘
               │ TCP/5432
┌──────────────┴──────────────────────────┐
│  PostgreSQL                             │
│  Events, participants, votes, slots     │
└─────────────────────────────────────────┘
```

## Frontend (React + Vite)

**Purpose**: Fast, mobile-first event creation and participation UI.

**Key Files**:
- `src/pages/`: Route components (CreatePage, EventPage, GroupPage)
- `src/components/`: Reusable UI (AvailabilityGrid, NameInput, TimeRangeSelector)
- `src/stores/`: Zustand state stores (eventStore, sessionStore)
- `src/test/`: Vitest unit tests (242 tests across 21 files)
- `e2e/`: Playwright contract tests (56 curated scenarios)

**State Management**:

```
LocalStorage ←→ Zustand Stores
  ├─ eventStore: current event, votes, participant name
  ├─ sessionStore: auth token, organizer passcode
  └─ preferences: timezone, locale, view mode

↓ (on API call)

API Response
  └─ triggers store update + local optimistic update
```

**Key Flows**:

1. **Create Event**: Form → API `/events` → EventPage with organizer link
2. **Join Event**: Link → EventPage → Vote grid → POST `/participants` → Vote on slots
3. **View Results**: Organizer polls `/events/{id}` → Heatmap updates
4. **Finalize**: Organizer selects final slots → POST `/events/{id}/finalize`

**Mobile Considerations**:

- Viewport-responsive grid (390px = 2-column, 1440px = auto-fit)
- Collapsed "Pick specific times" panel on mobile
- Touch-friendly tap targets (48px min)
- No horizontal scroll except slot drag

**Performance Targets**:

- Create shell: <500ms
- Event shell load: <1s
- Vote feedback: <100ms
- Build: <10s

## Backend API (Go)

**Purpose**: Event storage, voting logic, participant management, organizer controls.

**Architecture**:

```
cmd/server/
  └─ main.go: HTTP server, route setup

internal/
  ├─ handlers/: HTTP handler funcs
  │  ├─ events.go: Create, Get, Finalize
  │  ├─ participants.go: Join, Vote, Leave
  │  └─ groups.go: Group CRUD
  │
  ├─ service/: Business logic
  │  ├─ event_service.go: Event creation, finalization rules
  │  ├─ voting_service.go: Vote recording, conflict resolution
  │  └─ participant_service.go: Participant join, remove
  │
  ├─ repository/: Database access
  │  ├─ event_repo.go: SQL queries
  │  ├─ participant_repo.go
  │  └─ group_repo.go
  │
  ├─ db/: Database setup, migrations
  ├─ middleware/: Logging, CORS, auth
  ├─ models/: Data structures
  └─ utils/: Helpers (validation, timezone, UUID)
```

**Request Flow**:

```
HTTP Request
  ↓
Middleware (logging, CORS, rate limit check)
  ↓
Handler (parse input, call service)
  ↓
Service (business logic, call repo)
  ↓
Repository (SQL query, scan result)
  ↓
Handler (format response, set status)
  ↓
HTTP Response (JSON, status code)
```

**Key Endpoints**:

| Endpoint | Method | Purpose |
|----------|--------|---------|
| `/events` | POST | Create new event |
| `/events/{id}` | GET | Fetch event details + votes |
| `/events/{id}` | DELETE | Delete event (organizer only) |
| `/events/{id}/finalize` | POST | Lock final time (organizer only) |
| `/participants` | POST | Join event as participant |
| `/participants/{id}/votes` | POST | Record vote on slots |
| `/participants/{id}` | PATCH | Edit participant name |
| `/participants/{id}` | DELETE | Leave event |
| `/groups/{id}` | GET/POST | Group polls management |

**Authentication**:

- **Organizer**: Passcode sent via URL, stored in sessionStorage, included in POST headers
- **Participant**: Participant ID + token in URL, included in Authorization header
- No persistent sessions; stateless design allows horizontal scaling

**Database Schema**:

```sql
events (
  id, 
  title, 
  description,
  organizer_id, organizer_passcode,
  event_type (one_time | recurring),
  date, start_time, end_time,
  timezone,
  slots (JSON array of 30-min chunks),
  finalized_slots (JSON after organizer locks),
  locked_at, created_at, updated_at
)

participants (
  id, event_id, name, email,
  token, joined_at, updated_at
)

votes (
  id, participant_id, event_id,
  slots (JSON array of indices),
  created_at, updated_at
)

groups (
  id, organizer_id,
  name, description,
  events (FK array),
  created_at
)
```

**Rate Limiting**:

- Edge layer can enforce IP-level throttles before traffic reaches the API.
- Backend enforces request-size limits and participant/organizer authorization.
- Database connection limits are configured by environment.

## Secondary Backend (Python)

**Purpose**: Admin operations, analytics, low-volume background jobs.

**Key Modules**:

- `app/admin.py`: Admin panel, event moderation
- `app/analytics.py`: Usage stats, anonymized aggregation
- `migrations/`: Alembic schema migrations

**Endpoints**:

| Endpoint | Method | Purpose |
|----------|--------|---------|
| `/admin/events` | GET | List all events (admin auth required) |
| `/admin/events/{id}` | DELETE | Force delete event (abuse cleanup) |
| `/analytics/summary` | GET | Aggregate usage stats |

**Auth**: Admin API key in header (not for production auth; Go API is primary).

## Optional Edge Layer

**Purpose**: Rate limiting and request filtering before hitting the API.

**Handlers**:

- rate-limit handlers: per-IP throttles for write-heavy endpoints
- filter handlers: block malformed requests and obvious hostile strings

**Rate Limits**:

- Create event: low per-IP write budget
- Vote: moderate per-IP write budget
- Read endpoints: higher per-IP read budget

Responses over limit get 429 (Too Many Requests).

## Data Flow Examples

### Create Event

```
User fills form (client-side validation)
  ↓
POST /events { title, dates, slots, organizer_email, ... }
  ↓
[Edge] Rate limit check (10/min)
  ↓
[Backend] Validate input (title length, date range, slot count)
  ↓
[DB] INSERT event → get event_id
  ↓
[Backend] Generate organizer_link with passcode
  ↓
Response: { event_id, organizer_link, event_details }
  ↓
Frontend stores { event_id, passcode } in sessionStorage
  ↓
Navigate to EventPage with organizer controls visible
```

### Vote

```
Participant clicks slot(s)
  ↓
[Frontend] Optimistic update: paint slot as selected
  ↓
POST /participants/{id}/votes { slots: [indices] }
  ↓
[Edge] Rate limit check
  ↓
[Backend] Validate participant token
  ↓
[DB] Update votes row
  ↓
Response: { success, vote_count, heatmap }
  ↓
Frontend syncs UI with server response
  ↓
GET /events/{id} polls for other participants' votes
  ↓
Heatmap refreshes without full page reload
```

### Finalize

```
Organizer clicks "Lock time" + selects final slots
  ↓
POST /events/{id}/finalize { selected_slots: [indices], passcode }
  ↓
[Backend] Verify organizer passcode
  ↓
[DB] UPDATE events SET finalized_slots, locked_at
  ↓
Response: { finalized_time, participant_view_updated }
  ↓
Frontend shows "Time locked" state
  ↓
All participants see finalized time in their event view
```

## Deployment Topology

**Local Development**:
- Docker Compose: frontend, api, db, redis all in containers

**Production**:
- Static frontend hosting for built assets
- Go API runtime behind HTTPS
- PostgreSQL database
- Optional edge layer for request filtering and rate limiting

**Scaling Path** (when needed):
1. Run more than one API instance behind a load balancer.
2. Keep API instances stateless.
3. Move PostgreSQL to managed or highly available hosting as traffic requires.

## Security Model

**Frontend to API**:
- HTTPS only in production
- CORS restricted to configured application origins
- No cookies; auth via URL params and headers

**API Authentication**:
- Organizer: Passcode in URL + Authorization header
- Participant: Token in URL + Authorization header
- No long-lived tokens; passcodes are per-event

**Secrets**:
- Database password: environment variable, never in code
- TLS certificates: loaded at startup, not in code
- API keys: stored locally or in the operator's secret manager, never in git

**Input Validation**:
- Frontend: HTML5 validation, Zod schema checks
- Backend: Go validation, SQL parameterized queries (no SQL injection)
- Edge: Regex filters block common attack patterns

## Testing Strategy

See [docs/PRODUCTION_QUALITY_CHECKLIST.md](/docs/PRODUCTION_QUALITY_CHECKLIST.md) and [docs/TEST_ROUTING.md](/docs/TEST_ROUTING.md) for details.

- **Unit**: Handlers, service logic, utils (go test, Vitest)
- **Integration**: Full API request lifecycle (Go test)
- **Contract**: Playwright E2E for create/vote/finalize flows (56 tests)
- **Load**: k6 for realistic multi-user scenarios (not part of fast gate)
- **Abuse**: Hostile input, rate limit evasion, unauthorized actions

## Performance Characteristics

**Latency**:

- Create event: ~200ms (API + DB write)
- Vote: ~100ms (DB update + no full page reload)
- Poll updates: ~500ms (GET request + Zustand update)

**Throughput**:

- App logic is stateless outside PostgreSQL.
- Read/update endpoints are designed for many participants per event.
- Edge and backend rate limits should be tuned to the operator's hosting plan.

**Storage**:

- 1MB per event + votes (JSON slots + participant list)
- ~1GB for 1M events (not near limits)

## Observability

**Logging**:

- Frontend: window.onerror captures React crashes
- API: structured stdout logs
- Edge: provider-specific request logs when enabled

**Metrics**:

- API response times: prometheus-style /metrics endpoint
- Error rate: Sentry integration (optional)
- Frontend bundle size: vite analyze build report

**Health Checks**:

- Frontend: Deploy preview in Pages
- API: GET /healthz returns 200 OK with uptime
- DB: Connection pool health on startup

## Future Improvements

- [ ] GraphQL API (current REST sufficient)
- [ ] WebSocket for real-time vote updates (polling works for now)
- [ ] Caching layer (Redis integration started)
- [ ] Multi-region deployment (current single region)
- [ ] Event templates (roadmap item)
