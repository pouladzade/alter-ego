#!/usr/bin/env bash
# Puts the window into the owner's desktop: the app menu, the start at sign-in and the key to talk.
# Run by deploy.sh; it changes nothing that is already there.
set -euo pipefail
APP="$1"
OPEN="$APP/current/tools/desktop/open-window.sh"
CONFIG="${XDG_CONFIG_HOME:-$HOME/.config}"
MENU="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
PROFILE=/etc/apparmor.d/alter-ego-window

entry() {
  cat << ENTRY
[Desktop Entry]
Type=Application
Name=alter-ego
Comment=Your digital clone
Exec=$OPEN$1
Icon=$APP/current/apps/desktop/icons/app.png
StartupWMClass=alter-ego-desktop
Categories=Utility;
Keywords=clone;agent;assistant;talk;
ENTRY
}

mkdir -p "$MENU" "$CONFIG/autostart"
entry '' > "$MENU/alter-ego.desktop"
# A start at sign-in that the owner switched off stays off.
[[ -e "$CONFIG/autostart/alter-ego.desktop" ]] || entry ' --hidden' > "$CONFIG/autostart/alter-ego.desktop"

# The key belongs to GNOME, so it works from every program. The owner can change it in
# Settings, Keyboard, Custom Shortcuts.
KEYS=org.gnome.settings-daemon.plugins.media-keys
KEY_PATH=/org/gnome/settings-daemon/plugins/media-keys/custom-keybindings/alter-ego-talk/
if command -v gsettings > /dev/null && list="$(gsettings get $KEYS custom-keybindings 2> /dev/null)" &&
  [[ "$list" != *"$KEY_PATH"* ]]; then
  if [[ "$list" == *"["*"'"* ]]; then list="${list%]}, '$KEY_PATH']"; else list="['$KEY_PATH']"; fi
  gsettings set "$KEYS.custom-keybinding:$KEY_PATH" name 'Talk to alter-ego'
  gsettings set "$KEYS.custom-keybinding:$KEY_PATH" command "$OPEN --talk"
  gsettings set "$KEYS.custom-keybinding:$KEY_PATH" binding '<Control><Alt>space'
  gsettings set $KEYS custom-keybindings "$list"
fi

if [[ "$(sysctl -n kernel.apparmor_restrict_unprivileged_userns 2> /dev/null || echo 0)" == 1 && ! -e "$PROFILE" ]]; then
  printf '[alter-ego] %s\n' \
    "the window needs a permission once; run:" \
    "  sudo install -m 644 $APP/current/tools/desktop/apparmor-alter-ego-window $PROFILE && sudo apparmor_parser -r $PROFILE"
fi
