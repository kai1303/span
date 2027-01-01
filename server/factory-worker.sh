#!/bin/sh
# Installed as ~/.local/share/span-factory/start. No shell command or path
# from the incoming job is ever evaluated by this launcher.
set -eu
umask 077
cd "$HOME/.local/share/span-factory"
export PATH=/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin
# An operator may pin a signed worker-only bundle alongside the runner.
if [ -d "$PWD/codex-cli" ] || [ -L "$PWD/codex-cli" ]; then
  export PATH="$PWD/codex-cli/bin:$PWD/codex-cli/codex-path:$PATH"
  export SPAN_FACTORY_CODEX="$PWD/codex-cli/CodexCLI.app/Contents/MacOS/codex"
fi
export SPAN_FACTORY_DEPS="$PWD/deps"
export SPAN_FACTORY_RUST_TOOLCHAIN="$PWD/toolchain"
export TOKIO_WORKER_THREADS=4
export RAYON_NUM_THREADS=6
export GOMAXPROCS=6
unset SSH_AUTH_SOCK
# A session relay owns only its SSH connection. Its detached worker owns TMPDIR.
if [ "${1:-}" = session ]; then
  exec /usr/bin/nice -n 10 "$PWD/runner" --factory-relay
fi
tmp=$(mktemp -d "$PWD/job.XXXXXXXX")
trap 'rm -rf -- "$tmp"' EXIT
export TMPDIR="$tmp/"
# Setup checks, short discussions and probes are scoped to their SSH request.
/usr/bin/nice -n 10 "$PWD/runner" --factory-worker
