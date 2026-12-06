// Topology: the tree Internet -> Gateway -> ports / radios ->
// clients, as plain layout data. ubus exposes no bridge FDB, so wired clients
// cannot be pinned to a port: they hang off the wired side grouped by network.

import type { Client } from './clients';
import { displayName } from './clients';
import { wan2State, type MultiWan, type Wan2State } from './multiwan';
import type { SystemSummary, Uplink } from './network';
import { networkLabel } from './network';
import type { Switch, SwitchPort } from './ports';
import type { VpnClient } from './vpnClient';
import type { WanChoice } from './wanChoice';
import type { WifiModel } from './wifi';

export interface TopoClient {
  mac: string;
  name: string;
  ip?: string;
  /** dBm, wireless only. */
  signal?: number;
  ssid?: string;
}

export interface TopoPort {
  name: string;
  /** "WAN" for the uplink port, else the netdev name. */
  label: string;
  role: SwitchPort['role'];
  carrier: boolean;
  speed?: number;
}

export interface TopoRadio {
  section: string;
  band: string;
  enabled: boolean;
  /** Live channel when up, else the configured one ("Auto" for auto). */
  channel?: string;
  /** "80 MHz" from htmode. */
  width?: string;
  ssids: string[];
  clients: TopoClient[];
}

export interface Topology {
  internet: { online: boolean; viaLan: boolean; iface?: string; address?: string; gateway?: string; proto?: string };
  gateway: { name?: string; model?: string; firmware?: string; uptime?: number };
  ports: TopoPort[];
  /** Wired clients by network. */
  wired: { network: string; label: string; clients: TopoClient[] }[];
  radios: TopoRadio[];
  /** Associated to a radio the WiFi model does not know about. */
  otherWireless: TopoClient[];
}

export interface TopologyInput {
  system?: SystemSummary;
  uplink?: Uplink;
  /** The uplink is a LAN another router gives a gateway (this router is an access point). */
  viaLan?: boolean;
  sw?: Switch;
  wifi?: WifiModel;
  clients: Client[];
}

/** "HE80" -> "80 MHz"; "NOHT" or unknown -> undefined. */
export function channelWidth(htmode: string | undefined): string | undefined {
  const m = htmode ? /^(?:HT|VHT|HE|EHT)(\d+)\+?$/.exec(htmode) : null;
  return m ? `${m[1]} MHz` : undefined;
}

/**
 * Seen on the network now, as far as ubus can tell: associated, holding a
 * lease, or reported by host hints at an address other than its reservation.
 * A reservation or block rule alone is not presence.
 */
export function isPresent(c: Client): boolean {
  return !!c.wireless || c.leaseExpires !== undefined || (!!c.ip && c.ip !== c.reservation?.ip);
}

const byName = (a: TopoClient, b: TopoClient) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });

function topoClient(c: Client): TopoClient {
  return { mac: c.mac, name: displayName(c), ip: c.ip, signal: c.wireless?.signal, ssid: c.wireless?.ssid };
}

export function buildTopology({ system, uplink, viaLan = false, sw, wifi, clients }: TopologyInput): Topology {
  const present = clients.filter(isPresent);

  const radios: TopoRadio[] = (wifi?.radios ?? []).map((r) => {
    const members = (wifi?.wlans ?? []).flatMap((w) =>
      w.members.filter((m) => m.radio === r.section).map((m) => ({ ssid: w.ssid, member: m })),
    );
    const ifnames = new Set(members.map((m) => m.member.ifname).filter(Boolean));
    return {
      section: r.section,
      band: r.bandLabel,
      enabled: r.enabled,
      channel: r.live?.channel != null ? String(r.live.channel) : r.channel === 'auto' ? 'Auto' : r.channel,
      width: channelWidth(r.htmode),
      ssids: [...new Set(members.filter((m) => m.member.enabled && r.enabled).map((m) => m.ssid))],
      clients: present.filter((c) => c.wireless && !c.wireless.ap && ifnames.has(c.wireless.ifname)).map(topoClient).sort(byName),
    };
  });

  const placed = new Set(radios.flatMap((r) => r.clients.map((c) => c.mac)));
  const otherWireless: TopoClient[] = [];
  // Stations on adopted access points hang off those devices, not this router's radios.
  for (const c of present.filter((x) => x.wireless && !x.wireless.ap && !placed.has(x.mac))) {
    // Not matched by ifname (e.g. the radio is down in UCI but still serving):
    // fall back to the only radio on the same band.
    const sameBand = radios.filter((r) => r.band === c.wireless!.band);
    if (sameBand.length === 1) sameBand[0]!.clients.push(topoClient(c));
    else otherWireless.push(topoClient(c));
  }
  radios.forEach((r) => r.clients.sort(byName));

  const groups = new Map<string, TopoClient[]>();
  for (const c of present.filter((x) => !x.wireless)) {
    const key = c.network ?? '';
    groups.set(key, [...(groups.get(key) ?? []), topoClient(c)]);
  }
  const wired = [...groups]
    .map(([network, cs]) => ({ network, label: network ? networkLabel(network) : 'Other', clients: cs.sort(byName) }))
    // Named networks first ("lan" before "iot"), unknown last.
    .sort((a, b) => (a.network === '' ? 1 : b.network === '' ? -1 : a.network === 'lan' ? -1 : b.network === 'lan' ? 1 : a.label.localeCompare(b.label)));

  const ports: TopoPort[] = (sw?.ports ?? [])
    .map((p) => ({ name: p.name, label: p.role === 'wan' ? 'WAN' : p.name, role: p.role, carrier: p.carrier, speed: p.speed }))
    .sort((a, b) => (a.role === 'wan' ? -1 : b.role === 'wan' ? 1 : 0));

  return {
    internet: {
      // Static WANs stay up without a cable; trust the port's link too. An
      // access point's WAN port is unused, so its link says nothing.
      online: !!uplink?.up && !!uplink.gateway && (viaLan || sw?.ports.find((p) => p.role === 'wan')?.carrier !== false),
      viaLan,
      iface: uplink?.name,
      address: uplink?.address,
      gateway: uplink?.gateway,
      proto: uplink?.proto,
    },
    gateway: { name: system?.hostname, model: system?.model, firmware: system?.version, uptime: system?.uptime },
    ports,
    wired,
    radios,
    otherWireless,
  };
}

