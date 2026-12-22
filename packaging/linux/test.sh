#!/bin/bash
# Installs the packages from out/ on clean systems and checks that reminders
# really play there, on an invisible screen (needs podman or docker).
#   packaging/linux/test.sh              every system below, two at a time
#   packaging/linux/test.sh debian:12    only the ones named
set -uo pipefail
cd "$(dirname "$0")"
engine=$(command -v podman || command -v docker) || { echo "podman or docker is needed" >&2; exit 1; }
logs=$(mktemp -d)

check() {
  local system=$1 image setup
  case $system in
    debian:* | ubuntu:*)
      image=docker.io/library/$system
      setup='export DEBIAN_FRONTEND=noninteractive && apt-get update && apt-get install -y /out/*.deb xvfb xauth dbus && run=blink' ;;
    fedora:*)
      image=registry.fedoraproject.org/$system
      setup='dnf install -y /out/*.rpm xorg-x11-server-Xvfb xauth dbus-daemon && run=blink' ;;
    opensuse)
      image=registry.opensuse.org/opensuse/tumbleweed
      setup='zypper -n --no-gpg-checks install --allow-unsigned-rpm /out/*.rpm xorg-x11-server-Xvfb xvfb-run xauth dbus-1-daemon && run=blink' ;;
    arch)
      image=docker.io/library/archlinux
      setup='pacman -Syu --noconfirm xorg-server-xvfb xorg-xauth dbus gtk3 fuse2 && install -m 755 /out/*.AppImage /tmp/blink && run=/tmp/blink && export APPIMAGE_EXTRACT_AND_RUN=1' ;;
    *) echo "unknown system $system"; return 1 ;;
  esac
  # Generous: some mirrors are slow, and only the download takes long.
  timeout 900 "$engine" run --rm -v "$PWD/out:/out:ro,z" "$image" bash -c "{ $setup; } >/tmp/setup.log 2>&1 || { tail -15 /tmp/setup.log; echo 'install failed'; exit 1; }"'
    mkdir -p ~/.config/app.blinkreminder.desktop
    echo "{\"version\":3,\"interval_secs\":5,\"pause_when_idle\":false,\"animation\":\"owl\"}" > ~/.config/app.blinkreminder.desktop/settings.json
    # WebKit has its own sandbox, which a container does not allow.
    export RUST_LOG=warn,blink_lib=debug WEBKIT_DISABLE_SANDBOX_THIS_IS_DANGEROUS=1
    timeout 40 dbus-run-session xvfb-run -a -s "-screen 0 1280x720x24" $run >/tmp/log 2>&1 || true
    grep -c "animation finished" /tmp/log | sed "s/^/reminders played: /"
    grep -q "animation finished" /tmp/log || { tail -25 /tmp/log; exit 1; }' > "$logs/$system" 2>&1 \
    && echo "ok      $system  $(tail -1 "$logs/$system")" || { echo "FAILED  $system"; tail -25 "$logs/$system" | sed 's/^/        /'; return 1; }
}

systems=("$@")
[ $# -gt 0 ] || systems=(debian:12 debian:13 ubuntu:22.04 ubuntu:24.04 fedora:43 opensuse arch)
failed=0
for ((i = 0; i < ${#systems[@]}; i += 2)); do
  pids=()
  for system in "${systems[@]:i:2}"; do check "$system" & pids+=($!); done
  for pid in "${pids[@]}"; do wait "$pid" || failed=1; done
done
exit $failed
