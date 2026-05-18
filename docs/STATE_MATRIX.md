# State Matrix

This file maps the main product states to:

- what the user should see
- what should stay hidden
- which file owns the behavior
- which tests protect the state

Use it before adding controls. If a control does not clearly belong to the current state, it should probably be hidden or moved behind progressive disclosure.

## Create: one-time

Primary user:

- organizer

Primary goal:

- choose specific dates and define the available voting window quickly

Visible controls:

- title
- event type toggle
- one-time calendar date selection
- time options section
- create CTA
- advanced settings disclosure

Hidden or de-emphasized controls:

- recurring weekday picker
- privacy/passcode/contact fields until advanced is opened
- non-essential decorative help blocks

Primary CTA:

- `Create event`

Key files:

- [frontend/src/pages/CreateEventPage.tsx](/Users/yube/git/when2plan/frontend/src/pages/CreateEventPage.tsx)
- [frontend/src/components/ProposedSlotsPicker.tsx](/Users/yube/git/when2plan/frontend/src/components/ProposedSlotsPicker.tsx)

Key tests:

- [frontend/src/test/create-event-ui.test.tsx](/Users/yube/git/when2plan/frontend/src/test/create-event-ui.test.tsx)
- [frontend/src/test/proposed-slots-picker-ui.test.tsx](/Users/yube/git/when2plan/frontend/src/test/proposed-slots-picker-ui.test.tsx)
- `frontend/e2e/create-validation-edge.spec.ts`

## Create: recurring

Primary user:

- organizer

Primary goal:

- choose weekdays before interacting with the time grid

Visible controls:

- title
- event type toggle
- weekday picker in the main flow
- time options section
- create CTA

Hidden or de-emphasized controls:

- one-time calendar selection
- advanced-only configuration until explicitly opened

Primary CTA:

- `Create event`

Key files:

- [frontend/src/pages/CreateEventPage.tsx](/Users/yube/git/when2plan/frontend/src/pages/CreateEventPage.tsx)

Key tests:

- [frontend/src/test/create-event-ui.test.tsx](/Users/yube/git/when2plan/frontend/src/test/create-event-ui.test.tsx)
- `frontend/e2e/hot-path-buttons.spec.ts`

## Participant: open event desktop

Primary user:

- participant

Primary goal:

- understand how to vote and submit availability quickly

Visible controls:

- event title and state badge
- name or identity field only if needed
- timezone context
- vote type control
- availability grid
- optional participant extras only when relevant

Hidden or de-emphasized controls:

- organizer-only share/reminder/finalize actions
- organizer-only history/management actions
- locked-state answer surface

Primary CTA:

- vote directly on the grid

Key files:

- [frontend/src/pages/EventPage.tsx](/Users/yube/git/when2plan/frontend/src/pages/EventPage.tsx)

Key tests:

- [frontend/src/test/event-page-ui.test.tsx](/Users/yube/git/when2plan/frontend/src/test/event-page-ui.test.tsx)
- `frontend/e2e/event-state-visibility.spec.ts`
- `frontend/e2e/multi-user-voting.spec.ts`

## Participant: open event mobile

Primary user:

- participant on phone

Primary goal:

- reach the grid fast with one hand

Visible controls:

- title and compact status
- immediate start hint when helpful
- compact identity step
- grid near the top of the interaction flow
- optional controls behind disclosure when possible

Hidden or de-emphasized controls:

- desktop side rail patterns
- organizer controls
- excessive explanation before first vote

Primary CTA:

- tap the grid

Key files:

- [frontend/src/pages/EventPage.tsx](/Users/yube/git/when2plan/frontend/src/pages/EventPage.tsx)
- [frontend/src/components/MobileActionBar.tsx](/Users/yube/git/when2plan/frontend/src/components/MobileActionBar.tsx)

Key tests:

