#!/usr/bin/env bash
# alter-ego Linux-first installer.
#
# Installs a bundled, pinned Node.js LTS runtime (no global/developer Node
# setup required) and the application's native dependencies (better-sqlite3 and
# sqlite-vec are built by pnpm via the workspace `allowBuilds` config), then
# produces the built static frontend served by the API.
#
# Honest limits (see docs/16-operations.md): this script downloads the pinned
# Node runtime into a local `.runtime/` directory (not a system install), and
# it has not yet been exercised end-to-end on a clean target in CI. The
# download requires network access on first run.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RUNTIME_DIR="${ALTER_EGO_RUNTIME_DIR:-$ROOT/.runtime}"
NODE_VERSION="${ALTER_EGO_NODE_VERSION:-22.12.0}"
PLATFORM="$(uname -s | tr '[:upper:]' '[:lower:]')"
ARCH="$(uname -m)"

cd "$ROOT"

info() { printf '\033[1;34m[alter-ego]\033[0m %s\n' "$*"; }
fail() { printf '\033[1;31m[alter-ego]\033[0m %s\n' "$*" >&2; exit 1; }

resolve_node() {
  if [[ -x "$RUNTIME_DIR/bin/node" ]]; then
    echo "$RUNTIME_DIR/bin"
    return
  fi
  if command -v node >/dev/null 2>&1; then
    local major
    major="$(node --version | sed 's/^v//' | cut -d. -f1)"
    if [[ "$major" -ge 22 ]]; then
      echo ""
      return
    fi
  fi
  echo "__download__"
}

install_node_runtime() {
  local arch_dir
  case "$ARCH" in
    x86_64) arch_dir="x64" ;;
    aarch64) arch_dir="arm64" ;;
    *) fail "unsupported architecture: $ARCH" ;;
  esac

  local tarball="node-v${NODE_VERSION}-${PLATFORM}-${arch_dir}.tar.xz"
  local url="https://nodejs.org/dist/v${NODE_VERSION}/${tarball}"

  info "downloading pinned Node.js v${NODE_VERSION} (${PLATFORM}-${arch_dir}) ..."
  mkdir -p "$RUNTIME_DIR"
  curl -fsSL "$url" -o "$RUNTIME_DIR/$tarball"

  info "verifying checksum ..."
  if curl -fsSL "https://nodejs.org/dist/v${NODE_VERSION}/SHASUMS256.txt" -o "$RUNTIME_DIR/SHASUMS256.txt"; then
    (cd "$RUNTIME_DIR" && grep "  $tarball\$" SHASUMS256.txt | sha256sum -c -) \
      || fail "checksum verification failed for $tarball"
  else
    printf '\033[1;33m[alter-ego]\033[0m warning: could not fetch SHASUMS256.txt; skipping checksum verification\n' >&2
  fi

  tar -xJf "$RUNTIME_DIR/$tarball" -C "$RUNTIME_DIR"
  rm -f "$RUNTIME_DIR/$tarball"
  mv "$RUNTIME_DIR/node-v${NODE_VERSION}-${PLATFORM}-${arch_dir}" "$RUNTIME_DIR/node"
  info "Node.js v${NODE_VERSION} installed to $RUNTIME_DIR/node"
}

main() {
  local node_bin
  node_bin="$(resolve_node)"
  if [[ "$node_bin" == "__download__" ]]; then
    install_node_runtime
    node_bin="$RUNTIME_DIR/node/bin"
  fi

  export PATH="$node_bin:$PATH"
  info "using node $(node --version)"

  if ! command -v pnpm >/dev/null 2>&1; then
    info "enabling pnpm via corepack ..."
    corepack enable
  fi

  info "installing dependencies (frozen lockfile) ..."
  pnpm install --frozen-lockfile

  info "building the application (native sqlite extensions included) ..."
  pnpm build

  info "install complete. Start the app with: $ROOT/tools/launch.sh"
}

main "$@"
