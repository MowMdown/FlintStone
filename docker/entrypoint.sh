#!/usr/bin/env bash
# Build FlintStone firmware. All settings are environment variables (docker run -e):
#
#   OPENWRT          OpenWrt release, e.g. 25.12.5, or "latest" (default)
#   TARGET           flint2 (default) or vm: an x86-64 virtual machine image
#                    for testing (Unraid/QEMU/Proxmox): no WiFi, and netui is
#                    also reachable from the WAN side (ssh, http, https)
#   PROFILE          device profile (default: glinet_gl-mt6000 for flint2,
#                    generic for vm)
#   ROUTER_PASSWORD  root and netui password (optional; else netui signs in as netui/netui until setup)
#   NETUI_USER       netui login name (default netui)
#   HOSTNAME_SET     router name (default FlintStone)
#   LAN_IP           router address and network size, e.g. 10.42.0.1/16
#                    (default 192.168.1.1/24; without /n the size is /24)
#   DHCP_START       first address handed out, counted from the network's
#                    start (OpenWrt's dhcp.lan.start; default 100)
#   DHCP_LIMIT       how many addresses are handed out (dhcp.lan.limit; default 150)
#   TIMEZONE         e.g. "EST5EDT,M3.2.0,M11.1.0" (POSIX TZ) (default UTC)
#   ZONENAME         e.g. America/New_York, shown in netui (optional)
#   WIFI_SSID        WiFi name on both bands; turns WiFi on (default: off, stock)
#   WIFI_KEY         WiFi password, 8-63 characters (WPA2/WPA3)
#   COUNTRY          WiFi country code, e.g. US (default US when WIFI_SSID is set)
#   EXTRA_PACKAGES   more packages, space separated; "-name" removes one
#   AGH_VERSION      AdGuard Home release, e.g. v1.0.1 (default: latest)
#   TAILSCALE_TRACK  stable (default) or unstable
#   PUBLISH_REPO     owner/repo: publish the build as a GitHub release there, for
#                    routers to update from (netui › System › Firmware).
#                    Releases are public in a public repo, so a published
#                    build may not contain ROUTER_PASSWORD or WIFI_KEY.
#   GITHUB_TOKEN     token that can create releases in PUBLISH_REPO (not baked
#                    into the image)
#   UPDATE_REPO      owner/repo the router checks for updates (default:
#                    PUBLISH_REPO)
#   NETBOOTXYZ_VERSION  netboot.xyz release for network boot, e.g. 2.0.88 (default: latest)
#
# AdGuard Home and Tailscale come from their own releases into /opt (the app
# layer): they update themselves and survive firmware upgrades. With
# ROUTER_PASSWORD set, AdGuard Home is set up as the network's DNS (user
# admin); without it, netui's AdGuard card runs AdGuard's own setup wizard.
#
# Output: /out/<release>/ (mount a folder there). /cache keeps downloads.
set -euo pipefail

say() { printf '\n== %s\n' "$*"; }
die() { printf 'flintstone-build: %s\n' "$*" >&2; exit 1; }
# Every download: give up on a stalled connection instead of hanging, and try
# again a few times (GitHub's downloads sometimes stall).
curl() { command curl --connect-timeout 20 --speed-limit 1024 --speed-time 60 --max-time 1200 --retry 4 --retry-delay 5 --retry-all-errors "$@"; }

case "${1:-}" in -h|--help|help) sed -n '2,/^set -euo/{/^set -euo/d;p;}' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;; esac

OPENWRT="${OPENWRT:-latest}"
TARGET_NAME="${TARGET:-flint2}"
case "$TARGET_NAME" in
flint2) TARGET=mediatek/filogic; PROFILE="${PROFILE:-glinet_gl-mt6000}"; ARCH=arm64; VM= ;;
vm) TARGET=x86/64; PROFILE="${PROFILE:-generic}"; ARCH=amd64; VM=1 ;;
*) die "TARGET=$TARGET: use flint2 or vm" ;;
esac
DL=https://downloads.openwrt.org

