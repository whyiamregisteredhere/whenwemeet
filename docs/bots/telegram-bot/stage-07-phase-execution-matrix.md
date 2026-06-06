# Stage 7 - Phase Execution Matrix

## Objective

Turn the bot program into an execution-grade delivery plan.

For each phase, this document defines:

- objective
- inputs
- outputs
- dependencies
- what it provides
- what it unblocks
- software engineering review criteria
- architecture review criteria
- AI usage review criteria
- security and guardrail review criteria
- first-impression / product-quality review criteria

This should be the primary implementation sequencing reference.

## Phase 0 - Product Contract Freeze

### Objective

Freeze the product contract so implementation does not drift into a chat-native fork of the main product.

### Inputs

- current web create flow behavior
- current create-time options in the web UI
- repository product rules in:
  - `/Users/yube/git/when2plan/docs/REPO_RULES.md`
  - `/Users/yube/git/when2plan/docs/STATE_MATRIX.md`
- owner requirement that Telegram must eventually support full create-time parity

### Outputs

- frozen Telegram product contract
- explicit phased rollout definition
- final target scope vs Phase 1 scope
- explicit non-goals for the first public release

### Dependencies

- none

### Provides

- stable scope boundary
- protection against accidental overbuilding
- shared language for future implementation turns

### Unblocks

- architecture design
- backend contract design
- threat model finalization

### Software engineering review

- Does the scope prevent uncontrolled complexity growth?
- Are the supported intents bounded and testable?
- Is the state space explicit enough to model deterministically?

### Architecture review

- Does the contract avoid creating a second independent scheduling product?
- Is the final parity target explicit without forcing unsafe first-release scope?

### AI usage review

- Is the LLM role constrained to extraction and clarification support only?
- Are there any places where AI is being used where deterministic logic should be used instead?

### Security / guardrails review

- Are organizer-link privacy expectations fixed here, not left ambiguous?
- Are non-goals eliminating high-risk surfaces like in-chat voting for Phase 1?

### First-impression review

- Will a first-time Telegram user understand what the bot does in one message?
- Is the first public release simple enough to feel reliable?

## Phase 1 - Core Architecture and State Model

### Objective

Design the durable architecture that can support Telegram now and Discord later.

### Inputs

- Phase 0 contract
- current backend service boundaries in `backend-go`
- current deploy model in `deploy/` and `tools/`

### Outputs

- chosen service placement (`bot-gateway/`)
- chosen runtime and provider abstraction
- state model for conversations/drafts/message logs
- internal endpoint strategy
- idempotency and dedupe model

### Dependencies

- Phase 0 complete

### Provides

- a stable technical backbone
- separation between bot logic and web app behavior
- a reusable platform-neutral core

### Unblocks

- backend internal API design
- persistence schema design
- webhook implementation
- provider integration

### Software engineering review

- Are responsibilities separated cleanly?
- Is the architecture debuggable and testable in isolation?
- Are state transitions explicit enough for unit testing?

### Architecture review

- Does the bot live outside the web app runtime?
- Are internal bot endpoints cleaner than public endpoint reuse?
- Can Discord reuse the same core without redesign?

### AI usage review

- Is the provider abstraction separated from product logic?
- Can OpenAI be swapped for OpenRouter later without touching business logic?

### Security / guardrails review

- Is internal auth explicit between bot and backend?
- Is draft state persisted in a recoverable, auditable place?

### First-impression review

- Does the architecture support fast, low-confusion responses?
- Can the system preserve chat context without becoming unpredictable?

## Phase 2 - Threat Model and Guardrails

### Objective

Define the abuse ceilings and deterministic constraints before the first line of webhook/business logic ships.

### Inputs

- Phase 0 contract
- Phase 1 architecture
- current repository security posture and rate-limiting patterns

### Outputs

- message-size caps
- provider-input caps
- clarification-loop limits
- allowed intent list
- token budgets
- organizer-link privacy rules
- log-redaction rules
- kill-switch design
- bot-specific rate-limit policy

