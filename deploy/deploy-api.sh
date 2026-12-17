#!/usr/bin/env bash
# deploy/deploy-api.sh — build the API image and (re)start exam_api.
#
# Usage: ./deploy/deploy-api.sh <uat|production> [--migrate] [--image <tag>]
#
#   --migrate        run `prisma migrate deploy` before the swap
#   --image <tag>    skip the build and start an existing image (rollback).
#                    Either the full name (exam-api:20261217115922) or the
#                    timestamp alone (20261217115922).
#   -h, --help       show this help
#
# Normal release:  git pull && ./deploy/deploy-api.sh production --migrate
#
# The script needs no manual steps around it. On every run it:
#   - works with Compose v2 (`docker compose`) or the old v1 (`docker-compose`),
#     preferring v2;
#   - creates STORAGE_NETWORK (default exam_storage) if it doesn't exist;
#   - starts Postgres/Redis only if they aren't running, and never recreates them;
#   - removes the old exam_api container (and any leftover from a failed
#     Compose v1 recreate) before starting the new one, which avoids the v1
#     `KeyError: 'ContainerConfig'` crash;
#   - if the new API isn't healthy within 90s, puts the previous image back.
#
# Does NOT git pull: pull first, so a pull can never overwrite the server's env
# file. Images are exam-api:<ts> for production and exam-api-uat:<ts> for UAT;
# each env prunes only its own, keeping the last 3.

set -euo pipefail

RED='\033[0;31m'; GREEN='\033[0;32m'; YELLOW='\033[1;33m'; BLUE='\033[0;34m'; NC='\033[0m'
log()  { echo -e "${BLUE}[deploy-api]${NC} $*"; }
ok()   { echo -e "${GREEN}[deploy-api]${NC} $*"; }
warn() { echo -e "${YELLOW}[deploy-api]${NC} $*"; }
err()  { echo -e "${RED}[deploy-api]${NC} $*" >&2; }
usage() { sed -n '2,10p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'; }

ENV=""
MIGRATE=false
IMAGE=""
while [ $# -gt 0 ]; do
  case "$1" in
    uat|production) ENV="$1" ;;
    --migrate) MIGRATE=true ;;
    --image) IMAGE="${2:?--image needs a tag}"; shift ;;
    -h|--help) usage; exit 0 ;;
    *) err "Unknown option: $1"; usage; exit 1 ;;
  esac
  shift
done
if [ -z "$ENV" ]; then err "Missing environment (uat or production)."; usage; exit 1; fi

command -v docker >/dev/null 2>&1 || { err "docker is not installed or not on PATH"; exit 1; }

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="$ROOT/apps/api/.env.$ENV"
COMPOSE_FILE="$ROOT/deploy/docker-compose.prod.yml"
PROJECT="exam_$ENV"
NETWORK="exam_net_$ENV"
API_CONTAINER="exam_api_$ENV"
PG_CONTAINER="exam_postgres_$ENV"
REDIS_CONTAINER="exam_redis_$ENV"
# Production keeps the original repo name so its existing tags still roll back;
# UAT gets its own, so its builds never count against production's last-3 prune.
if [ "$ENV" = production ]; then IMAGE_REPO=exam-api; else IMAGE_REPO="exam-api-$ENV"; fi

if [ ! -f "$ENV_FILE" ]; then
  err "$ENV_FILE is missing. Create it from deploy/.env.production.example."
  exit 1
fi

