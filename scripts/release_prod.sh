#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP_ROOT="${APP_ROOT:-/opt/whenwemeet}"
DEPLOY_USER="${DEPLOY_USER:-ubuntu}"
DEPLOY_PORT="${DEPLOY_PORT:-22}"
DEPLOY_SSH_KEY="${DEPLOY_SSH_KEY:-$HOME/.ssh/id_ed25519}"
KEEP_RELEASES="${KEEP_RELEASES:-5}"
ENV_FILE="${ENV_FILE:-$ROOT_DIR/deploy/.env.prod}"
DEPLOY_HOST="${DEPLOY_HOST:-}"
RELEASE_ID="${RELEASE_ID:-$(date -u +%Y%m%d%H%M%S)-$(git -C "$ROOT_DIR" rev-parse --short HEAD 2>/dev/null || echo manual)}"
COMPOSE_PROJECT_NAME_VALUE="${COMPOSE_PROJECT_NAME:-whenwemeet}"

read_env_value() {
  local key="$1"
  local file="$2"
  awk -F= -v k="$key" '$1 == k { sub(/^[^=]*=/, "", $0); print $0; exit }' "$file"
}

require_contains() {
  local value="$1"
  local needle="$2"
  local label="$3"
  if [[ "$value" != *"$needle"* ]]; then
    echo "$label must include $needle" >&2
    exit 1
  fi
}

