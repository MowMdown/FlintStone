#!/usr/bin/env bash
# The CI steps (.github/workflows/builder.yml) on any machine with Docker
# (Node optional): builds the flintstone-builder image locally.
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root/netui"
# Without Node on the host (Unraid), netui builds in a Node container.
if command -v npm >/dev/null; then
  npm ci --no-audit --no-fund && npm run build
else
  docker run --rm -v "$root/netui:/netui" -w /netui node:22 \
    sh -c 'npm ci --no-audit --no-fund && npm run build && chown -R '"$(id -u):$(id -g)"' node_modules dist'
fi
version="$(sed -n 's/^  "version": "\([^"]*\)".*/\1/p' package.json)"
scripts/build-package.sh x86-64-openwrt-25.12 "$version"
rm -rf "$root/docker/pkgs" && mkdir -p "$root/docker/pkgs"
cp out/x86-64-openwrt-25.12/*.apk "$root/docker/pkgs/"
cd "$root"
docker build -f docker/Dockerfile -t flintstone-builder --build-arg FLINTSTONE_VERSION="local-$(date +%Y%m%d)" .
echo "Built flintstone-builder. Run it as in docker/README.md (image name: flintstone-builder)."
