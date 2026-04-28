# whenwemeet Quality Improvement Plan — All Categories to 8+/10

> Current branch: `feat/p0-mobile-voting-ux`
> Baseline: Alpha release analysis (April 22, 2026)
> Strategy: Each phase ends with `npm test -- --run` + `npx playwright test` to prevent regressions

---

## Phase 1 — Accessibility (3/10 → 8/10)

The biggest gap. Keyboard grid navigation is completely broken and WCAG Level A is failed.

### 1.1 Keyboard-navigable grid cells
**File:** `frontend/src/components/AvailabilityGrid.tsx`
- Change desktop cell `tabIndex={-1}` → `tabIndex={0}` on the first cell of each row, `-1` on the rest
- Add `onKeyDown` handler on the grid container with arrow-key navigation (↑↓←→ move focus between cells, wrapping at row/column edges)
- Enter/Space toggles the cell using `getNextCycleState()` (same as mobile tap)
- Home/End jump to first/last cell in the row
- Escape blurs out of the grid
- Track focused cell via `activeCellRef` (row, col) — move focus programmatically via `ref.focus()`

### 1.2 ARIA grid role structure
**File:** `frontend/src/components/AvailabilityGrid.tsx`
- Add `role="grid"` on the outer container
- Add `role="row"` on each row wrapper
- Add `role="gridcell"` + `aria-label="<day> <time>"` on each cell
- Add `aria-selected` or `aria-pressed` reflecting current vote state
- Remove current `sr-only` span (redundant once proper ARIA is in place)

### 1.3 Colorblind toggle on mobile
**File:** `frontend/src/components/AvailabilityGrid.tsx`
- Move the colorblind palette toggle button **outside** the `!compactChrome` guard
- Place it in a shared legend/toolbar section rendered for both layouts
- Add `aria-label={pick('Toggle colorblind-friendly palette', ...)}` (replace title-only)
- Persist preference in localStorage (`when2plan_alt_palette`)

### 1.4 Dual-TZ visible text (not tooltip-only)
**File:** `frontend/src/components/AvailabilityGrid.tsx`
- Desktop: render the event-tz time as a small `<span>` inside the cell (below the count badge) when TZs differ — not just in `title`
- This makes it visible on touch devices and keyboard focus

### 1.5 Accessible destructive confirmations
**File:** `frontend/src/pages/EventPage.tsx`
- Replace `window.confirm()` calls (lines ~1270, ~1641) with a custom `<ConfirmDialog>` component
- Use `<dialog>` element with `aria-modal="true"`, focus trap, Escape to cancel
- Style consistent with the app's design language

**Tests after Phase 1:**
```
npm test -- --run
npx playwright test dialog-a11y.spec.ts
npx playwright test slot-selection-reliability.spec.ts
```

---

## Phase 2 — Error/Resilience (4.5/10 → 8/10)

### 2.1 ErrorBoundary
**New file:** `frontend/src/components/ErrorBoundary.tsx`
- Class component implementing `componentDidCatch`
- Renders a friendly error card with "Something went wrong" + "Try again" button (calls `window.location.reload()`)
- Logs error to analytics via `trackApiError`
**File:** `frontend/src/App.tsx`
- Wrap `<Routes>` in `<ErrorBoundary>`

### 2.2 Loading skeleton for EventPage
**File:** `frontend/src/pages/EventPage.tsx`
- Replace bare "Loading event..." text with a skeleton card (pulsing gray rectangles matching the event page layout)
- Use Tailwind `animate-pulse` + `bg-slate-200 rounded` blocks

### 2.3 Save/loading indicators
**File:** `frontend/src/pages/EventPage.tsx`
- When `saving` is true, show a small spinner or "Saving..." badge near the grid (visible on both mobile and desktop)
- When save completes, flash a brief "Saved ✓" toast (auto-dismiss 1.5s)
- Reuse a minimal `<Toast>` component (no library needed — a portal + CSS animation)

### 2.4 Error codes instead of string matching
**File:** `frontend/src/api/client.ts` + `frontend/src/pages/EventPage.tsx`
- If the backend returns structured error codes (check API), use them
- If not, add an `errorCode` field to `ApiError` class and set it based on HTTP status (404 → `not_found`, 410 → `expired`, 403 → `forbidden`)
- Replace `isMissingEventError()` string matching with `error.code === 'not_found' || error.code === 'expired'`

### 2.5 Unsaved changes guard
**File:** `frontend/src/pages/EventPage.tsx`
- Add `useEffect` that sets `window.onbeforeunload` when `dirty` is true
- Clears on save completion or unmount

**Tests after Phase 2:**
```
npm test -- --run
npx playwright test regression-coverage.spec.ts
npx playwright test about-and-edge-recovery.spec.ts
```

