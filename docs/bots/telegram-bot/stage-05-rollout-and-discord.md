# Stage 5 - Rollout, Metrics, and Discord Reuse

## Objective

Roll out Telegram safely, measure real demand, and prepare the bot core for Discord without rebuilding the system.

## Rollout sequence

### Phase A - Internal only

Use only your own chats and a small trusted group.

Validate:

- create flow
- clarification quality
- link delivery safety
- status preview usefulness
- token burn

### Phase B - Limited invited beta

Enable for a small number of external users.

Collect:

- create success rate
- average clarification count
- token cost per created poll
- DM delivery failure rate
- confusion points

### Phase C - Public Telegram availability

Only after:

- abuse ceilings hold
- provider costs are predictable
- organizer-link privacy is solid
- draft recovery is reliable

## Metrics that matter

Track these before expanding to Discord:

### Product metrics

- bot create attempts
- successful bot-created events
- events completed by participants
- share-to-vote conversion for bot-created events
- status command usage
- organizer link claim success rate

### Safety metrics

- rejected prompts
- truncated prompts
- throttled users/chats
- provider failures
- token budget exhaustion events
- DM delivery failures

### Simplicity metrics

- average clarifications per created event
- % of creations completed in <= 2 bot turns after initial request
- % of users who abandon after first clarification

If clarification count is high, the product is too clever and not simple enough.

## Quality bar before Discord

Do not start Discord until Telegram meets these thresholds for a sustained period:

1. low create error rate
2. acceptable token cost per created event
3. low abuse burden
4. stable organizer-link privacy handling
5. clear understanding of the most common ambiguous requests

## Discord reuse plan

Discord should reuse:

- provider abstraction
- conversation state engine
- draft store
- internal bot endpoints
- guardrail layer
- rate-limit model

Discord-specific layer should only adapt:

- command intake
- channel/thread identity
- DM and ephemeral response behavior
- embeds / buttons formatting

## Slack note

Slack should not start until Telegram and Discord prove demand.

Why:

- installation friction is higher
- permission expectations are higher
- business users expect stronger reliability immediately

## Minimal owner input checklist before implementation starts

You should only need to provide:

1. Telegram bot token
2. initial OpenAI API key
3. preferred default OpenAI model
4. one production webhook hostname/path
5. whether organizer links must always be DM-only in groups

Everything else can be built from this plan.

## Final recommendation

Build the Telegram bot as a narrow orchestration layer around the existing web product.

The winning version is not a smart chatbot.
The winning version is:

- safe
- cheap enough
- hard to abuse
- simple to understand
- good at turning messy human scheduling requests into one clean whenwemeet link

## Success criteria for Stage 5

This stage is complete when:

1. Telegram is live for controlled usage
2. core metrics are visible
3. real demand is measurable
4. Discord can be added without redesigning the core system
