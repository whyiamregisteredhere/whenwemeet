# whenwemeet Detailed Test Suites (Deep-Research Traceability)

Date: 2026-02-27  
Scope: `whenwemeet` (`frontend`, `backend-go`)  
Sources:
- `/Users/yube/Downloads/deep-research-report.md`
- `/Users/yube/Downloads/deep-research-report-4.md`
- Competitor references discussed in research: When2Meet, Doodle, Calendly, Outlook Scheduling Poll.

## 1. Coverage contract (non-negotiable)

Every subcase in this document must have:
- `U` = Unit/component test (frontend or service-level pure logic).
- `I` = Integration/API contract test (client API or backend handler/service).
- `E` = UI end-to-end test (Playwright click-path).

Minimum accepted per subcase: `U+E`.  
Target per subcase: `U+I+E`.

## 2. Requirement map from deep research

| Requirement ID | Requirement (from research) | Competitor pressure | Current product status |
|---|---|---|---|
| `REQ-SHARE-01` | Share-first loop must be frictionless, one-tap, social-proofed | Calendly, Doodle, WhenToMeet | Implemented |
| `REQ-SHARE-02` | Link previews/OG pages must be crawler-safe and readable | Modern chat/social sharing expectations | Implemented |
| `REQ-LOOP-01` | Participant -> organizer loop (duplicate / create your own) | Viral growth benchmark | Implemented |
| `REQ-TEMPLATE-01` | Fast-start templates for common jobs-to-be-done | Competitor template ecosystems | Implemented |
| `REQ-REMINDER-01` | In-app reminders/deadline loop | Doodle/Outlook nudges | Implemented |
| `REQ-CALENDAR-01` | Privacy-safe busy/free overlay | Outlook/Google calendar confidence | Implemented (v1) |
| `REQ-CALENDAR-02` | Advanced calendar connection + writeback controls | Outlook workflow lock-in | Implemented (advanced mode) |
| `REQ-TZ-01` | Strong timezone correctness and DST trust | Legacy tools fail here | Implemented |
| `REQ-MOBILE-01` | Mobile-first create flow with low scroll fatigue | Report-4 critical finding | Implemented |
| `REQ-A11Y-01` | Dialog/focus/validation accessibility semantics | WCAG 2.1 AA requirements | Implemented |
| `REQ-PERF-01` | Heavy grid surfaces must avoid unnecessary render work | Long-grid mobile pain | Implemented |
| `REQ-SEO-01` | Alternatives/guides crawlable SEO wedge | Organic wedge vs incumbents | Implemented |
| `REQ-GROUP-01` | Persistent group scheduling loops | Recurring coordination retention | Implemented |
| `REQ-MONETIZE-01` | Ad/pricing gate must stay blocked below traffic threshold | Growth before monetization | Implemented |
| `REQ-MISSING-01` | Guided first-run tour for grid/timezone | Report recommendation | Missing feature |
| `REQ-MISSING-02` | Instant demo poll mode | Report recommendation | Missing feature |

## 3. Detailed suite catalog (click-by-click)

Legend:
- Layer column uses `U/I/E`.
- `Current automation` points to current files.
- `Gap` means missing automation or missing feature.

### Suite A: Create flow hot path (`REQ-MOBILE-01`, `REQ-SHARE-01`)

| Case ID | Subcase | Steps (exact click path) | Expected result | Layer | Current automation | Gap |
|---|---|---|---|---|---|---|
| `A-01` | Details -> Availability button works on mobile | Open `/` at mobile width; click `Continue to availability` | Step switches to Availability; no dead click | U+E | `create-event-ui.test.tsx`, `hot-path-buttons.spec.ts` | None |
| `A-02` | Quick `Add block` actually adds starts | On Availability step click `Add block` once | `Selected starts` increments above previous value | U+E | `create-event-ui.test.tsx`, `hot-path-buttons.spec.ts` | None |
| `A-03` | Availability -> Share button works | Click `Continue to share` | Share prep section appears | U+E | `create-event-ui.test.tsx`, `hot-path-buttons.spec.ts` | None |
| `A-04` | Final `Create event` button works | Click `Create event` from Share step | `Event ready` heading appears and share URL present | U+I+E | `create-event-ui.test.tsx`, `backend-go handlers_test`, `hot-path-buttons.spec.ts` | None |
| `A-05` | One-time mode day add/remove validation | Switch `One-time`, remove all days, click create | Inline error: at least one date required | U+E | `create-event-ui.test.tsx` | None |
| `A-06` | Recurring mode weekday validation | Switch `Recurring`, deselect weekdays, click create | Inline error: at least one weekday required | U+E | `create-event-ui.test.tsx` | None |
| `A-07` | Visible-range validation | Collapse start/end range, click create | Range validation shown, create blocked | U+E | `create-event-ui.test.tsx` | None |
| `A-08` | Long title does not break action buttons | Input very long title and continue | Continue/Create buttons remain visible and clickable | U+E | `create-event-ui.test.tsx` | None |

