// FlintStone: which internet connection a device uses with multi-WAN.
//
// One mwan3 rule per device, fs_dev_<mac>, matching its reserved IPv4
// address (mwan3 matches addresses, not MACs) and pointing at one of mwan3's
// stock policies. mwan3 takes the first matching rule, so these rules are kept
// ahead of every other rule (the stock https and default rules): any other
// rule in front of one of ours is moved behind them (deleted and added again).
// A device without a reservation gets one for its current address.
// IPv6 traffic keeps following the default rules.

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

const PREFIX = 'fs_dev_';
export const ruleName = (mac: string) => PREFIX + mac.toLowerCase().replace(/[^0-9a-f]/g, '');

export interface DeviceWan {
  choice: WanChoice;
  /** The address the rule matches. */
  ip?: string;
}

export function readWanChoice(mwan3: UciConfig, mac: string): DeviceWan {
  const r = mwan3[ruleName(mac)];
  if (!r) return { choice: 'auto' };
  const policy = str(r.use_policy);
  const choice = (Object.keys(WAN_CHOICES) as WanChoice[]).find((k) => WAN_CHOICES[k].policy === policy) ?? 'auto';
  return { choice, ip: str(r.src_ip) };
}

/** Devices with a WAN of their own: rule name -> choice and address. */
export function assignedDevices(mwan3: UciConfig): { section: string; mac: string; choice: WanChoice; ip?: string }[] {
  return sectionsOfType(mwan3, 'rule')
    .filter((r) => r['.name'].startsWith(PREFIX))
    .map((r) => {
      const hex = r['.name'].slice(PREFIX.length);
      const mac = hex.match(/../g)?.join(':') ?? hex;
      return { section: r['.name'], mac, ...readWanChoice(mwan3, mac) };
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

/** Delete-and-add ops that put every rule not ours behind ours, keeping their order and values. */
function keepOursFirst(mwan3: UciConfig, adding: boolean): UciOp[] {
  const rules = sectionsOfType(mwan3, 'rule');
  const lastOurs = rules.reduce((n, r, i) => (r['.name'].startsWith(PREFIX) ? i : n), -1);
  const firstOther = rules.findIndex((r) => !r['.name'].startsWith(PREFIX));
  if (firstOther < 0 || (!adding && firstOther > lastOurs)) return [];
  const ops: UciOp[] = [];
  for (const r of rules.slice(firstOther)) {
    if (r['.name'].startsWith(PREFIX)) continue;
    const values = Object.fromEntries(Object.entries(r).filter(([k]) => !k.startsWith('.'))) as Record<string, string | string[]>;
    ops.push({ op: 'delete', config: 'mwan3', section: r['.name'] });
    ops.push({ op: 'add', config: 'mwan3', type: 'rule', name: r['.name'], values });
  }
  return ops;
}

/**
 * Ops to give the device `choice`: its rule (added, changed or removed),
 * a reservation for the address it matches, and the rule order.
 */
export function wanChoiceOps(choice: WanChoice, c: Client, mwan3: UciConfig, dhcp: UciConfig): UciOp[] {
  const name = ruleName(c.mac);
  const rule = mwan3[name];
  if (choice === 'auto') return rule ? [{ op: 'delete', config: 'mwan3', section: name }] : [];
  const ip = wanAddress(c)!;
  const ops: UciOp[] = [];

  // A fixed address, so the rule keeps matching this device.
  const r = c.reservation;
  if (!r) ops.push({ op: 'add', config: 'dhcp', type: 'host', values: { mac: [c.mac.toUpperCase()], ip } });
  else if (!r.ip) ops.push(...diffSection('dhcp', r.section, dhcp[r.section], { ip }));

  if (rule) ops.push(...diffSection('mwan3', name, rule, ruleValues(choice, ip)));
  else ops.push({ op: 'add', config: 'mwan3', type: 'rule', name, values: ruleValues(choice, ip) });
  ops.push(...keepOursFirst(mwan3, !rule));
  return ops;
}

/** The device's rule matches an address it no longer has reserved. */
export function wanRuleStale(d: DeviceWan, c: Client): boolean {
  return d.choice !== 'auto' && !!d.ip && d.ip !== wanAddress(c);
}

