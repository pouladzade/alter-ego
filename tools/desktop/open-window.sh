#!/usr/bin/env bash
# Opens the window of the app; a window that is already open does what is asked instead.
#   (nothing)   shows the window
#   --talk      opens the small window and listens (the key to talk)
#   --hidden    only the icon near the clock (at sign-in)
set -euo pipefail
RELEASE="$(cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/../.." && pwd -P)"

# Through X11, also on Wayland: only there may a window place itself and stay on top.
exec "$RELEASE/apps/desktop/node_modules/electron/dist/electron" --ozone-platform=x11 \
  "$RELEASE/apps/desktop" "$@"
