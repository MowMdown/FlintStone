# FlintStone to-do

- **Per-device WAN, IPv6:** a device pinned to a WAN (Clients › device ›
  Internet connection) is only pinned for IPv4; its IPv6 traffic follows the
  Multi-WAN mode. Fix: block IPv6 to the internet for pinned devices (fw4 rule
  on their MAC) so they fall back to IPv4. Only matters once IPv6 is in use.
- **AdGuard Home, IPv6:** AdGuard listens on IPv4 only (0.0.0.0).
