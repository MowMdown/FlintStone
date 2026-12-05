#!/usr/bin/env bash
# The CI steps (.github/workflows/builder.yml) on any machine with Docker and
# Node: builds the flintstone-builder image locally.
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root/netui"
npm ci --no-audit --no-fund && npm run build
version="$(node -p 'require("./package.json").version')"
scripts/build-package.sh x86-64-openwrt-25.12 "$version"
rm -rf "$root/docker/pkgs" && mkdir -p "$root/docker/pkgs"
cp out/x86-64-openwrt-25.12/*.apk "$root/docker/pkgs/"
cd "$root"
docker build -f docker/Dockerfile -t flintstone-builder --build-arg FLINTSTONE_VERSION="local-$(date +%Y%m%d)" .
echo "Built flintstone-builder. Run it as in docker/README.md (image name: flintstone-builder)."
