# Testing FlintStone in a VM (Unraid)

An x86-64 build of FlintStone runs as an Unraid VM at full speed. It has
everything but WiFi and the Flint's own hardware.

| Works in the VM | Not in the VM |
|---|---|
| netui, LuCI, SSH | WiFi (repeater WAN2, SSIDs, mesh) |
| AdGuard Home, Force DNS | The Flint's switch ports and LEDs |
| Tailscale, WireGuard, its updates | Flashing the Flint (eMMC) |
| Multi-WAN (WAN2 on a second port), per-device WAN | Access point mode (see below) |
| Smart Queues & Priorities, Network Boot | |
| OS images, rollback, package reinstall | |

## 1. Build

```
docker run --rm -e TARGET=vm -e LAN_IP=10.42.0.1/16 \
  -v /mnt/user/appdata/flintstone/out:/out -v /mnt/user/appdata/flintstone/cache:/cache \
  ghcr.io/mowmdown/flintstone-builder:latest
```

Output: `/mnt/user/appdata/flintstone/out/<version>-vm/`, the file
`…-x86-64-generic-squashfs-combined-efi.img.gz`. Unpack it on Unraid:

```
mkdir -p /mnt/user/domains/FlintStone
gunzip -c …-squashfs-combined-efi.img.gz > /mnt/user/domains/FlintStone/flintstone.img
```

(gunzip warns about "trailing garbage": that is the image's metadata, normal.)

## 2. Create the VM (VMS › Add VM › Linux)

| Setting | Value |
|---|---|
| Name | FlintStone |
| CPUs / memory | 2 / 1024 MB |
| Machine | Q35 (newest) |
| BIOS | OVMF (UEFI) |
| Primary vDisk | Manual: `/mnt/user/domains/FlintStone/flintstone.img`, bus VirtIO |
| Network 1 (becomes LAN, eth0) | `virbr0`, model virtio-net |
| Network 2 (becomes WAN, eth1) | `br0`, model virtio-net |
| Network 3 (optional: WAN2, eth2) | `br0`, model virtio-net |

Uncheck "Start VM after creation" until the disk is set, then start it.

- **LAN on `virbr0`**: Unraid's internal VM network, cut off from your home
  network, so FlintStone's DHCP server cannot hand out addresses to your
  real devices. (It does answer other VMs on `virbr0`, if you have any.)
- **WAN on `br0`**: your home network; the VM gets an address from the eero,
  like the Flint will behind it.

## 3. Sign in

The VM build opens netui and SSH on the WAN side too (a real Flint never
does). Find the VM's WAN address in the eero app (device "FlintStone"), or in
the VM's console (VNC in Unraid): `ip -4 addr show eth1`.

Browse to `https://<that address>/` (self-signed certificate: accept it).
Without ROUTER_PASSWORD in the build, set passwords in the console first:
`passwd` and `netui-passwd netui`.

AdGuard Home: `http://<address>:3000/`.

## 4. Things to try

- **Rollback**: System › OS images › "Store the installed image…" (upload the
  `.img.gz` you booted). Build again (e.g. add a package in EXTRA_PACKAGES),
  install it from System › Firmware › "Install it by hand", keep or roll back.
- **Package reinstall**: install an add-on (or `apk add iperf3`), upgrade as
  above, watch System › OS images put it back.
- **Multi-WAN**: with Network 3, set WAN2 to port eth2. Take WAN1 down from
  the Unraid console, `virsh domif-setlink FlintStone vnet1 down` (`virsh
  domiflist FlintStone` lists the vnet names), and back `up`.
- **Per-device WAN, Force DNS, Smart Queues**: need a client on the LAN side:
  any other VM with its network on `virbr0`.
- **USB tether**: pass your phone through to the VM (VM settings › USB
  devices), turn on tethering, choose USB as WAN2.

## Not access point mode

AP mode bridges the VM's WAN (your home network) with its LAN (`virbr0`),
which would put Unraid's VM DHCP server onto your home network. Test AP mode
on the Flint itself.
