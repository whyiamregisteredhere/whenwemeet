# Tools

## Daily use

- `./tools/build.sh`
  - rebuild local Docker images
- `./tools/start.sh`
  - start local app stack
- `./tools/tests.sh`
  - run backend + frontend tests plus the curated Playwright contract suite
- `./tools/tests_inventory.sh`
  - run only the broad Playwright inventory when you want drift discovery instead of release confidence
- `./tools/tests_release.sh`
  - run the sharper release-confidence gate: backend tests, frontend unit/build, and the real lifecycle smoke
- `./tools/tests_full_after_gate.sh`
  - run the trusted release gate first, then the worker rate-limit smoke, broader real-behavior smoke, and large-group realism suite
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
  - run direct worker integration tests for rate-limit thresholds, dedupe behavior, and legit-vs-spam abuse patterns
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
  - maintainer/operator publish wrapper; deploys Cloudflare Pages and needs a local `CLOUDFLARE_API_TOKEN`
- `./tools/deploy_prod_gcp.sh`
  - optional self-hosted backend deploy helper for GCP; not used by production or `publish_prod.sh`
- `./tools/deploy_app.sh`
  - lower-level app deploy wrapper
- `./tools/release.sh`
  - legacy compatibility wrapper

## Infra and edge

- `./tools/deploy_infra.sh`
  - infra wrapper
- `./tools/deploy_edge.sh`
  - edge wrapper
- `./tools/cloudflare_ips.sh`
  - fetch edge proxy IP ranges in helper formats

## Observability and support

- `./tools/monitor_live_sync.sh`
  - live sync monitoring helper

Each script supports `--help`. Prefer wrapper scripts in `tools/` over retyping long Terraform or SSH commands.
