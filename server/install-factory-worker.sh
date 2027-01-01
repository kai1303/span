#!/bin/bash
# Run from the Span repository root on an Apple Silicon Mac. The target needs
# the same architecture and a previously verified SSH host key.
set -euo pipefail
: "${SPAN_FACTORY_WORKER:?Set the SSH destination}"
: "${SPAN_FACTORY_RUST_TOOLCHAIN:?Set the absolute path to the trusted Rust toolchain}"
[[ "$SPAN_FACTORY_WORKER" =~ ^[a-zA-Z0-9_][a-zA-Z0-9@_.-]*$ ]]
[[ "$SPAN_FACTORY_RUST_TOOLCHAIN" == /* && -x "$SPAN_FACTORY_RUST_TOOLCHAIN/bin/cargo" ]]
ssh_worker() {
  /usr/bin/ssh -T -a -x -o BatchMode=yes -o StrictHostKeyChecking=yes -o ClearAllForwardings=yes -- "$SPAN_FACTORY_WORKER" "$@"
}
ssh_worker 'set -eu; test "$(uname -m)" = arm64; umask 077; mkdir -p ~/.local/share/span-factory/deps; chmod 700 ~/.local/share/span-factory; test -x /opt/homebrew/bin/node; git --version'
cargo build -j 3 --locked --offline --manifest-path backend/Cargo.toml
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
cp "${CARGO_TARGET_DIR:-backend/target}/debug/workspace-api" "$tmp/runner"
strip -S -x "$tmp/runner"
codesign --force --sign - "$tmp/runner"
cp server/factory-worker.sh "$tmp/start"
chmod 700 "$tmp/runner" "$tmp/start"
export COPYFILE_DISABLE=1
tar -czf - server/factory-playwright.mjs node_modules/{playwright,playwright-core,@playwright/test} -C "$tmp" runner start -C "$SPAN_FACTORY_RUST_TOOLCHAIN" bin lib |
  ssh_worker 'set -eu
    umask 077
    cd "$HOME/.local/share/span-factory"
    staging=$(mktemp -d "$PWD/install.XXXXXXXX")
    tar -xzf - -C "$staging"
    cd "$staging"
    codesign --verify runner
    export PATH=/opt/homebrew/bin:/usr/bin:/bin
    PLAYWRIGHT_SKIP_BROWSER_GC=1 node node_modules/playwright/cli.js install chromium --only-shell
    mkdir toolchain
    mv bin lib toolchain/
    toolchain/bin/rustc --version
    /usr/bin/python3 -c "
import fcntl, pathlib
with open(\"../worker.lock\",\"a\") as lock:
    fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
    for name in (\"server\",\"node_modules\",\"toolchain\",\"runner\",\"start\"):
        target=pathlib.Path(\"..\") / name
        if target.exists():
            target.rename(\"prev-\" + name)
        pathlib.Path(name).rename(target)
"
    cd ..
    rm -rf -- "$staging"'
