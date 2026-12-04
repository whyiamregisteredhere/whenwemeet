# Contributing

Thanks for helping improve whenwemeet.io.

Pull requests are welcome, but every PR needs maintainer review before merge. At the moment, I am the only maintainer and the only person who reviews and merges changes.

## Before you start

- Read [README.md](README.md) and the repo rules in [docs/REPO_RULES.md](docs/REPO_RULES.md).
- Keep changes focused on the scheduling flow, reliability, or deployment hygiene.
- Do not commit secrets, local env files, certificates, or machine-specific notes.

## Bugs

Please file bugs using the template in [.github/ISSUE_TEMPLATE/bug_report.md](.github/ISSUE_TEMPLATE/bug_report.md).

Good bug reports include:

- what happened
- what you expected to happen
- steps to reproduce
- affected URL or screen
- browser, device, and OS if relevant
- screenshots or logs if they help

## Suggested workflow

1. Create a branch for the change.
2. Make the smallest useful edit.
3. Run the narrowest relevant tests first, then broader checks if needed.
4. Update docs when behavior, commands, or setup steps change.

## Good pull requests

- Explain the user-visible change.
- Mention any related bug number or issue.
- Call out any risk, rollout notes, or follow-up work.
- Include screenshots for UI changes when useful.
- Expect review before merge.

## First release

The first public release should stay simple:

- keep the changelog entry short and clear
- ship only the OSS-ready docs and safe default settings
- avoid adding scope until the initial public release is stable

## Getting help

If something in the repository instructions conflicts, prefer the repo docs and call it out in your PR.