### Suite B: Templates and duplication (`REQ-TEMPLATE-01`, `REQ-LOOP-01`)

| Case ID | Subcase | Steps (exact click path) | Expected result | Layer | Current automation | Gap |
|---|---|---|---|---|---|---|
| `B-01` | Desktop template apply | In advanced mode click template card `Study group` | Title/duration/slots update from template | U+I+E | `create-event-ui.test.tsx`, `client-api.test.ts`, `templates-create.spec.ts` | None |
| `B-02` | Mobile template sheet open/close | Open mobile sheet via `Browse templates`, click `Close` or `Esc` | Sheet closes, focus returns to trigger | U+E | `create-event-ui.test.tsx` | None |
| `B-03` | Organizer duplicate button works | On organizer event click `Duplicate this poll` | New event slug and organizer token issued | U+I+E | `event-page-ui.test.tsx`, `client-api.test.ts`, `duplicate-poll.spec.ts` | None |
| `B-04` | Participant duplicate CTA works | Participant post-vote click `Create your own like this` | Duplicate API called without organizer token | U+I+E | `event-page-ui.test.tsx`, `client-api.test.ts`, `share-loop.spec.ts` | None |
| `B-05` | Duplicate failure state visible | Force duplicate API error; click duplicate | Error banner shown; no silent failure | U+E | Partial | None |

### Suite C: Share-first and OG stack (`REQ-SHARE-01`, `REQ-SHARE-02`)

| Case ID | Subcase | Steps (exact click path) | Expected result | Layer | Current automation | Gap |
|---|---|---|---|---|---|---|
| `C-01` | Organizer `Share event` opens sheet | Click `Share event` | Dialog appears with `Copy link/Share/Email/QR code` | U+E | `event-page-ui.test.tsx`, `hot-path-buttons.spec.ts` | None |
| `C-02` | `Copy link` action works | Click `Copy link` | Clipboard write called, success state displayed | U+E | `event-page-ui.test.tsx` | None |
| `C-03` | Native share fallback path | Simulate share rejection, click `Share` | Falls back to copy path and status message | U+E | `event-page-ui.test.tsx` | None |
| `C-04` | `Email` button builds encoded mailto | Click `Email` | Subject/body include event title and `/s/:slug` URL | U+E | `event-page-ui.test.tsx` | None |
| `C-05` | `QR code` button opens QR modal | Click `QR code`, then `Close` | Modal opens and closes cleanly | U+E | `event-page-ui.test.tsx` | None |
| `C-06` | `/s/:slug` metadata correctness | Open `/s/:slug` | Canonical + OG title/url/image tags present | I+E | `backend-go handlers_test`, `share-link-routing.spec.ts` | None |
| `C-07` | OG image endpoint valid PNG | Open `/og/events/:slug.png` | `200`, `image/png`, cache headers | I+E | `backend-go handlers_test`, `og-image.spec.ts` | None |

### Suite D: Participant voting and trust (`REQ-TZ-01`, `REQ-LOOP-01`)

| Case ID | Subcase | Steps (exact click path) | Expected result | Layer | Current automation | Gap |
|---|---|---|---|---|---|---|
| `D-01` | Name required before vote | Without name click first slot | Inline error shown; no vote persisted | U+E | `event-page-ui.test.tsx`, `hot-path-buttons.spec.ts` | None |
| `D-02` | Name + click saves vote | Fill name, click slot | `Your vote saved` appears | U+I+E | `event-page-ui.test.tsx`, `client-api.test.ts`, `multi-user-voting.spec.ts` | None |
| `D-03` | Cannot-make brush applies | Click `Can't make`, then slot | Slot styled cannot-make; payload includes `cannot_make` | U+I+E | `event-page-ui.test.tsx`, `client-api.test.ts` | None |
| `D-04` | Timezone selector updates grid labels | Change participant timezone | Visible slot labels shift correctly | U+E | `timezone.test.ts`, `regression-coverage.spec.ts` | None |
| `D-05` | Post-vote organizer CTA visible | After vote check CTA block | `Create your own poll` CTA visible and clickable | U+E | `event-page-ui.test.tsx`, `share-loop.spec.ts` | None |

