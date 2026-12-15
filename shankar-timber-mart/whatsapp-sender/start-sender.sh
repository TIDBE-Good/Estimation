#!/usr/bin/env sh
# WhatsApp sender for the online app (Vercel), on Linux / macOS. Keeps the sender running; Ctrl+C stops it.
# First time: asks for the app's address and the sender key (Settings -> WhatsApp in the app).
cd "$(dirname "$0")" || exit 1
# the online app's sender keeps its WhatsApp login apart from the one a local app uses
export DATA_DIR="${DATA_DIR:-$(pwd)/online-data}"

command -v node >/dev/null 2>&1 || { echo "Install Node.js 20 or newer (https://nodejs.org) first."; exit 1; }
[ -f node_modules/@whiskeysockets/baileys/package.json ] || npm install --omit=dev --no-audit --no-fund || exit 1
CONFIG="$DATA_DIR/sender.config.json"
if [ -z "$APP_URL" ] && [ ! -f "$CONFIG" ]; then node sender.mjs --setup || exit 1; fi

while true; do
  node sender.mjs
  code=$?
  [ "$code" = 3 ] && { echo "The WhatsApp sender is already running on this computer."; exit 3; }
  echo "The sender stopped (code $code). Starting again in 10 seconds - Ctrl+C to stop."
  sleep 10
done
