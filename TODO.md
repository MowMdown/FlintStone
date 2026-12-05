# FlintStone to-do

- **Per-device WAN, IPv6:** a device pinned to a WAN (Clients › device ›
  Internet connection) is only pinned for IPv4; its IPv6 traffic follows the
  Multi-WAN mode. Fix: block IPv6 to the internet for pinned devices (fw4 rule
  on their MAC) so they fall back to IPv4. Only matters once IPv6 is in use.
- **AdGuard Home, IPv6:** AdGuard listens on IPv4 only (0.0.0.0).
- **Thread border routers, IPv6 prefix churn:** the Apple TV (54:e6:1b:…) and
  the eero (9c:a5:70:…) are Thread border routers and take a /62 by DHCPv6-PD.
  One renews every ~4 s; odhcpd deletes and re-adds its routes each time, and
  tailscaled logs every change (`monitor: RTM_NEWROUTE`, ~900 lines an hour),
  pushing useful lines out of logread. Harmless otherwise. Find why it renews
  so often (lifetimes odhcpd hands out? the expired preferred lifetime seen on
  the eero's prefix?) and fix that, without turning prefix delegation off:
  Thread and Matter accessories need it.