if [ -n "${PUBLISH_REPO:-}" ]; then
	[[ "$PUBLISH_REPO" =~ ^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$ ]] || die "PUBLISH_REPO=$PUBLISH_REPO: write it as owner/repo"
	[ -n "${GITHUB_TOKEN:-}" ] || die "PUBLISH_REPO needs GITHUB_TOKEN (a token that can create releases)"
	[ -z "${ROUTER_PASSWORD:-}" ] && [ -z "${WIFI_KEY:-}" ] ||
		die "published builds are public: leave ROUTER_PASSWORD and WIFI_KEY out (updates keep the router's settings)"
fi
# LAN_IP: a private address for the router, with an optional size (/8-/30),
# that is not the network's first or last address. Sets lan_addr, lan_mask.
check_lan() {
	local v="$1" ip prefix a b c d n host
	[[ "$v" =~ ^(([0-9]{1,3})\.([0-9]{1,3})\.([0-9]{1,3})\.([0-9]{1,3}))(/([0-9]{1,2}))?$ ]] ||
		die "LAN_IP=$v: write it like 192.168.8.1 or 10.42.0.1/16"
	ip="${BASH_REMATCH[1]}"; a="${BASH_REMATCH[2]}"; b="${BASH_REMATCH[3]}"; c="${BASH_REMATCH[4]}"; d="${BASH_REMATCH[5]}"
	prefix="${BASH_REMATCH[7]:-24}"
	for n in $a $b $c $d; do [ "$n" -le 255 ] || die "LAN_IP=$v: $n is more than 255"; done
	[ "$prefix" -ge 8 ] && [ "$prefix" -le 30 ] || die "LAN_IP=$v: the size must be /8 to /30"
	if ! { [ "$a" = 10 ] || { [ "$a" = 172 ] && [ "$b" -ge 16 ] && [ "$b" -le 31 ]; } || { [ "$a" = 192 ] && [ "$b" = 168 ]; }; }; then
		die "LAN_IP=$v: use a private address (10.x.x.x, 172.16-31.x.x or 192.168.x.x)"
	fi
	n=$(( (a << 24) | (b << 16) | (c << 8) | d ))
	host=$(( n & ((1 << (32 - prefix)) - 1) ))
	[ "$host" -ne 0 ] || die "LAN_IP=$v is the network's own address; the router needs one inside it, e.g. ${a}.${b}.${c}.$((d + 1))/$prefix"
	[ "$host" -ne $(( (1 << (32 - prefix)) - 1 )) ] || die "LAN_IP=$v is the network's broadcast address"
	local m=$(( (0xffffffff << (32 - prefix)) & 0xffffffff ))
	lan_addr="$ip"
	lan_mask="$(( m >> 24 & 255 )).$(( m >> 16 & 255 )).$(( m >> 8 & 255 )).$(( m & 255 ))"
}

# Settings are checked before anything is downloaded.
[ -z "${LAN_IP:-}" ] || check_lan "$LAN_IP"
if [ -n "${WIFI_SSID:-}" ]; then
	key="${WIFI_KEY:-}"
	[ "${#key}" -ge 8 ] && [ "${#key}" -le 63 ] ||
		die "WIFI_SSID is set, so WIFI_KEY must be 8-63 characters (or leave WIFI_SSID empty and set WiFi up in netui)"
fi
for v in DHCP_START DHCP_LIMIT; do
	[ -z "${!v:-}" ] || [[ "${!v}" =~ ^[1-9][0-9]{0,7}$ ]] || die "$v=${!v} must be a whole number"
done
UPDATE_REPO="${UPDATE_REPO:-${PUBLISH_REPO:-}}"
[ -z "$UPDATE_REPO" ] || [[ "$UPDATE_REPO" =~ ^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$ ]] || die "UPDATE_REPO=$UPDATE_REPO: write it as owner/repo"

[ -d /out ] || die "mount an output folder at /out (-v /path/on/host:/out)"
mkdir -p /cache

if [ "$OPENWRT" = latest ]; then
	OPENWRT="$(curl -fsSL "$DL/.versions.json" | jq -r .stable_version)" || die "cannot read the latest release from $DL"
