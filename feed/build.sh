#!/usr/bin/env bash
# Build FlintStone's package feed in the official OpenWrt SDK container and
# sign its index with the feed key: FlintStone's own packages
# (feed/packages/*) and the OpenWrt packages in feed/openwrt-packages.txt,
# rebuilt from the release's package sources. Same steps locally and
# in CI (.github/workflows/feed.yml).
#
#   FEED_KEY="$(cat feed-private-key.pem)" feed/build.sh mediatek-filogic-openwrt-25.12
#   # -> feed/out/25.12/aarch64_cortex-a53/{*.apk,packages.adb}
#
# Routers trust the index through build/files/etc/apk/keys/flintstone-feed.pem;
# the build stops if FEED_KEY is not that key's private half.
set -euo pipefail
sdk="${1:?usage: build.sh <sdk-image-tag>}"
: "${FEED_KEY:?FEED_KEY must hold the private feed signing key (PEM)}"
series="${sdk##*-openwrt-}"
root="$(cd "$(dirname "$0")/.." && pwd)"
repo="${FEED_REPO:-MowMdown/FlintStone}"
owner="${repo%%/*}"
export FEED_URL="${FEED_URL:-https://${owner,,}.github.io/${repo#*/}/$series}"
out="$root/feed/out/$series"
# Downloaded sources, kept between runs (CI caches it).
dl="${FEED_DL:-$root/feed/.dl}"
mkdir -p "$out" "$dl"
# The SDK runs as its own user (uid 1000); let it write here whatever our uid is.
chmod a+rwx "$out" "$dl"
docker run --rm \
  -v "$root:/src:ro" \
  -v "$out:/out" \
  -v "$dl:/builder/dl" \
  -e FEED_KEY -e FEED_URL \
  -e UPSTREAM_URL="${UPSTREAM_URL:-https://downloads.openwrt.org}" \
  "ghcr.io/openwrt/sdk:$sdk" \
  bash -euo pipefail -c '
    ./setup.sh 2>&1 | grep -E "^(https?:|sdk-|gpg: (Good|BAD))|OK$|FAILED" || true
    [ -f rules.mk ] || { echo "SDK setup failed" >&2; exit 1; }
    # The SDK signs package indexes with private-key.pem in its top directory.
    (umask 077; printf "%s\n" "$FEED_KEY" >private-key.pem)
    openssl ec -in private-key.pem -pubout -out public-key.pem 2>/dev/null
    cmp -s public-key.pem /src/build/files/etc/apk/keys/flintstone-feed.pem \
      || { echo "FEED_KEY does not match build/files/etc/apk/keys/flintstone-feed.pem" >&2; exit 1; }
    own=$(for p in /src/feed/packages/*/; do basename "$p"; done)
    upstream=$(sed -e "s/#.*//" /src/feed/openwrt-packages.txt | xargs)
    mkdir -p package/flintstone
    for p in $own; do ln -s "/src/feed/packages/$p" "package/flintstone/$p"; done
    ./scripts/feeds update -a >/dev/null
    ./scripts/feeds install $upstream >/dev/null
    make defconfig >/dev/null
    grep -q "^CONFIG_SIGNED_PACKAGES=y" .config || { echo "SDK does not sign packages" >&2; exit 1; }
    for p in $own $upstream; do
      echo "Building $p"
      make "package/$p/compile" FEED_URL="$FEED_URL" FLINTSTONE_SRC=/src V=s >/tmp/build.log 2>&1 \
        || { echo "$p failed:" >&2; grep -iE "error|No such|missing|cannot" /tmp/build.log | tail -n 25; exit 1; }
    done
    # Only the listed packages go in the feed, not the libraries built on the
    # way (routers take those from OpenWrt): keep them in one directory, which
    # make package/index then signs.
    arch=$(ls bin/packages)
    mkdir -p /tmp/feed
    for p in $own $upstream; do
      f=$(find bin/packages -name "$p-[0-9]*.apk" | head -n 1)
      [ -n "$f" ] || { echo "no package was built for $p" >&2; exit 1; }
      cp "$f" /tmp/feed/
    done
    rm -rf "bin/packages/$arch" && mkdir -p "bin/packages/$arch/base"
    cp /tmp/feed/*.apk "bin/packages/$arch/base/"
    make package/index V=s >/tmp/index.log 2>&1 || { tail -n 25 /tmp/index.log; exit 1; }
    idx=$(find bin/packages -name packages.adb | head -n 1)
    [ -n "$idx" ] || { echo "no package index was made" >&2; exit 1; }
    # Check the signature as a router would: only the feed key trusted.
    mkdir -p /tmp/keys && cp public-key.pem /tmp/keys/flintstone-feed.pem
    staging_dir/host/bin/apk --keys-dir /tmp/keys verify "$idx"
    mkdir -p "/out/$arch"
    cp "$(dirname "$idx")"/*.apk "$idx" "/out/$arch/"
  '
ls -lR "$out"
