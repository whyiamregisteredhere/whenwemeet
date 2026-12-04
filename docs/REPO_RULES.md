# Repo Rules

This document captures the product and execution rules that are now treated as repository-level defaults.

These rules are not suggestions. New work should follow them unless the owner explicitly changes direction.

## 1. Product shape

whenwemeet.io is a lightweight group scheduling tool.

Core job:

1. organizer creates an event fast
2. organizer shares one link
3. participants vote availability quickly
4. best time becomes obvious
5. organizer can lock and share the final answer

The product is not:

- a booking system
- a calendar replacement
- a project-management tool
- a feature-heavy scheduling suite

## 2. Primary product principles

### Keep the hot path short

Default flow must optimize for:

- first-time understanding
- low tap count
- low scroll depth
- low setup friction

If a feature slows down create, vote, or share for most users, it belongs behind `Advanced` or should not exist.

### No-signup, low-friction by default

Default assumptions:

- participants should not need accounts
- organizer setup should work in under 30 seconds
- links should be enough to start collaborating

### Mobile-first over desktop density

When tradeoffs appear:

- prefer one-handed mobile ergonomics over denser desktop layouts
- prefer larger touch targets over tighter packing
- prefer obvious actions over compact expert UI

### Remove UI before explaining UI

If users do not understand what to click next:

- first remove unnecessary controls
- then reorder remaining controls
- only then add helper copy if still needed

### Only relevant controls per state

Every major state must show only actions relevant to that state.

Axes that matter:

- organizer vs participant
- open vs locked event
- mobile vs desktop
- one-time vs recurring
- first-time vs return use

Hidden or removed controls are preferred over showing disabled or irrelevant controls.

## 3. Create flow rules

### Default mode

- `One-time` is the default event type unless explicitly changed later.
- Default event length is `30 minutes`.
- Default timezone is auto-detected.
- If no specific time slots are painted, the event means voters may vote for any time inside the selected visible range.

### Main-path fields only

The create page hot path should focus on:

- event type
- dates or weekdays
- time options grid / range
- create and share

Keep out of the default top section unless proven necessary:

- timezone changes
- duration tweaks
- privacy controls
- passcodes
- expiration
- custom URLs
- contact requirements
- organizer-only notes or metadata

Those belong in `Advanced settings`.

### One-time vs recurring

- One-time means one or more specific dates.
- Recurring means a repeating weekly pattern.
- For recurring events, weekday selection belongs before the grid, not buried below it.
- For one-time events, calendar multi-select is preferred over repetitive add/remove buttons.

### Time selection meaning

Time copy must stay explicit:

- organizer may paint specific slots
- leaving slots blank means any time in the chosen range is allowed
- start/end range and duration are adjustable in Advanced

### Date safety

- Users must not be able to create events in the past.
- If duplicate date selection occurs, feedback must be obvious.
- Feedback should favor direct visible state changes over silent no-ops.

## 4. Event page rules

### Participant flow

Participant view must optimize for:

- instant understanding
- minimum setup before first vote
- mobile reachability
- local-time clarity

Rules:

- if participant identity is required, enforce it clearly before vote submission
- participant helper copy should be short and action-oriented
- timezone should be understandable, but optional controls should not dominate
- participant options should stay collapsed unless needed

### Organizer flow

Organizer view must optimize for:

- quick reading of signal
- clear next action
- easy sharing
- clean transition from voting to final answer

Rules:

- organizer-only controls must not leak into participant views
- locked state must feel like a final answer, not an admin dashboard
- organizer can edit locked time later if needed
- reminder, sharing, and finalization tools should be prominent only when relevant

### Locked/finalized state

Locked state should behave like a result surface.

Priorities:

1. show the chosen answer clearly
2. make sharing the answer easy
3. make calendar export obvious
4. reduce non-essential controls

Do not leave the locked state looking like an open voting screen.

## 5. Share and growth rules

### Share-first loop

The main product loop is:

- create
- share
- vote
- lock
- share final answer

Design and copy should strengthen this loop.

### Final answer is a share artifact

Locked events should generate a shareable result, not just an internal organizer confirmation.

Implications:

- final-answer surface should be clean and visually strong
- final-answer image or export must feel worth sharing
- share CTA copy should be answer-first in locked state

### Participant-to-organizer loop

The product should make it natural for participants to later create their own event.

This is a growth loop, but it must not clutter the main flow.

## 6. Marketing / why page rules

`/why-whenwemeet` is the single positioning page.

Rules:

- it replaces `about`
- it must be readable in seconds
- it must be sharp, simple, and product-first
- it must not become a comparison article, founder page, or feature dump
- it should push toward `Create event`

Avoid:

- large text walls
- generic SaaS copy
- excessive screenshots
- decorative complexity without clarity

## 7. Advanced features policy

Advanced features are allowed only if they satisfy both:

1. useful for a meaningful organizer segment
2. hidden from the default hot path

Examples of advanced-only surfaces:

- custom slugs
- passcodes
- expiration
- optional privacy requirements
- contact or organizer-note requirements
- integrations and power-user tooling

Advanced settings must not make the product feel complicated for first-time users.

## 8. Implementation rules for contributors and agents

### Before adding UI

Ask:

1. Does this help create, vote, share, or lock?
2. Does it belong in the default path or advanced?
3. Does it improve mobile first?
4. Does it remove confusion or add explanation debt?

If the answer is weak, do not add it.

### Before shipping

For meaningful UI changes, check these surfaces:

- organizer open event
- participant open event
- locked/finalized event
- desktop browser
- narrow phone viewport
- common phone viewport
- tablet-class viewport when the issue is layout- or interaction-sensitive

### UI triage must compare device classes explicitly

Any bug triage or feature validation that touches UI must compare desktop and mobile explicitly.

Minimum default comparison:

- desktop browser
- narrow phone viewport
- common phone viewport

Also include tablet-class validation when the issue involves any of:

- layout or breakpoints
- sticky CTAs or bottom bars
- scrolling or scroll restoration
- modals, sheets, or dialogs
- drag, tap, or gesture-heavy interactions
- create, vote, share, or finalize hot paths

Do not assume a desktop fix also fixes phones.
Do not assume a phone fix also holds on tablet widths.
- organizer locked event
- participant open event
- mobile create flow
- mobile voting flow
- desktop organizer flow
- `/why-whenwemeet`

### Documentation rule

If a workflow or repository rule changes, update:

- `README.md`
- `AGENTS.md`
- `.github/copilot-instructions.md`
- this file if the rule itself changed

## 9. Non-goals and anti-patterns

Avoid pushing the product toward:

- enterprise complexity
- mandatory accounts
- multi-step clutter for default users
- admin-heavy locked state
- desktop-first layouts that degrade mobile
- SEO pages that dilute clarity
- large new dependencies for simple UI problems

## 10. Decision override policy

This file documents current defaults derived from actual project direction.

If the owner gives a new rule that conflicts with this document:

- follow the new explicit rule
- update this file in the same workstream
- do not leave stale guidance behind