### Suite E: Organizer reminders/finalize/actions (`REQ-REMINDER-01`)

| Case ID | Subcase | Steps (exact click path) | Expected result | Layer | Current automation | Gap |
|---|---|---|---|---|---|---|
| `E-01` | `Save deadline` button works | Enter deadline then click `Save deadline` | Reminder status updates (`Due soon/Overdue`) | U+I+E | `event-page-ui.test.tsx`, `backend-go handlers_test`, `reminders-nudge.spec.ts` | None |
| `E-02` | `Send nudge` disabled when ineligible | No non-respondents or not configured | Button disabled, no API call | U+E | `event-page-ui.test.tsx`, `hot-path-buttons.spec.ts` | None |
| `E-03` | `Send nudge` enabled when eligible | Configure deadline with non-respondents; click `Send nudge` | Reminder sent confirmation shown | U+I+E | `event-page-ui.test.tsx`, `backend-go handlers_test`, `reminders-nudge.spec.ts` | None |
| `E-04` | Enter/exit finalize mode | Click `Enter finalize mode` then `Exit finalize mode` | Finalize panel toggles reliably | U+E | `event-page-ui.test.tsx`, `hot-path-buttons.spec.ts` | None |
| `E-05` | Finalize with selected slot | Check slot checkbox, click `Finalize event` | Event locks; final time summary appears | U+I+E | `event-page-ui.test.tsx`, `backend-go handlers_test`, `webhook-integration.spec.ts` | None |
| `E-06` | Finalize with zero slots warning | Leave all unchecked, click finalize | Explicit no-slot finalization warning/state | U+E | `event-page-ui.test.tsx` | None |

### Suite F: Calendar overlay + advanced integrations (`REQ-CALENDAR-01`, `REQ-CALENDAR-02`)

| Case ID | Subcase | Steps (exact click path) | Expected result | Layer | Current automation | Gap |
|---|---|---|---|---|---|---|
| `F-01` | ICS import works | In advanced mode upload ICS | Busy blocks/suggestions populated | U+I+E | `create-event-ui.test.tsx`, `backend-go handlers_test`, `calendar-overlay.spec.ts` | None |
| `F-02` | Apply suggestions works | Click `Apply suggested free slots` | Suggested slots become selected | U+E | `create-event-ui.test.tsx`, `calendar-overlay.spec.ts` | None |
| `F-03` | Reset overlay works | Click `Reset overlay` | Busy/suggestions counters reset | U+E | Partial | None |
| `F-04` | Provider setup guidance shown | Providers not configured | Connect controls disabled + missing env hints visible | U+I+E | `create-event-ui.test.tsx`, `backend-go handlers_test` | None |
| `F-05` | Calendar connection list/config save | Organizer opens advanced tools, sets conflict/writeback calendars | Save persists selected calendars | U+I+E | `event-page-ui.test.tsx`, `backend-go handlers_test` | None |
| `F-06` | Reconnect-required revoked state | Simulate revoked provider | Reconnect status shown, writeback blocked | U+I+E | `event-page-ui.test.tsx`, `backend-go handlers_test` | None |
| `F-07` | Manual writeback button works | Locked event click `Write now` | Writeback status updates with provider event id | U+I+E | `event-page-ui.test.tsx`, `backend-go handlers_test` | None |

### Suite G: Webhook integration (`REQ-CALENDAR-02` adjacent)

| Case ID | Subcase | Steps (exact click path) | Expected result | Layer | Current automation | Gap |
|---|---|---|---|---|---|---|
| `G-01` | Save webhook URL | Fill `Webhook URL`, click `Save webhook` | Config persists and status row updates | U+I+E | `event-page-ui.test.tsx`, `backend-go handlers_test`, `webhook-integration.spec.ts` | None |
| `G-02` | Send webhook test | Click `Send test` | Delivery count increments and last event updates | U+I+E | `event-page-ui.test.tsx`, `backend-go handlers_test`, `webhook-integration.spec.ts` | None |
| `G-03` | Invalid webhook URL handling | Save empty/invalid URL | Error shown and button does not silently pass | U+I+E | `backend-go handlers_test` | None |

