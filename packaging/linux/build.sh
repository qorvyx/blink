#!/bin/bash
# Builds the .deb, .rpm and AppImage in a container (needs podman or docker).
#   packaging/linux/build.sh            all three → packaging/linux/out/
#   packaging/linux/build.sh deb,rpm    only these
# Works on a copy of the files Git knows, so nothing private or local gets in.
set -euo pipefail
cd "$(dirname "$0")/../.."
bundles=${1:-deb,rpm,appimage}
engine=$(command -v podman || command -v docker) || { echo "podman or docker is needed" >&2; exit 1; }
out=packaging/linux/out
mkdir -p "$out"

"$engine" build -t blink-build -f packaging/linux/Containerfile packaging/linux
# The compiled dependencies stay in a volume, so the next build is quick.
git ls-files -z --cached --others --exclude-standard | tar --null --ignore-failed-read -cf - -T - |
  "$engine" run --rm -i -v blink-build-cache:/cache -e CARGO_BUILD_JOBS -e BUNDLES="$bundles" blink-build bash -euc '
    tar -xf - -C /src
    export CARGO_TARGET_DIR=/cache/target CARGO_HOME=/cache/cargo
    { pnpm install --frozen-lockfile --store-dir /cache/pnpm && pnpm tauri build --bundles "$BUNDLES"; } >&2
    cd /cache/target/release/bundle
    find . -maxdepth 2 -type f \( -name "*.deb" -o -name "*.rpm" -o -name "*.AppImage" \) -printf "%P\0" |
      tar --null --transform "s,.*/,," -cf - -T -
    # Now, not at the next build: with SELinux, another container may not delete these.
    chmod -R u+rwX . && rm -rf /cache/target/release/bundle
  ' | tar -xf - -C "$out"
ls -lh "$out"
