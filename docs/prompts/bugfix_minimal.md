Task:
Fix <one bug>.

Scope:
Only <one page/component/api surface>.
Do not redesign or audit other views.

Constraints:
Follow AGENTS.md, REPO_RULES.md, and STATE_MATRIX.md.
Do not touch unrelated files unless required by the fix.

Validation:
Run only the relevant focused tests from TEST_ROUTING.md.
Run a frontend build only if UI/runtime code changed.

Output:
Short summary only.
Commit and deploy only if green.