---

## Phase 3 — Architecture (4/10 → 8/10)

Decompose the EventPage monolith. Each extraction is a standalone commit that must pass all tests.

### 3.1 Extract custom hooks from EventPage
**New files in `frontend/src/hooks/`:**

| Hook | Extracts | State vars moved |
|---|---|---|
| `useEventData.ts` | Event fetch, SSE/long-poll live sync, refresh logic | `view`, `heatmap`, `error`, `loading`, `lastUpdatedAt`, `liveTransport`, `manualRefreshing`, all `*Ref` for polling |
| `useVoting.ts` | Slot selection, debounced save, dirty tracking | `selectedSlots`, `ifNeededSlots`, `cannotMakeSlots`, `dirty`, `saving` |
| `useJoinFlow.ts` | Join form: name, passcode, contact, note, validation | `joinName`, `joinNameError`, `joinPasscode`, `joinPasscodeError`, `joinNotificationEmail`, `joinNotifyOnFinalize`, `joinNotificationError`, `contactDraft`, `noteDraft`, `joinContactError`, `joinNoteError` |
| `useOrganizerTools.ts` | Lock, share, reminder, export, duplicate, title edit | `lockSlots`, `locking`, `shareStatus`, `resultsExportStatus`, `exportingResultsImage`, `duplicatingFrom`, `reminderStatus`, `reminderDeadlineInput`, `savingReminderConfig`, `sendingReminderNudge`, `eventTitleDraft`, `savingEventTitle`, `eventTitleError`, `eventTitleSaved` |
| `useParticipantEdit.ts` | Name edit, credential management | `editingName`, `nameDraft`, `nameSaveError`, `savingName`, `credentials`, `restoredParticipantAccess`, `hasOrganizerAccess` |

**Target:** EventPage drops from ~52 `useState` to ~8 (UI toggles only).

### 3.2 Extract sub-components from EventPage JSX
**New files in `frontend/src/components/`:**

| Component | Replaces | Eliminates duplication |
|---|---|---|
| `JoinForm.tsx` | Join section (name, passcode, contact, note inputs) | Mobile + desktop duplicate → single component |
| `ParticipantHeader.tsx` | Name display + pencil edit button + name edit form | Mobile + desktop duplicate → single component |
| `ConsensusSlots.tsx` | Top-slots / Fit% / Risk% cards | Mobile + desktop duplicate → single component |
| `ConfirmDialog.tsx` | `window.confirm()` calls | N/A (new) |
| `Toast.tsx` | Save feedback | N/A (new) |
| `EventSkeleton.tsx` | Loading state | N/A (new) |

### 3.3 Remove dead code
- Delete `ParticipantLoopCtaVariant` type (unused)
- Audit for other dead exports

**Commit strategy:** One hook extraction per commit. Run full test suite after each:
```
npm test -- --run
npx playwright test
```

---

## Phase 4 — Performance (5/10 → 8/10)

### 4.1 Memoize AvailabilityGrid internals
**File:** `frontend/src/components/AvailabilityGrid.tsx`
- Wrap `matrix` construction in `useMemo` (deps: `grid.cells`)
- Wrap `getSlotCounts`, `applySlot`, `getNextCycleState` in `useCallback`
- Convert `lockedSlotStartUTCList` to a `Set` via `useMemo` at the top of the component

### 4.2 React.memo on AvailabilityGrid
**File:** `frontend/src/components/AvailabilityGrid.tsx`
- Wrap export in `React.memo` with shallow comparison
- Ensure parent (EventPage) passes stable references (Sets, callbacks)

### 4.3 Virtualize participant list
**File:** `frontend/src/pages/EventPage.tsx` (or extracted component)
- For events with 20+ participants, render only visible participants in the organizer list
- Use a simple windowing approach: `overflow-auto` container with `IntersectionObserver`-based lazy rendering (leveraging existing `DeferredMount`)

### 4.4 Reduce mount-time API calls
**File:** `frontend/src/pages/EventPage.tsx`
- The housekeeping effect that checks all stored event slugs on mount fires N API calls
- Throttle to max 3 concurrent checks + skip if last check was < 1 hour ago (store timestamp in localStorage)

**Tests after Phase 4:**
```
npm test -- --run
npx playwright test perf-visibility.spec.ts
npx playwright test device-smoothness.spec.ts
npx playwright test regression-coverage.spec.ts
```

---

## Phase 5 — Visual Polish / Design System (6/10 → 8/10)

### 5.1 Typography scale
**File:** `frontend/tailwind.config.ts`
- Add `fontSize` scale: `'2xs': '0.625rem'`, `'3xs': '0.5rem'` (or similar) to replace arbitrary `text-[7px]`..`text-[12px]`
- Then search-replace all arbitrary font sizes across components with named tokens

