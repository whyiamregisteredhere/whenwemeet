# Stage 11 - Plan Audit: Coverage from Idea to Running Adapter

## Objective

Audit whether the current bot program covers the path from concept to a real production Telegram adapter.

## Verdict

After the latest additions, the plan covers the major path from:

- product idea
- to architecture
- to backend contract
- to bot runtime
- to deployment
- to phased rollout
- to Discord reuse

But there are still a few areas that need to remain explicit during implementation so they do not get rediscovered late.

## What the plan now covers well

### 1. Product scope and phased rollout

Covered by:

- `README.md`
- `stage-00-product-contract.md`
- `stage-07-phase-execution-matrix.md`

Status:

- good

### 2. Platform-neutral architecture

Covered by:

- `stage-01-architecture.md`
- `stage-10-bot-gateway-scaffold.md`

Status:

- good

### 3. AI provider usage and swap path

Covered by:

- `stage-01-architecture.md`
- `stage-02-guardrails.md`
- `stage-07-phase-execution-matrix.md`

Status:

- good

### 4. Abuse, token, and prompt guardrails

Covered by:

- `stage-02-guardrails.md`
- `stage-07-phase-execution-matrix.md`

Status:

- good

### 5. Full web-create parity target

Covered by:

- `README.md`
- `stage-00-product-contract.md`
- `stage-03-telegram-v1.md`
- `stage-08-create-parity-matrix.md`

Status:

- good

### 6. Internal backend contract

Covered by:

- `stage-09-internal-api-contract.md`

Status:

- good

### 7. Deployment and operations

Covered by:

- `stage-04-deployment-ops.md`
- `stage-10-bot-gateway-scaffold.md`

Status:

- good

### 8. Rollout and Discord reuse

Covered by:

- `stage-05-rollout-and-discord.md`
- `stage-07-phase-execution-matrix.md`

Status:

- good

## Remaining planning gaps or items to keep explicit

### Gap 1 - Telegram product-copy inventory

The architecture is covered, but implementation will still need a copy inventory for:

- create acknowledgment
- each clarification question
- create success in DM
- create success in group
- DM failure fallback
- status empty/open/locked states
- abuse-limit fallback text

Recommendation:

- add a future `stage-12-telegram-copy-and-states.md`

This is not blocking architecture, but it will matter for first impression.

### Gap 2 - Structured natural-language mapping catalog

We defined some examples like `Tuesday evening`, but we do not yet have a canonical mapping table for phrases such as:

- next week
- this weekend
- weekdays
- after work
- evenings
- mornings
- lunch
- biweekly-ish phrasing that should be rejected or clarified

Recommendation:

- add a future mapping catalog doc before recurring support implementation

### Gap 3 - Privacy / retention policy for bot chat state

We covered redaction, but not yet explicit retention windows for:

- message logs
- provider traces
- abandoned drafts
- claim tokens

Recommendation:

- define retention policy during implementation before production rollout

### Gap 4 - Telegram-specific operational details

Still to decide during implementation:

- command registration automation
- webhook set/unset automation during deploy
- DM eligibility detection details
- how claim flow works exactly when group organizer cannot receive DM

These are implementation-level details, not architecture blockers.

### Gap 5 - Backward-compatible versioning policy

We defined `/internal/bot/v1`, but should keep explicit versioning rules during implementation:

- when to bump version
- when to allow additive fields only
- how bot-gateway and backend version mismatches fail

This is not missing, but it needs to stay explicit.

## Architecture quality judgment

As a software engineer and architect, I would judge the plan as:

- secure enough to start implementation
- scalable enough for Telegram then Discord
- correctly separated from the current production web app
- realistic about AI risk
- appropriately conservative for a first release

## Biggest product risk still not solved by planning alone

The biggest risk is not infrastructure.
It is conversational UX quality.

If the bot asks too many questions, or asks them in the wrong order, it will feel worse than just opening the site.

That means first-impression quality and clarification minimization remain the hardest execution problem.

## Final audit conclusion

The plan now covers the path from idea to a real running adapter.

It is sufficient to start implementation safely.

The next missing artifacts are not major architecture gaps.
They are execution aids:

1. Telegram copy/state inventory
2. phrase-to-meaning mapping catalog
3. retention policy details

None of those should block starting backend contract and bot scaffold work.
