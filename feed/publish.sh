#!/usr/bin/env bash
# Publish the feed built by feed/build.sh (feed/out) on GitHub Pages: it
# replaces the gh-pages branch, which Pages serves (Settings › Pages › Deploy
# from a branch: gh-pages). Same step locally (Unraid) and in CI.
#
#   GITHUB_TOKEN=$(gh auth token) feed/publish.sh
#
# Without GITHUB_TOKEN, git pushes with whatever credentials it already has.
# The branch holds one commit, the current feed: no history to keep.
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
out="${FEED_OUT:-$root/feed/out}"
[ -n "$(find "$out" -name packages.adb 2>/dev/null)" ] || { echo "No feed in $out: run feed/build.sh first." >&2; exit 1; }
repo="${FEED_REPO:-MowMdown/FlintStone}"
url="https://github.com/$repo.git"
[ -z "${GITHUB_TOKEN:-}" ] || url="https://x-access-token:$GITHUB_TOKEN@github.com/$repo.git"
site="$(mktemp -d)"
trap 'rm -rf "$site"' EXIT
cp -a "$out/." "$site/"
# Serve files as they are (no Jekyll).
touch "$site/.nojekyll"
git -C "$site" init -q -b gh-pages
git -C "$site" add -A
git -C "$site" -c user.name="FlintStone feed" -c user.email="feed@users.noreply.github.com" \
  commit -q -m "Feed $(date -u '+%F %H:%M') UTC"
git -C "$site" push -q -f "$url" gh-pages
echo "Published to gh-pages: https://${repo%%/*}.github.io/${repo#*/}/" | tr '[:upper:]' '[:lower:]'