# ---------------------------------------------------------------- env file ---
# Read one value from the env file: last KEY= line wins, surrounding quotes and
# a Windows line ending are stripped. The file is never `source`d, so values
# with $, spaces or quotes can't break the script.
env_get() {
  local line value
  line="$(grep -E "^[[:space:]]*(export[[:space:]]+)?$1=" "$ENV_FILE" | tail -n1 || true)"
  [ -z "$line" ] && return 0
  value="${line#*=}"
  value="${value%$'\r'}"
  if [[ "$value" == \"*\" ]]; then value="${value:1:${#value}-2}"
  elif [[ "$value" == \'*\' ]]; then value="${value:1:${#value}-2}"; fi
  printf '%s' "$value"
}

# Required keys must be non-empty, with no <placeholder> and no 'changeme'.
REQUIRED_KEYS="DATABASE_URL REDIS_URL POSTGRES_PASSWORD REDIS_PASSWORD JWT_ADMIN_SECRET JWT_CANDIDATE_SECRET CONFIG_ENCRYPTION_KEY PUBLIC_WEB_URL CORS_ORIGIN EXAM_WEB_DOMAIN SEED_ADMIN_EMAIL SEED_ADMIN_PASSWORD"
BAD=""
PLACEHOLDER_RE='<[^>]*>'
for key in $REQUIRED_KEYS; do
  value="$(env_get "$key")"
  if [ -z "${value// /}" ] || [[ "$value" =~ $PLACEHOLDER_RE ]] || [[ "${value,,}" == *changeme* ]]; then
    BAD="$BAD $key"
  fi
done
if [ -n "$BAD" ]; then
  err "$ENV_FILE has missing, empty or placeholder values for:$BAD"
  exit 1
fi
if grep -vE '^[[:space:]]*(#|$)' "$ENV_FILE" | grep -qiE '<[^>]*>|changeme'; then
  err "$ENV_FILE still contains placeholder values (<...> or changeme)."
  exit 1
fi

# Everything docker-compose.prod.yml interpolates is exported here, from the env
# file, so Compose v1 and v2 see the same values (no --env-file needed).
API_HOST_PORT="$(env_get API_HOST_PORT)"
PORT="$(env_get PORT)"
if [ -z "$API_HOST_PORT" ]; then
  if [ "$ENV" = production ]; then API_HOST_PORT=4100; else API_HOST_PORT=5050; fi
fi
STORAGE_NETWORK="$(env_get STORAGE_NETWORK)"
[ -z "$STORAGE_NETWORK" ] && STORAGE_NETWORK="exam_storage"
POSTGRES_USER="$(env_get POSTGRES_USER)"; POSTGRES_USER="${POSTGRES_USER:-exam_user}"
POSTGRES_DB="$(env_get POSTGRES_DB)"; POSTGRES_DB="${POSTGRES_DB:-exam_db}"
POSTGRES_PASSWORD="$(env_get POSTGRES_PASSWORD)"
REDIS_PASSWORD="$(env_get REDIS_PASSWORD)"
export EXAM_ENV="$ENV" EXAM_ENV_FILE="$ENV_FILE" API_HOST_PORT STORAGE_NETWORK \
  POSTGRES_USER POSTGRES_DB POSTGRES_PASSWORD REDIS_PASSWORD
# PORT only when the env file sets it, so the compose default still applies otherwise.
if [ -n "$PORT" ]; then export PORT; else unset PORT; fi

if [ "$STORAGE_NETWORK" = "$NETWORK" ]; then
  err "STORAGE_NETWORK must not be $NETWORK: exam_api is already on it as exam_net."
  err "Use the file-storage container's own network, or leave STORAGE_NETWORK unset (exam_storage)."
  exit 1
fi

# ----------------------------------------------------------------- compose ---
# Prefer Compose v2. v1 (docker-compose 1.x) still works because this script
# never asks it to recreate a container (see start_api).
compose_major() { "$@" version --short 2>/dev/null | sed -E 's/^v//; s/\..*//' || true; }
if [ "$(compose_major docker compose)" -ge 2 ] 2>/dev/null; then
  COMPOSE=(docker compose -p "$PROJECT" -f "$COMPOSE_FILE")
elif command -v docker-compose >/dev/null 2>&1 && [ "$(compose_major docker-compose)" -ge 2 ] 2>/dev/null; then
  COMPOSE=(docker-compose -p "$PROJECT" -f "$COMPOSE_FILE")
elif command -v docker-compose >/dev/null 2>&1; then
  warn "Only Compose v1 ($(docker-compose version --short 2>/dev/null)) found. It works, but install v2 when you can."
  COMPOSE=(docker-compose -p "$PROJECT" -f "$COMPOSE_FILE")
else
  err "Docker Compose not found (neither 'docker compose' nor 'docker-compose')."
  exit 1
fi

# ------------------------------------------------------------------ helpers --
container_state() { docker inspect --format '{{.State.Status}}' "$1" 2>/dev/null || echo missing; }
container_health() { docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$1" 2>/dev/null || echo missing; }

# Wait until a container's healthcheck passes (up to $2 seconds).
wait_healthy() {
  local name="$1" limit="${2:-60}" waited=0 state health
  while [ "$waited" -lt "$limit" ]; do
    state="$(container_state "$name")"
    if [[ "$state" == exited || "$state" == dead || "$state" == missing ]]; then
      err "$name is not running (state: $state)."
      return 1
    fi
    health="$(container_health "$name")"
    if [[ "$health" == healthy || "$health" == none ]]; then return 0; fi
    sleep 2; waited=$((waited + 2))
  done
  err "$name did not become healthy in ${limit}s."
  return 1
}

# Start a Postgres/Redis container without ever recreating it: running → leave
# it, stopped → docker start, missing → compose creates it. Data lives in named
# volumes either way.
ensure_service() {
  local service="$1" name="$2"
  case "$(container_state "$name")" in
    running) log "$name is running." ;;
    missing) log "Creating $name"; "${COMPOSE[@]}" up -d --no-deps "$service" ;;
    *)       log "Starting stopped $name"; docker start "$name" >/dev/null ;;
  esac
}

# Remove exam_api and anything a failed Compose v1 recreate left behind
# (v1 renames the old container to <id>_exam_api_<env> before creating the new one).
remove_api_containers() {
  local names
  names="$(docker ps -a --format '{{.Names}}' | grep -E "^([0-9a-f]+_)?${API_CONTAINER}\$" || true)"
  if [ -n "$names" ]; then
    log "Removing old container(s): $(echo "$names" | tr '\n' ' ')"
    echo "$names" | xargs docker rm -f >/dev/null
  fi
}

start_api() {
  export EXAM_API_IMAGE="$1"
  remove_api_containers
  log "Starting $API_CONTAINER from $1"
  "${COMPOSE[@]}" up -d --no-deps exam_api
}

# Wait for /health on the host port (up to 90s); fail fast if the container exits.
wait_api() {
  local waited=0 state
  while [ "$waited" -lt 90 ]; do
    if curl -fsS "http://127.0.0.1:$API_HOST_PORT/health" >/dev/null 2>&1; then return 0; fi
    state="$(container_state "$API_CONTAINER")"
    if [[ "$state" == exited || "$state" == dead || "$state" == missing ]]; then
      err "$API_CONTAINER stopped (state: $state)."
      return 1
    fi
    sleep 2; waited=$((waited + 2))
  done
  err "$API_CONTAINER did not answer /health in 90s."
  return 1
}

# --------------------------------------------------------------------- image --
if [ -n "$IMAGE" ]; then
  [[ "$IMAGE" == *:* ]] || IMAGE="$IMAGE_REPO:$IMAGE"
  if ! docker image inspect "$IMAGE" >/dev/null 2>&1; then
    err "Image $IMAGE not found. Available:"
    docker images "$IMAGE_REPO" --format '  {{.Repository}}:{{.Tag}}  ({{.CreatedSince}})' >&2
    exit 1
  fi
else
  IMAGE="$IMAGE_REPO:$(date +%Y%m%d%H%M%S)"
  log "Building $IMAGE"
  docker build -f "$ROOT/apps/api/Dockerfile" -t "$IMAGE" -t "$IMAGE_REPO:latest" "$ROOT"
fi

# Remember what is running now, for the automatic rollback.
PREVIOUS_IMAGE="$(docker inspect --format '{{.Config.Image}}' "$API_CONTAINER" 2>/dev/null || true)"

# ------------------------------------------------------------------ networks --
if ! docker network inspect "$STORAGE_NETWORK" >/dev/null 2>&1; then
  warn "Docker network '$STORAGE_NETWORK' (STORAGE_NETWORK) not found; creating it."
  docker network create "$STORAGE_NETWORK" >/dev/null
fi

# --------------------------------------------------------------- db + redis --
log "Making sure Postgres and Redis are up"
ensure_service exam_postgres "$PG_CONTAINER"
ensure_service exam_redis "$REDIS_CONTAINER"
# On a brand-new volume Postgres spends a few seconds in initdb with TCP closed,
# and an unwaited migrate fails with P1001.
wait_healthy "$PG_CONTAINER" 90 || { docker logs --tail 30 "$PG_CONTAINER" >&2 || true; exit 1; }
wait_healthy "$REDIS_CONTAINER" 60 || { docker logs --tail 30 "$REDIS_CONTAINER" >&2 || true; exit 1; }
ok "Postgres and Redis are healthy."

# ---------------------------------------------------------------- migrations --
if [ "$MIGRATE" = true ]; then
  log "Applying migrations"
  docker run --rm --network "$NETWORK" --env-file "$ENV_FILE" "$IMAGE" node_modules/.bin/prisma migrate deploy
fi

# ----------------------------------------------------------------------- api --
start_api "$IMAGE"
log "Waiting for /health on 127.0.0.1:$API_HOST_PORT"
if ! wait_api; then
  err "Logs from $API_CONTAINER:"
  docker logs --tail 50 "$API_CONTAINER" >&2 || true
  if [ -n "$PREVIOUS_IMAGE" ] && [ "$PREVIOUS_IMAGE" != "$IMAGE" ] && docker image inspect "$PREVIOUS_IMAGE" >/dev/null 2>&1; then
    warn "Rolling back to the previous image $PREVIOUS_IMAGE"
    start_api "$PREVIOUS_IMAGE"
    if wait_api; then
      warn "Rolled back: $PREVIOUS_IMAGE is running. The deploy of $IMAGE FAILED."
    else
      err "Rollback to $PREVIOUS_IMAGE did not come up either. The API is down."
    fi
  fi
  exit 1
fi
ok "API healthy: $IMAGE"

log "Pruning old images (keeping the last 3)"
{ docker images "$IMAGE_REPO" --format '{{.Tag}}' | grep -E '^[0-9]{14}$' || true; } | sort -r | tail -n +4 \
  | while read -r tag; do docker rmi "$IMAGE_REPO:$tag" >/dev/null 2>&1 || true; done

ok "Deploy complete: $ENV ($IMAGE)"
log "Logs:   docker logs -f $API_CONTAINER"
