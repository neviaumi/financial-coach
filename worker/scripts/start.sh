#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(CDPATH="" cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
WORKER_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
cd "$WORKER_DIR"

MODE=${1:---dev}
GCP_PROJECT="${GCP_PROJECT:-playground-490100}"
SECRET_NAME="${SECRET_NAME:-homelab-db-password}"

retry_with_backoff() {
    local max_retries=8
    local max_wait=60
    local attempt=1
    local wait_time=1
    local description="$1"
    shift

    while true; do
        if "$@"; then
            return 0
        fi
        if [ "$attempt" -ge "$max_retries" ]; then
            echo "ERROR: A network error occurred while executing '$description' after $max_retries attempts." >&2
            return 1
        fi
        echo "Attempt $attempt/$max_retries for '$description' failed. Retrying in ${wait_time}s..." >&2
        sleep "$wait_time"
        attempt=$((attempt + 1))
        wait_time=$((wait_time * 2))
        if [ "$wait_time" -gt "$max_wait" ]; then
            wait_time="$max_wait"
        fi
    done
}

if [ -z "${DATABASE_URL:-}" ]; then
    echo "==> Fetching '$SECRET_NAME' from GCP Secret Manager (project: $GCP_PROJECT)..."
    DB_PASSWORD="$(retry_with_backoff "Fetch $SECRET_NAME from GCP Secret Manager" \
        gcloud secrets versions access latest --secret="$SECRET_NAME" --project="$GCP_PROJECT")"
    POSTGRES_HOST="${POSTGRES_HOST:-db.home.handy-david.dev}"
    POSTGRES_PORT="${POSTGRES_PORT:-5432}"
    POSTGRES_DB="${POSTGRES_DB:-homelab}"
    POSTGRES_USER="${POSTGRES_USER:-homelab}"
    export DATABASE_URL="postgres://${POSTGRES_USER}:${DB_PASSWORD}@${POSTGRES_HOST}:${POSTGRES_PORT}/${POSTGRES_DB}?sslmode=disable"
fi

if [ "$MODE" == "--dev" ]; then
    exec node --watch ./main.ts
else
    exec node ./main.ts
fi
