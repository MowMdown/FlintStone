# FlintStone firmware builder: OpenWrt Image Builder + netui + FlintStone files.
# Built by .github/workflows/builder.yml (docker/pkgs/ holds the netui .apk
# packages that workflow builds first). See docker/README.md to run it.
FROM debian:bookworm-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
      apache2-utils build-essential ca-certificates curl file gawk gettext git jq libncurses-dev \
      libssl-dev openssl python3 python3-setuptools rsync unzip wget xsltproc zlib1g-dev zstd \
    && rm -rf /var/lib/apt/lists/* \
    && useradd -m -u 1000 builder

COPY docker/pkgs/ /flintstone/packages/
COPY build/files/ /flintstone/files/
COPY build/packages.txt /flintstone/packages.txt
COPY docker/entrypoint.sh /usr/local/bin/flintstone-build

ARG FLINTSTONE_VERSION=dev
ENV FLINTSTONE_VERSION=$FLINTSTONE_VERSION

VOLUME ["/out", "/cache"]
ENTRYPOINT ["/usr/local/bin/flintstone-build"]
