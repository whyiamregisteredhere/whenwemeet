# Local Model Readiness

This document audits the repository from the perspective of smaller or less agentic local models and defines what to prepare next so they can work with less guessing.

The goal is not "AI compatibility" in the abstract. The goal is:

1. faster orientation
2. lower context waste
3. fewer wrong edits caused by hidden rules
4. easier continuation on another machine or in another assistant

## Current readiness summary

Current state: `usable, but still too implicit`

What is already good:

- strong repo-level product guidance in [docs/REPO_RULES.md](/docs/REPO_RULES.md)
- historical decisions captured in [docs/HISTORICAL_DECISIONS.md](/docs/HISTORICAL_DECISIONS.md)
- practical onboarding in [README.md](/README.md), [AGENTS.md](/AGENTS.md), and [.github/copilot-instructions.md](/.github/copilot-instructions.md)
- reproducible wrapper scripts in `tools/`
- broad frontend test coverage and E2E coverage
- low-token operator workflow in [docs/LOW_TOKEN_WORKFLOW.md](/docs/LOW_TOKEN_WORKFLOW.md)
- focused smoke scripts in `tools/`
- prompt templates in [docs/PROMPT_TEMPLATES.md](/docs/PROMPT_TEMPLATES.md)

What is still hard for local models:

- too much logic is concentrated in a few oversized files
- architecture is discoverable only by reading code, not by reading one concise map
- state rules are documented at product level, but not yet mapped clearly to code surfaces
- there is no single "edit this surface -> run these tests" guide
- current baseline status and non-blocking warnings are not tracked in one small human-readable place

## Audit

## 1. Main reasoning bottlenecks

### Oversized files

Largest product files:

- `frontend/src/pages/EventPage.tsx` ~ 4.2k lines
- `frontend/src/pages/CreateEventPage.tsx` ~ 2.6k lines
- `frontend/src/test/event-page-ui.test.tsx` ~ 2.4k lines
- `backend-go/internal/service/service.go` ~ 1.6k lines

Impact on local models:

- harder chunk selection
- weaker global reasoning
- more accidental edits in the wrong section
- higher chance of missing related state branches

### Hidden architecture

The repo has a good top-level map, but it lacks one concise code-oriented architecture file answering:

- which page owns which flow
- which API routes each page depends on
- which backend layers hold business rules vs transport concerns
- which tests protect which surfaces

Local models do better when this is explicit rather than inferred.

### Hidden state matrix

The product depends on state-sensitive UI:

- organizer vs participant
- open vs locked
- mobile vs desktop
- one-time vs recurring
- create vs vote vs final answer

Those rules exist in policy docs, but not in one compact "UI state matrix" that points to code and tests.

### Weak task-to-test routing

The project has many tests, which is good, but smaller models need direct mapping such as:

- editing create flow -> run these 3 unit suites and these 2 e2e files
- editing event page organizer controls -> run these exact suites

Without that, they either run too much or too little.

### No explicit known-issues ledger

At the time of writing, the frontend unit baseline is green again, but the repository still needs one small file describing:

- current trusted commands
- currently failing or flaky suites when they appear
- non-blocking warnings worth knowing about
- whether a red state is safe to ignore for a narrow change

## 2. Current strengths to preserve

Do not lose these:

- repo rules and historical decisions already remove a lot of product ambiguity
- deploy is already reduced to one main script
- secrets are kept out of git
- wrapper scripts reduce command drift
- types in `frontend/src/types/api.ts` provide a useful contract snapshot

This means the project is already above average for handoff. The missing piece is code-oriented context, not more general guidance.

## What to prepare next

Priority order is strict.

## P0: Add context files that reduce code-reading cost

These are the highest-value additions for local models.

### 1. Add `docs/ARCHITECTURE_MAP.md`

Purpose:

- one-page system map
- route -> page -> API -> backend layer mapping

Should include:

- frontend routes from `frontend/src/App.tsx`
- page ownership
- primary components used by each page
- API endpoints each page depends on
- backend files that enforce the page's main behavior

Why:

- local models can reason from surface to implementation without opening the whole repo

### 2. Add `docs/STATE_MATRIX.md`

Purpose:

- map product states to visible controls, code locations, and tests

Rows should include:

- create one-time
- create recurring
- participant open
- organizer open
- organizer locked
- participant locked
- mobile-specific action surfaces

Columns should include:

- visible controls
- hidden controls
- primary CTA
- key files
- key tests

Why:

- this product is state-heavy; local models need this more than they need more prose

### 3. Add `docs/TEST_ROUTING.md`

Purpose:

- tell the model exactly what to run for each edit area

Sections:

- create flow
- event page
- marketing pages
- share/export flows
- backend event lifecycle
- deploy scripts/docs

Why:

- avoids both under-testing and expensive full-suite guessing

