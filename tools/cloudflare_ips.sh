#!/usr/bin/env bash
set -euo pipefail

FORMAT="${1:-hcl}"

usage() {
  cat <<'EOF'
Usage: ./tools/cloudflare_ips.sh [hcl|csv]

Fetches the current Cloudflare IPv4/IPv6 ranges and prints them either as:
  hcl - Terraform-style list (default)
  csv - comma-separated string for scripts/infra_gcp_apply.sh --web-cidrs
EOF
}

if [[ "$FORMAT" == "-h" || "$FORMAT" == "--help" ]]; then
  usage
  exit 0
fi

if [[ "$FORMAT" != "hcl" && "$FORMAT" != "csv" ]]; then
  echo "Unknown format: $FORMAT" >&2
  usage
  exit 1
fi

mapfile -t V4 < <(curl -fsS https://www.cloudflare.com/ips-v4)
mapfile -t V6 < <(curl -fsS https://www.cloudflare.com/ips-v6)

IPS=("${V4[@]}" "${V6[@]}")

if [[ "$FORMAT" == "csv" ]]; then
  IFS=,
  printf '%s\n' "${IPS[*]}"
  exit 0
fi

printf '[\n'
for ip in "${IPS[@]}"; do
  printf '  "%s",\n' "$ip"
done
printf ']\n'
