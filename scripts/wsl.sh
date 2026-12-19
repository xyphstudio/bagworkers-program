#!/usr/bin/env bash
# Runs a command (anchor build, anchor test, ...) on a copy of this folder in
# WSL's own disk. Building on /mnt/c is slow, so the sources are synced over
# first, and the files the repo keeps (lockfiles, IDL) are copied back after.
#
#   bash scripts/wsl.sh anchor build
#   bash scripts/wsl.sh bash scripts/test-all.sh
#
# The versions listed under "Build and test" in the README come first on PATH
# when they are unpacked in BGW_TOOLCHAIN (by default
# ~/.cache/bagworkers-toolchain), ahead of the solana, anchor and node installed
# for everything else.
set -euo pipefail

SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WORK="${BGW_WORK_DIR:-$HOME/.cache/bagworkers-program}"
TOOLS="${BGW_TOOLCHAIN:-$HOME/.cache/bagworkers-toolchain}"

PATH="$HOME/.cargo/bin:$HOME/.local/share/solana/install/active_release/bin:$HOME/.avm/bin:$PATH"
for dir in node-v22.24.0-linux-x64/bin agave-v4.5.0/solana-release/bin cargo-build-sbf-4.6.0/bin anchor-1.2.2; do
  if [ -d "$TOOLS/$dir" ]; then PATH="$TOOLS/$dir:$PATH"; fi
done
export PATH

# The IDL is built by the host's Rust, and anchor-lang 1.2 needs 1.89 or later.
# BGW_HOST_RUST names that rustup toolchain. cargo-build-sbf brings its own
# compiler for the program itself.
host_rust="${BGW_HOST_RUST:-1.100.1}"
if rustup toolchain list | grep -q "^$host_rust"; then
  export RUSTUP_TOOLCHAIN="$host_rust"
fi
# No interactive prompts from anchor.
export NO_DNA=1

mkdir -p "$WORK"
rsync -a --delete \
  --exclude /target --exclude /node_modules --exclude /.anchor --exclude /test-ledger --exclude /.surfpool \
  "$SRC/" "$WORK/"

# The program's address comes from this keypair. Keep it the same everywhere.
if [ -f "$SRC/.keys/program-keypair.json" ]; then
  mkdir -p "$WORK/target/deploy"
  cp "$SRC/.keys/program-keypair.json" "$WORK/target/deploy/bagworkers_pay-keypair.json"
fi

cd "$WORK"
# Reinstall when the manifest, the lock or Node itself changes: a native addon
# built for one Node version can crash another.
stamp=node_modules/.node-version
if [ ! -d node_modules ] || [ package.json -nt node_modules ] \
  || { [ -f package-lock.json ] && [ package-lock.json -nt node_modules ]; } \
  || [ "$(cat "$stamp" 2>/dev/null)" != "$(node --version)" ]; then
  rm -rf node_modules
  # Build addons against the headers that ship with this Node, if it has them.
  node_home="$(dirname "$(dirname "$(command -v node)")")"
  if [ -f "$node_home/include/node/common.gypi" ]; then export npm_config_nodedir="$node_home"; fi
  npm install --no-audit --no-fund
  node --version >"$stamp"
  touch node_modules
fi

status=0
"$@" || status=$?

for f in Cargo.lock package-lock.json; do
  if [ -f "$f" ]; then cp -p "$f" "$SRC/$f"; fi
done
if [ -f target/idl/bagworkers_pay.json ]; then
  mkdir -p "$SRC/idl"
  cp -p target/idl/bagworkers_pay.json target/types/bagworkers_pay.ts "$SRC/idl/"
fi
exit "$status"