### Dependencies

- Phase 1 complete

### Provides

- bounded operational risk
- bounded AI spend
- bounded write amplification risk

### Unblocks

- provider integration
- webhook handling
- production deployment planning

### Software engineering review

- Are all guardrails implementable and testable?
- Are fallback paths deterministic when a limit is hit?

### Architecture review

- Do the limits fit the service boundaries and storage model?
- Can kill switches disable bot behavior without touching the main site?

### AI usage review

- Is the provider prevented from free-form action selection?
- Are prompt-injection boundaries explicit and enforceable?

### Security / guardrails review

- Are organizer links guaranteed private by default?
- Are cost controls and abuse controls strict enough for public chat usage?
- Is there any path where raw provider output could trigger a backend write without validation?

### First-impression review

- If the bot rejects a prompt or hits a limit, will the response still feel clear and trustworthy?

## Phase 3 - Internal Backend Contract

### Objective

Expose a narrow authenticated bot-safe backend surface for create and status operations.

### Inputs

- Phase 1 architecture
- Phase 2 guardrails
- existing `backend-go` domain service behavior

### Outputs

- internal create endpoint
- internal status endpoint
- internal top-slots endpoint
- auth model for bot-to-backend requests
- backend tests for bot paths

### Dependencies

- Phase 1 complete
- Phase 2 complete

### Provides

- safe integration point for the bot
- reuse of current domain logic instead of storage bypasses

### Unblocks

- bot-gateway implementation
- Telegram flow wiring
- status previews

### Software engineering review

- Does the backend endpoint reuse current domain validation instead of duplicating logic?
- Is the payload contract versioned and extensible to full parity?

### Architecture review

- Is the internal API narrower and safer than driving public APIs?
- Does it preserve separation between orchestration and core event logic?

### AI usage review

- Are LLM-derived fields validated again at the backend boundary?

### Security / guardrails review

- Is service authentication robust enough?
- Are internal endpoints impossible to confuse with public routes?
- Are bot actions auditable?

### First-impression review

- Does the backend support fast enough round-trips for chat UX?

## Phase 4 - Bot State Persistence

### Objective

Persist conversation and draft state so the bot survives retries, restarts, and partial clarification loops.

### Inputs

- Phase 1 state model
- Phase 3 internal endpoint contract

### Outputs

- bot conversation storage
- draft storage
- message-log storage
- dedupe storage
- migration and repository tests

### Dependencies

- Phase 1 complete
- ideally Phase 3 complete

### Provides

- reliable conversation continuity
- recoverability
- observability foundation

### Unblocks

- webhook processor
- deterministic clarification engine
- replay-safe behavior

### Software engineering review

- Are schemas normalized enough to query and audit?
- Are migration paths safe and versioned?

### Architecture review

- Is state stored in a location consistent with the rest of the system?
- Can this model support Discord threads later?

### AI usage review

- Is provider trace storage minimal and redacted?
- Are we storing only the data needed for debugging and cost audit?

### Security / guardrails review

- Are raw prompts, tokens, and organizer secrets excluded or redacted?
- Can operators inspect state without leaking sensitive links?

### First-impression review

- Will a dropped webhook or restart cause a confusing user experience?

## Phase 5 - Provider Abstraction and Extraction Engine

### Objective

Implement the AI-assisted extraction layer in a bounded, swappable way.

### Inputs

- Phase 2 guardrails
- Phase 4 persistence
- initial provider decision: OpenAI first

### Outputs

- provider interface
- OpenAI adapter
- optional OpenRouter adapter stub
- extraction prompt templates
- schema validation
- normalization logic
- deterministic clarification-topic generation support

### Dependencies

- Phase 2 complete
- Phase 4 preferred

### Provides

- practical natural-language handling
- future provider flexibility
- bounded token-spend surface

### Unblocks

- conversation engine
- Telegram `/create` flow

### Software engineering review

- Is the provider code isolated and mockable?
- Are failures, timeouts, and invalid schema outputs handled explicitly?

