#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(CDPATH="" cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
WORKER_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
SERVICE_NAME="financial-coach-worker.service"
SYSTEMD_USER_DIR="$HOME/.config/systemd/user"
UNIT_PATH="$SYSTEMD_USER_DIR/$SERVICE_NAME"
DRY_RUN=false

if [[ "${1:-}" == "--dry-run" ]]; then
    DRY_RUN=true
fi

BASE_PATH="${HOME}/.local/bin:/opt/google-cloud-cli/bin:/usr/local/bin:/usr/bin:/bin"
SERVICE_PATH="$BASE_PATH"
NODE_BIN="$(command -v node || true)"
if [[ -n "$NODE_BIN" ]]; then
    NODE_DIR="$(dirname "$NODE_BIN")"
    case ":${BASE_PATH}:" in
        *":${NODE_DIR}:"*) ;;
        *) SERVICE_PATH="${NODE_DIR}:${BASE_PATH}" ;;
    esac
fi

read -r -d '' UNIT_CONTENT <<EOF || true
[Unit]
Description=Financial Coach Event-Driven Consolidation Worker (agy CLI)
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
WorkingDirectory=${WORKER_DIR}
Environment="PATH=${SERVICE_PATH}"
Environment="DEV_WORKSPACE=/home/david/my-apps"
Environment="STORAGE_API_URL=https://storage.home.handy-david.dev"
Environment="BROWSER_CDP_URL=http://127.0.0.1:9222"
Environment="DASHBOARD_BASE_URL=https://finance.home.handy-david.dev"
Environment="AGY_MODEL=gemini-helium-medium"
ExecStart=${WORKER_DIR}/scripts/start.sh --prod
Restart=always
RestartSec=5

[Install]
WantedBy=default.target
EOF

if [[ "$DRY_RUN" == "true" ]]; then
    echo "=== [Dry Run] Generated $UNIT_PATH ==="
    echo "$UNIT_CONTENT"
    exit 0
fi

echo "Installing systemd user service to $UNIT_PATH..."
mkdir -p "$SYSTEMD_USER_DIR"
printf '%s\n' "$UNIT_CONTENT" > "$UNIT_PATH"

systemctl --user daemon-reload
systemctl --user enable --now "$SERVICE_NAME"
systemctl --user restart "$SERVICE_NAME"
echo "✓ Enabled and restarted $SERVICE_NAME"
systemctl --user status "$SERVICE_NAME" --no-pager || true
