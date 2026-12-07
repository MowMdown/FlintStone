// FlintStone: which internet connection a device uses with multi-WAN.
//
// One mwan3 rule per device, fsd<mac> (mwan3 skips names over 15 characters;
// older netui wrote fs_dev_<mac>, which uci-defaults/93-flintstone-mwan3
// renames), matching its reserved IPv4
// address (mwan3 matches addresses, not MACs) and pointing at one of mwan3's
// stock policies. mwan3 takes the first matching rule, so these rules are kept
// ahead of every other rule (the stock https and default rules): any other
// rule in front of one of ours is moved behind them (deleted and added again).
// A device without a reservation gets one for its current address.
//
// IPv6 only runs over WAN1, and mwan3's rules here match IPv4 addresses, so a
// device sent to WAN2 first would still reach the internet over IPv6 through
// WAN1. For those, a firewall rule fs_dev6_<mac> rejects its IPv6 traffic to
// the internet (by MAC): it falls back to IPv4, which follows its WAN. Its
// IPv6 on the local network is untouched.

import type { UciConfig } from '../api/types';
import { diffSection, sectionsOfType, str, type UciOp } from '../api/uci';
import type { Client } from './clients';

export type WanChoice = 'auto' | 'wan1' | 'wan1_only' | 'wan2' | 'wan2_only';

export const WAN_CHOICES: Record<WanChoice, { label: string; hint: string; policy?: string }> = {
  auto: { label: 'Automatic', hint: 'Follows the multi-WAN mode (failover or load balancing).' },
  wan1: { label: 'WAN1', hint: 'Uses WAN1; moves to WAN2 while WAN1 is down.', policy: 'wan_wanb' },
  wan1_only: { label: 'WAN1 only', hint: 'Uses WAN1 only: no internet while WAN1 is down.', policy: 'wan_only' },
  wan2: { label: 'WAN2', hint: 'Uses WAN2; moves to WAN1 while WAN2 is down.', policy: 'wanb_wan' },
  wan2_only: { label: 'WAN2 only', hint: 'Uses WAN2 only: no internet while WAN2 is down.', policy: 'wanb_only' },
};

const hex = (mac: string) => mac.toLowerCase().replace(/[^0-9a-f]/g, '');
const PREFIX = 'fsd';
/** Too long for mwan3 (19 characters): read and removed, never written. */
const OLD_PREFIX = 'fs_dev_';
export const ruleName = (mac: string) => PREFIX + hex(mac);
/** A device's rule, under either name. */
export const isDeviceRule = (name: string) => /^fsd[0-9a-f]{12}$/.test(name) || name.startsWith(OLD_PREFIX);
const macOfRule = (name: string) => name.slice(name.startsWith(OLD_PREFIX) ? OLD_PREFIX.length : PREFIX.length);
/**
 * Tailscale's bypass rules: traffic to tailnet addresses uses the normal
 * routing (Tailscale's own table), not a WAN. First of all rules.
 */
export const TAILNET_RULES = { v4: 'fs_tailnet4', v6: 'fs_tailnet6' };
const isTailnetRule = (name: string) => name === TAILNET_RULES.v4 || name === TAILNET_RULES.v6;
const V6_PREFIX = 'fs_dev6_';
/** The firewall rule that keeps a device sent to WAN2 off IPv6 to the internet. */
export const v6RuleName = (mac: string) => V6_PREFIX + hex(mac);

/** Choices that put WAN2 first: IPv6 (WAN1 only) would bypass them. */
export const blocksIpv6 = (choice: WanChoice) => choice === 'wan2' || choice === 'wan2_only';

function v6Ops(choice: WanChoice, mac: string, fw: UciConfig | undefined): UciOp[] {
  if (!fw) return [];
  const name = v6RuleName(mac);
  const have = fw[name];
  if (!blocksIpv6(choice)) return have ? [{ op: 'delete', config: 'firewall', section: name }] : [];
  const dest = sectionsOfType(fw, 'zone').find((z) => str(z.name) === 'wan') ? 'wan' : undefined;
  if (!dest) return [];
  const values = {
    name: `FlintStone: ${mac.toUpperCase()} uses WAN2, IPv4 only`,
    src: '*',
    dest,
    family: 'ipv6',
    src_mac: mac.toUpperCase(),
    proto: 'all',
    target: 'REJECT',
  };
  return have ? diffSection('firewall', name, have, values) : [{ op: 'add', config: 'firewall', type: 'rule', name, values }];
}

/** Rules that keep devices off IPv6 for their WAN (removed with WAN2). */
export function v6RuleSections(fw: UciConfig): string[] {
  return sectionsOfType(fw, 'rule')
    .map((r) => r['.name'])
    .filter((n) => n.startsWith(V6_PREFIX));
}

export interface DeviceWan {
  choice: WanChoice;
  /** The address the rule matches. */
  ip?: string;
}

