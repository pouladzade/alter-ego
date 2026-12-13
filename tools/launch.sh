#!/usr/bin/env bash
# alter-ego one-command start (Linux-first).
#
# Launches the built application from the bundled runtime, serving the built
# frontend from the API process, and supervises it: if the API exits
# unexpectedly it is restarted with bounded backoff. SIGTERM/SIGINT stop the
# loop cleanly. Data lives in the OS user-data directory (see the app's
# resolveDataDir), never in the repository.
#
# There is no provider/browser helper to supervise in V1 — those integrations
# are not implemented (Stage 4 is blocked on the provider adapter gate), and the
# app reports them honestly as unavailable rather than faking them.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RUNTIME_DIR="${ALTER_EGO_RUNTIME_DIR:-$ROOT/.runtime}"

cd "$ROOT"

if [[ -x "$RUNTIME_DIR/node/bin/node" ]]; then
  NODE_BIN="$RUNTIME_DIR/node/bin/node"
  # Put the bundled runtime's bin directory on PATH so the pnpm shim that
  # corepack installed there resolves to the same runtime.
  export PATH="$RUNTIME_DIR/node/bin:$PATH"
elif command -v node >/dev/null 2>&1; then
  NODE_BIN="node"
else
  echo "node runtime not found; run tools/install.sh first" >&2
  exit 1
fi

info() { printf '\033[1;34m[alter-ego]\033[0m %s\n' "$*"; }

# Build the frontend and shared packages if they are not already built, so the
# API can serve the static UI.
if [[ ! -f apps/web/dist/index.html ]]; then
  info "building frontend ..."
  pnpm --filter @alter-ego/web build
fi

info "starting alter-ego (supervised) ..."
RESTARTS=0
while true; do
  set +e
  "$NODE_BIN" apps/api/dist/main.js
  code=$?
  set -e

  if [[ $code -eq 0 ]] || [[ $code -eq 130 ]] || [[ $code -eq 143 ]]; then
    info "alter-ego exited cleanly (code $code)."
    exit 0
  fi

  RESTARTS=$((RESTARTS + 1))
  BACKOFF=$((RESTARTS < 8 ? RESTARTS : 8))
  info "alter-ego exited with code $code; restarting in ${BACKOFF}s (restart #$RESTARTS)."
  sleep "$BACKOFF"
done