### 5.2 Expand color token palette
**File:** `frontend/tailwind.config.ts`
- Add semantic tokens: `success`, `warning`, `danger`, `info`, `muted` mapped to current emerald/amber/rose/sky/slate usage
- Gradually replace raw Tailwind palette references (`emerald-200`, `slate-700`) with semantic tokens in modified files

### 5.3 Remove !important overrides
**File:** `frontend/src/index.css`
- Audit all 12 `!important` usages
- Fix specificity issues at the source (add Tailwind `@layer` directives, or restructure class order)
- Remove each `!important` and verify nothing breaks visually

### 5.4 Fix identical font families
**File:** `frontend/tailwind.config.ts`
- Remove `fontFamily.body` (identical to `display`) — use a single `fontFamily.sans` override
- Or keep both but make `body` actually different if design intent exists

### 5.5 Skeleton loading & toasts
- Use the `EventSkeleton.tsx` from Phase 2
- The `Toast.tsx` from Phase 2 should match the design language (emerald accent, panel shadow, rounded corners)

### 5.6 Replace window.confirm with styled dialog
- Use `ConfirmDialog.tsx` from Phase 1 — ensure it matches the visual language

### 5.7 Sync breakpoint
**File:** `frontend/tailwind.config.ts` + `frontend/src/lib/useMediaQuery.ts`
- Add `screens: { compact: '900px' }` to tailwind config
- Update `useMediaQuery` to reference this value or export a shared constant

**Tests after Phase 5:**
```
npm test -- --run
npx playwright test visual-baseline.spec.ts
npx playwright test uiux-catalog.spec.ts
```

---

## Phase 6 — Desktop UX (6.5/10 → 8/10)

### 6.1 Keyboard navigation (covered in Phase 1)
Already handled — arrow keys, Enter/Space, Home/End, Escape.

### 6.2 Scroll-to-best-slot
**File:** `frontend/src/pages/EventPage.tsx` (or `ConsensusSlots.tsx`)
- In organizer view, clicking a top-slot card scrolls the grid to highlight that time column
- Use `scrollIntoView({ behavior: 'smooth', block: 'center' })` on the matching grid column header

### 6.3 Participant search/filter (organizer view)
**File:** `frontend/src/pages/EventPage.tsx` (or new `ParticipantList.tsx`)
- For events with 10+ participants, show a filter input above the participant list
- Simple `String.includes` filter on participant name

### 6.4 Undo last paint stroke
**File:** `frontend/src/components/AvailabilityGrid.tsx`
- Track `lastPaintedSlots` (array of `{slotStart, previousState}`) on each drag operation
- Ctrl+Z / Cmd+Z triggers undo by reverting those slots
- Single-level undo is sufficient

**Tests after Phase 6:**
```
npm test -- --run
npx playwright test slot-selection-reliability.spec.ts
npx playwright test organizer-voter-controls-matrix.spec.ts
```

---

## Phase 7 — i18n (6/10 → 8/10)

### 7.1 Fix email validation language bias
**File:** `frontend/src/pages/EventPage.tsx`
- Change the email validation trigger from `/email/i.test(contact_label)` to also match: `пошта`, `e-mail`, `correo`, `e-mail-adresse`, `email-adres`, `メール`, `邮箱`
- Or better: add a `contact_type: 'email' | 'phone' | 'free_text'` field to the event schema (backend + frontend). This is the clean solution but requires a migration.
- **Quick fix**: check if `contact_label` lowercased matches any of: `email`, `e-mail`, `пошта`, `correo`, `courrier`, `e-mail-adresse`, `correio`

