#!/usr/bin/env bash
set -e

SERVICE_NAME="financial-coach-worker.service"

if command -v systemctl >/dev/null 2>&1 && systemctl --user is-active --quiet "$SERVICE_NAME" 2>/dev/null; then
    echo "Stopping systemd user service '$SERVICE_NAME'..."
    systemctl --user stop "$SERVICE_NAME"
    echo "Stopped '$SERVICE_NAME'."
else
    echo "Stopping any local worker/main.ts processes..."
    pkill -f "financial-coach/worker/main.ts" 2>/dev/null || true
    echo "Done."
fi
