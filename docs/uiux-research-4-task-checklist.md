# UI/UX Research 4 Task Checklist

Source: `/Users/yube/Downloads/deep-research-report-4.md`
Branch: `codex/uiux-research-4`

## Priority Backlog Tasks

- [x] P0. Create flow as 3-step wizard: `Details -> Availability -> Share`
  - Implementation: `frontend/src/pages/CreateEventPage.tsx`
  - Tests: `frontend/src/test/create-event-ui.test.tsx` (`uses mobile wizard steps before enabling final create action`)

- [x] P0. Mobile default availability input uses blocks-first, grid as advanced option
  - Implementation: `frontend/src/pages/CreateEventPage.tsx`, `frontend/src/components/ProposedSlotsPicker.tsx`
  - Tests: `frontend/src/test/create-event-ui.test.tsx` (`supports quick availability blocks on mobile before opening advanced grid`)

- [x] P0. Enforce minimum touch target sizing and spacing
  - Implementation: `frontend/src/index.css` (`.touch-target` min size), shared control usage in pages/components
  - Tests: covered by page/component UI tests exercising tap/click flows

- [x] P0. Participant name gating before voting + focus to first invalid field
  - Implementation: `frontend/src/pages/EventPage.tsx` (`ensureParticipant`, `joinNameError`, focus/scroll behavior)
  - Tests: `frontend/src/test/event-page-ui.test.tsx` (`announces name-required error through aria attributes on participant input`)

- [x] P0. Form error semantics (`aria-invalid`, `aria-describedby`, avoid duplicate announcements)
  - Implementation: `frontend/src/pages/EventPage.tsx` (single field-level message with `join-name-help`/`join-name-error` mapping)
  - Tests: `frontend/src/test/event-page-ui.test.tsx` (`announces name-required error through aria attributes on participant input`)

- [x] P1. Organizer share actions consolidated behind one CTA -> share sheet
  - Implementation: `frontend/src/pages/EventPage.tsx` (single `Share event` button + share dialog)
  - Tests: `frontend/src/test/event-page-ui.test.tsx` (`uses a compact share sheet on mobile organizer layout`, `organizer share panel copies event link via clipboard`)

- [x] P1. Finalize mode as distinct flow + ICS/calendar quick-add
  - Implementation: `frontend/src/pages/EventPage.tsx` (`showFinalizeMode`, locked summary with ICS/Google/Outlook links)
  - Tests: `frontend/src/test/event-page-ui.test.tsx` (`keeps finalize controls in a dedicated mode for organizers`, locked summary tests)

- [x] P1. 320px reflow improvements for non-grid areas
  - Implementation: `frontend/src/pages/CreateEventPage.tsx`, `frontend/src/components/ProposedSlotsPicker.tsx`, `frontend/src/pages/EventPage.tsx`
  - Tests: page-level UI tests in `frontend/src/test/create-event-ui.test.tsx` and `frontend/src/test/event-page-ui.test.tsx`

- [x] P1. Strong focus-visible and non-text contrast baseline
  - Implementation: `frontend/src/index.css` (`:focus-visible` ring and contrast adjustments)
  - Tests: visual/UI test suites exercise focusable surfaces

- [x] P2. Calendar overlay kept optional (disclosure) with privacy-safe copy
  - Implementation: `frontend/src/pages/CreateEventPage.tsx` (`<details>` overlay section + copy)
  - Tests: `frontend/src/test/create-event-ui.test.tsx` (`imports calendar overlay...`, OAuth connect test)

- [x] P2. Live updates are visibility-aware and SSE/polling aware
  - Implementation: `frontend/src/pages/EventPage.tsx` (visibility checks + SSE/polling fallback)
  - Tests: `frontend/src/test/event-page-ui.test.tsx` (`updates the heatmap in polling mode...`, dirty-state live refresh test)

- [x] P3. Group mobile-first defaults shortcuts
  - Implementation: `frontend/src/pages/GroupPage.tsx` (`quickPresets`, create-from-default shortcuts)
  - Tests: `frontend/src/test/group-page-ui.test.tsx` (`creates a poll from group defaults and shows success panel`)

## Additional Report Items Implemented

- [x] Advanced templates moved behind a mobile sheet/disclosure flow
  - Implementation: `frontend/src/pages/CreateEventPage.tsx` (`showTemplateSheet` mobile dialog)
  - Tests: `frontend/src/test/create-event-ui.test.tsx` (`uses a mobile template sheet in advanced mode`)

- [x] Viewport configured for accessible mobile zoom/reflow behavior
  - Implementation: `frontend/index.html` (standard viewport meta)

- [x] Mobile touch-scroll safety in proposed-slots paint area
  - Implementation: `frontend/src/components/ProposedSlotsPicker.tsx`
  - Tests: `frontend/src/test/proposed-slots-picker-ui.test.tsx` (`does not toggle slot when touch gesture is used for scrolling`)
