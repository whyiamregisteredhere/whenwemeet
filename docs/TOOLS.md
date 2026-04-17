# Tools

## Daily use

- `./tools/build.sh`
  - rebuild local Docker images
- `./tools/start.sh`
  - start local app stack
- `./tools/tests.sh`
  - run backend + frontend tests

## Deploy

- `./tools/publish_prod.sh`
  - recommended one-command production publish
- `./tools/deploy_prod_gcp.sh`
  - wait for Cloud SQL, then deploy app to GCP VM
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
  - fetch Cloudflare IP ranges in helper formats

## Observability and support

- `./tools/monitor_live_sync.sh`
  - live sync monitoring helper

Each script supports `--help`. Prefer wrapper scripts in `tools/` over retyping long Terraform or SSH commands.
