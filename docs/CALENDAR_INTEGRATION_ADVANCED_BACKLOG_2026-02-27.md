# Calendar Integration Advanced Backlog (Google + Outlook)

Date: 2026-02-27
Owner: whenwemeet.io
Scope: Advanced mode only

## 1. Product objective

Provide reliable calendar conflict avoidance and optional write-back while keeping the default simple flow untouched.

- Simple mode: no calendar auth UI.
- Advanced mode: OAuth + ICS overlay controls.
- Privacy default: busy/free only.

## 2. Current baseline (already implemented)

- ICS overlay parse endpoint: `POST /api/calendar/overlay/ics`
- Provider availability endpoint: `GET /api/calendar/overlay/providers`
- OAuth start/callback:
  - `POST /api/calendar/overlay/oauth/:provider/start`
  - `GET /api/calendar/overlay/oauth/:provider/callback`
- Busy/free fetch through Google freeBusy and Outlook getSchedule.
- Overlay rendering in create page advanced mode.

## 3. Exact API backlog

### Phase 1 (implement now)

1. Extend provider status contract for clearer UX:
- `GET /api/calendar/overlay/providers`
- Response:
  - `providers.google.enabled`
  - `providers.google.status` (`ready|not_configured`)
  - `providers.google.display_name`
  - `providers.google.setup_hint`
  - `providers.google.missing_required_env[]`
  - same shape for `outlook`

2. Keep current OAuth start/callback contract unchanged.

### Phase 2 (next)

1. Connection inventory:
- `GET /api/calendar/connections`
- `DELETE /api/calendar/connections/:provider`

2. Calendar selection:
- `GET /api/calendar/connections/:provider/calendars`
- `PATCH /api/calendar/connections/:provider/config`
  - conflict calendars (multi-select)
  - write-back calendar (single select)

3. Overlay from saved connection:
- `POST /api/calendar/overlay/oauth/:provider/apply`

### Phase 3 (write-back)

1. Finalized event write-back:
- `POST /api/events/:slug/calendar/writeback`
- `GET /api/events/:slug/calendar/writeback/status`

2. Optional organizer setting:
- `PATCH /api/events/:slug/integrations/calendar`

## 4. DB schema backlog

### Phase 2 tables

1. `calendar_connections`
- `id` UUID PK
- `organizer_id` or (`event_slug`, organizer token hash) depending current auth model
- `provider` (`google|outlook`)
- `account_email` text
- `access_token_encrypted` text
- `refresh_token_encrypted` text nullable
- `token_expires_at` timestamptz
- `scopes` text[]
- `status` (`active|revoked|error`)
- `last_sync_at` timestamptz nullable
- `created_at`, `updated_at`

2. `calendar_connection_calendars`
- `id` UUID PK
- `connection_id` FK
- `provider_calendar_id` text
- `name` text
- `selected_for_conflicts` bool
- `selected_for_writeback` bool
- `is_primary` bool
- unique `(connection_id, provider_calendar_id)`

3. `event_calendar_writebacks`
- `id` UUID PK
- `event_slug` text
- `provider` text
- `provider_event_id` text
- `status` (`pending|success|failed`)
- `error` text nullable
- `created_at`, `updated_at`

## 5. UI state backlog (Advanced mode)

1. Create page overlay card:
- Provider cards with status pills:
  - `Ready`
  - `Setup required`
- Disabled connect button when provider is not configured.
- Explicit setup hint + required env names.
- ICS remains always available.

2. Phase 2 UI:
- `Connected account` row (email + reconnect/disconnect).
- `Conflict calendars` multi-select.
- `Write-back calendar` single-select.

3. Phase 3 UI:
- Organizer toggle: `Write final decision to calendar`.
- Post-finalize write-back status chip.

## 6. Feature flags

1. `VITE_SHOW_CALENDAR_OVERLAY` (default `true`)
- hides overlay card entirely if `false`.

2. `VITE_SHOW_CALENDAR_OAUTH` (default `true`)
- keeps ICS but hides provider connect controls if `false`.

3. `GO_CALENDAR_WRITEBACK_ENABLED` (default `false`)
- blocks write-back endpoints until ready.

## 7. Security/compliance requirements

1. Encrypt refresh/access tokens at rest (KMS or app-level envelope encryption).
2. Never log raw OAuth tokens.
3. CSRF-safe OAuth state validation (already present, keep strict TTL).
4. Restrict callback origin postMessage target (already origin-aware, keep strict).
5. Add token revocation handling and 401/403 reconnect UX.

## 8. Cost and external dependencies

1. Google Calendar API:
- quota-based; typically no per-call API billing for this flow.
- potential one-time security/compliance process only if restricted scopes are used.

2. Microsoft Graph calendar endpoints:
- no standard metered per-call billing for these calendar endpoints.

3. Real costs for us:
- infra (workers/webhooks/db/monitoring),
- engineering time,
- optional enterprise security/compliance work.

## 9. Execution plan

1. Commit A (now): Provider-state UX hardening + backend metadata + tests.
2. Commit B: Connection persistence model + migrations + API + tests.
3. Commit C: Calendar picker/settings UI + tests + screenshots.
4. Commit D: Write-back pipeline + status UI + tests + screenshots.

## 10. Acceptance criteria

1. Advanced mode shows deterministic provider status (no ambiguous inactive buttons).
2. User can always continue via ICS import.
3. Provider-status API includes clear setup metadata.
4. Frontend and backend tests cover configured/unconfigured/provider error branches.
5. Branch stays isolated for manual QA before merge.