- [frontend/src/test/event-page-ui.test.tsx](/Users/yube/git/when2plan/frontend/src/test/event-page-ui.test.tsx)
- `frontend/e2e/mobile-reliability.spec.ts`
- `frontend/e2e/event-state-visibility.spec.ts`

## Organizer: open event

Primary user:

- organizer while voting is still open

Primary goal:

- monitor signal, share the event, and decide when to close voting

Visible controls:

- organizer event overview
- share actions
- recommendation / readiness signals
- reminder tools when relevant
- voting grid and rankings
- lock / close-voting workflow

Hidden or de-emphasized controls:

- participant join controls
- locked-state final-answer emphasis until voting is actually closed

Primary CTA:

- depends on state:
  - share the event when responses are low
  - close voting / lock best time when signal is strong

Key files:

- [frontend/src/pages/EventPage.tsx](/Users/yube/git/when2plan/frontend/src/pages/EventPage.tsx)
- [frontend/src/api/client.ts](/Users/yube/git/when2plan/frontend/src/api/client.ts)

Key tests:

- [frontend/src/test/event-page-ui.test.tsx](/Users/yube/git/when2plan/frontend/src/test/event-page-ui.test.tsx)
- `frontend/e2e/organizer-voter-controls-matrix.spec.ts`
- `frontend/e2e/share-actions.spec.ts`

## Organizer: locked event

Primary user:

- organizer after final answer is chosen

Primary goal:

- share the final answer and optionally revise it later

Visible controls:

- final-answer summary
- share/export actions relevant to the locked state
- calendar actions
- edit locked time action

Hidden or removed controls:

- open-voting reminders
- duplicate management clutter
- participant-facing join prompts
- rename flow when policy says locked events should not rename

Primary CTA:

- share the final answer

Key files:

- [frontend/src/pages/EventPage.tsx](/Users/yube/git/when2plan/frontend/src/pages/EventPage.tsx)

Key tests:

- [frontend/src/test/event-page-ui.test.tsx](/Users/yube/git/when2plan/frontend/src/test/event-page-ui.test.tsx)
- `frontend/e2e/event-state-visibility.spec.ts`
- `frontend/e2e/results-export.spec.ts`

## Participant: locked event

Primary user:

- participant arriving after the answer is finalized

Primary goal:

- see the answer immediately

Visible controls:

- final-answer card
- compact context
- export/calendar actions when relevant

Hidden or removed controls:

- voting controls
- join prompts
- organizer management actions
- open-state explanatory clutter

Primary CTA:

- consume or save the final answer

Key files:

- [frontend/src/pages/EventPage.tsx](/Users/yube/git/when2plan/frontend/src/pages/EventPage.tsx)

Key tests:

- [frontend/src/test/event-page-ui.test.tsx](/Users/yube/git/when2plan/frontend/src/test/event-page-ui.test.tsx)
- `frontend/e2e/event-state-visibility.spec.ts`

## Marketing: why page

Primary user:

- first-time visitor

Primary goal:

- understand the product quickly and click into create flow

Visible controls:

- brand
- concise hero
- concise proof
- create CTA

Hidden or removed controls:

- unnecessary nav links
- duplicate explanations
- feature dump behavior

Primary CTA:

- `Create event`

Key files:

- [frontend/src/pages/WhyWhenWeMeetPage.tsx](/Users/yube/git/when2plan/frontend/src/pages/WhyWhenWeMeetPage.tsx)
- [frontend/src/pages/SeoContentPage.tsx](/Users/yube/git/when2plan/frontend/src/pages/SeoContentPage.tsx)

Key tests:

- [frontend/src/test/why-whenwemeet-page-ui.test.tsx](/Users/yube/git/when2plan/frontend/src/test/why-whenwemeet-page-ui.test.tsx)
- [frontend/src/test/seo-content-page.test.tsx](/Users/yube/git/when2plan/frontend/src/test/seo-content-page.test.tsx)
- [frontend/src/test/about-route-redirect.test.tsx](/Users/yube/git/when2plan/frontend/src/test/about-route-redirect.test.tsx)