### 7.2 Translation miss warning in dev mode
**File:** `frontend/src/lib/i18n.tsx`
- In `translateFromEnglish()`, if `import.meta.env.DEV` and key is not found, `console.warn(`[i18n] Missing translation for "${en}" in locale "${locale}"`)
- Production: silent fallback (current behavior)

### 7.3 Portuguese locale split awareness
**File:** `frontend/src/lib/i18n.tsx`
- Add a comment documenting that `pt-BR` is the only Portuguese variant supported
- If pt-PT users are a target audience, add a separate locale entry

### 7.4 Ensure all new strings from Phase 1-6 use `pick()`
- Audit all new components (`ConfirmDialog`, `Toast`, `EventSkeleton`, `JoinForm`, etc.) for hardcoded English strings
- Every user-visible string must go through `pick(en, uk)`

**Tests after Phase 7:**
```
npm test -- --run
npx playwright test i18n-language-stress.spec.ts
npm test -- --run -t i18n-coverage
```

---

## Phase 8 — Mobile UX (7.5/10 → 8/10)

### 8.1 Bulk select respects brush
**File:** `frontend/src/components/AvailabilityGrid.tsx`
- "Select all" should apply the current `voteBrush` state, not hardcoded `'available'`
- Add a "Mark all if-needed" option alongside "Select all" and "Clear all"

### 8.2 Save feedback on mobile
- Covered by Toast component from Phase 2 — ensure it's visible above the `MobileActionBar` (use `safe-bottom-sheet` spacing)

### 8.3 Onboarding hint delay
**File:** `frontend/src/components/AvailabilityGrid.tsx`
- Add a 1-second delay before showing the onboarding banner (`setTimeout` in the useEffect)
- Lets the user see the grid before the hint covers it

**Tests after Phase 8:**
```
npm test -- --run
npx playwright test mobile-reliability.spec.ts
npx playwright test device-locale-state-matrix.spec.ts
```

---

## Phase 9 — Security (8/10 → stay 8+/10)

Already strong. Minor hardening:

### 9.1 Client-side input length limits
**File:** `frontend/src/pages/EventPage.tsx`
- Add `maxLength={100}` on name input
- Add `maxLength={200}` on contact input
- Add `maxLength={500}` on note textarea

### 9.2 Cookie Secure flag
**File:** `frontend/src/lib/sessionStore.ts`
- Add `; Secure` to all `document.cookie` writes when `location.protocol === 'https:'`

### 9.3 Concurrent edit detection
**File:** `frontend/src/pages/EventPage.tsx`
- On save, include `lastUpdatedAt` as `If-Unmodified-Since` header (or `revision` field)
- If server returns 409 Conflict, show "Someone else edited — refresh to see changes" instead of silent overwrite
- Requires backend support — if not available, skip or add a client-side revision check against SSE updates

**Tests after Phase 9:**
```
npm test -- --run
npx playwright test multi-user-voting.spec.ts
npx playwright test passcode-protected-event.spec.ts
```

---

## Phase 10 — Core Functionality (8/10 → stay 8+/10)

Already strong. Polish items:

### 10.1 Risk% progress bar
**File:** `frontend/src/pages/EventPage.tsx` (or `ConsensusSlots.tsx`)
- Add a red progress bar for Risk% matching the green Fit% bar (visual consistency)

### 10.2 Notification email validation consistency
**File:** `frontend/src/pages/EventPage.tsx`
- Apply the same soft email regex validation to `joinNotificationEmail` that's used for the contact field
- Show amber warning below the notification email input

---

## Execution Order & Dependencies

```
Phase 1 (Accessibility)     ──┐
Phase 2 (Error/Resilience)  ──┤── can run in parallel, no file conflicts
Phase 7 (i18n)              ──┘
         │
Phase 3 (Architecture)      ── depends on Phase 1+2 components (ConfirmDialog, Toast, ErrorBoundary)
         │
Phase 4 (Performance)       ── depends on Phase 3 (hooks extracted, memoization targets clear)
         │
Phase 5 (Visual Polish)     ── depends on Phase 3 (new components need styling)
Phase 6 (Desktop UX)        ── depends on Phase 1 (keyboard nav) + Phase 3 (extracted components)
Phase 8 (Mobile UX)         ── depends on Phase 2 (Toast) + Phase 3 (extracted AvailabilityGrid logic)
         │
Phase 9 (Security)          ── independent, can run anytime
Phase 10 (Core Function)    ── independent, can run anytime
```

## Test Checkpoints

| After Phase | Command | Must Pass |
|---|---|---|
| Each commit | `npm test -- --run` | All 18 unit test files |
| Phase 1 | `npx playwright test dialog-a11y.spec.ts slot-selection-reliability.spec.ts` | Accessibility + grid interaction |
| Phase 3 | `npx playwright test` (full suite) | No regressions from refactor |
| Phase 5 | `npx playwright test visual-baseline.spec.ts uiux-catalog.spec.ts` | Visual snapshot match |
| Phase 8 | `npx playwright test mobile-reliability.spec.ts device-smoothness.spec.ts` | Mobile UX stable |
| Final | `npx playwright test` (full suite, all devices) | Everything green |

## Estimated Scope

| Phase | Files touched | New files | Risk level |
|---|---|---|---|
| 1 | 2 | 1 (ConfirmDialog) | Medium — grid interaction changes |
| 2 | 3 | 3 (ErrorBoundary, Toast, EventSkeleton) | Low |
| 3 | 1 major refactor | 7 (5 hooks + 2 components) | **High** — largest change |
| 4 | 2 | 0 | Low |
| 5 | 3 | 0 | Low |
| 6 | 2 | 0 | Medium |
| 7 | 2 | 0 | Low |
| 8 | 1 | 0 | Low |
| 9 | 2 | 0 | Low |
| 10 | 1 | 0 | Low |
