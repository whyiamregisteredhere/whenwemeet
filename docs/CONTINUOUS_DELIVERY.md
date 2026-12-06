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
nightly ───────► Device matrix (matrix.yml): full 17-profile suite on a local stack,
                 only when the app or API changed that day
```

The deploy job is skipped until it is configured, so forks and fresh clones never try to
deploy.

E2E tests run without retries. A test that passes only sometimes fails CI, and the fix is to
find its cause (a race in the app or a test that waits on timing), never to rerun it. Every
failure keeps a trace in the uploaded Playwright report.

## One-time setup (repository owner)

1. **Settings → Environments → New environment** `production`. Optionally add yourself as a
   required reviewer to approve each release with one click.
2. In that environment, add the secret `CLOUDFLARE_API_TOKEN`: an account-owned token with
   *Cloudflare Pages: Edit* and *D1: Edit* only.
3. **Settings → Secrets and variables → Actions → Variables**: add `CLOUDFLARE_ACCOUNT_ID`.
4. **Settings → Rules → Rulesets**: protect `main`, require a pull request, and require the
   single status check **CI passed**.

## Only what a change needs

CI first lists the changed files and runs only the affected jobs; *CI passed* succeeds when
every job that ran passed, so skipped jobs never block a merge.

| Changed | Jobs that run |
| --- | --- |
| `frontend/**` | unit + typecheck, build, mocked E2E, real-stack E2E, deploy |
| `functions/**`, `db/**`, `wrangler.toml`, root `package.json` | Functions tests, build, real-stack E2E, deploy |
| any `package.json` / lockfile | also the security scan |
| `.github/workflows/**`, `tools/**`, manual run | everything |
| anything else (docs, Markdown) | nothing but the change check |

Superseded pull request runs are cancelled. Playwright browsers are cached. The nightly matrix
skips days without app or API changes, and Dependabot sends one grouped pull request per
ecosystem a month (majors separately).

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
| KV writes | 1,000 | 0 | Only a fallback for rate limiting when D1 cannot count; past the cap it fails open |
| D1 rows read | 5,000,000 | a few per release | Queries fail once exceeded. Retention cleanup reads only rows that are due, via the `expires_at` index |
| D1 rows written | 100,000 | ~15 per release | Rate limits: 1 row per check (create, join, vote save, lock). A vote save writes only the votes that changed, within 30,000 rows per address a day; page views write the event row at most once an hour |
| Pages Functions requests | 100,000 | ~10 per release, ~100/day monitor | |
| Pages deployments | 500/month | 1 per merge to main | Batch small changes into one merge |
| GitHub Actions | free for public repos | CI per push, hourly monitor, nightly matrix | Schedules pause after 60 days without commits |

The CI and matrix suites run against a local Pages Functions + D1 stack on the runner and
use no Cloudflare quota. The monitor only reads and creates nothing.
