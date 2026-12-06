#!/usr/bin/env bash
# The feed build inside the OpenWrt SDK container (its top directory is the
# working directory): set up the SDK, build FlintStone's packages and the
# ones in feed/openwrt-packages.txt, sign the index and copy the feed out.
# Run by feed/build.sh (docker run) and feed/container.sh (Unraid).
#
#   SRC       this repository           OUT  where the feed goes
#   FEED_KEY  private signing key (PEM) FEED_URL  the feed's address
#   DL        optional: a download cache directory
set -euo pipefail
: "${SRC:?}" "${OUT:?}" "${FEED_KEY:?}" "${FEED_URL:?}"
./setup.sh 2>&1 | grep -E "^(https?:|sdk-|gpg: (Good|BAD))|OK$|FAILED" || true
[ -f rules.mk ] || { echo "SDK setup failed" >&2; exit 1; }
# Downloaded sources, kept between runs.
if [ -n "${DL:-}" ]; then rm -rf dl && ln -s "$DL" dl; fi
# The SDK signs package indexes with private-key.pem in its top directory.
(umask 077; printf "%s\n" "$FEED_KEY" >private-key.pem)
openssl ec -in private-key.pem -pubout -out public-key.pem 2>/dev/null
cmp -s public-key.pem $SRC/build/files/etc/apk/keys/flintstone-feed.pem \
  || { echo "FEED_KEY does not match build/files/etc/apk/keys/flintstone-feed.pem" >&2; exit 1; }
own=$(for p in $SRC/feed/packages/*/; do basename "$p"; done)
upstream=$(sed -e "s/#.*//" $SRC/feed/openwrt-packages.txt | xargs)
mkdir -p package/flintstone
for p in $own; do ln -s "$SRC/feed/packages/$p" "package/flintstone/$p"; done
./scripts/feeds update -a >/dev/null
./scripts/feeds install $upstream >/dev/null
make defconfig >/dev/null
grep -q "^CONFIG_SIGNED_PACKAGES=y" .config || { echo "SDK does not sign packages" >&2; exit 1; }
for p in $own $upstream; do
  echo "Building $p"
  make "package/$p/compile" FEED_URL="$FEED_URL" FLINTSTONE_SRC="$SRC" V=s >/tmp/build.log 2>&1 \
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
mkdir -p "$OUT/$arch"
cp "$(dirname "$idx")"/*.apk "$idx" "$OUT/$arch/"
