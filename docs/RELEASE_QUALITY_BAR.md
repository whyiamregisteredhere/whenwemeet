# Release Quality Bar

This file defines the minimum bar for shipping changes to `whenwemeet.io`.

Passing tests alone is not enough. A release is only acceptable when correctness, speed, intuition, and edge/runtime safety all stay within the expected product contract.

## Ship criteria

A release is shippable only when all relevant bars below are green.

## 1. Correctness

Required command:

```bash
./tools/tests_release.sh
```

This must stay green.

Minimum product contract:

- create event works
- organizer can open the event
- participants can join and vote
- reload does not break active flows
- finalize works
- locked event remains readable and valid

## 2. Realism

Use for higher-risk launches, major event-page changes, or public traffic pushes:

```bash
./tools/tests_full_after_gate.sh
```

This must stay green for:

- interruption and retry behavior
- reload during in-flight work
- participant recovery after browser restart
- realistic groups of `3`, `10`, `20`, and `50` participants
- worker rate-limit threshold and abuse smoke

## 3. Edge/runtime safety

If the change touches:

- `functions/api/*`
- Cloudflare Pages worker helpers
- KV / D1 / Turnstile integration
- production publish scripts

run:

```bash
./tools/smoke_live_prod_edge.sh
```

Required outcome:

- real create works
- real fetch works
- cleanup works
- no worker exception
- no HTML error page

## 4. Speed

Required command:

```bash
./tools/smoke_performance.sh
```

Current local budgets:

- create page shell visible: under `1200ms`
- create submit to reachable event/open state: under `2500ms`
- event page shell visible: under `1500ms`
- participant vote tap to visible `Saving changes...`: under `300ms`
- participant vote tap to final `Your vote saved`: under `2200ms`

These are perceived-speed budgets, not backend benchmarking targets.
They exist to catch regressions like blank screens, dead-feeling buttons, or delayed visible feedback.

## 5. Intuition and viewport validation

For UI changes, validate separately on:

- desktop
- common phone
- narrow phone when space is tight

Also validate tablet/iPad when the surface is:

- layout-sensitive
- interaction-sensitive
- sticky-action related
- dialog/sheet related
- scroll-related
- core create/vote/finalize related

Use:

```bash
./tools/triage_device_matrix.sh <spec-or-grep>
```

## 6. Manual release spot check

Before high-visibility launches, do a short manual pass:

1. create on phone
2. open event from shared link in a fresh session
3. first participant vote
4. second participant vote
5. finalize
6. reopen locked event from phone

This should confirm:

- next action is obvious
- no dead-looking buttons
- errors are visible where the user is looking
- locked state feels conclusive, not half-open

## 7. Non-shippable conditions

Do not ship when any of these are true:

- trusted release gate is red
- performance smoke is red
- live edge smoke is red for edge changes
- mobile error state is off-screen or unclear
- first vote feedback is visually ambiguous
- create, join, vote, or finalize depends on known manual recovery
- a new feature adds friction to the hot path without strong product value

## 8. Priority order when tradeoffs exist

When quality bars conflict, protect them in this order:

1. correctness
2. edge/runtime safety
3. intuition on mobile
4. speed
5. broader inventory coverage

Broad test inventory is useful, but it does not outrank the product hot path.