### 4. Add `docs/KNOWN_ISSUES.md`

Purpose:

- record current failing suites, flaky tests, and temporary exceptions

Should include:

- exact command
- current status
- date last confirmed
- owner or next expected cleanup

Why:

- local models should not have to rediscover known red states

### 5. Add `docs/DOMAIN_MODEL.md`

Purpose:

- compact explanation of core entities and invariants

Must cover:

- event
- participant
- availability
- heatmap
- locked slot / final answer
- organizer token vs participant edit token
- one-time vs recurring
- `any_time` semantics

Why:

- business rules are otherwise spread across frontend types, service logic, and tests

## P1: Restructure code so smaller models can edit safely

These are structural improvements. They matter more than prompt tuning.

### 6. Split `EventPage.tsx`

Current problem:

- one file owns too many concerns: header, organizer controls, voting grid, sharing, locking, reminders, mobile adaptations

Target split:

- `EventPageShell`
- `EventPageHeader`
- `OrganizerControlsPanel`
- `ParticipantIdentityPanel`
- `VoteGridPanel`
- `LockedStatePanel`
- `ShareActionsPanel`

Why:

- smaller models fail more often in giant mixed-responsibility files

### 7. Split `CreateEventPage.tsx`

Target split:

- `CreatePageHeader`
- `EventTypeSection`
- `DateSelectionSection`
- `TimeOptionsSection`
- `AdvancedSettingsSection`
- `CreateActionBar`

Why:

- create flow is the highest-change surface
- it should be the easiest surface for local models to reason about

### 8. Split `event-page-ui.test.tsx`

Current problem:

- too large, mixed concerns, hard to use as a confidence signal

Target split by concern:

- organizer-state tests
- participant-state tests
- locked/finalized tests
- mobile layout tests
- live sync / polling tests

Why:

- local models need narrow regression feedback, not a giant omnibus suite

### 9. Reduce business-rule concentration in `service.go`

Not necessarily by full redesign.

Practical split:

- event creation / validation
- slot normalization
- participant management
- lock/finalize logic
- share/final-answer helpers

Why:

- local models do better with smaller rule modules and clearer function neighborhoods

## P2: Add machine-friendly helper artifacts

These are optional after P0 and P1, but useful.

### 10. Add `tools/context_pack.sh`

Purpose:

- print the minimal repo context for a requested surface

Examples:

```bash
./tools/context_pack.sh create-flow
./tools/context_pack.sh event-page
./tools/context_pack.sh marketing
./tools/context_pack.sh deploy
```

Output should include:

- key files
- key commands
- key docs
- current known issues for that surface

Why:

- small local models need curated context windows

### 11. Add per-surface handoff files

Recommended directory:

- `docs/surfaces/`

Examples:

- `docs/surfaces/create-flow.md`
- `docs/surfaces/event-page.md`
- `docs/surfaces/locked-state.md`
- `docs/surfaces/marketing-pages.md`

Each should stay short:

- purpose
- files
- APIs
- tests
- common pitfalls

### 12. Add architecture comments at critical entry points

Not comment spam.

Use only in files where local models repeatedly get lost:

- top of `CreateEventPage.tsx`
- top of `EventPage.tsx`
- top of `backend-go/internal/service/service.go`

Comment contents:

- what this file owns
- what it deliberately does not own
- first places to edit for common changes

## Practical repo plan

Recommended execution order:

1. create `docs/ARCHITECTURE_MAP.md`
2. create `docs/STATE_MATRIX.md`
3. create `docs/TEST_ROUTING.md`
4. create `docs/KNOWN_ISSUES.md`
5. create `docs/DOMAIN_MODEL.md`
6. split `CreateEventPage.tsx`
7. split `EventPage.tsx`
8. split `event-page-ui.test.tsx`
9. add `tools/context_pack.sh`
10. add `docs/surfaces/*`

## Minimal acceptance bar

The repo is "local-model ready" when a smaller model can:

1. identify the right files for a create-flow change in under one minute
2. identify the correct test commands without searching the repo
3. understand event state rules without reading long chat history
4. avoid editing giant mixed-responsibility files for simple UI changes
5. know which red tests are pre-existing vs newly introduced

## Recommended operating rules for local models

When using a smaller local model against this repo:

- start with [docs/REPO_RULES.md](/docs/REPO_RULES.md)
- then read [docs/HISTORICAL_DECISIONS.md](/docs/HISTORICAL_DECISIONS.md)
- then read this file
- then load only the page, API types, and tests relevant to the current surface
- avoid opening `EventPage.tsx` or `CreateEventPage.tsx` in full unless necessary
- prefer task-scoped file slices over whole-file dumps

## Short version

If only three things are done next, do these:

1. add architecture map + state matrix + test routing docs
2. split `CreateEventPage.tsx` and `EventPage.tsx`
3. record known failing tests in one durable file