### Suite H: Groups recurring loops (`REQ-GROUP-01`)

| Case ID | Subcase | Steps (exact click path) | Expected result | Layer | Current automation | Gap |
|---|---|---|---|---|---|---|
| `H-01` | Group home loads defaults | Open group URL | Badges show timezone/type/duration/poll count | U+I+E | `group-page-ui.test.tsx`, `client-api.test.ts`, `groups-lifecycle.spec.ts` | None |
| `H-02` | Create from defaults button works | Fill optional title, click `Create from group defaults` | Success panel with `Open poll` + `Share URL` appears | U+I+E | `group-page-ui.test.tsx`, `client-api.test.ts`, `groups-lifecycle.spec.ts` | None |
| `H-03` | Recurring filter button works | Click `Recurring only` | History list filters to recurring events | U+I+E | `group-page-ui.test.tsx`, `client-api.test.ts`, `groups-lifecycle.spec.ts` | None |
| `H-04` | Empty history state clarity | Open new group with no polls | Empty-state message and CTA remain visible | U+E | `group-page-ui.test.tsx` | None |

### Suite I: SEO, about, and edge links (`REQ-SEO-01`)

| Case ID | Subcase | Steps (exact click path) | Expected result | Layer | Current automation | Gap |
|---|---|---|---|---|---|---|
| `I-01` | Alternatives page route works | Open `/alternatives/when2meet` | Correct heading and metadata | U+E | `seo-content-page.test.tsx`, `seo-pages.spec.ts` | None |
| `I-02` | Guides page route works | Open `/guides/timezone` | Correct heading and metadata | U+E | `seo-content-page.test.tsx`, `seo-pages.spec.ts` | None |
| `I-03` | About page localization | Switch language on about page | Localized title/body update correctly | U+E | `about-page-ui.test.tsx` | None |
| `I-04` | Event not found edge recovery | Open invalid event link | Clear explanation + `Create new event` CTA | U+E | `event-page-ui.test.tsx`, visual baseline | None |
| `I-05` | Organizer unavailable edge recovery | Open invalid organizer link | Unavailable message and recovery CTA | E | Visual baseline | None |

### Suite J: Accessibility and responsive resilience (`REQ-A11Y-01`, `REQ-MOBILE-01`)

| Case ID | Subcase | Steps (exact click path) | Expected result | Layer | Current automation | Gap |
|---|---|---|---|---|---|---|
| `J-01` | Dialog escape + focus return (share) | Open share sheet, press `Esc` | Dialog closes, focus restored to trigger | U+E | `event-page-ui.test.tsx` | None |
| `J-02` | Dialog background inertness | Open share/template sheet | Background content hidden from AT (`aria-hidden`/inert) | U | `event-page-ui.test.tsx`, `create-event-ui.test.tsx` | None |
| `J-03` | Timezone combobox semantics | Open timezone picker, type query, choose option | Correct combobox/listbox semantics and close behavior | U+E | `create-event-ui.test.tsx`, `regression-coverage.spec.ts` | None |
| `J-04` | Mobile touch scroll does not paint slots | Touch-scroll over proposed slot grid | No accidental slot toggles while scrolling | U | `proposed-slots-picker-ui.test.tsx` | None |
| `J-05` | 320px non-grid reflow | Render critical pages at 320px | No horizontal scroll; buttons remain operable | E | Partial visual baselines | None |
| `J-06` | Safe-area sticky actions on iOS | Mobile iOS viewport with keyboard/home-indicator | Sticky actions not clipped; CTA clickable | U+E | CSS + partial | None |

### Suite K: Performance regression suite (`REQ-PERF-01`)

| Case ID | Subcase | Steps (exact click path) | Expected result | Layer | Current automation | Gap |
|---|---|---|---|---|---|---|
| `K-01` | Heavy create grid uses deferred render hints | Open create availability section | Grid container has `defer-render` | U | `create-event-ui.test.tsx` | None |
| `K-02` | Availability grid uses deferred render hints | Open event page | Grid surface has `defer-render` | U | `event-page-ui.test.tsx` | None |
| `K-03` | Lazy mount mounts when intersecting | Trigger observer intersection | Placeholder swaps to real content | U | `deferred-mount.test.tsx` | None |
| `K-04` | Lazy mount fallback without observer | Run without `IntersectionObserver` | Content mounts immediately | U | `deferred-mount.test.tsx` | None |
| `K-05` | Live updates skip hidden tab | Set document hidden and trigger refresh loop | No redundant update call until visible | U+E | `event-page-ui.test.tsx` | None |