export function readWanChoice(mwan3: UciConfig, mac: string): DeviceWan {
  const r = mwan3[ruleName(mac)] ?? mwan3[OLD_PREFIX + hex(mac)];
  if (!r) return { choice: 'auto' };
  const policy = str(r.use_policy);
  const choice = (Object.keys(WAN_CHOICES) as WanChoice[]).find((k) => WAN_CHOICES[k].policy === policy) ?? 'auto';
  return { choice, ip: str(r.src_ip) };
}

/** Devices with a WAN of their own: rule name -> choice and address. */
export function assignedDevices(mwan3: UciConfig): { section: string; mac: string; choice: WanChoice; ip?: string }[] {
  const seen = new Set<string>();
  return sectionsOfType(mwan3, 'rule')
    .filter((r) => isDeviceRule(r['.name']))
    .flatMap((r) => {
      const h = macOfRule(r['.name']);
      if (seen.has(h)) return [];
      seen.add(h);
      const mac = h.match(/../g)?.join(':') ?? h;
      return [{ section: r['.name'], mac, ...readWanChoice(mwan3, mac) }];
    });
}

/** The address a device's rule should match: its reservation, else its current lease. */
export function wanAddress(c: Client): string | undefined {
  return c.reservation?.ip ?? c.ip;
}

export function validateWanChoice(choice: WanChoice, c: Client): string | null {
  if (choice === 'auto') return null;
  if (!wanAddress(c)) return 'This device has no IPv4 address yet. Connect it once, then choose its connection.';
  return null;
}

function ruleValues(choice: Exclude<WanChoice, 'auto'>, ip: string) {
  return { src_ip: ip, family: 'ipv4', proto: 'all', use_policy: WAN_CHOICES[choice].policy! };
}

/**
 * Delete-and-add ops that put every rule not `ours` behind ours, keeping their
 * order and values. `adding`: a rule of ours was just added at the end.
 */
export function keepRulesFirst(mwan3: UciConfig, ours: (name: string) => boolean, adding: boolean): UciOp[] {
  const rules = sectionsOfType(mwan3, 'rule');
  const lastOurs = rules.reduce((n, r, i) => (ours(r['.name']) ? i : n), -1);
  const firstOther = rules.findIndex((r) => !ours(r['.name']));
  if (firstOther < 0 || (!adding && firstOther > lastOurs)) return [];
  const ops: UciOp[] = [];
  for (const r of rules.slice(firstOther)) {
    if (ours(r['.name'])) continue;
    const values = Object.fromEntries(Object.entries(r).filter(([k]) => !k.startsWith('.'))) as Record<string, string | string[]>;
    ops.push({ op: 'delete', config: 'mwan3', section: r['.name'] });
    ops.push({ op: 'add', config: 'mwan3', type: 'rule', name: r['.name'], values });
  }
  return ops;
}

/**
 * Ops to give the device `choice`: its rule (added, changed or removed),
 * a reservation for the address it matches, the rule order, and (with `fw`)
 * its IPv6 block when WAN2 comes first.
 */
export function wanChoiceOps(choice: WanChoice, c: Client, mwan3: UciConfig, dhcp: UciConfig, fw?: UciConfig): UciOp[] {
  const name = ruleName(c.mac);
  const rule = mwan3[name];
  // An over-long name from older netui, which mwan3 skipped: replaced.
  const old = OLD_PREFIX + hex(c.mac);
  const dropOld: UciOp[] = mwan3[old] ? [{ op: 'delete', config: 'mwan3', section: old }] : [];
  if (choice === 'auto') return [...dropOld, ...(rule ? [{ op: 'delete' as const, config: 'mwan3' as const, section: name }] : []), ...v6Ops(choice, c.mac, fw)];
  const ip = wanAddress(c)!;
  const ops: UciOp[] = [...dropOld];

  // A fixed address, so the rule keeps matching this device.
  const r = c.reservation;
  if (!r) ops.push({ op: 'add', config: 'dhcp', type: 'host', values: { mac: [c.mac.toUpperCase()], ip } });
  else if (!r.ip) ops.push(...diffSection('dhcp', r.section, dhcp[r.section], { ip }));

  if (rule) ops.push(...diffSection('mwan3', name, rule, ruleValues(choice, ip)));
  else ops.push({ op: 'add', config: 'mwan3', type: 'rule', name, values: ruleValues(choice, ip) });
  // Tailscale's bypass rules count as ours, so they stay in front.
  ops.push(...keepRulesFirst(mwan3, (n) => isDeviceRule(n) || isTailnetRule(n), !rule));
  ops.push(...v6Ops(choice, c.mac, fw));
  return ops;
}

/** The device's rule matches an address it no longer has reserved. */
export function wanRuleStale(d: DeviceWan, c: Client): boolean {
  return d.choice !== 'auto' && !!d.ip && d.ip !== wanAddress(c);
}

