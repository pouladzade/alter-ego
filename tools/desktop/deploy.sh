#!/usr/bin/env bash
# Installs the committed version of this checkout as the app that always runs.
#
#   tools/desktop/deploy.sh          build, test and switch to this version
#   tools/desktop/deploy.sh --back   switch back to the version before
#
# Every version has its own folder, so the running app never sees a half-built one.
# It switches between two tasks. Data is not here; it stays in the OS user-data directory.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd -P)"
APP="${ALTER_EGO_APP_DIR:-$HOME/.local/lib/alter-ego}"
UNIT_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
UNIT=alter-ego.service

info() { printf '[alter-ego] %s\n' "$*"; }
fail() { printf '[alter-ego] %s\n' "$*" >&2; exit 1; }

build() {
  local id="$1" new="$APP/releases/.$1.new"
  rm -rf "$new"
  mkdir -p "$new/runtime"
  git -C "$ROOT" archive HEAD | tar -x -C "$new"
  # Its own Node, so that updating Node on this computer cannot break the app.
  cp "$(node -p process.execPath)" "$new/runtime/node"
  info "building version $id ..."
  (
    cd "$new"
    export CI=1 HUSKY=0
    pnpm install --frozen-lockfile --prefer-offline
    node apps/desktop/node_modules/electron/install.js
    pnpm build
    pnpm smoke
  ) > "$APP/build.log" 2>&1 || fail "version $id does not work and is not used; see $APP/build.log"
  mv "$new" "$APP/releases/$id"
}

# Points a name at a folder in one step, so there is no moment without it.
point() {
  ln -sfn "$2" "$APP/.$1.new"
  mv -T "$APP/.$1.new" "$APP/$1"
}

switch_to() {
  local release="$1" before
  if ! systemctl --user is-active --quiet "$UNIT" &&
    curl -s -o /dev/null --max-time 2 http://127.0.0.1:3000/api/health; then
    fail "the app already runs outside the service; end that one first"
  fi
  before="$(readlink "$APP/current" || true)"
  if [[ "$before" != "$release" ]]; then
    [[ -z "$before" ]] || point previous "$before"
    point current "$release"
  fi
  mkdir -p "$UNIT_DIR"
  sed "s|@APP@|$APP|g" "$release/tools/desktop/alter-ego.service" > "$UNIT_DIR/$UNIT"
  systemctl --user daemon-reload
  systemctl --user enable --quiet "$UNIT"
  if systemctl --user is-active --quiet "$UNIT"; then
    systemctl --user kill --kill-whom=main --signal=USR2 "$UNIT"
    info "version $(basename "$release") starts as soon as the task in hand is done."
  else
    systemctl --user start "$UNIT"
    info "version $(basename "$release") is running."
  fi
}

forget_old() {
  local folder used
  # The app and its window may still run from a version that is older than both.
  used="$(readlink /proc/[0-9]*/exe 2> /dev/null || true)"
  for folder in "$APP"/releases/*; do
    [[ "$folder" == "$(readlink "$APP/current")" ]] && continue
    [[ "$folder" == "$(readlink "$APP/previous" || true)" ]] && continue
    [[ "$used" == *"$folder/"* ]] || rm -rf "$folder"
  done
}

mkdir -p "$APP/releases"
if [[ "${1:-}" == "--back" ]]; then
  before="$(readlink "$APP/previous")" || fail "there is no version before this one"
  switch_to "$before"
  exit 0
fi

[[ -z "$(git -C "$ROOT" status --porcelain)" ]] || fail "commit your changes first; only committed work is installed"
id="$(git -C "$ROOT" rev-parse --short=12 HEAD)"
[[ -d "$APP/releases/$id" ]] || build "$id"
switch_to "$APP/releases/$id"
"$APP/current/tools/desktop/install-window.sh" "$APP"
forget_old