fi
case "$OPENWRT" in 2[5-9].*) ;; *) die "OPENWRT=$OPENWRT: netui's packages are .apk, which needs OpenWrt 25.12 or later" ;; esac
# "FlintStone 2026.12.05 (OpenWrt 25.12.6, acae469)": a release tag if the
# builder image has one, else the build date; the builder's commit, short.
commit="${FLINTSTONE_COMMIT:-dev}"
commit="${commit:0:7}"
fs_version="${FLINTSTONE_VERSION:-$(date -u +%Y.%m.%d)}"
say "FlintStone $fs_version · builder $commit · OpenWrt $OPENWRT · $PROFILE"

# --- Image Builder (cached per release, checked against the release's sha256sums)
base="$DL/releases/$OPENWRT/targets/$TARGET"
sums="$(curl -fsSL "$base/sha256sums")" || die "no OpenWrt release $OPENWRT at $base"
file="$(printf '%s\n' "$sums" | grep -oE 'openwrt-imagebuilder-[^ ]*\.Linux-x86_64\.tar\.(zst|xz)$' | head -n1)"
[ -n "$file" ] || die "no Image Builder in $base"
tarball="/cache/$file"
want="$(printf '%s\n' "$sums" | grep " \*\{0,1\}$file\$" | cut -d' ' -f1)"
if [ ! -f "$tarball" ] || [ "$(sha256sum "$tarball" | cut -d' ' -f1)" != "$want" ]; then
	say "Downloading $file"
	curl -fL --progress-bar -o "$tarball.part" "$base/$file"
	[ "$(sha256sum "$tarball.part" | cut -d' ' -f1)" = "$want" ] || { rm -f "$tarball.part"; die "checksum mismatch for $file"; }
	mv "$tarball.part" "$tarball"
fi

work=/home/builder/work
rm -rf "$work" && mkdir -p "$work"
say "Unpacking"
tar -xf "$tarball" -C "$work" --strip-components=1
mkdir -p "/cache/dl-$OPENWRT" && chown builder: "/cache/dl-$OPENWRT"
rm -rf "$work/dl" && ln -s "/cache/dl-$OPENWRT" "$work/dl"
cp /flintstone/packages/*.apk "$work/packages/"

# --- Files added to the image, plus first-boot settings from the environment
files="$work/files"
cp -a /flintstone/files "$files"
# --- App layer: AdGuard Home and Tailscale from their own releases ($ARCH)
# Download $1 to $2 with a progress line every 5 seconds (docker logs have no
# terminal, so no curl progress bar): "AdGuardHome….tar.gz  4.2 of 11.7 MB  38%  2.1 MB/s".
download() {
	local name="${1##*/}" total last=0 now pct
	total="$(command curl -fsSLI --connect-timeout 20 --max-time 30 "$1" 2>/dev/null |
		awk 'tolower($1) == "content-length:" {n = $2} END {print n + 0}' | tr -d '\r')"
	rm -f "$2"
	curl -fsSL -o "$2" "$1" &
	local pid=$!
	printf 'downloading %s%s\n' "$name" "$([ "${total:-0}" -gt 0 ] && awk -v t="$total" 'BEGIN {printf " (%.1f MB)", t / 1e6}')"
	while kill -0 "$pid" 2>/dev/null; do
		sleep 5
		kill -0 "$pid" 2>/dev/null || break
		now="$(stat -c %s "$2" 2>/dev/null || echo 0)"
		awk -v n="$now" -v l="$last" -v t="${total:-0}" -v f="$name" 'BEGIN {
			line = sprintf("  %s  %.1f", f, n / 1e6)
			if (t > 0) line = line sprintf(" of %.1f MB  %d%%", t / 1e6, 100 * n / t); else line = line " MB"
			printf "%s  %.1f MB/s\n", line, (n - l) / 5e6 }'
		last="$now"
	done
	wait "$pid"
}

