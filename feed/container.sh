#!/usr/bin/env bash
# The feed build as one container run (feed/compose.yaml on Unraid): started
# as root in the OpenWrt SDK image, after the compose entrypoint fetched this
# repository to /work/src. Builds as the SDK's own user (OpenWrt will not
# build as root), then publishes to gh-pages.
#
#   /run/secrets/feed_key   the private signing key (PEM)
#   /run/secrets/gh_token   a token that can push to the repository (optional:
#                           without it the feed is built but not published)
#   /work                   src (the checkout), dl (downloads), out (the feed)
set -euo pipefail
repo="${REPO:-MowMdown/FlintStone}"
series="${SERIES:-25.12}"
owner="${repo%%/*}"
FEED_KEY="$(cat /run/secrets/feed_key)" || { echo "No signing key at /run/secrets/feed_key" >&2; exit 1; }
GITHUB_TOKEN="$(cat /run/secrets/gh_token 2>/dev/null || true)"
builder="$(stat -c %U .)"
rm -rf /work/out
mkdir -p /work/dl "/work/out/$series"
chown -R "$builder" /work
echo "== Building the feed ($series) from $(git -C /work/src log -1 --format='%h %s')"
runuser -u "$builder" -- env FEED_KEY="$FEED_KEY" SRC=/work/src OUT="/work/out/$series" DL=/work/dl \
  FEED_URL="https://${owner,,}.github.io/${repo#*/}/$series" \
  UPSTREAM_URL="${UPSTREAM_URL:-https://downloads.openwrt.org}" \
  bash /work/src/feed/sdk-build.sh
if [ -n "$GITHUB_TOKEN" ]; then
  echo "== Publishing"
  runuser -u "$builder" -- env GITHUB_TOKEN="$GITHUB_TOKEN" FEED_REPO="$repo" FEED_OUT=/work/out \
    bash /work/src/feed/publish.sh
else
  echo "== Built in /work/out; not published (no /run/secrets/gh_token)"
fi
