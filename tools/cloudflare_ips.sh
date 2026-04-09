#!/usr/bin/env bash
set -euo pipefail

FORMAT="${1:-hcl}"

usage() {
  cat <<'EOF'
Usage: ./tools/cloudflare_ips.sh [hcl|csv|space]

Fetches the current Cloudflare IPv4/IPv6 ranges and prints them either as:
  hcl - Terraform-style list (default)
  csv - comma-separated string for scripts/infra_gcp_apply.sh --web-cidrs
  space - space-separated string for Caddy trusted_proxies env vars
EOF
}

if [[ "$FORMAT" == "-h" || "$FORMAT" == "--help" ]]; then
  usage
  exit 0
fi

if [[ "$FORMAT" != "hcl" && "$FORMAT" != "csv" && "$FORMAT" != "space" ]]; then
  echo "Unknown format: $FORMAT" >&2
  usage
  exit 1
fi

read_lines() {
  local url="$1"
  local line
  local values=()
  while IFS= read -r line; do
    [[ -n "$line" ]] && values+=("$line")
  done < <(curl -fsS "$url")
  printf '%s\n' "${values[@]}"
}

V4=()
while IFS= read -r line; do
  [[ -n "$line" ]] && V4+=("$line")
done < <(read_lines https://www.cloudflare.com/ips-v4)

V6=()
while IFS= read -r line; do
  [[ -n "$line" ]] && V6+=("$line")
done < <(read_lines https://www.cloudflare.com/ips-v6)

IPS=("${V4[@]}" "${V6[@]}")

if [[ "$FORMAT" == "csv" ]]; then
  IFS=,
  printf '%s\n' "${IPS[*]}"
  exit 0
fi

if [[ "$FORMAT" == "space" ]]; then
  printf '%s\n' "${IPS[*]}"
  exit 0
fi

printf '[\n'
for ip in "${IPS[@]}"; do
  printf '  "%s",\n' "$ip"
done
printf ']\n'
