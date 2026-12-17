#!/usr/bin/env bash
# Opens the window of the app; a window that is already open does what is asked instead.
#   (nothing)   shows the window
#   --talk      opens the small window and listens (the key to talk)
#   --hidden    only the icon near the clock (at sign-in)
set -euo pipefail
RELEASE="$(cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/../.." && pwd -P)"

# Ubuntu stops the window at once when its permission is missing, so the owner is asked for it.
PROFILE=/etc/apparmor.d/alter-ego-window
permission_missing() {
  [[ ! -e "$PROFILE" && "$(sysctl -n kernel.apparmor_restrict_unprivileged_userns 2> /dev/null || echo 0)" == 1 ]]
}
ask_for_permission() {
  zenity --question --title=alter-ego --width=420 --ok-label=Continue --cancel-label='Use the browser' \
    --text='The window needs a permission from Ubuntu, only this once. Your password is asked next.' || return 1
  # A profile that does not load is removed again, so the next start asks again.
  pkexec /bin/sh -c 'install -m 644 "$1" "$2" && apparmor_parser -r "$2" || { rm -f "$2"; exit 1; }' \
    sh "$RELEASE/tools/desktop/apparmor-alter-ego-window" "$PROFILE"
}
if permission_missing; then
  # Nobody asked for a window at sign-in, so nothing is asked then.
  [[ "${1:-}" != --hidden ]] || exit 0
  # One question at a time, however often the key or the icon is used.
  exec 9> "${XDG_RUNTIME_DIR:-/tmp}/alter-ego-window-permission"
  flock -n 9 || exit 0
  if permission_missing && ! ask_for_permission; then
    exec xdg-open "http://127.0.0.1:${PORT:-3000}"
  fi
  exec 9>&-
fi

# Through X11, also on Wayland: only there may a window place itself and stay on top.
exec "$RELEASE/apps/desktop/node_modules/electron/dist/electron" --ozone-platform=x11 \
  "$RELEASE/apps/desktop" "$@"