### Architecture review

- Can provider switching happen without touching domain logic?
- Is the extraction step cleanly separated from command execution?

### AI usage review

- Are prompts narrow enough?
- Are output schemas small enough to be robust?
- Are defaults and mappings deterministic rather than model-invented?

### Security / guardrails review

- Are prompt-injection attempts ignored by policy and schema?
- Are token ceilings enforced outside the provider call, not just requested from the provider?

### First-impression review

- Do clarifications feel short and useful instead of verbose and robotic?

## Phase 6 - Conversation Engine and Command Flow

### Objective

Build the deterministic state machine that turns chat messages into event drafts and safe bot actions.

### Inputs

- Phase 4 persistence
- Phase 5 provider abstraction
- Phase 3 internal backend contract

### Outputs

- `/create`, `/status`, `/top`, `/cancel`, `/help`
- one-question-at-a-time clarification flow
- draft completion rules
- create-action idempotency
- status-preview formatting inputs

### Dependencies

- Phase 3 complete
- Phase 4 complete
- Phase 5 complete

### Provides

- the real bot product behavior
- bounded user flows
- deterministic orchestration

### Unblocks

- Telegram adapter wiring
- integration testing

### Software engineering review

- Is the state machine explicit enough to test exhaustively?
- Are abandon/cancel/error paths covered?
- Are defaults and missing-field rules centrally defined?

### Architecture review

- Does conversation logic stay platform-neutral?
- Can the same engine back Discord later?

### AI usage review

- Is AI only assisting extraction and clarification wording, not deciding workflow state?

### Security / guardrails review

- Are create actions impossible before validation is complete?
- Is repeated draft replay prevented?

### First-impression review

- Does the bot ask the fewest possible follow-up questions?
- Is the flow obvious in both DM and group contexts?

## Phase 7 - Telegram Adapter

### Objective

Connect the platform-neutral bot core to Telegram webhook payloads and messaging primitives.

### Inputs

- Phase 6 conversation engine
- Telegram bot token and webhook configuration

### Outputs

- Telegram webhook route
- update parsing
- group vs DM handling
- DM organizer-link delivery
- fallback for DM-disabled users
- Telegram command registration

### Dependencies

- Phase 6 complete

### Provides

- actual Telegram usability
- platform-specific delivery logic

### Unblocks

- end-to-end Telegram beta
- manual user testing

### Software engineering review

- Are Telegram-specific details isolated from business logic?
- Are webhook retries and duplicate updates handled safely?

### Architecture review

- Can platform adapters remain thin as planned?
- Is there any Telegram-specific leakage into the core engine?

### AI usage review

- None beyond upstream use; Telegram layer should stay deterministic

### Security / guardrails review

- Is webhook authenticity checked?
- Are group and DM privacy behaviors correct?
- Are organizer links ever exposed publicly by mistake?

### First-impression review

- Does the bot feel native in a group mention flow?
- Are replies concise enough for chat?

## Phase 8 - Deployment, Operations, and Kill Switches

### Objective

Ship the bot as a separate production service with independent rollback and health checks.

### Inputs

- Phase 7 Telegram adapter
- current production deploy model

### Outputs

- `bot-gateway/` build pipeline
- deploy script
- health endpoints
- smoke script
- env files and secret wiring
- operational kill switches

### Dependencies

- Phase 7 complete

### Provides

- production readiness
- rollback safety
- operator reproducibility

### Unblocks

- controlled beta rollout
- public production rollout later

### Software engineering review

- Are build/deploy steps reproducible through `tools/`?
- Is local/staging/prod configuration explicit?

### Architecture review

- Is the bot isolated enough that failure cannot impact the web app?
- Is observability adequate for provider and webhook issues?

### AI usage review

- Are provider keys isolated to the bot service?
- Are usage metrics visible enough to control spend?

### Security / guardrails review

- Can the bot be disabled instantly?
- Are secrets separated from current app secrets?
- Are webhook and internal auth tokens rotated independently?

