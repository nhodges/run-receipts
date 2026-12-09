#!/usr/bin/env bash
# Pack packages/run-receipts (pack only; this project is not published to npm) and check that the
# tarball installs and runs in a clean project outside the workspace.
# Usage: verify-tarball.sh [output directory]   (run after `pnpm --filter run-receipts build`)
set -euo pipefail

root="$(cd "$(dirname "$0")/../.." && pwd)"
out="$(mkdir -p "${1:-$root/dist}" && cd "${1:-$root/dist}" && pwd)"
cd "$root/packages/run-receipts"
version="$(node -p 'require("./package.json").version')"
tarball="$out/run-receipts-$version.tgz"
npm pack --pack-destination "$out" >/dev/null
[ -f "$tarball" ] || { echo "expected $tarball" >&2; exit 1; }

files="$(tar tzf "$tarball")"
for want in package.json README.md LICENSE dist/index.mjs dist/index.d.ts dist/tools/index.mjs dist/core.mjs dist/cli.mjs \
  dist/extension/_manifest.json dist/extension/extension.mjs dist/extension/lib/index.d.ts; do
  grep -qx "package/$want" <<<"$files" || { echo "missing $want from the tarball" >&2; exit 1; }
done
if grep -Ev '^package/(package\.json|README\.md|LICENSE|dist/.*)$' <<<"$files"; then
  echo "unexpected files in the tarball (listed above)" >&2; exit 1
fi
tar tzvf "$tarball" package/dist/cli.mjs | grep -q '^-rwx' || { echo "dist/cli.mjs is not executable in the tarball" >&2; exit 1; }

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
cd "$tmp"
npm init -y >/dev/null
pnpm add "$tarball" eve@1.10.0 >/dev/null
node -e "import('run-receipts').then((m) => { if (typeof m.default !== 'function') throw new Error('run-receipts has no mount factory'); })"
node -e "import('run-receipts/core').then((m) => { if (typeof m.foldReceipt !== 'function') throw new Error('run-receipts/core has no foldReceipt'); })"
node node_modules/run-receipts/dist/cli.mjs --help >help.txt
grep -q "Usage:" help.txt
pnpm exec run-receipts --help >/dev/null
echo "ok: $tarball ($(wc -l <<<"$files") files) installs and runs in a clean project"
