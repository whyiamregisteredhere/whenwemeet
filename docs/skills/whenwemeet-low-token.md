# WhenWeMeet Low Token Skill

Use this skill when working in the WhenWeMeet repo and token budget matters.

## Objective

Produce a correct result with the smallest reasonable context and the smallest reasonable validation surface.

## Workflow

1. Read only these files first:
   - `/Users/yube/git/when2plan/AGENTS.md`
   - `/Users/yube/git/when2plan/docs/REPO_RULES.md`
   - `/Users/yube/git/when2plan/docs/HISTORICAL_DECISIONS.md`
   - `/Users/yube/git/when2plan/docs/STATE_MATRIX.md`
   - `/Users/yube/git/when2plan/docs/TEST_ROUTING.md`
   - `/Users/yube/git/when2plan/docs/LOW_TOKEN_WORKFLOW.md`
2. Open only the target code surface.
3. Avoid full-repo search unless the bug crosses boundaries.
4. Prefer focused scripts in `tools/`:
   - `./tools/smoke_create_event.sh`
   - `./tools/smoke_event_page.sh`
   - `./tools/context_pack.sh`
5. Keep responses short unless blocked.

## Do not do this by default

- full UI audits
- full frontend suite runs
- broad screenshots
- re-pasting long product prompts already encoded in repo docs
- reading giant files unless the task actually lives there

## Preferred prompt shape

```text
Task:
<one concrete task>

Scope:
<one surface>

Constraints:
Follow AGENTS.md + REPO_RULES.md.
Do not touch <unrelated surfaces>.

Validation:
Run only the relevant smoke/tests.

Output:
Short summary only.
```