### First-impression review

- Will incidents degrade gracefully for users instead of failing opaquely?

## Phase 9 - Phase 1 Beta Release

### Objective

Release the first safe public Telegram version.

### Inputs

- Phases 0 through 8 complete for Phase 1 scope
- Telegram bot token
- OpenAI key

### Outputs

- live one-time event creation bot
- safe status preview support
- production metrics and logs
- limited beta process

### Dependencies

- Phases 0 through 8

### Provides

- real usage data
- real abuse data
- real cost data

### Unblocks

- recurring support
- advanced-setting parity
- Discord adapter planning with real traffic data

### Software engineering review

- Is there a clear release script and smoke gate?
- Are failure modes known and documented?

### Architecture review

- Has the first release proven the separate-service architecture?

### AI usage review

- Are actual token costs aligned with projections?
- Are clarification prompts short enough in real use?

### Security / guardrails review

- Are abuse ceilings holding in real traffic?
- Are organizer links staying private in practice?

### First-impression review

- Do users complete event creation without confusion?
- Does the bot feel genuinely simpler than leaving chat to set up a poll manually?

## Phase 10 - Recurring Event Support

### Objective

Expand Phase 1 to support recurring event creation safely.

### Inputs

- production telemetry from Phase 9
- recurring create rules from the web app

### Outputs

- recurring extraction support
- weekday selection logic
- recurring draft validation
- recurring-specific tests and abuse cases

### Dependencies

- stable Phase 9

### Provides

- parity on a major creation branch

### Unblocks

- advanced-setting parity for recurring events
- stronger Discord reuse

### Software engineering review

- Are recurring rules explicit and deterministic?
- Are ambiguous weekday requests resolved cleanly?

### Architecture review

- Does recurring support fit the original state model cleanly?

### AI usage review

- Are weekday and recurrence phrases normalized deterministically instead of guessed?

### Security / guardrails review

- Does recurring support increase create abuse surface in a controlled way?

### First-impression review

- Does recurring clarification stay short enough to feel usable in chat?

## Phase 11 - Advanced Create Parity

### Objective

Add create-time advanced settings parity with the current web UI.

### Inputs

- stable recurring support if needed
- current create advanced-field inventory from the web UI

### Outputs

- advanced-setting draft model
- deterministic handling for booleans/enums/optional fields
- summary confirmation for complex drafts
- parity tests between web and bot create combinations

### Dependencies

- Phase 9 stable
- Phase 10 where recurring overlap exists

### Provides

- full Telegram create parity target

### Unblocks

- honest claim that Telegram create covers the same feature surface as the web UI
- Discord parity planning

### Software engineering review

- Is complexity still controlled?
- Are optional advanced settings grouped and sequenced sensibly?

### Architecture review

- Did parity fit the original contracts without redesign?

### AI usage review

- Are advanced fields still extracted via strict schemas?
- Are defaults and implicit settings still deterministic?

### Security / guardrails review

- Do advanced settings open new abuse or privacy risks?
- Are passcode/contact/note settings handled without leaking data in chat?

### First-impression review

- Even with parity, does the default flow stay simple?
- Are advanced questions only asked when relevant?

## Phase 12 - Discord Reuse Decision Gate

### Objective

Decide whether real demand justifies the Discord adapter.

### Inputs

- Telegram usage metrics
- Telegram abuse profile
- Telegram token cost profile
- parity completion status

### Outputs

- go/no-go decision for Discord
- scoped Discord adapter plan

### Dependencies

- Telegram production usage

### Provides

- disciplined platform expansion

### Unblocks

- Discord implementation only if justified

### Software engineering review

- Is the core stable enough to reuse?

### Architecture review

- Did Telegram stay platform-thin enough that Discord really is just another adapter?

### AI usage review

- Are provider budgets acceptable for multi-platform expansion?

### Security / guardrails review

- Can existing controls generalize cleanly to Discord?

### First-impression review

- Has Telegram proven that the summon-a-bot scheduling model is actually valuable?