# Files are kept in /cache/files by checksum: a build that needs the same
# file again (same AdGuard Home, Tailscale or netboot.xyz release) reuses it.
fetch_verified() { # url sha256 dest
	[ -n "$2" ] || die "no checksum for $1"
	local keep="/cache/files/$2-${1##*/}"
	if [ -f "$keep" ] && [ "$(sha256sum "$keep" | cut -d' ' -f1)" = "$2" ]; then
		printf 'cached %s\n' "${1##*/}"
	else
		mkdir -p /cache/files
		download "$1" "$keep.part" || { rm -f "$keep.part"; die "download failed (after retries): $1"; }
		[ "$(sha256sum "$keep.part" | cut -d' ' -f1)" = "$2" ] || { rm -f "$keep.part"; die "checksum mismatch: $1"; }
		mv "$keep.part" "$keep"
		# Older releases of the same file are not needed again.
		find /cache/files -name "*-${1##*/}" ! -name "$2-*" -delete 2>/dev/null
	fi
	cp "$keep" "$3"
}
AGH_VERSION="${AGH_VERSION:-latest}"
if [ "$AGH_VERSION" = latest ]; then
	AGH_VERSION="$(curl -fsSL https://api.github.com/repos/AdguardTeam/AdGuardHome/releases/latest | jq -r .tag_name)" || die "cannot find the latest AdGuard Home"
fi
say "AdGuard Home $AGH_VERSION"
agh_base="https://github.com/AdguardTeam/AdGuardHome/releases/download/$AGH_VERSION"
agh_sum="$(curl -fsSL "$agh_base/checksums.txt" | awk -v f="AdGuardHome_linux_$ARCH.tar.gz" '$2 ~ ("(^|/|\\*)" f "$") {print $1}')"
[ -n "$agh_sum" ] || die "no AdGuard Home checksum for linux_$ARCH in $AGH_VERSION"
fetch_verified "$agh_base/AdGuardHome_linux_$ARCH.tar.gz" "$agh_sum" /tmp/agh.tgz
mkdir -p "$files/opt/adguardhome"
tar -xzf /tmp/agh.tgz -C "$files/opt/adguardhome" --strip-components=2 ./AdGuardHome/AdGuardHome
chmod 755 "$files/opt/adguardhome/AdGuardHome"

track="${TAILSCALE_TRACK:-stable}"
ts_json="$(curl -fsSL "https://pkgs.tailscale.com/$track/?mode=json")" || die "cannot read Tailscale's $track releases"
ts_file="$(printf '%s' "$ts_json" | jq -r --arg a "$ARCH" '.Tarballs[$a]')"
[ -n "$ts_file" ] && [ "$ts_file" != null ] || die "no Tailscale $ARCH build on the $track track"
say "Tailscale $ts_file"
ts_sum="$(curl -fsSL "https://pkgs.tailscale.com/$track/$ts_file.sha256" | cut -d' ' -f1)"
fetch_verified "https://pkgs.tailscale.com/$track/$ts_file" "$ts_sum" /tmp/ts.tgz
mkdir -p "$files/opt/tailscale"
tar -xzf /tmp/ts.tgz -C "$files/opt/tailscale" --strip-components=1 --wildcards '*/tailscale' '*/tailscaled'
chmod 755 "$files/opt/tailscale/tailscale" "$files/opt/tailscale/tailscaled"

# --- Network boot: netboot.xyz's iPXE loaders (BIOS, UEFI x86-64, UEFI arm64),
# served over TFTP by dnsmasq when turned on (flintstone.netboot). They only
# load netboot.xyz's menu from the internet, so they rarely need updating.
nbx="${NETBOOTXYZ_VERSION:-latest}"
if [ "$nbx" = latest ]; then
	nbx_base=https://github.com/netbootxyz/netboot.xyz/releases/latest/download
else
	nbx_base="https://github.com/netbootxyz/netboot.xyz/releases/download/$nbx"
fi
say "netboot.xyz $nbx"
nbx_sums="$(curl -fsSL "$nbx_base/netboot.xyz-sha256-checksums.txt")" || die "cannot read netboot.xyz's checksums ($nbx)"
mkdir -p "$files/usr/share/flintstone/netboot"
for f in netboot.xyz.kpxe netboot.xyz.efi netboot.xyz-arm64.efi; do
	sum="$(printf '%s\n' "$nbx_sums" | awk -v f="*$f" '$2 == f || $2 == substr(f, 2) {print $1}')"
	[ -n "$sum" ] || die "no checksum for $f in netboot.xyz $nbx"
	fetch_verified "$nbx_base/$f" "$sum" "$files/usr/share/flintstone/netboot/$f"
