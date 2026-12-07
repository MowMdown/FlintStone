#!/usr/bin/env bash
# Build the netui OpenWrt package in the official SDK container. Same steps
# locally and in CI (.github/workflows/release.yml).
#
#   npm run build
#   scripts/build-package.sh x86-64-openwrt-25.12 0.4.10  # -> out/…/netui-0.4.10-r1.apk
#   scripts/build-package.sh x86-64-openwrt-24.10 0.4.10  # -> out/…/netui_0.4.10-r1_all.ipk
#
# netui is PKGARCH:=all, so one SDK per package format covers every target.
# The SDK release only decides the format: 25.x builds .apk, 24.10 builds .ipk.
set -euo pipefail

sdk="${1:?usage: build-package.sh <sdk-image-tag> [version]}"
version="${2:-0.4.10}"
root="$(cd "$(dirname "$0")/.." && pwd)"

if [[ ! -f "$root/dist/index.html" ]]; then
  echo "build-package.sh: dist/ is missing. Run 'npm run build' first." >&2
  exit 1
fi

out="$root/out/$sdk"
rm -rf "$out"
mkdir -p "$out"
# The SDK runs as its own user (uid 1000); let it write here whatever our uid is.
chmod a+rwx "$out"

# SDK_RELEASE: an OpenWrt release (25.12.6) to take the SDK from, instead of
# the image's own (a 25.12 snapshot, rebuilt often).
# SDK_CACHE: a folder that keeps the SDK archive between runs (CI caches it),
# instead of setup.sh downloading it every time. Still checked against the
# GPG-signed sha256sums; downloaded again when the SDK changes.
cache=()
if [ -n "${SDK_CACHE:-}" ]; then
  mkdir -p "$SDK_CACHE"
  chmod a+rwx "$SDK_CACHE"
  cache=(-v "$SDK_CACHE:/cache")
fi

# The images default to mirror-03, which is slow from GitHub's runners (~10 min
# vs seconds). setup.sh still checks the GPG-signed sha256sums whatever the host.
docker run --rm \
  -v "$root:/src:ro" \
  -v "$out:/out" \
  -e NETUI_VERSION="$version" \
  -e UPSTREAM_URL="${UPSTREAM_URL:-https://downloads.openwrt.org}" \
  ${SDK_RELEASE:+-e VERSION_PATH="releases/$SDK_RELEASE"} \
  "${cache[@]}" \
  "ghcr.io/openwrt/sdk:$sdk" \
  bash -euo pipefail -c '
    if [ -d /cache ]; then
      # setup.sh, with the archive kept in /cache.
      base="$UPSTREAM_URL/${VERSION_PATH:-snapshots}/targets/$TARGET"
      wget -q "$base/sha256sums" -O sha256sums
      wget -q "$base/sha256sums.asc" -O sha256sums.asc
      gpg -q --import /builder/keys/*.asc 2>/dev/null
      gpg -q --verify sha256sums.asc sha256sums
      f="$(grep "$DOWNLOAD_FILE" sha256sums | cut -d "*" -f 2)"
      [ -n "$f" ] || { echo "no SDK in $base" >&2; exit 1; }
      want="$(grep -F "*$f" sha256sums | cut -d " " -f 1)"
      if [ "$(sha256sum "/cache/$f" 2>/dev/null | cut -d " " -f 1)" != "$want" ]; then
        echo "Downloading $f"
        rm -f /cache/*
        wget -q "$base/$f" -O "/cache/$f.part"
        [ "$(sha256sum "/cache/$f.part" | cut -d " " -f 1)" = "$want" ] || { echo "checksum mismatch for $f" >&2; exit 1; }
        mv "/cache/$f.part" "/cache/$f"
      else
        echo "Using the cached $f"
      fi
      tar xf "/cache/$f" --strip=1 --no-same-owner -C .
      rm -f sha256sums sha256sums.asc
    else
      ./setup.sh 2>&1 | grep -E "^(https?:|sdk-|gpg: (Good|BAD))|OK$|FAILED" || true
    fi
    [ -f rules.mk ] || { echo "SDK setup failed" >&2; exit 1; }
    ln -s /src/openwrt package/netui
    make defconfig >/dev/null
    make package/netui/compile NETUI_DIST=/src/dist NETUI_VERSION="$NETUI_VERSION" V=s >/tmp/build.log 2>&1 \
      || { grep -iE "error|No such|missing|cannot" /tmp/build.log | tail -n 25; exit 1; }
    find bin -name "netui*.apk" -o -name "netui*.ipk" | xargs -r cp -t /out
  '

ls -l "$out"
