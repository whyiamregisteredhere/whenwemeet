# Production Quality Checklist

Use this when changing code structure, renaming behavior, moving logic around, or otherwise wanting a quick way to avoid regressions.

## Goal

Catch regressions early without running more than you need.

## Default workflow

1. Run the narrowest tests for the touched surface.
2. Run the shared contract gate if the change crosses boundaries.
3. Run the broader release gate before merging anything risky.

## By surface

### Frontend UI changes

Start with:

```bash
cd frontend
npm test -- --run
```

Then add the relevant Playwright specs from [docs/TEST_ROUTING.md](docs/TEST_ROUTING.md).

If the change touches shared UI flows, also run:

```bash
./tools/tests.sh --skip-e2e
```

### Backend changes

Start with the package or module tests you touched.

Then run:

```bash
./tools/tests.sh --skip-e2e
```

If the change touches lifecycle, release, or edge behavior, escalate to:

```bash
./tools/tests_release.sh
```

### Full-stack or flow changes

Run:

```bash
./tools/tests_release.sh
```

If the change affects edge/runtime behavior, also run:

```bash
./tools/smoke_live_prod_edge.sh
```

For higher-risk changes, add:

```bash
./tools/tests_full_after_gate.sh
```

## Watchouts

- Frontend has the broadest test surface, but mobile and tablet behavior still needs explicit attention.
- Backend-go has the deepest unit coverage.
- Backend-python has fewer tests, so changes there should get extra release-gate attention.
- Do not trust a UI change that only passes one viewport.

## Rule of thumb

If behavior moved, run the shared contract gate.

If flow or runtime behavior moved, run the release gate.

If user-facing timing, recovery, or abuse behavior moved, run the heavier realism and smoke checks too.