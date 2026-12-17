#!/usr/bin/env bash
# Starts one installed version of the app; run by the service alter-ego.service.
set -euo pipefail
RELEASE="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd -P)"

# Where the local voice programs are, and whatever else the owner wants to set.
for file in "$HOME/.alter-ego/voice/env.sh" "${XDG_CONFIG_HOME:-$HOME/.config}/alter-ego/env.sh"; do
  # shellcheck source=/dev/null
  if [[ -r "$file" ]]; then source "$file"; fi
done
export PATH="$HOME/.local/bin:$PATH"

export ALTER_EGO_RELEASE="${RELEASE##*/}"
exec "$RELEASE/runtime/node" "$RELEASE/apps/api/dist/main.js"
