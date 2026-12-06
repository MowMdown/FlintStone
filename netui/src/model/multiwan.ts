// A second WAN (WAN2) with mwan3: failover or load balancing.
//
// netui uses mwan3's stock layout as installed (recorded in
// test/fixtures/ubus/bench-v2/gateway.uci.get.mwan3.json): interfaces `wan`
// and `wanb`, policies `wan_wanb` (wan first, wanb when it fails) and
// `balanced`, and the rules `default_rule_v4` and `https` choosing between
// them. WAN2 is the network interface `wanb`, in the firewall's wan zone, on
// one of three sources (FlintStone):
//   port: a port taken out of the LAN bridge
//   wifi: a radio joining another WiFi network as a client (repeater); the
//         wifi-iface `wanb_sta` (mode sta) attaches it to `wanb`
//   usb:  a phone or hotspot tethered over USB; a hotplug script renames the
//         USB network device to `usbwan`, which `wanb` uses
// Anything else in mwan3 is a custom setup and stays LuCI's.

import type { UciConfig } from '../api/types';
import { bool, diffSection, list, sectionsOfType, str, type UciOp } from '../api/uci';
import { isIPv4, inSubnet } from '../lib/ip';
import { currentPlan, switchOps, vlanOf, type Switch } from './ports';
import { isDeviceRule } from './wanChoice';

export const WAN1 = 'wan';
export const WAN2 = 'wanb';
/** wifi-iface for the repeater (WiFi as WAN2). */
export const STA = 'wanb_sta';
/** Device name build/files/etc/hotplug.d/net/30-usbwan gives a tethered phone or hotspot. */
export const USB_DEVICE = 'usbwan';

export type Wan2Source = 'port' | 'wifi' | 'usb';
/** WiFi client security; matches wpa_supplicant's encryption values. */
export type StaSecurity = 'none' | 'owe' | 'psk2' | 'sae' | 'sae-mixed';

export type MultiWanMode = 'failover' | 'balance';

const POLICY: Record<MultiWanMode, string> = { failover: 'wan_wanb', balance: 'balanced' };
/** The rules netui points at the chosen policy. */
const RULES = ['default_rule_v4', 'https'];

export interface MultiWan {
  /** mwan3's stock interfaces, policies and default rule are all there. */
  supported: boolean;
  /** WAN2 exists in network and is enabled in mwan3. */
  enabled: boolean;
  source: Wan2Source;
  port?: string;
  /** Repeater: radio (wifi-device), network and security. */
  radio?: string;
  ssid?: string;
  security: StaSecurity;
  key?: string;
  proto: 'dhcp' | 'static';
  address?: string;
  prefix?: number;
  gateway?: string;
  dns: string[];
  mode: MultiWanMode | 'custom';
  /** FlintStone: repeater on standby, connected only while WAN1 is down (fs_standby; build's standby service). */
  standby: boolean;
  /** On standby and disconnected right now (WAN1 works). */
  idle: boolean;
}

/** FlintStone: WAN2 right now, standby included. */
export type Wan2State = 'online' | 'standby' | 'waking' | 'connecting' | 'offline';

export const WAN2_STATE: Record<Wan2State, { label: string; tone: 'ok' | 'warn' | 'neutral' | 'bad' }> = {
  online: { label: 'Online', tone: 'ok' },
  standby: { label: 'Standby', tone: 'neutral' },
  waking: { label: 'Waking up', tone: 'warn' },
  connecting: { label: 'Connecting', tone: 'warn' },
  offline: { label: 'Offline', tone: 'bad' },
};

/** `waking`: a standby repeater joining its network because WAN1 went down. */
export function wan2State(m: Pick<MultiWan, 'standby' | 'idle'>, online: boolean, pending?: boolean): Wan2State {
  return online ? 'online' : m.idle ? 'standby' : m.standby ? 'waking' : pending ? 'connecting' : 'offline';
}