### Suite L: Organizer + voter enabled-control matrix (`REQ-MOBILE-01`, `REQ-TZ-01`, `REQ-SHARE-01`)

| Case ID | Subcase | Steps (exact click path) | Expected result | Layer | Current automation | Gap |
|---|---|---|---|---|---|---|
| `L-01` | Organizer desktop theme mode buttons | Open organizer event; click `Light` -> `Dark` -> `Auto` | Active theme button updates each click; no dead controls | E | `organizer-voter-controls-matrix.spec.ts` | None |
| `L-02` | Organizer desktop language mode coverage | On organizer event change language select across all supported locale values | Locale select accepts each value and stays interactive | E | `organizer-voter-controls-matrix.spec.ts` | None |
| `L-03` | Organizer rename button path | In `Event overview` edit `Event name`; click `Save name` | Success message appears; event title updates | U+E | `event-page-ui.test.tsx`, `organizer-voter-controls-matrix.spec.ts` | None |
| `L-04` | Organizer share action buttons matrix | Open `Share event` sheet and exercise `Copy link`, `Share`, `Email`, `QR code` | Share dialog opens; all action controls present; QR modal opens/closes | U+E | `event-page-ui.test.tsx`, `organizer-voter-controls-matrix.spec.ts` | None |
| `L-05` | Organizer close voting/cancel path | Click `Close voting`, verify finalize controls, then `Cancel close` | Finalize controls appear/disappear correctly | U+E | `event-page-ui.test.tsx`, `organizer-voter-controls-matrix.spec.ts` | None |
| `L-06` | Organizer best-time shortcut | With participant votes present click `Choose this time` in best-time card | Event locks/finalizes and locked-state message appears | U+E | `event-page-ui.test.tsx`, `organizer-voter-controls-matrix.spec.ts` | None |
| `L-07` | Organizer slot-voters collapsible | Open `Slot voters` panel from collapsed default | Panel expands and participant names render | U+E | `event-page-ui.test.tsx`, `organizer-voter-controls-matrix.spec.ts` | None |
| `L-08` | Voter join gate + timezone + email opt-in | On voter page click slot without name, switch timezone, enable email opt-in, fill email | Name-required gate shown, timezone updates, email field usable | U+E | `event-page-ui.test.tsx`, `organizer-voter-controls-matrix.spec.ts` | None |
| `L-09` | Voter vote-type buttons matrix | Click `Can make`, `If needed`, `Can't make` and vote slots in each mode | Brush mode changes and votes save without dead clicks | U+E | `event-page-ui.test.tsx`, `organizer-voter-controls-matrix.spec.ts` | None |
| `L-10` | Mobile organizer/voter controls | iPhone viewport: organizer opens share sheet; voter switches brush and votes | Core controls are reachable/clickable; no horizontal overflow | E | `mobile-reliability.spec.ts`, `organizer-voter-controls-matrix.spec.ts` | None |

## 4. Missing functionality (from research) and blocked tests

The following are recommended by deep research but are not yet productized, so full test suites are blocked until feature implementation:

| Missing feature | Research source | Blocked suites | What to implement first |
|---|---|---|---|
| Guided first-run tutorial for grid/timezone | report.md audit checklist | Onboarding suite | New onboarding UI + state persistence |
| Instant demo poll mode | report.md audit checklist | Activation suite | Demo event route + sample data generation |
| Share copy presets tied to use case templates | report.md growth hooks + UIUX actionable | Share personalization suite | Share-copy variant selector and analytics |

## 5. Immediate execution order (high-risk first)

1. Hot-path buttons and no-op click regressions (`A-01..A-04`, `C-01`, `E-01..E-04`, `D-01..D-02`).
2. Reminder/integration disabled-vs-enabled state gating (`E-02`, `F-04`, `G-03`).
3. Mobile reliability checks (`J-04`, `J-05`, `J-06`).
4. Remaining coverage for currently implemented advanced features (`F-05..F-07`, `K-05`).
