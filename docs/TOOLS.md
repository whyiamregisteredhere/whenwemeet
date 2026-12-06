# Tools

## Daily use

- `./tools/build.sh`
  - build the production frontend into `frontend/dist`
- `./tools/start.sh`
  - run locally on the production stack: Pages Functions + local D1 (port 8788) and the Vite app (port 5173)
- `./tools/tests.sh`
  - run Functions tests, frontend unit tests, the production build, the mocked Playwright contracts and the real-stack suite
- `./tools/tests_inventory.sh`
  - run only the broad Playwright inventory when you want drift discovery instead of release confidence
- `./tools/tests_full_after_gate.sh`
  - run `tools/tests.sh` first, then the worker rate-limit smoke, broader real-behavior smoke, and large-group realism suite
- `./tools/triage_device_matrix.sh`
  - run a targeted Playwright triage pass across desktop, narrow-phone/common-phone, and tablet-class viewports
- `./tools/context_pack.sh`
  - print the minimum repo context for a low-token session
- `./tools/smoke_create_event.sh`
  - run focused create-flow checks
- `./tools/smoke_event_page.sh`
  - run focused event-page checks
- `./tools/smoke_core_lifecycle.sh`
  - run the minimal browser-backed lifecycle smoke for create, vote, reload, and finalize
- `./tools/smoke_mobile_recovery.sh`
  - run the focused mobile smoke for visible create errors, retry recovery, and mobile vote persistence
- `./tools/smoke_real_behavior.sh`
  - run realistic interruption/restart scenarios that are broader than the trusted gate
- `./tools/smoke_group_realism.sh`
  - run the larger-group realism suite for 3, 10, 20, and 50 participants across organizer, desktop, mobile, and tablet surfaces
- `./tools/smoke_rate_limits.sh`
  - run direct worker integration tests for rate-limit thresholds, availability write integrity, and legit-vs-spam abuse patterns
- `./tools/smoke_performance.sh`
  - run the small local perceived-speed smoke for create shell, event shell, create success, and vote feedback budgets
- `./tools/smoke_third_party_abuse.sh`
  - run the outsider-abuse suite for hostile strings, unauthorized actions, bad passcodes, and malformed create requests
- `./tools/smoke_live_prod_edge.sh`
  - run a live create/get/delete smoke against the configured public base URL
- `./tools/estimate_cloudflare_free_tier.sh`
  - estimate edge request burn for a typical create/join/vote/watch session before public traffic
- `./tools/capture_core_views.sh`
  - print the standard screenshot list for audits

By default, screenshot-heavy inventory specs now write to `.cache/uiux-catalog/` unless `UIUX_OUT_DIR` is set explicitly.

## Deploy

- `./tools/publish_prod.sh`
  - maintainer/operator publish: tests, push `main`, deploy Cloudflare Pages, live smoke; needs `CLOUDFLARE_API_TOKEN` (and `CLOUDFLARE_ACCOUNT_ID` for account-owned tokens) locally
- `./tools/smoke_live_prod_edge.sh`
  - create, read and delete a throwaway poll on the live site
- `./tools/e2e_edge_server.sh`
  - serve the production Functions + a fresh local D1 for the real-stack Playwright suite
- `./tools/estimate_cloudflare_free_tier.sh`
  - estimate Pages Functions request usage per event

## Observability and support

- `GET /api/stats` (Pages Function, `functions/api/stats.js`)
  - aggregate-only product metrics (events, voters, votes, funnel, feature usage) for the operator dashboard; never returns titles, names, contacts or tokens
  - disabled (404) unless the `STATS_TOKEN` Pages secret is set; callers send `Authorization: Bearer <STATS_TOKEN>`
  - set or rotate: `wrangler pages secret put STATS_TOKEN --project-name whenwemeet`, then redeploy Pages
  - `usage`: counts by `?bucket=day|week|month|year` (optional `from`/`to`, ms or ISO) — active events, active voters, new events, new participants, votes saved, events closed/duplicated. Kept in D1 `usage_counts` (written by `functions/api/_usage.js`), so history survives retention; needs `db/migrations/2026-12-04-usage-counters.sql` applied once
  - tests: `node --test functions/tests/stats.test.mjs functions/tests/usage.test.mjs`
- `python3 tools/grafana_setup.py [env-file]`
  - upserts the Grafana Infinity data source `whenwemeet-stats`, the `whenwemeet` folder and the `whenwemeet — product` dashboard
  - reads `GRAFANA_URL`, `GRAFANA_SA_TOKEN` (service account with Admin role) and `STATS_TOKEN` from `deploy/.env.prod`
  - optional: with `CLOUDFLARE_ANALYTICS_TOKEN` (Account Analytics: Read only) and `CLOUDFLARE_ACCOUNT_ID` set, also adds the `whenwemeet-cloudflare` data source and a Visitors row (visits, page views, referrers, countries, devices, top pages, Core Web Vitals) from Cloudflare Web Analytics; the deploy token is never sent to Grafana

## Chat bots

- `tools/discord_setup.sh register|schema|secrets|invite`
  - Discord `/whenwemeet` bot (see [DISCORD_BOT.md](DISCORD_BOT.md)): registers the slash command, creates the `discord_*` tables in production D1, stores the `DISCORD_*` Pages secrets, prints the install link and Interactions Endpoint URL
  - reads `DISCORD_APP_ID`, `DISCORD_PUBLIC_KEY`, `DISCORD_BOT_TOKEN`, `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` from the environment or `deploy/.env.prod`; never prints secret values

Each script supports `--help`. Prefer wrapper scripts in `tools/` over retyping long Terraform or SSH commands.
