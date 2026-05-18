# Low Token Workflow

Use this repo with local or hosted coding models as if context is scarce.

Goal:

1. fewer repeated instructions
2. fewer full-repo reads
3. fewer broad test runs
4. sharper fixes with smaller prompts

## Default operating rules

- Start from [AGENTS.md](/Users/yube/git/when2plan/AGENTS.md), not from chat history.
- Treat [docs/REPO_RULES.md](/Users/yube/git/when2plan/docs/REPO_RULES.md) and [docs/HISTORICAL_DECISIONS.md](/Users/yube/git/when2plan/docs/HISTORICAL_DECISIONS.md) as stable product policy.
- Use [docs/STATE_MATRIX.md](/Users/yube/git/when2plan/docs/STATE_MATRIX.md) to avoid re-deriving organizer/participant/open/locked behavior.
- Use [docs/TEST_ROUTING.md](/Users/yube/git/when2plan/docs/TEST_ROUTING.md) before running tests.
- Prefer focused smoke scripts in `tools/` over broad test suites.

## Prompt shape

Use this template:

```text
Task:
<one concrete task>

Scope:
<one surface only>

Constraints:
Follow AGENTS.md + REPO_RULES.md.
Do not touch <unrelated surfaces>.

Validation:
Run only the relevant smoke/tests from TEST_ROUTING.md.
Build only if UI/runtime changed.

Output:
Short summary only.
```

## Ask for one thing at a time

Good:

- "Fix recurring create-page weekday spacing only."
- "Audit participant mobile view only. No code changes."
- "Reproduce and fix blank-title create failure."

Bad:

- "Audit everything, fix everything, deploy everything."
- "Take screenshots, analyze all views, redesign, refactor, and publish."

## Context loading order

When a model needs context, use this order:

1. [AGENTS.md](/Users/yube/git/when2plan/AGENTS.md)
2. [docs/REPO_RULES.md](/Users/yube/git/when2plan/docs/REPO_RULES.md)
3. [docs/HISTORICAL_DECISIONS.md](/Users/yube/git/when2plan/docs/HISTORICAL_DECISIONS.md)
4. [docs/STATE_MATRIX.md](/Users/yube/git/when2plan/docs/STATE_MATRIX.md)
5. [docs/TEST_ROUTING.md](/Users/yube/git/when2plan/docs/TEST_ROUTING.md)
6. only then open the specific code surface

## Recommended scripts

- `./tools/context_pack.sh`
  - prints the minimum repo context for a session
- `./tools/smoke_create_event.sh`
  - runs focused create-flow checks
- `./tools/smoke_event_page.sh`
  - runs focused event-page checks
- `./tools/capture_core_views.sh`
  - prints the standard view list to capture instead of re-describing it

## Token-saving rules for assistants

- Do not repeat long product prompts already captured in repo docs.
- Do not run full frontend or full repo tests unless the changed surface justifies it.
- Do not perform broad audits when the task is a bug fix.
- Do not explain the same product principle in multiple sections.
- Prefer a direct fix + exact validation over a long analysis.

## When broad context is justified

Only escalate to broad context when:

- the bug crosses frontend and backend contracts
- deploy behavior is involved
- organizer/participant state behavior is unclear
- a product rule seems to conflict with implementation

Otherwise, stay narrow.
