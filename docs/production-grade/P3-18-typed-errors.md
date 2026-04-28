---
id: P3-18-typed-errors
title: Replace string-matched validation errors with typed sentinels
phase: 3
priority: medium
effort: M
owner: unassigned
status: not-started
created: 2026-04-28
updated: 2026-04-28
depends_on: []
---

# Replace string-matched validation errors with typed sentinels

## Problem

`backend-go/internal/handlers/handlers.go` `handleErr` classifies validation errors via `strings.Contains(msg, "required" | "invalid" | "too long" | …)`. Any service-layer wording change silently changes status codes. This is a refactor footgun and a fragile contract.

## Root cause

Errors evolved as plain `fmt.Errorf` strings.

## Solution

1. Create `backend-go/internal/service/errors.go` with sentinel errors:
   - `ErrValidation`, `ErrNotFound`, `ErrConflict`, `ErrUnauthorized`, `ErrForbidden`, `ErrRateLimited`, `ErrInternal`.
2. Service layer wraps with `fmt.Errorf("%w: %s", ErrValidation, "title is required")`.
3. `handleErr` switches on `errors.Is`:
   ```
   switch {
   case errors.Is(err, service.ErrValidation): c.JSON(400, ...)
   case errors.Is(err, service.ErrNotFound):   c.JSON(404, ...)
   ...
   }
   ```
4. Repository layer also returns sentinels (`ErrNotFound`, `ErrConflict`) via `errors.Is` rather than the existing `errors.As` on a custom struct (keep the struct if it carries data; otherwise simplify).
5. Migrate call sites in waves; existing handler tests should pass unchanged once mappings are equivalent. Add a regression test that intentionally injects each error type and asserts the status code.
6. Keep human-readable messages for clients but never leak internal-error wrappers; map `ErrInternal` (or unmatched) to generic `500 {"error":"internal error"}` (already done).

## Files affected

- `backend-go/internal/service/errors.go` (new)
- `backend-go/internal/service/service.go`
- `backend-go/internal/repository/repository.go`
- `backend-go/internal/handlers/handlers.go` — `handleErr` rewrite
- `backend-go/internal/handlers/handlers_test.go` — new injection tests

## Validation

1. Automated:
   - New unit tests assert each sentinel maps to the expected status code.
   - Existing handler tests pass unchanged.
2. Manual:
   - Hit `/api/events` with an invalid body; receive `400`. Hit a missing slug; receive `404`. Etc.
3. Negative:
   - Wrap an `ErrValidation` inside `ErrInternal` accidentally → unmatched path returns 500 (intentional), test catches the regression.

## Rollback

`git revert`. No data impact.

## Done criteria

- [ ] Sentinels defined
- [ ] Service + repo layers migrated
- [ ] `handleErr` uses `errors.Is`
- [ ] All `strings.Contains` validation classification removed
- [ ] Tests in CI

## Status log

- 2026-04-28: created
