# Continuous delivery

Every push to `main` that passes CI is deployed to production by GitHub Actions. Everything
here runs on free tiers: GitHub Actions (free for public repositories) and the Cloudflare
Workers Free plan.

## Pipeline

```
pull request ──► CI: typecheck + unit, Functions tests, build, mocked E2E,
                     real-stack E2E (iPhone, Android, iPad, desktop), security scan
merge to main ─► same CI ─► deploy job (.github/workflows/ci.yml)
                              1. reuse the build CI just tested
                              2. stamp frontend/dist/version.json with the commit
                              3. record rollback points (live deployment id, D1 bookmark)
                              4. wrangler pages deploy
                              5. wait until the edge serves the new commit, then live smoke
                              6. smoke fails → roll back to the previous deployment
hourly ────────► Live monitor (monitor.yml): read-only checks of production and redirects
nightly ───────► Device matrix (matrix.yml): full 17-profile suite on a local stack
```

The deploy job is skipped until it is configured, so forks and fresh clones never try to
deploy.

## One-time setup (repository owner)

1. **Settings → Environments → New environment** `production`. Optionally add yourself as a
   required reviewer to approve each release with one click.
2. In that environment, add the secret `CLOUDFLARE_API_TOKEN`: an account-owned token with
   *Cloudflare Pages: Edit* and *D1: Edit* only.
3. **Settings → Secrets and variables → Actions → Variables**: add `CLOUDFLARE_ACCOUNT_ID`.
4. **Settings → Branches**: protect `main` and require the CI checks *Frontend Unit Tests*,
   *Frontend Build*, *E2E Tests* and *E2E on real stack* before merging.

`./tools/publish_prod.sh` remains the manual fallback and follows the same steps.

## Rolling back

- App: `./tools/pages_rollback.sh <deployment-id>` (the deploy log prints the previous id),
  or Cloudflare dashboard → Pages → whenwemeet → Deployments → Rollback. A failed live smoke
  does this automatically.
- Data: `wrangler d1 time-travel restore whenwemeet-db --bookmark=<bookmark>` with the
  bookmark from the deploy log. The free plan keeps 7 days of history. A rollback of the
  app does not roll back the schema, so schema changes must work with the previous release:
  add columns first, stop using them, and remove them in a later release.

## Free-tier budget

| Resource (Workers Free) | Daily limit | What the pipeline uses | What to watch |
| --- | --- | --- | --- |
| KV writes | 1,000 | ~4 per release (smoke create) | Every create, join and vote save writes 1–5 keys for rate limiting. When the cap is hit, rate limiting fails open, so users are never blocked |
| D1 rows read | 5,000,000 | a few per release | Queries fail once exceeded. Retention cleanup reads only rows that are due, via the `expires_at` index |
| D1 rows written | 100,000 | ~10 per release | A vote save rewrites all of that participant's votes; page views write the event row at most once an hour |
| Pages Functions requests | 100,000 | ~10 per release, ~100/day monitor | |
| Pages deployments | 500/month | 1 per merge to main | Batch small changes into one merge |
| GitHub Actions | free for public repos | CI per push, hourly monitor, nightly matrix | Schedules pause after 60 days without commits |

The CI and matrix suites run against a local Pages Functions + D1 stack on the runner and
use no Cloudflare quota. The monitor only reads and creates nothing.
