# FlintStone builder

A Docker image that builds FlintStone firmware for the Flint 2. GitHub Actions
publishes it as `ghcr.io/<owner>/flintstone-builder:latest`.

## Build firmware

```sh
docker run --rm \
  -v /mnt/user/appdata/flintstone/out:/out \
  -v /mnt/user/appdata/flintstone/cache:/cache \
  -e ROUTER_PASSWORD='choose-a-password' \
  -e WIFI_SSID='Home' -e WIFI_KEY='wifi-password' \
  -e TIMEZONE='EST5EDT,M3.2.0,M11.1.0' -e ZONENAME='America/New_York' \
  ghcr.io/<owner>/flintstone-builder:latest
```

The firmware is in `out/<openwrt-release>/`: flash the file ending in
`squashfs-sysupgrade.bin`. `extra/` has `netui-agent` for other OpenWrt
routers you want to adopt as access points.

All settings are optional; `--help` lists them:

| Setting | Default | |
|---|---|---|
| `OPENWRT` | `latest` | OpenWrt release, e.g. `25.12.5` (25.12 or later) |
| `ROUTER_PASSWORD` | none | root and netui password; without it, netui's first sign-in is netui / netui until the setup wizard sets one |
| `NETUI_USER` | `netui` | netui login name |
| `HOSTNAME_SET` | `FlintStone` | router name |
| `LAN_IP` | `192.168.1.1/24` | router address and network size, e.g. `10.42.0.1/16` |
| `DHCP_START` | `100` | first address handed out, counted from the network start (`257` = x.x.1.1 in a /16) |
| `DHCP_LIMIT` | `150` | how many addresses are handed out |
| `TIMEZONE` / `ZONENAME` | UTC | POSIX time zone / its name |
| `WIFI_SSID` / `WIFI_KEY` | WiFi off | turns WiFi on, both bands, WPA2/WPA3 |
| `COUNTRY` | `US` | WiFi country code |
| `EXTRA_PACKAGES` | | more packages, space separated; `-name` removes one |
| `AGH_VERSION` | latest | AdGuard Home release, e.g. `v1.0.1` |
| `TAILSCALE_TRACK` | `stable` | or `unstable` |
| `NETBOOTXYZ_VERSION` | latest | netboot.xyz release for network boot, e.g. `2.0.88` |
| `PUBLISH_REPO` | — | `owner/repo`: publish the build as a GitHub release for routers to update from; no passwords allowed |
| `GITHUB_TOKEN` | — | creates the release (fine-grained, Contents read/write on that repo); not put in the image |
| `UPDATE_REPO` | `PUBLISH_REPO` | where the router looks for updates |

AdGuard Home and Tailscale are downloaded from their own releases (checksums
checked) into `flintstone-apps-<target>.tar.gz`, published next to the image
rather than inside it. After a firmware install or upgrade the router
downloads it (checking the sha256 baked into the image) and unpacks it into
`/opt`; the apps update themselves, and their settings survive upgrades. With `ROUTER_PASSWORD` set, AdGuard Home is ready as the
network's DNS (user `admin`, same password) at `http://<router>:3000/`;
without it, its setup wizard runs there.

Your settings are baked into the firmware (passwords only as hashes, the WiFi
password as is), so keep the firmware file to yourself.

## On GitHub (no Docker needed)

Actions › **Build firmware** › Run workflow builds the firmware with the
latest builder image and publishes it as a release in this repository, the
same as PUBLISH_REPO; routers find it in netui › System › Firmware. Pick the
OpenWrt release and flint2 or vm when you run it. The other settings are
repository variables (Settings › Secrets and variables › Actions ›
Variables: LAN_IP, DHCP_START, DHCP_LIMIT, TIMEZONE, ZONENAME, COUNTRY,
HOSTNAME_SET, EXTRA_PACKAGES, …); unset ones use the defaults in
`.github/workflows/firmware.yml`. No passwords: published builds are public.

## Unraid

Run the command above from the Unraid terminal, or add it under Docker ›
Add Container with the same paths and variables (no ports needed; it exits
when the build is done). If the image is private on GitHub, sign in first:
`docker login ghcr.io` with a GitHub token that can read packages, or make the
package public on GitHub.

## Build the image yourself

`docker/build-local.sh` does what the workflow does.

## Compose (Unraid)

`compose.yaml` has every setting with its choices. Copy `.env.example` to
`.env` for the passwords, then `docker compose run --rm flintstone`. The
firmware lands in `/mnt/user/appdata/flintstone/out/<OpenWrt version>/`.