function wan2Source(network: UciConfig, wireless: UciConfig | undefined): Wan2Source {
  if (wireless?.[STA]) return 'wifi';
  return str(network[WAN2]?.device) === USB_DEVICE ? 'usb' : 'port';
}

const STA_SECURITY: StaSecurity[] = ['none', 'owe', 'psk2', 'sae', 'sae-mixed'];

export function readMultiWan(network: UciConfig, mwan3: UciConfig, wireless?: UciConfig): MultiWan {
  const rule = mwan3.default_rule_v4;
  const supported =
    !!mwan3[WAN1] && !!mwan3[WAN2] && !!mwan3.balanced && !!mwan3.wan_wanb && !!rule && str(rule['.type']) === 'rule';
  const policy = str(rule?.use_policy);
  const s = network[WAN2];
  const [address, prefix] = (str(s?.ipaddr) ?? '').split('/');
  const source = wan2Source(network, wireless);
  const sta = wireless?.[STA];
  const security = str(sta?.encryption) as StaSecurity | undefined;
  return {
    supported,
    enabled: !!s && bool(mwan3[WAN2]?.enabled, false),
    source,
    port: source === 'port' ? str(s?.device) : undefined,
    radio: str(sta?.device),
    ssid: str(sta?.ssid),
    security: security && STA_SECURITY.includes(security) ? security : sta ? 'psk2' : 'none',
    key: str(sta?.key),
    proto: str(s?.proto) === 'static' ? 'static' : 'dhcp',
    address: address || undefined,
    prefix: prefix ? Number(prefix) : str(s?.netmask) ? undefined : address ? 24 : undefined,
    gateway: str(s?.gateway),
    dns: list(s?.dns),
    mode: policy === POLICY.balance ? 'balance' : policy === POLICY.failover ? 'failover' : 'custom',
    standby: str(sta?.fs_standby) === '1',
    idle: str(sta?.fs_standby) === '1' && str(sta?.disabled) === '1',
  };
}

export interface MultiWanDraft {
  source: Wan2Source;
  port: string;
  radio: string;
  ssid: string;
  security: StaSecurity;
  key: string;
  proto: 'dhcp' | 'static';
  address: string;
  prefix: string;
  gateway: string;
  /** Comma or space separated; static only. */
  dns: string;
  mode: MultiWanMode;
  /** Repeater with failover only: idle while WAN1 works. */
  standby: boolean;
}

export function multiWanDraft(m: MultiWan, ports: string[], radios: string[] = []): MultiWanDraft {
  return {
    source: m.enabled ? m.source : 'port',
    port: m.port ?? ports[ports.length - 1] ?? '',
    radio: m.radio ?? radios[0] ?? '',
    ssid: m.ssid ?? '',
    security: m.security,
    key: m.key ?? '',
    proto: m.proto,
    address: m.address ?? '',
    prefix: String(m.prefix ?? 24),
    gateway: m.gateway ?? '',
    dns: m.dns.join(', '),
    mode: m.mode === 'balance' ? 'balance' : 'failover',
    standby: m.standby,
  };
}

const splitList = (v: string) => v.split(/[\s,]+/).filter(Boolean);

export function validateMultiWan(d: MultiWanDraft): Partial<Record<keyof MultiWanDraft, string>> {
  const e: Partial<Record<keyof MultiWanDraft, string>> = {};
  if (d.source === 'port' && !d.port) e.port = 'Choose a port for the second connection.';
  if (d.source === 'wifi') {
    if (!d.radio) e.radio = 'Choose a radio.';
    const bytes = new TextEncoder().encode(d.ssid).length;
    if (bytes < 1 || bytes > 32) e.ssid = 'A network name of 1 to 32 bytes.';
    if (needsKey(d.security) && !/^([\x20-\x7e]{8,63}|[0-9a-fA-F]{64})$/.test(d.key))
      e.key = 'A password of 8 to 63 characters.';
  }
  if (d.proto === 'static') {
    const prefix = Number(d.prefix);
    if (!isIPv4(d.address)) e.address = 'Enter an IPv4 address.';
    if (!/^\d{1,2}$/.test(d.prefix) || prefix < 1 || prefix > 32) e.prefix = 'A prefix length from 1 to 32.';
    if (!isIPv4(d.gateway)) e.gateway = 'Enter the gateway’s IPv4 address.';
    else if (!e.address && !e.prefix && !inSubnet(d.gateway, d.address, prefix)) e.gateway = 'Not in this connection’s subnet.';
    const bad = splitList(d.dns).find((x) => !isIPv4(x));
    if (bad) e.dns = `${bad} is not an IPv4 address.`;
    else if (splitList(d.dns).length === 0) e.dns = 'Enter at least one DNS server.';
  }
  return e;
}