done
chmod 644 "$files"/usr/share/flintstone/netboot/*

# FlintStone's package feed (feed/, .github/workflows/feed.yml); apk trusts it
# through etc/apk/keys/flintstone-feed.pem. Only listed once it is online: a
# feed apk cannot reach fails `apk update`, and with it every add-on install.
# The feed is built for the Flint 2 only: VM images do not list it.
pkgarch=aarch64_cortex-a53
feed_repo="${PUBLISH_REPO:-MowMdown/FlintStone}"
feed_owner="${feed_repo%%/*}"
feed="https://${feed_owner,,}.github.io/${feed_repo#*/}/${OPENWRT%.*}/$pkgarch/packages.adb"
if [ "$TARGET_NAME" != flint2 ]; then
	:
elif curl -fsI "$feed" >/dev/null 2>&1; then
	mkdir -p "$files/etc/apk/repositories.d"
	echo "$feed" >"$files/etc/apk/repositories.d/flintstone.list"
	say "Package feed $feed"
else
	say "Package feed not online yet ($feed): not listed"
fi


q() { printf "'%s'" "$(printf '%s' "$1" | sed "s/'/'\\\\''/g")"; }
echo "FlintStone $fs_version (OpenWrt $OPENWRT, $commit)" >"$files/etc/flintstone_release"
# What the updater compares: this build's tag (the GitHub release's, when
# published), its target, and where to look for newer ones.
BUILD_TAG="$TARGET_NAME-$OPENWRT-$(date -u +%Y%m%d-%H%M%S)"
{
	echo "TAG=$BUILD_TAG"
	echo "TARGET=$TARGET_NAME"
	echo "OPENWRT=$OPENWRT"
	echo "REPO=$UPDATE_REPO"
} >"$files/etc/flintstone_build"
settings="$files/etc/uci-defaults/91-flintstone-settings"
{
	echo '#!/bin/sh'
	echo '# Generated by flintstone-build from its settings. Runs once, on the first'
	echo '# boot of a new install: not after upgrades, which keep the settings.'
	echo '[ -f /etc/flintstone/installed ] && exit 0'
	echo "uci set system.@system[0].hostname=$(q "${HOSTNAME_SET:-FlintStone}")"
	if [ -n "${TIMEZONE:-}" ]; then echo "uci set system.@system[0].timezone=$(q "$TIMEZONE")"; fi
	if [ -n "${ZONENAME:-}" ]; then echo "uci set system.@system[0].zonename=$(q "$ZONENAME")"; fi
	echo 'uci commit system'
	if [ -n "${LAN_IP:-}" ]; then
		check_lan "$LAN_IP"
		echo "uci set network.lan.ipaddr=$(q "$lan_addr")"
		echo "uci set network.lan.netmask=$(q "$lan_mask")"
		echo 'uci commit network'
	fi
	for v in DHCP_START DHCP_LIMIT; do
		[ -z "${!v:-}" ] || [[ "${!v}" =~ ^[1-9][0-9]{0,7}$ ]] || die "$v=${!v} must be a whole number"
	done
	if [ -n "${DHCP_START:-}" ]; then echo "uci set dhcp.lan.start=$DHCP_START"; fi
	if [ -n "${DHCP_LIMIT:-}" ]; then echo "uci set dhcp.lan.limit=$DHCP_LIMIT"; fi
	if [ -n "${DHCP_START:-}${DHCP_LIMIT:-}" ]; then echo 'uci commit dhcp'; fi
	if [ -n "${WIFI_SSID:-}" ]; then
		key="${WIFI_KEY:-}"
		[ "${#key}" -ge 8 ] && [ "${#key}" -le 63 ] || die "WIFI_KEY must be 8-63 characters"
		cat <<WIFI
for r in \$(uci -q show wireless | sed -n 's/^wireless\.\([^.=]*\)=wifi-device$/\1/p'); do
	uci set wireless.\$r.disabled=0
	uci set wireless.\$r.country=$(q "${COUNTRY:-US}")
done
for i in \$(uci -q show wireless | sed -n 's/^wireless\.\([^.=]*\)=wifi-iface$/\1/p'); do
	[ "\$(uci -q get wireless.\$i.mode)" = ap ] || continue
	uci set wireless.\$i.ssid=$(q "$WIFI_SSID")
	uci set wireless.\$i.encryption='sae-mixed'
	uci set wireless.\$i.key=$(q "$WIFI_KEY")
	uci set wireless.\$i.disabled=0
done
uci commit wireless
WIFI
	else
		# No WiFi in the build: an open setup network until netui's setup is
		# done (it then removes wireless.fs_setup; so does the next boot).
		cat <<SETUP
[ -s /etc/config/wireless ] || wifi config >/dev/null 2>&1
radio=
for r in \$(uci -q show wireless | sed -n 's/^wireless\.\([^.=]*\)=wifi-device\$/\1/p'); do
	[ -n "\$radio" ] || radio=\$r
	[ "\$(uci -q get wireless.\$r.band)" = 2g ] && { radio=\$r; break; }
done
if [ -n "\$radio" ]; then
	mac=\$(cat /sys/class/net/eth0/address 2>/dev/null | tr -d ':' | tr a-f A-F)
	uci set wireless.\$radio.disabled=0
	uci set wireless.\$radio.country=$(q "${COUNTRY:-US}")
	uci set wireless.fs_setup=wifi-iface
	uci set wireless.fs_setup.device=\$radio
	uci set wireless.fs_setup.mode=ap
	uci set wireless.fs_setup.network=lan
	uci set wireless.fs_setup.ssid="FlintStone-Setup-\${mac#????????}"
	uci set wireless.fs_setup.encryption=none
	uci commit wireless
fi
SETUP
	fi
	user="${NETUI_USER:-netui}"
	[[ "$user" =~ ^[a-z0-9_]+$ ]] && [ "$user" != root ] || die "NETUI_USER must be lowercase letters, digits or _ (not root)"
	if [ -n "${ROUTER_PASSWORD:-}" ]; then
		[ "${#ROUTER_PASSWORD}" -ge 8 ] || die "ROUTER_PASSWORD must be at least 8 characters"
		hash="$(printf '%s' "$ROUTER_PASSWORD" | openssl passwd -5 -stdin)"
		root_line="sed -i 's|^root:[^:]*:|root:$hash:|' /etc/shadow"
	else
		# No password in the build: netui's first sign-in is the user name as
		# password (netui/netui); the setup wizard replaces it. Root stays
		# without a password until then, as on stock OpenWrt.
		hash="$(printf '%s' "$user" | openssl passwd -5 -stdin)"
		root_line=":"
	fi
	{
		cat <<PASS
# Passwords: only their SHA-256-crypt hash is in the image.
$root_line
uci -q batch <<'UCI'
set rpcd.$user=login
set rpcd.$user.username='$user'
set rpcd.$user.password='$hash'
add_list rpcd.$user.read='netui'
add_list rpcd.$user.write='netui'
commit rpcd
UCI
PASS
	}
} >"$settings"
# AdGuard Home on port 53 as the network's DNS; dnsmasq moves to 3053 and keeps
# DHCP and local names (*.lan, reverse lookups), which AdGuard asks it for.
if [ -n "${ROUTER_PASSWORD:-}" ]; then
	agh_hash="$(htpasswd -nbBC 10 admin "$ROUTER_PASSWORD" | cut -d: -f2-)"
	cat >"$files/opt/adguardhome/AdGuardHome.yaml" <<YAML
