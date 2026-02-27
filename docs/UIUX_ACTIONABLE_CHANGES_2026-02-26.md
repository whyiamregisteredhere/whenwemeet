# UI/UX Actionable Change List (Execution Start)

## P0 changes (do first)

1. Reduce create-page vertical fatigue.
- Why: large slot grid pushes key decisions below fold.
- Change: keep the slot grid inside a bounded scroll panel and add helper guidance.
- Status: In progress (implemented in code this round).
- Acceptance check:
  - On desktop and mobile, page-level scroll to submit button is reduced.
  - Grid remains fully interactive.

2. Make zero-slot finalization explicit.
- Why: organizer can finalize with no slot, but outcome is easy to miss.
- Change: show a warning in lock panel when no final slot is selected.
- Status: In progress (implemented in code this round).
- Acceptance check:
  - Organizer sees explicit warning before finalizing with zero slots.
  - Warning disappears when one or more slots are selected.

3. Improve readability of dense helper copy.
- Why: low-contrast microcopy can slow scanning in long sessions.
- Change: prioritize critical notices (warnings/errors) with stronger weight/contrast.
- Status: Planned.
- Acceptance check:
  - Critical state text meets contrast expectations in light and dark themes.

## P1 changes (next sprint)

4. Proactive pre-vote guidance for participants.
- Why: users currently discover name requirement only after a failed action.
- Change: show clear "enter your name first" helper before first vote.
- Status: In progress (implemented in code this round).
- Acceptance check:
  - New participants see guidance before interacting with slot grid.
  - Validation still appears inline if they click without name.

5. Progressive disclosure for organizer tools.
- Why: share/reminders/integrations/lock sections create high cognitive load.
- Change: add "Basic" and "Advanced" grouping with persisted preference.
- Status: Planned.
- Acceptance check:
  - Default organizer view shows only share + core status.
  - Advanced controls remain one click away.

6. Stronger share-link personalization.
- Why: growth depends on social and chat forwarding quality.
- Change: add contextual share copy presets (team sync, interview loop, study group) and event stats in share message.
- Status: Planned.
- Acceptance check:
  - Share text auto-adapts by event type/template.
  - Organizer can switch copy variants in one click.

7. Improve advanced-mode discoverability.
- Why: advanced capabilities exist but are not clearly signposted.
- Change: add a lightweight "Advanced tools" affordance with short value explanation.
- Status: Planned.
- Acceptance check:
  - First-time organizer can find reminders/integrations without scrolling hunt.

## P2 changes (hardening)

8. Mobile compaction pass.
- Why: long forms + data grids on narrow viewports create fatigue.
- Change: tighten spacing and defer non-critical copy behind expandable hints on mobile.
- Status: Planned.
- Acceptance check:
  - At 390px width, key actions stay visible without excessive vertical scanning.

9. CTA prioritization A/B test.
- Why: participant-to-organizer conversion is a growth loop.
- Change: test CTA position and label variants after vote saved.
- Status: Planned.
- Acceptance check:
  - Track conversion uplift with `participant_to_organizer_cta_clicked` and poll creation follow-through.

10. Share-preview trust pass.
- Why: off-platform previews affect click-through and poll starts.
- Change: include clearer title/date/response context in OG image and share page above-the-fold.
- Status: Planned.
- Acceptance check:
  - Link previews remain readable across major social/chat surfaces.

## Current implementation touched in this round

- `frontend/src/pages/CreateEventPage.tsx`
  - Added bounded, scrollable wrapper for proposed slots matrix.
  - Added guidance text for long-grid navigation.
- `frontend/src/pages/EventPage.tsx`
  - Added proactive participant helper before first vote.
  - Added clearer organizer warning when finalizing without selected slots.
  - Improved cleanup of name-required error once user starts typing.
