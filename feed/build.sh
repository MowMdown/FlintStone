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
  -v "$dl:/dl" \
  -e FEED_KEY -e FEED_URL -e SRC=/src -e OUT=/out -e DL=/dl \
  -e UPSTREAM_URL="${UPSTREAM_URL:-https://downloads.openwrt.org}" \
  "ghcr.io/openwrt/sdk:$sdk" \
  bash /src/feed/sdk-build.sh
ls -lR "$out"