http:
  address: 0.0.0.0:3000
users:
  - name: admin
    password: $agh_hash
dns:
  bind_hosts:
    - 0.0.0.0
  port: 53
  upstream_dns:
    - https://dns.quad9.net/dns-query
    - https://cloudflare-dns.com/dns-query
    - "[/lan/]127.0.0.1:3053"
  bootstrap_dns:
    - 9.9.9.9
    - 1.1.1.1
  local_ptr_upstreams:
    - 127.0.0.1:3053
  use_private_ptr_resolvers: true
schema_version: 35
YAML
	chmod 600 "$files/opt/adguardhome/AdGuardHome.yaml"
	cat >>"$settings" <<'DNS'
# AdGuard Home answers DNS on 53; dnsmasq keeps DHCP and local names on 3053
# and hands out the router as DNS server itself (it would not on port 3053):
# on every network, its own address there (0.0.0.0, as /usr/libexec/flintstone/adguard).
uci set dhcp.@dnsmasq[0].port='3053'
uci -q del_list dhcp.@dnsmasq[0].dhcp_option='6,0.0.0.0'
uci add_list dhcp.@dnsmasq[0].dhcp_option='6,0.0.0.0'
uci commit dhcp
DNS
fi
if [ -n "$VM" ]; then
	# Test VM: its LAN is usually a virtual network you cannot browse from,
	# so netui and ssh are open on the WAN side too. Never on a real router.
	cat >>"$settings" <<'VMWAN'