/** The VPN client next to the internet connection, and which traffic each carries. */
export interface TopoVpn {
  connected: boolean;
  address?: string;
  endpoint: string;
  /** What goes through the VPN. */
  carries: string;
  /** What goes out the internet connection directly. */
  rest: string;
}

/** "a, b, c and 2 more" */
function some(xs: string[]): string {
  return xs.length <= 3 ? xs.join(', ') : `${xs.slice(0, 3).join(', ')} and ${xs.length - 3} more`;
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Undefined while the VPN client is not set up or switched off. */
export function topoVpn(c: VpnClient | undefined, name: (ip: string) => string): TopoVpn | undefined {
  if (!c?.enabled) return undefined;
  const carries =
    c.mode === 'all'
      ? 'All internet traffic, every device and the router'
      : c.mode === 'some'
        ? c.devices.length
          ? `${count(c.devices.length, 'device', 'devices')}: ${some(c.devices.map(name))}`
          : 'No devices chosen'
        : c.sites.length
          ? `${count(c.sites.length, 'site', 'sites')}: ${some(c.sites)}`
          : 'No sites chosen';
  const rest =
    c.mode === 'all'
      ? `Only the VPN connection itself${c.killSwitch ? ' (kill switch on: nothing else if the VPN drops)' : ''}`
      : 'Everything else';
  return { connected: !!c.live?.connected, address: c.address, endpoint: c.endpoint, carries, rest };
}

/** Multi-WAN's second connection next to the first, and which traffic each carries. */
export interface TopoWan2 {
  online: boolean;
  address?: string;
  gateway?: string;
  /** How WAN2 connects: a port, a WiFi network, or USB. */
  via: string;
  state: Wan2State;
  /** What goes out WAN1, and WAN2. */
  wan1: string[];
  wan2: string[];
}

/** Undefined without multi-WAN. `pinned`: devices given their own connection. */
export function topoWan2(
  m: MultiWan | undefined,
  up: Uplink | undefined,
  pinned: { mac: string; choice: WanChoice }[],
  name: (mac: string) => string,
): TopoWan2 | undefined {
  if (!m?.supported || !m.enabled) return undefined;
  const [role1, role2] =
    m.mode === 'balance'
      ? ['Shares new connections with WAN2', 'Shares new connections with WAN1']
      : m.mode === 'failover'
        ? [
            'Everything while it is up',
            m.idle
              ? 'On standby: connects while WAN1 is down'
              : m.standby
                ? 'Awake while WAN1 is down: carries everything'
                : 'Takes over while WAN1 is down',
          ]
        : ['As the multi-WAN rules choose', 'As the multi-WAN rules choose'];
  const always = (choices: WanChoice[]) => {
    const names = pinned.filter((p) => choices.includes(p.choice)).map((p) => name(p.mac));
    return names.length ? [`Always: ${count(names.length, 'device', 'devices')}: ${some(names)}`] : [];
  };
  const online = !!up?.up && !!up.gateway;
  return {
    online,
    address: up?.address,
    gateway: up?.gateway,
    via: m.source === 'wifi' ? `WiFi “${m.ssid ?? ''}”` : m.source === 'usb' ? 'USB phone or modem' : `Port ${m.port ?? '?'}`,
    state: wan2State(m, online),
    wan1: [role1, ...always(['wan1', 'wan1_only'])],
    wan2: [role2, ...always(['wan2', 'wan2_only'])],
  };
}