export const needsKey = (s: StaSecurity) => s === 'psk2' || s === 'sae' || s === 'sae-mixed';

/**
 * The client setting for a network found in a scan (rf.ts scanSecurity()).
 * WPA2/WPA3 networks get sae-mixed, so the link uses WPA3 when it can.
 */
export function staSecurityFor(security: string): StaSecurity | undefined {
  if (security === 'Open') return 'none';
  if (security === 'OWE') return 'owe';
  if (security === 'WPA3') return 'sae';
  if (security === 'WPA2/WPA3' || security === 'WPA3/WPA2') return 'sae-mixed';
  if (security === 'WPA2' || security === 'WPA/WPA2') return 'psk2';
  return undefined; // WEP, WPA1 only, Enterprise: not offered
}

function wanZone(firewall: UciConfig) {
  return sectionsOfType(firewall, 'zone').find((z) => str(z.name) === 'wan');
}

/**
 * Set up or change WAN2. The port leaves the LAN bridge (and its VLANs), each
 * WAN gets its own route metric (mwan3 needs them distinct), WAN2 joins the
 * wan firewall zone, and mwan3 enables it with the chosen policy.
 */
export function multiWanOps(
  d: MultiWanDraft,
  ctx: { network: UciConfig; firewall: UciConfig; mwan3: UciConfig; sw: Switch; wireless?: UciConfig },
): UciOp[] {
  const { network, firewall, mwan3, sw, wireless } = ctx;
  const ops: UciOp[] = [];
  const before = str(network[WAN2]?.device);
  const port = d.source === 'port' ? d.port : '';

  // Ports: the new one leaves the bridge; a previous WAN2 port goes back to the LAN.
  // (A port already used as WAN2 is not in the plan: it is a WAN port now.)
  const physical = (p: string | undefined) => !!p && sw.ports.some((x) => x.name === p);
  const plan = currentPlan(sw);
  if (physical(port)) plan.profiles[port] = { tagged: [] };
  if (before !== port && physical(before)) plan.profiles[before!] = { native: vlanOf(sw, 'lan')?.vid ?? 1, tagged: [] };
  ops.push(...switchOps(sw, plan, network));

  const wanMetric = Number(str(network[WAN1]?.metric) ?? '') || 10;
  if (!str(network[WAN1]?.metric)) ops.push({ op: 'set', config: 'network', section: WAN1, values: { metric: String(wanMetric) } });
  const values = {
    proto: d.proto,
    device: d.source === 'port' ? d.port : d.source === 'usb' ? USB_DEVICE : '',
    metric: String(wanMetric + 10),
    ipaddr: d.proto === 'static' ? `${d.address}/${d.prefix}` : '',
    netmask: '',
    gateway: d.proto === 'static' ? d.gateway : '',
    dns: d.proto === 'static' ? splitList(d.dns) : [],
  };
  if (network[WAN2]) ops.push(...diffSection('network', WAN2, network[WAN2], values));
  else
    ops.push({
      op: 'add',
      config: 'network',
      type: 'interface',
      name: WAN2,
      values: Object.fromEntries(Object.entries(values).filter(([, v]) => v !== '' && !(Array.isArray(v) && v.length === 0))),
    });

  ops.push(...staOps(d, wireless));

  const zone = wanZone(firewall);
  if (zone && !list(zone.network).includes(WAN2)) {
    ops.push({ op: 'set', config: 'firewall', section: zone['.name'], values: { network: [...list(zone.network), WAN2] } });
  }

  ops.push(...diffSection('mwan3', WAN2, mwan3[WAN2], { enabled: '1' }));
  for (const r of RULES) if (mwan3[r]) ops.push(...diffSection('mwan3', r, mwan3[r], { use_policy: POLICY[d.mode] }));
  return ops;
}