# Reject placeholder / default secret values in env file.
reject_placeholder_secrets() {
  local env_file="$1"
  local blocked_patterns=("change-me" "replace-with" "your-" "example.com")
  local errors=0

  while IFS='=' read -r key value; do
    [[ -z "$key" || "$key" == \#* ]] && continue
    value="${value#\"}" ; value="${value%\"}"
    value="${value#\'}" ; value="${value%\'}"
    for pattern in "${blocked_patterns[@]}"; do
      if [[ "$value" == *"$pattern"* ]]; then
        echo "BLOCKED: $key contains placeholder '$pattern'. Rotate before deploying." >&2
        errors=$((errors + 1))
      fi
    done
  done < "$env_file"

  # Length / quality checks on known secret keys.
  local health_token
  health_token="$(read_env_value HEALTH_RUNTIME_TOKEN "$env_file")"
  if [[ -n "$health_token" && ${#health_token} -lt 32 ]]; then
    echo "BLOCKED: HEALTH_RUNTIME_TOKEN must be at least 32 characters (got ${#health_token})." >&2
    errors=$((errors + 1))
  fi

  local admin_pw
  admin_pw="$(read_env_value PY_ADMIN_PASSWORD "$env_file")"
  local admin_user
  admin_user="$(read_env_value PY_ADMIN_USERNAME "$env_file")"
  if [[ -n "$admin_user" && -n "$admin_pw" && ${#admin_pw} -lt 16 ]]; then
    echo "BLOCKED: PY_ADMIN_PASSWORD must be at least 16 characters when admin is enabled (got ${#admin_pw})." >&2
    errors=$((errors + 1))
  fi

  local ts_enabled
  ts_enabled="$(read_env_value TURNSTILE_ENABLED "$env_file")"
  if [[ "$ts_enabled" == "true" || "$ts_enabled" == "TRUE" || "$ts_enabled" == "True" ]]; then
    local ts_secret
    ts_secret="$(read_env_value TURNSTILE_SECRET_KEY "$env_file")"
    if [[ -z "$ts_secret" ]]; then
      echo "BLOCKED: TURNSTILE_SECRET_KEY must be set when TURNSTILE_ENABLED=true." >&2
      errors=$((errors + 1))
    fi
  fi

  if [[ $errors -gt 0 ]]; then
    echo "" >&2
    echo "Fix the $errors issue(s) above in $env_file before deploying." >&2
    echo "Hint: openssl rand -hex 32" >&2
    exit 1
  fi
}

usage() {
  cat <<'EOF'
Usage:
  DEPLOY_HOST=<server-ip-or-domain> scripts/release_prod.sh

Optional env vars:
  DEPLOY_USER         SSH user (default: ubuntu)
  DEPLOY_PORT         SSH port (default: 22)
  DEPLOY_SSH_KEY      SSH private key path (default: ~/.ssh/id_ed25519)
  APP_ROOT            Remote app root (default: /opt/whenwemeet)
  ENV_FILE            Prod env file path (default: deploy/.env.prod)
  RELEASE_ID          Custom release id
  KEEP_RELEASES       Releases to keep on server (default: 5)
  HEALTH_URL          Health URL override
EOF
}

if [[ "${1:-}" == "-h" || "${1:-}" == "--help" ]]; then
  usage
  exit 0
fi

if [[ -z "$DEPLOY_HOST" ]]; then
  echo "DEPLOY_HOST is required." >&2
  usage
  exit 1
fi

if [[ ! -f "$DEPLOY_SSH_KEY" ]]; then
  echo "SSH private key not found: $DEPLOY_SSH_KEY" >&2
  exit 1
fi

if [[ ! -f "$ENV_FILE" ]]; then
  echo "Env file not found: $ENV_FILE" >&2
  exit 1
fi

reject_placeholder_secrets "$ENV_FILE"

GO_STORAGE_BACKEND_VALUE="$(read_env_value GO_STORAGE_BACKEND "$ENV_FILE")"
if [[ -z "$GO_STORAGE_BACKEND_VALUE" ]]; then
  GO_STORAGE_BACKEND_VALUE="file"
fi
POSTGRES_DEPLOY_MODE_VALUE="$(read_env_value POSTGRES_DEPLOY_MODE "$ENV_FILE")"
if [[ -z "$POSTGRES_DEPLOY_MODE_VALUE" ]]; then
  POSTGRES_DEPLOY_MODE_VALUE="local"
fi
ENABLE_PYTHON_BACKEND_VALUE="$(read_env_value ENABLE_PYTHON_BACKEND "$ENV_FILE")"
BACKEND_GO_IMAGE_VALUE="$(read_env_value BACKEND_GO_IMAGE "$ENV_FILE")"
BACKEND_PYTHON_IMAGE_VALUE="$(read_env_value BACKEND_PYTHON_IMAGE "$ENV_FILE")"
FRONTEND_IMAGE_VALUE="$(read_env_value FRONTEND_IMAGE "$ENV_FILE")"
APP_DOMAIN_VALUE="$(read_env_value APP_DOMAIN "$ENV_FILE")"
GO_DATABASE_URL_VALUE="$(read_env_value GO_DATABASE_URL "$ENV_FILE")"
GO_CORS_ORIGINS_VALUE="$(read_env_value GO_CORS_ORIGINS "$ENV_FILE")"
GO_TRUSTED_PROXIES_VALUE="$(read_env_value GO_TRUSTED_PROXIES "$ENV_FILE")"
CADDY_TRUSTED_PROXIES_VALUE="$(read_env_value CADDY_TRUSTED_PROXIES "$ENV_FILE")"
TURNSTILE_ENABLED_VALUE="$(read_env_value TURNSTILE_ENABLED "$ENV_FILE")"
TURNSTILE_EXPECTED_HOSTNAME_VALUE="$(read_env_value TURNSTILE_EXPECTED_HOSTNAME "$ENV_FILE")"
CADDY_TLS_MODE_VALUE="$(read_env_value CADDY_TLS_MODE "$ENV_FILE")"
if [[ -z "$CADDY_TLS_MODE_VALUE" ]]; then
  CADDY_TLS_MODE_VALUE="auto"
fi
ALIAS_DOMAINS_VALUE="$(read_env_value ALIAS_DOMAINS "$ENV_FILE")"

COMPOSE_PROFILES=()
if [[ "$GO_STORAGE_BACKEND_VALUE" == "postgres" && "$POSTGRES_DEPLOY_MODE_VALUE" == "local" ]]; then
  COMPOSE_PROFILES+=("postgres")
fi
if [[ "$ENABLE_PYTHON_BACKEND_VALUE" == "true" || "$ENABLE_PYTHON_BACKEND_VALUE" == "TRUE" || "$ENABLE_PYTHON_BACKEND_VALUE" == "True" ]]; then
  COMPOSE_PROFILES+=("python")
  if [[ "$GO_STORAGE_BACKEND_VALUE" != "postgres" || "$POSTGRES_DEPLOY_MODE_VALUE" == "local" ]]; then
    COMPOSE_PROFILES+=("postgres")
  fi
fi

if [[ -z "$APP_DOMAIN_VALUE" ]]; then
  echo "APP_DOMAIN is required in production env." >&2
  exit 1
fi
if [[ "$GO_STORAGE_BACKEND_VALUE" != "postgres" ]]; then
  echo "Production deploy requires GO_STORAGE_BACKEND=postgres." >&2
  exit 1
fi
if [[ "$POSTGRES_DEPLOY_MODE_VALUE" != "local" && "$POSTGRES_DEPLOY_MODE_VALUE" != "managed" ]]; then
  echo "POSTGRES_DEPLOY_MODE must be either local or managed." >&2
  exit 1
fi
if [[ -z "$GO_DATABASE_URL_VALUE" ]]; then
  echo "GO_DATABASE_URL is required when GO_STORAGE_BACKEND=postgres." >&2
  exit 1
fi
require_contains "$GO_CORS_ORIGINS_VALUE" "https://${APP_DOMAIN_VALUE}" "GO_CORS_ORIGINS"
if [[ -z "$GO_TRUSTED_PROXIES_VALUE" ]]; then
  echo "GO_TRUSTED_PROXIES must include the local reverse-proxy ranges for production." >&2
  exit 1
fi
if [[ -z "$CADDY_TRUSTED_PROXIES_VALUE" ]]; then
  echo "CADDY_TRUSTED_PROXIES must include Cloudflare IP ranges for production." >&2
  exit 1
fi
if [[ "$TURNSTILE_ENABLED_VALUE" == "true" || "$TURNSTILE_ENABLED_VALUE" == "TRUE" || "$TURNSTILE_ENABLED_VALUE" == "True" ]]; then
  if [[ "$TURNSTILE_EXPECTED_HOSTNAME_VALUE" != "$APP_DOMAIN_VALUE" ]]; then
    echo "TURNSTILE_EXPECTED_HOSTNAME must exactly match APP_DOMAIN in production." >&2
    exit 1
  fi
fi
if [[ "$CADDY_TLS_MODE_VALUE" != "auto" && "$CADDY_TLS_MODE_VALUE" != "cloudflare_origin" ]]; then
  echo "CADDY_TLS_MODE must be either auto or cloudflare_origin." >&2
  exit 1
fi

LOCAL_CLOUDFLARE_ORIGIN_CERT="${LOCAL_CLOUDFLARE_ORIGIN_CERT:-$ROOT_DIR/deploy/cloudflare-origin.crt}"
LOCAL_CLOUDFLARE_ORIGIN_KEY="${LOCAL_CLOUDFLARE_ORIGIN_KEY:-$ROOT_DIR/deploy/cloudflare-origin.key}"

REMOTE_COMPOSE_PROFILE_ENV=""
if [[ ${#COMPOSE_PROFILES[@]} -gt 0 ]]; then
  IFS=, read -r -a _unused <<< "${COMPOSE_PROFILES[*]}"
  REMOTE_COMPOSE_PROFILE_ENV="COMPOSE_PROFILES=$(IFS=,; echo "${COMPOSE_PROFILES[*]}")"
fi

USE_REMOTE_REGISTRY_IMAGES=0
if [[ -n "$BACKEND_GO_IMAGE_VALUE" && -n "$FRONTEND_IMAGE_VALUE" ]]; then
  USE_REMOTE_REGISTRY_IMAGES=1
fi

SSH_TARGET="${DEPLOY_USER}@${DEPLOY_HOST}"
SSH_OPTS=(-i "$DEPLOY_SSH_KEY" -p "$DEPLOY_PORT" -o StrictHostKeyChecking=accept-new)
SCP_OPTS=(-i "$DEPLOY_SSH_KEY" -P "$DEPLOY_PORT" -o StrictHostKeyChecking=accept-new)
RSYNC_RSH="ssh -i $DEPLOY_SSH_KEY -p $DEPLOY_PORT -o StrictHostKeyChecking=accept-new"

echo "Preparing release $RELEASE_ID for $SSH_TARGET ..."

ssh "${SSH_OPTS[@]}" "$SSH_TARGET" "mkdir -p '$APP_ROOT/releases/$RELEASE_ID' '$APP_ROOT/shared'"

rsync -az --delete -e "$RSYNC_RSH" \
  --exclude '.git' \
  --exclude '.env' \
  --exclude 'deploy/.env.prod' \
  --exclude 'frontend/node_modules' \
  --exclude 'frontend/dist' \
  --exclude 'infra/**/.terraform' \
  --exclude 'infra/**/*.tfstate' \
  --exclude 'infra/**/*.tfstate.*' \
  "$ROOT_DIR/" "$SSH_TARGET:$APP_ROOT/releases/$RELEASE_ID/"

scp "${SCP_OPTS[@]}" "$ENV_FILE" "$SSH_TARGET:$APP_ROOT/shared/.env"

if [[ "$CADDY_TLS_MODE_VALUE" == "cloudflare_origin" ]]; then
  if [[ ! -f "$LOCAL_CLOUDFLARE_ORIGIN_CERT" ]]; then
    echo "Cloudflare origin cert not found: $LOCAL_CLOUDFLARE_ORIGIN_CERT" >&2
    exit 1
  fi
  if [[ ! -f "$LOCAL_CLOUDFLARE_ORIGIN_KEY" ]]; then
    echo "Cloudflare origin key not found: $LOCAL_CLOUDFLARE_ORIGIN_KEY" >&2
    exit 1
  fi
  ssh "${SSH_OPTS[@]}" "$SSH_TARGET" "mkdir -p '$APP_ROOT/shared/certs'"
  scp "${SCP_OPTS[@]}" "$LOCAL_CLOUDFLARE_ORIGIN_CERT" "$SSH_TARGET:$APP_ROOT/shared/certs/cloudflare-origin.crt"
  scp "${SCP_OPTS[@]}" "$LOCAL_CLOUDFLARE_ORIGIN_KEY" "$SSH_TARGET:$APP_ROOT/shared/certs/cloudflare-origin.key"
fi

ssh "${SSH_OPTS[@]}" "$SSH_TARGET" \
  "APP_ROOT='$APP_ROOT' RELEASE_ID='$RELEASE_ID' KEEP_RELEASES='$KEEP_RELEASES' USE_REMOTE_REGISTRY_IMAGES='$USE_REMOTE_REGISTRY_IMAGES' REMOTE_COMPOSE_PROFILE_ENV='$REMOTE_COMPOSE_PROFILE_ENV' APP_DOMAIN_VALUE='$APP_DOMAIN_VALUE' CADDY_TLS_MODE_VALUE='$CADDY_TLS_MODE_VALUE' COMPOSE_PROJECT_NAME_VALUE='$COMPOSE_PROJECT_NAME_VALUE' ALIAS_DOMAINS_VALUE='$ALIAS_DOMAINS_VALUE' bash -s" <<'EOF'
set -euo pipefail

ln -sfn "$APP_ROOT/releases/$RELEASE_ID" "$APP_ROOT/current"
cd "$APP_ROOT/current"
mkdir -p "$APP_ROOT/shared/certs"
export COMPOSE_PROJECT_NAME="$COMPOSE_PROJECT_NAME_VALUE"

if [[ "$CADDY_TLS_MODE_VALUE" == "cloudflare_origin" ]]; then
  cat >"$APP_ROOT/shared/Caddyfile.runtime" <<CADDYFILE
{
  servers {
    trusted_proxies static {\$CADDY_TRUSTED_PROXIES}
    trusted_proxies_strict
    client_ip_headers CF-Connecting-IP X-Forwarded-For
  }
}

${APP_DOMAIN_VALUE}, www.${APP_DOMAIN_VALUE} {
  tls /etc/caddy/certs/cloudflare-origin.crt /etc/caddy/certs/cloudflare-origin.key
  encode gzip zstd

  @about path /about /about/
  handle @about {
    redir * /why-whenwemeet 308
  }

  @api path /api/* /healthz /s/* /og/*
  handle @api {
    reverse_proxy backend-go:8080
  }

  @admin path /admin*
  handle @admin {
    reverse_proxy backend-python:8081
  }

  handle {
    reverse_proxy frontend:80
  }
}
CADDYFILE
else
  cat >"$APP_ROOT/shared/Caddyfile.runtime" <<CADDYFILE
{
  servers {
    trusted_proxies static {\$CADDY_TRUSTED_PROXIES}
    trusted_proxies_strict
    client_ip_headers CF-Connecting-IP X-Forwarded-For
  }
}

${APP_DOMAIN_VALUE}, www.${APP_DOMAIN_VALUE} {
  encode gzip zstd

  @about path /about /about/
  handle @about {
    redir * /why-whenwemeet 308
  }

  @api path /api/* /healthz /s/* /og/*
  handle @api {
    reverse_proxy backend-go:8080
  }

  @admin path /admin*
  handle @admin {
    reverse_proxy backend-python:8081
  }

  handle {
    reverse_proxy frontend:80
  }
}
CADDYFILE
fi

# Append alias domain redirect blocks
if [[ -n "${ALIAS_DOMAINS_VALUE:-}" ]]; then
  IFS=',' read -ra ALIAS_ARR <<< "$ALIAS_DOMAINS_VALUE"
  for alias_domain in "${ALIAS_ARR[@]}"; do
    alias_domain="$(echo "$alias_domain" | xargs)"  # trim whitespace
    [[ -z "$alias_domain" ]] && continue
    if [[ "$CADDY_TLS_MODE_VALUE" == "cloudflare_origin" ]]; then
      cat >>"$APP_ROOT/shared/Caddyfile.runtime" <<ALIASCADDY

${alias_domain}, www.${alias_domain} {
  tls internal
  redir https://${APP_DOMAIN_VALUE}{uri} 301
}
ALIASCADDY
    else
      cat >>"$APP_ROOT/shared/Caddyfile.runtime" <<ALIASCADDY

${alias_domain}, www.${alias_domain} {
  redir https://${APP_DOMAIN_VALUE}{uri} 301
}
ALIASCADDY
    fi
  done
fi

compose_cmd=(sudo docker compose -p "$COMPOSE_PROJECT_NAME_VALUE" -f docker-compose.prod.yml --env-file "$APP_ROOT/shared/.env")
if [[ -n "${REMOTE_COMPOSE_PROFILE_ENV:-}" ]]; then
  export ${REMOTE_COMPOSE_PROFILE_ENV}
fi

if [[ "${USE_REMOTE_REGISTRY_IMAGES:-0}" == "1" ]]; then
  "${compose_cmd[@]}" pull --ignore-buildable
  "${compose_cmd[@]}" up -d --remove-orphans
else
  "${compose_cmd[@]}" up -d --build --remove-orphans
fi

if [[ "$KEEP_RELEASES" =~ ^[0-9]+$ ]] && [[ "$KEEP_RELEASES" -gt 0 ]]; then
  current_path="$(readlink -f "$APP_ROOT/current" || true)"
  count=0
  while IFS= read -r release_path; do
    [[ -z "$release_path" ]] && continue
    [[ "$release_path" == "$current_path" ]] && continue
    count=$((count + 1))
    if [[ "$count" -gt "$KEEP_RELEASES" ]]; then
      sudo rm -rf "$release_path"
    fi
  done < <(ls -1dt "$APP_ROOT"/releases/* 2>/dev/null)
fi
EOF

APP_DOMAIN="$(awk -F= '/^APP_DOMAIN=/{print $2}' "$ENV_FILE" | tail -n 1 | tr -d '\r')"
PRIMARY_HEALTH_URL="${HEALTH_URL:-}"
if [[ -z "$PRIMARY_HEALTH_URL" && -n "$APP_DOMAIN" ]]; then
  PRIMARY_HEALTH_URL="https://${APP_DOMAIN}/healthz"
fi

wait_for_remote_health() {
  local tries=30
  for _ in $(seq 1 "$tries"); do
    if ssh "${SSH_OPTS[@]}" "$SSH_TARGET" "curl -fsS --max-time 8 http://127.0.0.1/healthz >/dev/null || curl -fsS --max-time 8 http://127.0.0.1:8080/healthz >/dev/null"; then
      return 0
    fi
    sleep 2
  done
  return 1
}

wait_for_health() {
  local url="$1"
  local tries=30
  for _ in $(seq 1 "$tries"); do
    if curl -fsS --max-time 8 "$url" >/dev/null; then
      return 0
    fi
    sleep 2
  done
  return 1
}

if [[ -n "$PRIMARY_HEALTH_URL" ]] && wait_for_health "$PRIMARY_HEALTH_URL"; then
  echo "Release live: $PRIMARY_HEALTH_URL"
elif wait_for_remote_health; then
  echo "Release live: ssh://${SSH_TARGET} -> localhost/healthz"
else
  echo "Release deployed, but health check failed." >&2
  exit 1
fi

echo "Release completed: $RELEASE_ID"