uci -q delete firewall.fs_vm_admin
uci set firewall.fs_vm_admin=rule
uci set firewall.fs_vm_admin.name='FlintStone VM: admin from WAN'
uci set firewall.fs_vm_admin.src='wan'
uci set firewall.fs_vm_admin.proto='tcp'
uci set firewall.fs_vm_admin.dest_port='22 80 81 443 3000'
uci set firewall.fs_vm_admin.target='ACCEPT'
uci commit firewall
VMWAN
fi
echo 'mkdir -p /etc/flintstone && date +%s >/etc/flintstone/installed' >>"$settings"
echo 'exit 0' >>"$settings"

packages="$(sed -e 's/#.*//' /flintstone/packages.txt | xargs) ${EXTRA_PACKAGES:-}"
chown -R builder: "$work"

say "Building the image"
# A VM's system partition holds the stored images for rollback: make it 1 GiB.
runuser -u builder -- make -C "$work" image PROFILE="$PROFILE" PACKAGES="$packages" FILES="$files" BIN_DIR="$work/bin-out" \
	${VM:+ROOTFS_PARTSIZE=1024}

dest="/out/$OPENWRT${VM:+-vm}"
rm -rf "$dest" && mkdir -p "$dest"
cp "$work"/bin-out/*"$PROFILE"* "$dest/"
cp "$work"/bin-out/*.manifest "$dest/" 2>/dev/null || true
mkdir -p "$dest/extra" && cp /flintstone/packages/netui-agent*.apk "$dest/extra/" 2>/dev/null || true
say "Done: $dest"
ls -l "$dest"

# --- Publish: a GitHub release with the image routers update from
if [ -n "${PUBLISH_REPO:-}" ]; then
	if [ -n "$VM" ]; then img="$(ls "$dest"/*-squashfs-combined-efi.img.gz | head -n1)"
	else img="$(ls "$dest"/*-squashfs-sysupgrade.bin | head -n1)"; fi
	[ -f "$img" ] || die "no image to publish in $dest"
	name="$(basename "$img")"
	(cd "$dest" && sha256sum "$name") >"$dest/sha256sums"
	say "Publishing $BUILD_TAG to $PUBLISH_REPO"
	# No retries here: creating a release twice would fail the second time.
	api() { command curl --connect-timeout 20 --max-time 1200 -fsS -H "Authorization: Bearer $GITHUB_TOKEN" -H "Accept: application/vnd.github+json" "$@"; }
	body="$(jq -n --arg tag "$BUILD_TAG" --arg name "FlintStone $TARGET_NAME · OpenWrt $OPENWRT · $(date -u '+%F %H:%M') UTC" \
		--arg body "$(cat "$files/etc/flintstone_release")" '{tag_name: $tag, name: $name, body: $body}')"
	rel="$(api -X POST "https://api.github.com/repos/$PUBLISH_REPO/releases" -d "$body")" || die "cannot create the release in $PUBLISH_REPO"
	id="$(printf '%s' "$rel" | jq -r .id)"
	for f in "$img" "$dest/sha256sums"; do
		api -X POST -H "Content-Type: application/octet-stream" --data-binary @"$f" \
			"https://uploads.github.com/repos/$PUBLISH_REPO/releases/$id/assets?name=$(basename "$f")" >/dev/null ||
			die "cannot upload $(basename "$f")"
	done
	say "Published: https://github.com/$PUBLISH_REPO/releases/tag/$BUILD_TAG"
fi