/** Standby needs both: a repeater, used for failover. */
export const standbyOn = (d: Pick<MultiWanDraft, 'source' | 'mode' | 'standby'>) => d.source === 'wifi' && d.mode === 'failover' && d.standby;

/** The repeater's wifi-iface: added, changed, or removed when WAN2 uses another source. */
function staOps(d: MultiWanDraft, wireless: UciConfig | undefined): UciOp[] {
  const sta = wireless?.[STA];
  if (d.source !== 'wifi') return sta ? [{ op: 'delete', config: 'wireless', section: STA }] : [];
  const values = {
    device: d.radio,
    mode: 'sta',
    network: WAN2,
    ssid: d.ssid,
    encryption: d.security,
    key: needsKey(d.security) ? d.key : '',
    // On standby the router's standby service turns it on and off; leave `disabled` to it.
    ...(standbyOn(d) ? { fs_standby: '1' } : { fs_standby: '', disabled: '' }),
  };
  if (sta) return diffSection('wireless', STA, sta, values);
  return [
    {
      op: 'add',
      config: 'wireless',
      type: 'wifi-iface',
      name: STA,
      values: Object.fromEntries(Object.entries(values).filter(([, v]) => v !== '')),
    },
  ];
}

/** Remove WAN2: its port goes back to the LAN, mwan3 stops tracking it. */
export function removeMultiWanOps(ctx: {
  network: UciConfig;
  firewall: UciConfig;
  mwan3: UciConfig;
  sw: Switch;
  wireless?: UciConfig;
}): UciOp[] {
  const { network, firewall, mwan3, sw, wireless } = ctx;
  const ops: UciOp[] = [];
  if (wireless?.[STA]) ops.push({ op: 'delete', config: 'wireless', section: STA });
  const port = str(network[WAN2]?.device);
  if (port && sw.ports.some((x) => x.name === port)) {
    const plan = currentPlan(sw);
    plan.profiles[port] = { native: vlanOf(sw, 'lan')?.vid ?? 1, tagged: [] };
    ops.push(...switchOps(sw, plan, network));
  }
  if (network[WAN2]) ops.push({ op: 'delete', config: 'network', section: WAN2 });
  const zone = wanZone(firewall);
  if (zone && list(zone.network).includes(WAN2)) {
    ops.push({ op: 'set', config: 'firewall', section: zone['.name'], values: { network: list(zone.network).filter((n) => n !== WAN2) } });
  }
  ops.push(...diffSection('mwan3', WAN2, mwan3[WAN2], { enabled: '0' }));
  // Devices pinned to a WAN (model/wanChoice.ts) go back to automatic: a
  // "WAN2 only" device would otherwise have no internet at all.
  for (const r of sectionsOfType(mwan3, 'rule')) if (isDeviceRule(r['.name'])) ops.push({ op: 'delete', config: 'mwan3', section: r['.name'] });
  // And their IPv6 blocks (fs_dev6_, wanChoice.ts) go with them.
  for (const r of sectionsOfType(firewall, 'rule')) if (r['.name'].startsWith('fs_dev6_')) ops.push({ op: 'delete', config: 'firewall', section: r['.name'] });
  return ops;
}

/** Ports WAN2 can use: on the LAN bridge or unused, never the primary WAN's. */
export function wan2Ports(sw: Switch, current?: string): Switch['ports'] {
  return sw.ports.filter((p) => p.role !== 'wan' || p.name === current);
}
