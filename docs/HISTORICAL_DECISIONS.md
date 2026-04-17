# Historical Decisions

This file records important product and workflow decisions that were made during active development, so future sessions do not need to rediscover them from chat history.

## Product direction

### The product is mobile-first

Reason:

- many users open links from chat apps on phones
- first-time participants need to understand and vote quickly with one hand

Consequence:

- mobile ergonomics outrank desktop density
- sticky mobile CTAs and large touch targets are acceptable
- repeated top-of-screen interactions are a smell

### Simplicity wins over configurability

Reason:

- feedback repeatedly showed users felt lost when too many options appeared at once

Consequence:

- hot path should stay minimal
- extra configuration moves behind Advanced
- helper text must stay short and action-focused

### One-time is the default

Reason:

- one-time events are the more intuitive first-run case
- seeing one-time and recurring equally weighted made people pause and think too much

Consequence:

- recurring remains available but should not dominate the first decision

### No painted slots can mean “any time in range”

Reason:

- forcing painted slots created unnecessary friction and backend payload bloat

Consequence:

- empty slot selection is valid
- backend stores compact intent instead of expanded slot lists where possible

### Locked state should feel like an answer

Reason:

- previous locked views looked like unfinished admin surfaces and were not worth sharing

Consequence:

- locked state focuses on final answer, sharing, and calendar actions
- unnecessary share options should be reduced in finalized state
- organizer still needs the ability to edit the locked time later

### Advanced settings should not leak into the create hot path

Reason:

- timezone, length, passcodes, and other controls were overwhelming when shown too early

Consequence:

- default create flow should prioritize type, dates/weekdays, and time options
- custom URL, passcode, expiration, privacy/contact details belong in Advanced

### Calendar multi-select is better than repetitive add buttons for one-time events

Reason:

- add-date button behavior was unclear and caused repeated dead-click confusion

Consequence:

- prefer direct calendar selection with visible selected dates
- feedback should show what was added and what happens next

### Recurring weekday choice belongs before the grid

Reason:

- selecting weekdays after the grid hid a core decision and confused setup order

Consequence:

- recurring users choose weekdays before interacting with time options

### Marketing page must stay simple and readable

Reason:

- earlier versions of `/why-whenwemeet` were described as empty, messy, or unreadable

Consequence:

- fewer sections
- short copy
- immediate CTA
- no founder-story drift, no dense comparison article behavior

## Engineering / repo workflow

### Production publish should be one command

Decision:

- use `./tools/publish_prod.sh` as the preferred operator path

Reason:

- lowers operator error rate
- makes handoff to another machine simpler

### Repository onboarding must be self-contained

Decision:

- maintain `README.md`, `AGENTS.md`, `.github/copilot-instructions.md`, and docs for development/tools

Reason:

- development should be resumable on another laptop or by another coding assistant without relying on memory

### Local secrets stay out of git, but paths should be documented locally

Decision:

- secret paths are documented in `.local/SECRET_LOCATIONS.md`

Reason:

- practical operator handoff without committing credentials

### Generated build artifacts should not be tracked

Decision:

- files like `frontend/tsconfig.tsbuildinfo` should not stay in version control

Reason:

- they create noisy diffs and unstable commit state

## How to use this file

When a new durable rule emerges:

1. add the decision here
2. if it is a standing policy, also update `docs/REPO_RULES.md`
3. update onboarding docs if contributors need to know immediately
