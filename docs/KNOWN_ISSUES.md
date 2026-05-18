# Known Issues

This file tracks the current repository baseline, blocking failures, and recurring warnings so contributors and coding agents do not have to rediscover them.

Update this file when:

- a formerly green default command turns red
- a known red suite becomes green again
- a warning is noisy enough that people might misread it as a new regression

## Current baseline

Last verified: `2026-04-17`

### Trusted commands

Frontend unit baseline:

```bash
cd frontend
npm test -- --run
```

Current status:

- pass
- `18/18` files
- `216/216` tests

Frontend production build:

```bash
cd frontend
npm run build
```

Current status:

- pass

Repo-level non-e2e verification:

```bash
./tools/tests.sh --skip-e2e
```

Current status:

- not re-verified in this update
- use when changing multiple layers

## Blocking issues

Current blocking issues:

- none recorded

If a blocking failure appears, add:

1. exact command
2. first failing test or error
3. date confirmed
4. whether it blocks deploys or only full verification

## Non-blocking warnings

### React Router future-flag warnings in Vitest

Seen in:

- frontend unit tests that render router surfaces

Typical output:

- `React Router Future Flag Warning: React Router will begin wrapping state updates in React.startTransition in v7`
- `Relative route resolution within Splat routes is changing in v7`

Current interpretation:

- known warning
- not treated as a product regression
- safe to ignore while reading test output

### Vite analytics chunk warning during production build

Seen in:

```bash
cd frontend
npm run build
```

Typical output:

- `analytics.ts is dynamically imported ... but also statically imported ... dynamic import will not move module into another chunk`

Current interpretation:

- build still succeeds
- not a deploy blocker
- should be cleaned up only if working on bundle structure or analytics loading

## Operational notes

### Untracked screenshot catalogs

Directories such as `uiux-catalog/` are often generated during audits.

Current interpretation:

- keep them out of commits unless the task explicitly requires committing visual artifacts
- do not treat their presence as a product regression

### Production deploy expectations

Preferred command:

```bash
./tools/publish_prod.sh
```

Notes:

- requires branch `main`
- requires clean worktree unless `--allow-dirty`
- requires local production credentials and GCP access

If deploys must bypass the default path for a narrow reason, document that exception here until removed.
