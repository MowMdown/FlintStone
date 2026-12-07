# FlintStone

Vanilla OpenWrt 25.12 for the GL.iNet Flint 2 (GL-MT6000), with no GL.iNet
cloud or extras. The GUI is [netui](https://github.com/msjonker/netui)
(MIT, vendored in `netui/`, see `netui/UPSTREAM`), with LuCI kept as a backup.

Included: mesh and access point adoption, WireGuard, Tailscale, AdGuard Home,
SQM, UPnP, DDNS, usage stats, Wi-Fi schedule and band steering.

Smart Queues & Priorities (Settings › Internet) uses qosify instead of
sqm-scripts: the same CAKE shaping, plus small-packet traffic first and
optional Gaming first / Video calls first (rules in
`build/files/usr/share/flintstone/qos/`).

Updates: build with PUBLISH_REPO set and the builder publishes the image as
a GitHub release; System › Firmware on the router checks that repo, installs
the newest build for its hardware (checksum checked, settings kept) and keeps
the one it replaces for rollback. Published builds are public: they never
contain passwords, and a build's own settings (LAN address, WiFi, hostname)
only apply to a fresh install, never over an existing router's settings.

AdGuard Home (Firewall & Security › Ad Blocking & Filtering): a build without ROUTER_PASSWORD leaves it
for AdGuard's own setup wizard. "Set Up AdGuard Home" moves the router's DNS to
port 3053, AdGuard's wizard (on port 81) takes 53 (pick 3000 for its admin page), and the
router then sends local names (*.lan) and reverse lookups to itself on 3053.

Packages added on the router (apk add, netui add-ons) are lost when a new
image is flashed: FlintStone lists them before the upgrade and installs them
again once the router is back online (System › OS images shows progress).
Packages you always want belong in the image instead (EXTRA_PACKAGES).

Network Boot (Settings › Networks) serves netboot.xyz to LAN computers that
boot from the network (PXE): BIOS, UEFI and UEFI on ARM. The build downloads
the loaders from netboot.xyz's GitHub release and checks their checksums.

Tailscale (VPN page) updates itself: turn on "Update automatically" or use
"Update", separately from the firmware.

Dual WAN (Settings › Internet › Multi-WAN): WAN2 can be a spare Ethernet port,
another WiFi network (repeater) or a phone or hotspot over USB, for failover
or load balancing. Each device can be pinned to a connection (Clients › the
device › Settings › Internet connection): WAN1 or WAN2, with or without
falling back to the other.

Hotel mode (System › Mode): the hotel's WiFi, or the Ethernet jack in the
room plugged into the WAN port, becomes the internet; your devices stay on
your own WiFi and the hotel sees one device. Camouflage sets the MAC the hotel
sees: the router's own, a connected device's (to take over its sign-in or paid
pass) or one you type. Login mode, on by default, helps the sign-in page load:
until the internet works, the router uses the hotel's DNS and pauses AdGuard
Home, DNS over HTTPS, Tailscale and the VPN client, then brings them back.
Switching back to router mode restores the WAN, WAN2 and Multi-WAN as they
were. The settings are kept for the next stay (`/etc/config/flintstone`).

## Layers

- **OS image:** read-only OpenWrt + netui, replaced as a whole on upgrade.
  Every upgrade (netui, LuCI or `sysupgrade`) keeps the image it replaces in
  `/opt/flintstone/images`: **System › OS images › Roll back** installs it
  again with your settings. After an upgrade, click **Keep** within 15
  minutes or it rolls back by itself.
- **Apps:** AdGuard Home (`/opt/adguardhome`) and Tailscale (`/opt/tailscale`)
  from their own releases. They update themselves (AdGuard's Update button,
  `tailscale update` / auto-update) and are kept across firmware upgrades.
- **Settings:** `/etc/config`, kept across upgrades; netui's Change History undoes changes.

## Build

GitHub Actions (`.github/workflows/builder.yml`) publishes a builder image;
run it with your settings to get firmware. See [docker/README.md](docker/README.md).

## First sign-in

A new (or fresh) install comes up with a setup WiFi network on both bands,
`FlintStone-XXXX` (the end of the router's MAC address), with the WiFi
password printed on the router's label. Join it and open
http://192.168.1.1/ (or your build's LAN_IP): netui's setup sets your WiFi,
internet, time zone and router password. Join your new WiFi, click Finish
Setup, and the setup network turns off (also at the next boot once setup is
done).

With `ROUTER_PASSWORD` set at build time, sign in to netui as `netui` with it.
Without it, the first sign-in is `netui` / `netui`; the setup wizard replaces it.
Otherwise:

    ssh root@192.168.1.1
    passwd          # set root's password
    netui-passwd    # create the netui login

Then open http://192.168.1.1/ (netui). LuCI: http://192.168.1.1/cgi-bin/luci/

## Layout

- `build/` package list and files added to the image
- `docker/` the builder image (`Dockerfile`, `entrypoint.sh`)
- `netui/` the GUI (upstream netui plus FlintStone changes)
